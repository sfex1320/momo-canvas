import type { CapabilityDef, CallerCtx } from "../capability/types";
import type { AgentConversationDesignRequest, AgentDesignPrepareInput, AssetItem } from "../types";
import { useBoard } from "../stores/boardStore";
import { useAgent } from "../stores/agentStore";
import { useAssets } from "../stores/assetStore";
import { posterFonts } from "../services/posterLocal";
import { assetUrl } from "../services/assetFiles";
import { hashDataUrl, isTauri, uid } from "../utils";
import { semanticSignature } from "../canvasTask/plan";
import { agentFingerprint } from "./fingerprint";
import { getAgentRun } from "./store";
import { normalizeAgentConversationDesignRequest } from "./designRequest";

type Turn = { messageId: string; goal: string; signal: AbortSignal };
type Context = { turn: Turn; boardId: string; conversationId: string; selected: Map<string, string>; assets: Map<string, string>; inlineSources: Map<string, Map<string, string>>; fonts: string[]; copySources: string[]; expiresAt: number; claimed: boolean };
const contexts = new Map<string, Context>();
const receipts = new WeakMap<AbortSignal, { runId: string; messageId: string; goal: string; signature: string; text: string }>();
const sourceStamp = (a: AssetItem) => agentFingerprint({ id: a.id, kind: a.kind, path: a.path, boardId: a.boardId, nodeId: a.nodeId, deletedAt: a.deletedAt });
function check(ok: unknown, message: string): asserts ok { if (!ok) throw Error(message); }
function currentTurn(turn: Turn) {
  turn.signal.throwIfAborted();
  const state = useAgent.getState(), assistant = state.messages[state.messages.length - 1], user = state.messages[state.messages.length - 2];
  check(state.running && assistant?.role === "assistant" && assistant.id === turn.messageId && user?.role === "user" && !!user.id && user.text === turn.goal, "设计需要本轮真实用户原文和当前对话，不能用模型补写授权");
}
function assertContext(c: Context, selection = true) {
  currentTurn(c.turn);
  const board = useBoard.getState();
  check(Date.now() < c.expiresAt && board.loaded && board.activeId === c.boardId && useAgent.getState().conversationId === c.conversationId, "设计来源已过期或画布、对话已变化，请重新读取");
  if (selection) check(agentFingerprint(board.nodes.filter(n => n.selected).map(n => n.id).sort()) === agentFingerprint([...c.selected.keys()].sort()), "设计选区已变化，请重新读取来源");
  for (const [id, stamp] of c.selected) { const node = board.nodes.find(n => n.id === id); check(node && semanticSignature(node, board.edges) === stamp, "选中原稿或素材已变化，未采用旧设计决定"); }
}

/** 读取真实字体与当前画布素材；不生成、不写资产、不暴露磁盘路径或密钥。 */
async function readDesignContext(ctx: CallerCtx) {
  check(ctx.channel === "assistant" && ctx.signal && isTauri, "设计来源仅限当前原生创作对话");
  const agent = useAgent.getState(), board = useBoard.getState(), user = agent.messages[agent.messages.length - 2], assistant = agent.messages[agent.messages.length - 1];
  check(ctx.boardId === board.activeId && board.loaded && assistant && user, "当前画布或对话尚未就绪");
  const turn = { messageId: assistant.id, goal: user.text, signal: ctx.signal }; currentTurn(turn);
  const selected = new Map(board.nodes.filter(n => n.selected).map(n => [n.id, semanticSignature(n, board.edges)]));
  const copySources = board.nodes.filter(n => n.selected).flatMap(n => [n.data.text, n.data.result].filter((s): s is string => typeof s === "string" && !!s.trim()));
  check(copySources.every(s => s.length <= 12000) && copySources.reduce((n, s) => n + s.length, 0) <= 24000, "选中设计原文过长，请选定本次文案，未静默截断");
  const c: Context = { turn, boardId: board.activeId, conversationId: agent.conversationId, selected, assets: new Map(), inlineSources: new Map(), fonts: [], copySources: [turn.goal, ...copySources], expiresAt: Date.now() + 600000, claimed: false };
  assertContext(c); await useAssets.getState().init(); assertContext(c);
  const inventory = await posterFonts(true); assertContext(c);
  const fonts = [...inventory].sort((a, b) => Number(/YaHei|NotoSansCJK|PingFang|SimHei/i.test(b.postScriptName)) - Number(/YaHei|NotoSansCJK|PingFang|SimHei/i.test(a.postScriptName))).slice(0, 80);
  c.fonts = fonts.map(f => f.postScriptName);
  // 图库拖入的节点保存内联图片；每个节点只算一次内容哈希，不逐资产扫描大段dataURL。
  const sourceBoard = useBoard.getState(), inlineNodes = new Map<string, Map<string, string>>();
  for (const n of sourceBoard.nodes) {
    const src = n.data.src;
    if (n.type !== "image" || typeof src !== "string" || !src.startsWith("data:")) continue;
    const hash = hashDataUrl(src), nodes = inlineNodes.get(hash) ?? new Map<string, string>();
    nodes.set(n.id, semanticSignature(n, sourceBoard.edges)); inlineNodes.set(hash, nodes);
  }
  const unique = new Map<string, { item: AssetItem; preferred: boolean }>();
  for (const a of useAssets.getState().items) {
    if (a.deletedAt || a.kind !== "image" || !/\.png$/i.test(a.path)) continue;
    const direct = sourceBoard.nodes.some(n => n.id === a.nodeId || n.data.src === a.path || n.data.src === assetUrl(a.path));
    const preferred = a.boardId === sourceBoard.activeId || direct;
    if (!preferred && (!a.contentHash || !inlineNodes.has(a.contentHash))) continue;
    // 当前画布或直接引用优先，同级取最新；无内容哈希的旧记录仅按同路径去重。
    const key = a.contentHash ? `hash:${a.contentHash}` : `path:${a.path}`, old = unique.get(key);
    if (!old || Number(preferred) > Number(old.preferred) || preferred === old.preferred && (a.createdAt ?? 0) > (old.item.createdAt ?? 0)) unique.set(key, { item: a, preferred });
  }
  const items = [...unique.values()].slice(0, 40).map(({ item }) => item);
  for (const a of items) {
    c.assets.set(a.id, sourceStamp(a));
    const nodes = a.contentHash ? inlineNodes.get(a.contentHash) : undefined;
    if (nodes) c.inlineSources.set(a.id, nodes);
  }
  for (const [id, old] of contexts) if (old.expiresAt <= Date.now() || contexts.size >= 64) contexts.delete(id);
  const handle = `design_${uid(18)}`; contexts.set(handle, c);
  const data = { contextHandle: handle, assets: items.map(a => ({ id: a.id, name: a.name, kind: a.kind })), fonts: fonts.map(f => ({ postScriptName: f.postScriptName, family: f.family, label: f.label })), selectedCopy: copySources, ratios: ["3:1", "16:9", "2:3", "2:5"], limits: "四比例既有排版切片；文案逐字来自本轮用户或所选原稿。只选以上真实资产ID及字体，不传路径、账户或预算。Logo和主图角色据实际素材确定，无法判断时询问关键素材。" };
  return { text: JSON.stringify(data), data };
}

export const agentConversationDesignContextTool: CapabilityDef = {
  id: "canvas.read_design_context", meta: { category: "read", costClass: "free-local", output: "text", landsOnCanvas: false }, title: "读取当前设计素材与字体", risk: "read",
  description: "四比例品牌排版前读取当前画布真实图库素材及已安装字体，只读。随后用workflow create.design提交这些ID和原文合同，不让用户选择技术参数。",
  inputSchema: { type: "object", properties: {} },
  validate(value) { check(value && typeof value === "object" && !Array.isArray(value) && !Reflect.ownKeys(value).length, "设计来源读取不接受路径、授权或预算参数"); return {}; },
  confirm: () => ({ type: "none" }), run: (_args, ctx) => readDesignContext(ctx),
};

/** 句柄绑定本轮身份与来源；预算、模型仍从现有设置取得。 */
export function claimAgentConversationDesign(value: AgentConversationDesignRequest, turn: Turn): { input: AgentDesignPrepareInput; check: () => void } {
  const request = normalizeAgentConversationDesignRequest(value); check(request, "设计合同字段无效");
  const c = contexts.get(request.contextHandle);
  check(c && !c.claimed && c.turn.signal === turn.signal && c.turn.messageId === turn.messageId && c.turn.goal === turn.goal, "设计需要本轮只读来源句柄，不能借用旧对话或重复建任务");
  const guard = () => {
    assertContext(c);
    const board = useBoard.getState();
    for (const source of request.input.sourceAssetIds) {
      const item = useAssets.getState().items.find(a => a.id === source.id); check(item && sourceStamp(item) === c.assets.get(source.id), "设计素材不在本轮清单中或已变化");
      // 内联来源即使未选中，换图或删除后也不能继续采用旧清单；只核验本次所选素材。
      for (const [id, stamp] of c.inlineSources.get(source.id) ?? []) {
        const node = board.nodes.find(n => n.id === id); check(node && semanticSignature(node, board.edges) === stamp, "画布素材已变化，请重新读取设计来源");
      }
    }
    check(request.input.fontPostScriptNames.every(name => c.fonts.includes(name)), "字体未在本轮本机清单中展示");
    check(request.input.requiredCopy.every(copy => c.copySources.some(raw => raw.includes(copy.text))), "必备原文必须逐字来自本轮用户或选中原稿，不能以模型摘要代替");
  };
  guard(); c.claimed = true; return { input: structuredClone(request.input), check: guard };
}

/** 对话收尾只发布已保存的真实PNG；continue沿已有候选继续CPU交付，不重复生成。 */
export async function finishAgentConversationDesign(runId: string, turn: Turn): Promise<void> {
  const run = getAgentRun(runId); if (!run.designBinding || run.status !== "succeeded") return;
  currentTurn(turn); check(run.boardId === useBoard.getState().activeId, "设计交付不属于当前画布");
  const { ensureAgentPsdDesignDeliveries } = await import("./designDelivery");
  const deliveries = await ensureAgentPsdDesignDeliveries(runId, turn.signal);
  currentTurn(turn);
  const live = getAgentRun(runId);
  check(live.designBinding && deliveries.length === (live.designBinding.variantRework ? 1 : live.designBinding.contract.variants.length) && deliveries.every(d => d.status === "current" && live.designBinding!.current[d.variantId] === d.id && d.parts.some(p => p.key === "output")) && live.designBinding.contract.variants.every(v => !!live.designBinding!.current[v.id]), "实际设计交付尚未全部保存，不报告完成");
  const psdFiles = live.tasks.filter(t => t.kind === "psdExport" && t.status === "succeeded").flatMap(t => { const node = useBoard.getState().nodes.find(n => n.id === t.nodeId); return Array.isArray(node?.data.psdExports) ? node.data.psdExports as Array<{ layerCount?: number; editableTextCount?: number; checks?: Array<{ passed: boolean }> }> : []; }).filter(file => file.checks?.length && file.checks.every(check => check.passed));
  const psdSummary = psdFiles.length ? `分层 PSD ${psdFiles.length} 份：${psdFiles.map(file => `${file.layerCount ?? 0} 层（文字 ${file.editableTextCount ?? 0} 层可编辑）`).join("、")}。` : "";
  const text = `已保存${deliveries.length}个比例的设计PNG、可编辑图层与图库资产：${deliveries.map(d => `${d.variantId} 第${d.version}版`).join("、")}。${live.designBinding.variantRework ? "其余三个比例保留原版本。" : ""}${psdSummary}文件与排版规则已核验，视觉质量仍待审阅。`;
  receipts.set(turn.signal, { runId, messageId: turn.messageId, goal: turn.goal, signature: agentFingerprint(live.designBinding), text });
}

export function agentConversationDesignReceipt(runId: string, turn: Turn): string | undefined {
  const own = receipts.get(turn.signal); if (!own) return;
  currentTurn(turn);
  check(own.runId === runId && own.messageId === turn.messageId && own.goal === turn.goal && getAgentRun(runId).boardId === useBoard.getState().activeId && own.signature === agentFingerprint(getAgentRun(runId).designBinding), "设计原交付回执变化，未报告旧结果");
  return own.text;
}
