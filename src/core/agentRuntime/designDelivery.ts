import { useSkills } from "../stores/skillStore";
import { compileAgentDesignSkillContract, validateAgentDesignSkillContract, assertAgentDesignSkillSourcesForSubmit, agentDesignSkillContextForTask, agentDesignProfessionalReferences } from "./designSkillContracts";
import { readAgentDesignModelSpec } from "./designObjectProtocol";
import type { AgentDesignBinding, AgentDesignDelivery, AgentDesignPart, AgentDesignPrepareInput, AgentRuntimeRun, AppNode, AssetItem, OriginalPosterSpec, PosterFont, PosterJob } from "../types";
import { useAssets, flushAssets, type CollectInput } from "../stores/assetStore";
import { useBoard, flushBoards } from "../stores/boardStore";
import { assetUrl, fetchBytes } from "../services/assetFiles";
import { posterFonts } from "../services/posterLocal";
import { validateOriginalPosterSpec, renderOriginalPosterVariant } from "../poster/originalPoster";
import { adoptPoster, assertPosterExportReady } from "../poster/pipeline";
import { verifyAdoptedPoster } from "../poster/adopted";
import { renderAgentTextCandidate } from "../canvasTask/textContract";
import { uid, isTauri, parseJsonLoose } from "../utils";
import { agentFingerprint } from "./models";
import { agentTaskSignature } from "./bridge";
import { getAgentRun, changeAgentRun } from "./store";
import { agentDesignBindingCore as core, agentDesignContractForTask } from "./designContract";
import { agentDesignReviewSource } from "./designReviewScope";
import { normalizeAgentDesignInput } from "./designRequest";
export { agentDesignContractForTask } from "./designContract";

const MAX_BYTES = 32 * 1024 * 1024, MAX_PIXELS = 24_000_000;
const locks = new Set<string>();
// 只由原 PSD 派生步骤持有；不放开普通在途设计采用。
const psdDesignOwners = new Map<string, { taskId: string; layoutTaskId: string; revision: number }>();
function ownsPsdDesignDelivery(run: AgentRuntimeRun, layoutTaskId: string): boolean {
  const owner = psdDesignOwners.get(run.id), task = run.tasks.find(t => t.id === owner?.taskId);
  return !!owner && owner.layoutTaskId === layoutTaskId && owner.revision === run.revision && run.authorization?.revision === run.revision && task?.kind === "psdExport" && task.status === "running" && task.dependsOn.includes(layoutTaskId);
}
/** 只读在途事实，避免把current发布中间态当作本次交付已经结束。 */
export function agentDesignDeliveryActive(runId: string): boolean { return locks.has(runId); }
const LAYOUT_INSTRUCTION = "按本请求designContract中冻结的文案、真实资产、字体与四个尺寸合同，创作声明式原创排版。保持原text单项协议，content只填一个原生JSON对象OriginalPosterSpec，不能再次JSON.stringify为字符串，包含schemaVersion、fixture、可选fixtureLabel、requiredCopy、sourceAssets、variants。variants逐一保留尺寸合同并增加elements，首层background仅id/type/color；其后image仅id/type/assetId/fit=contain/x/y/width/height；最后text仅id/type/copyId/fontPostScriptName/fontSizePx/minFontSizePx/lineHeightPx/color/x/y/width/height。坐标为整数像素，安全区内，不裁切图片，所有真实资产和每条原文每尺寸各出现一次；字号不低于合同值，文字框不重叠。不要代码围栏或解释。此JSON只是模型排版候选，须经过本地像素检查、保存和人工视觉审阅。";
const stable = (v: unknown): string => JSON.stringify(order(v));
function order(v: unknown): unknown { return Array.isArray(v) ? v.map(order) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).filter(([, x]) => x !== undefined).map(([k, x]) => [k, order(x)])) : v; }
const same = (a: unknown, b: unknown) => stable(a) === stable(b);
function check(ok: unknown, message: string): asserts ok { if (!ok) throw Error(message); }
function identifier(s: string) { check(typeof s === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(s) && !["__proto__", "prototype", "constructor"].includes(s), "设计标识无效"); }
async function sha(bytes: Uint8Array) { check(bytes.length > 0 && bytes.length <= MAX_BYTES, "媒体为空或超过32MiB"); const hash = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer); return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join(""); }
function pngSize(bytes: Uint8Array, minimum = 16) {
  check(bytes.length >= 33 && bytes.length <= MAX_BYTES && [137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => n === bytes[i]) && [73, 72, 68, 82].every((n, i) => n === bytes[i + 12]), "此排版切片只接收有界PNG源图，请先在原图库转换为PNG");
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), width = d.getUint32(16), height = d.getUint32(20);
  check(width >= minimum && height >= minimum && width <= 8192 && height <= 8192 && width * height <= MAX_PIXELS, "源图尺寸超出本地排版安全范围"); return { width, height };
}
function scope(runId: string, taskId: string, allowRunning = false, readOnly = false) {
  const run = getAgentRun(runId), board = useBoard.getState(), assets = useAssets.getState(), task = run.tasks.find(t => t.id === taskId);
  check(run.applied && run.status !== "planning" && (readOnly || run.status !== "canceled") && (allowRunning || run.status !== "running" || ownsPsdDesignDelivery(run, taskId)), "请等待原任务停止，且不能采用已取消任务");
  check(isTauri && board.loaded && assets.loaded && board.activeId === run.boardId && board.boards[run.boardId], "设计需要原生本地保存，画布或图库未就绪时不能写入");
  check(task && task.kind === "llmText" && task.data.op === "custom" && task.textContract?.kind === "text", "只允许已有通用文字创作节点绑定设计，不改变其他正文种类");
  const node = board.nodes.find(n => n.id === task.nodeId);
  check(node?.type === "llmText" && node.data.customMode === "create" && node.data.modelId === task.data.modelId && typeof task.data.modelId === "string" && !!task.data.modelId, "原创作节点或明确模型已变化");
  return { run, task, node, board, assets };
}
function assertDesignSourceSnapshot(runId: string, taskId: string, readOnly = false) {
  const run = getAgentRun(runId), candidate = run.designBinding;
  if (!candidate || candidate.taskId !== taskId) return;
  const s = scope(runId, taskId, !readOnly, readOnly), b = s.run.designBinding;
  if (!b || b.taskId !== taskId) return;
  check((b.layoutProtocol === undefined || b.layoutProtocol === 2) && b.phase === "ready" && b.runId === s.run.id && b.boardId === s.run.boardId && b.nodeId === s.task.nodeId && b.modelId === s.task.data.modelId && b.configFingerprint === agentFingerprint(core(b)), "冻结设计合同未保存完成或已变化");
  check(typeof s.node.data.custom === "string" && s.node.data.custom === s.task.data.custom && s.task.textContract?.instruction === s.node.data.custom && (s.node.data.custom === b.instruction || ["\n修改：", "\n本轮局部修改（优先于原要求中的冲突部分）："].some(marker => (s.node.data.custom as string).startsWith(b.instruction + marker))), "设计节点指令已脱离冻结合同，请在原任务明确返工");
  for (const ref of b.sources) check(s.assets.items.some(a => a.id === ref.id && !a.deletedAt && a.kind === "image" && a.path === ref.path), "冻结源资产已删除或换源");
  if (b.designSkillScope) validateAgentDesignSkillContract(b.designSkillScope, agentDesignSkillContextForTask(s.run, s.task), s.task.textContract!);
}
/** 原runtime提交前调用；不会读文件或触发模型，也不用于未知任务重投。 */
export function assertAgentDesignSourcesForSubmit(runId: string, taskId: string) { assertDesignSourceSnapshot(runId, taskId); }
/** 仅新模型提交前await；实际文件同路径改写与字体替换不能靠同步地址比较放行。 */
export async function verifyAgentDesignSourcesForSubmit(runId: string, taskId: string) {
  const run = getAgentRun(runId), binding = run.designBinding;
  if (!binding || binding.taskId !== taskId) return;
  const expected = agentDesignContractForTask(run, run.tasks.find(t => t.id === taskId)!);
  const guard = () => { assertAgentDesignSourcesForSubmit(runId, taskId); const now = getAgentRun(runId); check(now.revision === run.revision && same(agentDesignContractForTask(now, now.tasks.find(t => t.id === taskId)!), expected), "新提交前设计冻结来源已变化"); };
  guard();
  for (const source of binding.sources) { const { bytes } = await fetchBytes(source.path); guard(); const size = pngSize(bytes); check(await sha(bytes) === source.sha256 && size.width === source.width && size.height === source.height, "新提交前实际源文件与冻结SHA不一致"); guard(); }
  const actual = await posterFonts(true); guard(); check(binding.fonts.every(font => actual.some(f => same(selectedFont(f), font))), "新提交前实际字体登记已变化");
  if (binding.designSkillScope) { const current = getAgentRun(runId), task = current.tasks.find(t => t.id === taskId)!; const library = useSkills.getState(); check(library.loaded, "技能库未就绪，不能新提交设计"); assertAgentDesignSkillSourcesForSubmit(binding.designSkillScope, agentDesignSkillContextForTask(current, task), task.textContract!, library.skills); guard(); }
}
function validateInput(input: AgentDesignPrepareInput) {
  check(input && Array.isArray(input.requiredCopy) && input.requiredCopy.length > 0 && input.requiredCopy.length <= 12, "必备原文数量无效");
  const ids = new Set<string>();
  for (const c of input.requiredCopy) { identifier(c.id); check(!ids.has(c.id), "原文标识重复"); ids.add(c.id); check(typeof c.text === "string" && c.text.trim() && c.text.length <= 2000 && !/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u.test(c.text) && Number.isFinite(c.minFontSizePx) && c.minFontSizePx >= 4 && c.minFontSizePx <= 512, "必备原文或字号下限无效"); }
  check(Array.isArray(input.sourceAssetIds) && input.sourceAssetIds.length >= 2 && input.sourceAssetIds.length <= 8 && new Set(input.sourceAssetIds.map(a => a.id)).size === input.sourceAssetIds.length && input.sourceAssetIds.some(a => a.role === "logo") && input.sourceAssetIds.some(a => a.role === "image"), "须明确选择真实Logo及主图，来源不能重复");
  for (const a of input.sourceAssetIds) { identifier(a.id); check(["logo", "image"].includes(a.role), "源图角色无效"); }
  check(Array.isArray(input.variants) && input.variants.length === 4 && new Set(input.variants.map(v => v.id)).size === 4, "必须明确四份独立尺寸合同");
  const ratios = [[3, 1], [16, 9], [2, 3], [2, 5]];
  input.variants.forEach((v, i) => { identifier(v.id); check(Number.isInteger(v.width) && Number.isInteger(v.height) && v.width >= 16 && v.height >= 16 && v.width <= 8192 && v.height <= 8192 && v.width * v.height <= MAX_PIXELS && v.width * ratios[i][1] === v.height * ratios[i][0] && Number.isInteger(v.safePx) && v.safePx >= 0 && v.safePx < Math.min(v.width, v.height) / 2 && v.bleedPx === 0, "尺寸须依次为3:1、16:9、2:3、2:5，安全区及零出血须有效"); });
  check(Array.isArray(input.fontPostScriptNames) && input.fontPostScriptNames.length > 0 && input.fontPostScriptNames.length <= 12 && new Set(input.fontPostScriptNames).size === input.fontPostScriptNames.length, "请选择已安装字体，不能重复");
  check(typeof input.fixture === "boolean" && (input.fixture ? typeof input.fixtureLabel === "string" && input.fixtureLabel.length <= 160 && input.requiredCopy.some(c => c.text === input.fixtureLabel) : input.fixtureLabel === undefined), "样稿标识必须如实显示在实际文案中");
}
function selectedFont(f: PosterFont): PosterFont {
  check(typeof f.postScriptName === "string" && f.postScriptName.length <= 160 && !!f.postScriptName && typeof f.family === "string" && f.family.length <= 160 && !!f.family && !/["\\\u0000-\u001f]/u.test(f.family) && typeof f.label === "string" && f.label.length <= 240 && (!f.style || ["normal", "italic"].includes(f.style)) && (f.weight === undefined || Number.isInteger(f.weight) && f.weight >= 1 && f.weight <= 1000), "字体登记字段无效");
  return { postScriptName: f.postScriptName, family: f.family, label: f.label, weight: f.weight, style: f.style };
}
function requested(b: AgentDesignBinding): AgentDesignPrepareInput { return { requiredCopy: b.contract.requiredCopy, variants: b.contract.variants, sourceAssetIds: b.sources.map(a => ({ id: a.id, role: a.role })), fontPostScriptNames: b.fonts.map(f => f.postScriptName), fixture: b.contract.fixture, ...(b.contract.fixture ? { fixtureLabel: b.contract.fixtureLabel } : {}) }; }

/** 首次模型执行前显式冻结；不调用模型、不改全局设置或原始资产。 */
export async function prepareAgentDesignBinding(runId: string, taskId: string, input: AgentDesignPrepareInput, options: { signal?: AbortSignal; beforeMutation?: () => void; onPrepared?: () => void } = {}): Promise<AgentDesignBinding> {
  options.signal?.throwIfAborted();
  check(!locks.has(runId), "此任务正在保存设计交付"); locks.add(runId);
  try {
    input = structuredClone(input);
    validateInput(input); const start = scope(runId, taskId), old = start.run.designBinding;
    check(!start.task.attempts.length, "已有真实执行尝试，不能回填或改写冻结设计合同");
    if (!old) check(start.task.textContract!.instruction === start.node.data.custom && start.task.data.custom === start.node.data.custom, "初始节点和正文合同指令不一致，请先在原任务核对");
    if (old) {
      check(old.taskId === taskId && same(requested(old), input), "已绑定的设计输入不能被静默替换，请建立独立任务");
      if (old.phase === "ready") { await verifyAgentDesignSourcesForSubmit(runId, taskId); return structuredClone(old); }
      check(start.task.data.custom === old.instruction && start.task.textContract?.instruction === old.instruction && old.modelId === start.task.data.modelId && old.configFingerprint === agentFingerprint(core(old)), "未完成的冻结合同已被修改，保留原文并待人工核对");
      // 只恢复该意图逐字保存的原稿或冻结稿，不覆盖其他人工修改。
      // 原稿对应账本已保存、节点尚未落盘的中断窗口；新提交前仍须复验真实SHA/字体。
      check(start.node.data.custom === old.instruction || start.node.data.custom === old.originalInstruction, "未完成的冻结节点已被修改，保留原文并待人工核对");
      options.signal?.throwIfAborted(); options.beforeMutation?.();
      if (start.node.data.custom === old.originalInstruction) start.board.updateData(start.node.id, { custom: old.instruction }, { commit: true, historyStep: true });
      options.onPrepared?.();
      await flushBoards(); preparingGuard(runId, taskId, old);
      await changeAgentRun(runId, r => { preparingGuard(runId, taskId, old); return { ...r, designBinding: { ...r.designBinding!, phase: "ready" } }; });
      assertAgentDesignSourcesForSubmit(runId, taskId); return structuredClone(getAgentRun(runId).designBinding!);
    }
    const guard = () => { const now = scope(runId, taskId); check(now.run.revision === start.run.revision && !now.run.designBinding && !now.task.attempts.length && same(now.task, start.task) && same(now.node.data, start.node.data), "冻结期间原任务已变化"); for (const ref of input.sourceAssetIds) { const a = start.assets.items.find(x => x.id === ref.id), live = now.assets.items.find(x => x.id === ref.id); check(a && !a.deletedAt && a.kind === "image" && live?.path === a.path && !live.deletedAt, "所选真实源资产已变化"); } };
    guard(); const sources: AgentDesignBinding["sources"] = [];
    for (const ref of input.sourceAssetIds) { const a = start.assets.items.find(x => x.id === ref.id)!; const { bytes } = await fetchBytes(a.path); guard(); const size = pngSize(bytes), digest = await sha(bytes); guard(); sources.push({ ...ref, path: a.path, sha256: digest, ...size }); }
    const inventory = await posterFonts(true); guard(); const fonts = input.fontPostScriptNames.map(name => { const hits = inventory.filter(f => f.postScriptName === name); check(hits.length === 1, "所选字体未在真实本机字体清单中唯一登记"); return selectedFont(hits[0]); });
    const originalInstruction = start.task.textContract!.instruction, instruction = originalInstruction;
    check(instruction.length <= 12000, "节点指令加入设计合同后过长");
    const binding: AgentDesignBinding = { schemaVersion: 1, layoutProtocol: 2, layoutInstruction: LAYOUT_INSTRUCTION, id: uid(), runId, boardId: start.run.boardId, taskId, nodeId: start.task.nodeId, createdAt: Date.now(), phase: "preparing", originalInstruction, instruction, modelId: start.task.data.modelId as string, contract: { schemaVersion: 1, fixture: input.fixture, ...(input.fixture ? { fixtureLabel: input.fixtureLabel } : {}), requiredCopy: structuredClone(input.requiredCopy), sourceAssets: sources.map(({ id, role, sha256 }) => ({ id, role, sha256 })), variants: structuredClone(input.variants) }, sources, fonts, configFingerprint: "", deliveries: [], current: {} };
    if (start.task.skills.includes("builtin-agent-commercial-poster-design")) {
      const library = useSkills.getState(); check(library.loaded, "技能库未就绪，不能冻结设计参考");
      const selected = start.task.skills.filter(id => id === "builtin-agent-commercial-poster-design").map(id => { const hits = library.skills.filter(s => s.id === id); check(hits.length === 1, "已选商业海报技能已删除或ID重复，需审阅"); return structuredClone(hits[0]); });
      const preparedRun = { ...start.run, designBinding: binding }, preparedTask = { ...start.task, textContract: { ...start.task.textContract!, instruction } };
      const context = agentDesignSkillContextForTask(preparedRun, preparedTask);
      binding.designSkillScope = compileAgentDesignSkillContract(context, preparedTask.textContract, selected);
      agentDesignProfessionalReferences(binding.designSkillScope, context, preparedTask.textContract);
    }
    binding.configFingerprint = agentFingerprint(core(binding)); guard();
    await changeAgentRun(runId, r => { options.signal?.throwIfAborted(); options.beforeMutation?.(); guard(); return { ...r, revision: r.revision + 1, authorization: undefined, designBinding: binding, tasks: r.tasks.map(t => t.id === taskId ? { ...t, data: { ...t.data, custom: instruction }, textContract: { ...t.textContract!, instruction } } : t) }; });
    const current = scope(runId, taskId); current.board.updateData(current.node.id, { custom: instruction }, { commit: true, historyStep: true });
    options.onPrepared?.();
    await flushBoards(); preparingGuard(runId, taskId, binding);
    await changeAgentRun(runId, r => { preparingGuard(runId, taskId, binding); return { ...r, designBinding: { ...r.designBinding!, phase: "ready" } }; });
    assertAgentDesignSourcesForSubmit(runId, taskId); return structuredClone(getAgentRun(runId).designBinding!);
  } finally { locks.delete(runId); }
}

/** 原对话创建意图已随run持久化；冷恢复只完成原绑定，不重规划或新增生成。 */
export async function prepareAgentDesignRequest(runId: string, options: { signal?: AbortSignal; beforeMutation?: () => void; onPrepared?: () => void } = {}) {
  const run = getAgentRun(runId); if (!run.designRequest || run.designBinding?.phase === "ready") return;
  const input = normalizeAgentDesignInput(run.designRequest), tasks = run.tasks.filter(t => t.kind === "llmText");
  check(input && tasks.length === 1 && tasks[0].textContract?.kind === "text" && !run.tasks.some(t => !["prompt", "note", "llmText"].includes(t.kind)), "原设计意图或任务已变化，不能补写合同");
  return prepareAgentDesignBinding(runId, tasks[0].id, input, options);
}

function preparingGuard(runId: string, taskId: string, binding: AgentDesignBinding) {
  const s = scope(runId, taskId), b = s.run.designBinding;
  check(b?.id === binding.id && same(core(b), core(binding)) && !s.task.attempts.length && s.task.data.custom === b.instruction && s.node.data.custom === b.instruction && s.task.textContract?.instruction === b.instruction && s.task.data.modelId === b.modelId, "冻结保存期间节点或合同已变化");
  for (const ref of b.sources) check(s.assets.items.some(a => a.id === ref.id && !a.deletedAt && a.kind === "image" && a.path === ref.path), "冻结保存期间源图已变化");
}

function parseCandidate(runId: string) {
  const run = getAgentRun(runId), b = run.designBinding; check(b, "此任务没有显式冻结设计合同"); const s = scope(runId, b.taskId); assertAgentDesignSourcesForSubmit(runId, b.taskId);
  const a = s.task.attempts[s.task.attempts.length - 1];
  check(s.task.status === "succeeded" && !s.task.contentReviewPending && a?.status === "done" && a.request && typeof a.modelResponseText === "string" && a.modelResponseText.length <= 60000 && a.textOutput && s.node.data.result === a.textOutput && !s.task.quality.some(c => !c.passed && c.severity !== "warning"), "尚无本轮通过原任务校验的完整真实模型候选");
  check(agentTaskSignature(s.run, s.task) === a.signature, "模型候选的原输入签名已过期");
  const user = JSON.parse(a.request.user), expected = agentDesignContractForTask(s.run, s.task);
  check(user.scope?.runId === runId && user.scope?.boardId === b.boardId && user.scope?.taskId === b.taskId && user.scope?.nodeId === b.nodeId && same(user.designContract, expected), "实际模型请求没有本轮冻结设计合同或归属错误");
  check(a.request.outputKind === "text" && !a.request.repairBase, "本排版切片须使用完整text原包；不推断字段返工中间包");
  const raw = parseJsonLoose<{ content?: unknown }>(a.modelResponseText); check(raw && renderAgentTextCandidate(a.request, raw) === a.textOutput, "真实原响应无法按原正文协议重建");
  const spec = readAgentDesignModelSpec(a.request, raw.content, expected);
  check(spec.variants.every(v => v.elements.every(e => e.type !== "text" || b.fonts.some(f => f.postScriptName === e.fontPostScriptName))), "模型引用了未冻结的字体");
  return { ...s, binding: b, attempt: a, spec };
}
function boardFingerprint(job: PosterJob, anchor: string, output: string, group: string) {
  const b = useBoard.getState(), ids = [anchor, output, group, ...job.layers.map(l => `${group}_${l.id}`)];
  return agentFingerprint({ nodes: ids.map(id => { const n = b.nodes.find(x => x.id === id); check(n, "设计交付节点缺失"); return { id: n.id, type: n.type, parentId: n.parentId, data: n.data }; }), edges: b.edges.filter(e => ids.includes(e.source) || ids.includes(e.target)) });
}
function verifyBoard(d: AgentDesignDelivery) {
  check(d.job, "交付缺少持久海报草稿"); const nodes = useBoard.getState().nodes, anchor = nodes.find(n => n.id === d.anchorNodeId), output = nodes.find(n => n.id === d.outputNodeId), group = nodes.find(n => n.id === d.groupId);
  check(anchor?.type === "image" && anchor.data.src === d.job.sourceSrc && same(anchor.data.posterDraft, d.job) && output?.type === "image" && output.data.src === d.job.previewSrc && group?.type === "group", "独立背景锚点、成品或可编辑组已变化");
  const adopted = group.data.posterJob as PosterJob; check(adopted && same({ ...adopted, layers: adopted.layers.map(l => ({ ...l, adopted: false })) }, { ...d.job, layers: d.job.layers.map(l => ({ ...l, adopted: false })) }), "可编辑组已被人工改写，不能覆盖");
  verifyAdoptedPoster(adopted, d.groupId, nodes); check(!d.boardFingerprint || d.boardFingerprint === boardFingerprint(d.job, d.anchorNodeId, d.outputNodeId, d.groupId), "交付图层或连线已被手动修改");
}
/** 撤回自身发布时按实际current逐尺寸重建基线，不能回滚另一尺寸已经发布的新稿。 */
function acceptedFromCurrent(binding: AgentDesignBinding, current: Record<string, string>, fallback?: OriginalPosterSpec): OriginalPosterSpec | undefined {
  const actual = Object.values(current).map(id => binding.deliveries.find(d => d.id === id)).filter((d): d is AgentDesignDelivery => !!d);
  if (!actual.length) return undefined;
  const base = fallback ?? actual[0].spec;
  return { ...structuredClone(binding.contract), variants: binding.contract.variants.map(v => {
    const own = actual.find(d => d.variantId === v.id), variant = (own?.spec ?? base).variants.find(x => x.id === v.id);
    check(variant, "恢复当前设计基线缺少尺寸"); return structuredClone(variant);
  }) };
}
async function verifySavedDesignParts(run: AgentRuntimeRun, binding: AgentDesignBinding, d: AgentDesignDelivery, guard: () => void) {
  const job = d.job, v = d.spec.variants.find(v => v.id === d.variantId);
  check(job && v && job.boardId === run.boardId && job.sourceNodeId === d.anchorNodeId && job.id === `${d.jobId}_${d.variantId}` && d.groupId === `${job.id}_group` && job.outputSize.width === v.width && job.outputSize.height === v.height, "已保存设计版本身份或布局来源不一致");
  const required = ["background", "output", ...job.layers.filter(l => l.role !== "background").map(l => `layer_${l.id}`)];
  check(d.parts.length === required.length && new Set(d.parts.map(p => p.key)).size === required.length && new Set(d.parts.map(p => p.assetId)).size === required.length && d.parts.every(p => required.includes(p.key)), "已保存设计分件遗漏或重复");
  const provenance = { runId: run.id, taskId: binding.taskId, attemptId: d.attemptId, inputAssetIds: binding.sources.map(a => a.id), version: d.version };
  for (const p of d.parts) {
    guard(); const item = useAssets.getState().items.find(a => a.id === p.assetId);
    check(item && !item.deletedAt && item.kind === "image" && item.path === p.path && item.boardId === run.boardId && item.nodeId === d.anchorNodeId && item.groupId === `design_${d.id}_${p.key}` && item.groupSlot === undefined && same(item.agentRun, provenance), "已保存交付资产归属或Agent来源变化");
    const { bytes } = await fetchBytes(p.path); guard(); const size = pngSize(bytes, 1); check(await sha(bytes) === p.sha256, "交付资产字节已变化"); guard();
    const src = assetUrl(p.path);
    check(p.key === "background" ? job.sourceSrc === src && job.sourceHash === p.sha256 && job.layers.filter(l => l.role === "background").every(l => l.src === src) : p.key === "output" ? job.previewSrc === src : job.layers.some(l => `layer_${l.id}` === p.key && l.src === src), "海报草稿引用与持久分件不一致");
    if (p.key === "background" || p.key === "output") check(size.width === v.width && size.height === v.height, "保存成品或背景尺寸与合同不一致");
  }
}
// 不冒充已保存的needs_review：双重持久化故障仍先在本进程封闭current入口。
const designQuarantine = new Map<string, { reason: string; version: number }>(), verifiedDesign = new Map<string, { signature: string; at: number }>();
let designFailureVersion = 0;
const currentKey = (runId: string, deliveryId: string) => `${runId}:${deliveryId}`;
function quarantineDesign(runId: string, deliveryId: string, error: unknown) { const key = currentKey(runId, deliveryId); designQuarantine.set(key, { reason: String(error).slice(0, 500), version: ++designFailureVersion }); verifiedDesign.delete(key); }
function currentSignature(runId: string, delivery: AgentDesignDelivery) {
  const run = getAgentRun(runId), b = run.designBinding; check(b?.current[delivery.variantId] === delivery.id && delivery.status === "current", "设计current已变化");
  const own = run.tasks.find(t => t.id === b.taskId)?.attempts.find(a => a.id === delivery.attemptId), attempt = own ? { id: own.id, status: own.status, signature: own.signature, request: own.request, modelResponseText: own.modelResponseText, textOutput: own.textOutput } : undefined;
  const assets = [...b.sources.map(s => s.id), ...delivery.parts.map(p => p.assetId)].map(id => { const a = useAssets.getState().items.find(a => a.id === id); return a ? { id, path: a.path, kind: a.kind, deletedAt: a.deletedAt, boardId: a.boardId, nodeId: a.nodeId, groupId: a.groupId, groupSlot: a.groupSlot, agentRun: a.agentRun } : { id, missing: true }; });
  return agentFingerprint({ core: core(b), current: b.current[delivery.variantId], delivery, attempt, board: delivery.job ? boardFingerprint(delivery.job, delivery.anchorNodeId, delivery.outputNodeId, delivery.groupId) : undefined, assets });
}
/** 仅显示本进程核验事实。重启后默认待核对；有效性入口仍必须每次await实际文件核验。 */
export function agentDesignCurrentState(runId: string, variantId: string): { status: "missing" | "unverified" | "quarantined" | "verified"; deliveryId?: string; at?: number; reason?: string } {
  const b = getAgentRun(runId).designBinding, d = b?.deliveries.find(d => d.id === b.current[variantId]);
  if (!d) return { status: "missing" };
  const key = currentKey(runId, d.id), failure = designQuarantine.get(key); if (failure) return { status: "quarantined", deliveryId: d.id, reason: failure.reason };
  try { const v = verifiedDesign.get(key); if (v && v.signature === currentSignature(runId, d)) return { status: "verified", deliveryId: d.id, at: v.at }; }
  catch { /* 现场变化不靠旧缓存放行。 */ }
  return { status: "unverified", deliveryId: d.id };
}
/** 明确核对同一current，不渲染/收录/采用/写账本；每次真实重读source、parts、字体和画布。 */
export async function verifyAgentDesignCurrentDelivery(runId: string, variantId: string, signal: AbortSignal = new AbortController().signal): Promise<AgentDesignDelivery> {
  signal.throwIfAborted(); const run = getAgentRun(runId), b = run.designBinding; check(b?.phase === "ready", "没有冻结完成的设计合同");
  const d = b.deliveries.find(d => d.id === b.current[variantId]); check(d?.status === "current", "此尺寸没有current可核对");
  const key = currentKey(runId, d.id), initialFailure = designQuarantine.get(key), s = scope(runId, b.taskId, false, true), frozen = currentSignature(runId, d), a = s.task.attempts.find(a => a.id === d.attemptId);
  verifiedDesign.delete(key);
  const guard = () => { signal.throwIfAborted(); check(designQuarantine.get(key) === initialFailure, "核对期间出现新的发布失败，旧核对不能解除隔离"); scope(runId, b.taskId, false, true); const live = getAgentRun(runId).designBinding?.deliveries.find(x => x.id === d.id); check(live && currentSignature(runId, live) === frozen && getAgentRun(runId).revision === run.revision, "核对期间current、归属或画布已变化"); };
  try {
    guard(); assertDesignSourceSnapshot(runId, b.taskId, true);
    check(a?.status === "done" && a.request && a.modelResponseText && a.signature === d.attemptSignature && renderAgentTextCandidate(a.request, parseJsonLoose(a.modelResponseText)) === a.textOutput, "current缺少同attempt原请求/原包证明");
    check(await sha(new TextEncoder().encode(a.modelResponseText)) === d.rawSHA256, "current原回包SHA不符"); guard();
    const source = agentDesignReviewSource(run, b.taskId, a.id, a.textOutput!, { parseJsonLoose, renderCandidate: renderAgentTextCandidate }); check(source, "current缺少自己的布局原文来源");
    const spec = validateOriginalPosterSpec(source.schemaVersion === 2 ? source.modelContent : JSON.parse(source.modelContent), b.contract);
    check(same(spec, d.spec) && spec.variants.every(v => v.elements.every(e => e.type !== "text" || b.fonts.some(f => f.postScriptName === e.fontPostScriptName))), "current布局或字体与冻结合同不符");
    for (const ref of b.sources) { const { bytes } = await fetchBytes(ref.path); guard(); const size = pngSize(bytes); check(await sha(bytes) === ref.sha256 && size.width === ref.width && size.height === ref.height, "current源文件实际字节已变化"); guard(); }
    const fonts = await posterFonts(true); guard(); check(b.fonts.every(f => fonts.some(live => same(selectedFont(live), f))), "current冻结字体实际登记已变化");
    verifyBoard(d); await verifySavedDesignParts(run, b, d, guard); guard(); verifyBoard(d);
    // parts读取期间同路径源也可能变化，最终返回前再读，不把元数据当SHA。
    for (const ref of b.sources) { const { bytes } = await fetchBytes(ref.path); guard(); check(await sha(bytes) === ref.sha256, "current最终复验源字节已变化"); guard(); }
    designQuarantine.delete(key); verifiedDesign.set(key, { signature: frozen, at: Date.now() }); return structuredClone(d);
  } catch (error) { if (!signal.aborted && useBoard.getState().activeId === run.boardId) quarantineDesign(runId, d.id, error); throw error; }
}

/** 只把真实模型候选交给CPU排版；不生成或重试模型，不删除旧图层/资产。 */
export async function renderAgentDesignDeliveries(runId: string, options: { variantId?: string; newVersion?: boolean; signal?: AbortSignal; onProgress?: (message: string) => void } = {}): Promise<AgentDesignDelivery[]> {
  check(!locks.has(runId), "此任务正在保存设计交付"); locks.add(runId);
  let active: string | undefined, published: { variant: string; id: string; previous?: string; previousSpec?: OriginalPosterSpec } | undefined;
  const signal = options.signal ?? new AbortController().signal;
  try {
    const start = parseCandidate(runId), baseCore = agentDesignContractForTask(start.run, start.task), rawSHA256 = await sha(new TextEncoder().encode(start.attempt.modelResponseText!));
    const guard = () => { signal.throwIfAborted(); const now = parseCandidate(runId); check(now.run.revision === start.run.revision && now.attempt.id === start.attempt.id && now.attempt.signature === start.attempt.signature && now.attempt.modelResponseText === start.attempt.modelResponseText && same(agentDesignContractForTask(now.run, now.task), baseCore), "渲染期间任务、模型或候选已变化"); };
    guard();
    const save = async (fn: (b: AgentDesignBinding) => AgentDesignBinding) => { guard(); await changeAgentRun(runId, r => { guard(); return { ...r, designBinding: fn(r.designBinding!) }; }); guard(); };
    const verifyParts = async (d: AgentDesignDelivery) => {
      check(d.attemptId === start.attempt.id && d.attemptSignature === start.attempt.signature && d.rawSHA256 === rawSHA256 && same(d.spec, start.spec), "已保存设计版本原候选不一致");
      await verifySavedDesignParts(start.run, start.binding, d, guard);
    };
    const assets = [];
    for (const ref of start.binding.sources) { const { bytes } = await fetchBytes(ref.path); guard(); const size = pngSize(bytes), digest = await sha(bytes); guard(); check(digest === ref.sha256 && size.width === ref.width && size.height === ref.height, "源文件实际字节已变化，不能采用旧排版合同"); assets.push({ id: ref.id, bytes, sha256: digest, ...size }); }
    const fonts = await posterFonts(true); guard(); check(start.binding.fonts.every(f => fonts.some(live => same(selectedFont(live), f))), "本机冻结字体登记已变化");
    const variantId = options.variantId ?? start.binding.variantRework?.variantId;
    check(!options.variantId || !start.binding.variantRework || options.variantId === start.binding.variantRework.variantId, "显式尺寸与本轮冻结返工范围不同");
    const targets = variantId ? start.spec.variants.filter(v => v.id === variantId) : start.spec.variants; check(targets.length > 0, "未找到指定尺寸");
    if (variantId && start.binding.acceptedSpec) check(start.spec.variants.filter(v => v.id !== variantId).every(v => same(v, start.binding.acceptedSpec!.variants.find(old => old.id === v.id))), "单尺寸返工改变了其他三份排版，须先恢复未改尺寸");
    for (const variant of targets) if (start.binding.current[variant.id]) { await verifyAgentDesignCurrentDelivery(runId, variant.id, signal); guard(); }
    const out: AgentDesignDelivery[] = [];
    for (const variant of targets) {
      guard(); let b = getAgentRun(runId).designBinding!, d = !options.newVersion ? [...b.deliveries].reverse().find(x => x.variantId === variant.id && x.attemptId === start.attempt.id && x.rawSHA256 === rawSHA256 && x.status !== "historical") : undefined;
      if (d?.status === "current") { const verified = await verifyAgentDesignCurrentDelivery(runId, variant.id, signal); guard(); out.push(verified); continue; }
      if (!d) {
        check(b.deliveries.length < 64, "设计交付版本已达到本次任务上限，请保留历史并建立独立任务");
        const id = uid(), version = Math.max(0, ...b.deliveries.filter(x => x.variantId === variant.id).map(x => x.version)) + 1, jobId = `design_${id}`;
        d = { id, variantId: variant.id, version, createdAt: Date.now(), attemptId: start.attempt.id, attemptSignature: start.attempt.signature, rawSHA256, spec: structuredClone(start.spec), status: "pending", anchorNodeId: `${jobId}_source`, outputNodeId: `${jobId}_output`, jobId, groupId: `${jobId}_${variant.id}_group`, parts: [], parentDeliveryId: b.current[variant.id] };
        await save(old => ({ ...old, deliveries: [...old.deliveries, d!] }));
      }
      active = d.id;
      const update = async (patch: Partial<AgentDesignDelivery>) => { await save(old => ({ ...old, deliveries: old.deliveries.map(x => x.id === d!.id ? { ...x, ...patch } : x) })); d = getAgentRun(runId).designBinding!.deliveries.find(x => x.id === d!.id)!; };
      options.onProgress?.(`本地排版 ${variant.id} · 保存第${d.version}版`);
      if (!d.job) {
        const result = await renderOriginalPosterVariant({ spec: start.spec, contract: start.binding.contract, variantId: variant.id, identity: { boardId: start.run.boardId, nodeId: d.anchorNodeId, jobId: d.jobId }, assets, fonts: start.binding.fonts, signal, assertCurrent: guard, loadFont: async (font, text) => { guard(); check(typeof document !== "undefined" && document.fonts, "此环境无法加载已安装字体"); await document.fonts.load(`${font.style ?? "normal"} ${font.weight ?? 400} 16px "${font.family}"`, text); guard(); } }); guard();
        check(result.checks.length > 0 && result.checks.every(c => c.passed) && result.job.sourceNodeId === d.anchorNodeId && result.job.id + "_group" === d.groupId && result.job.sourceHash === result.source.sha256 && result.sha256 === await sha(result.bytes), "CPU候选检查或身份不一致"); guard();
        const provenance: NonNullable<AssetItem["agentRun"]> = { runId, taskId: start.task.id, attemptId: start.attempt.id, inputAssetIds: start.binding.sources.map(a => a.id), version: d.version };
        const storePart = async (key: string, value: string, expected?: string) => {
          guard(); const bytes = (await fetchBytes(value)).bytes; guard(); pngSize(bytes, 1); const hash = await sha(bytes); guard(); check(!expected || expected === hash, "CPU返回PNG字节与声明不符");
          const groupId = `design_${d!.id}_${key}`, matches = useAssets.getState().items.filter(a => a.groupId === groupId && !a.deletedAt); check(matches.length <= 1, "交付分件归属冲突");
          let item = matches[0];
          if (item) check(item.boardId === start.run.boardId && item.nodeId === d!.anchorNodeId && same(item.agentRun, provenance), "不能认领不属于本次交付的旧资产");
          else { const input: CollectInput & { agentRun: AssetItem["agentRun"] } = { src: value, kind: "image", name: `设计_${variant.id}_v${d!.version}_${key}`, boardId: start.run.boardId, nodeId: d!.anchorNodeId, model: start.binding.modelId, agentRun: provenance, group: { groupId, groupKind: "generation", groupLabel: `设计 ${variant.id} 第${d!.version}版`, groupCover: key === "output" } }; const collected = await useAssets.getState().collect(input); guard(); check(collected, "设计分件未成功收录图库"); item = collected; }
          check(same(item.agentRun, provenance) && item.boardId === start.run.boardId && item.nodeId === d!.anchorNodeId && !item.deletedAt && /^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(item.path), "图库未保存初始真实Agent归属或持久文件路径，禁止发布");
          await flushAssets(); guard(); const actual = (await fetchBytes(item.path)).bytes; guard(); check(await sha(actual) === hash, "落库PNG与渲染字节不一致"); guard();
          const part: AgentDesignPart = { key, assetId: item.id, path: item.path, sha256: hash }; await update({ parts: [...d!.parts.filter(p => p.key !== key), part] }); return assetUrl(item.path);
        };
        const job = structuredClone(result.job); job.sourceSrc = await storePart("background", result.source.src, result.source.sha256);
        for (const layer of job.layers) layer.src = layer.role === "background" ? job.sourceSrc : await storePart(`layer_${layer.id}`, layer.src);
        job.previewSrc = await storePart("output", result.png, result.sha256);
        await update({ job, renderSignature: result.signature, checks: result.checks });
      }
      guard(); check(d.job, "设计草稿尚未保存完成");
      await verifyParts(d); guard();
      const board = useBoard.getState(), job = d.job, existingGroup = board.nodes.find(n => n.id === d!.groupId);
      if (!existingGroup) {
        const origin = { runId, taskId: start.task.id, attemptId: start.attempt.id, deliveryId: d.id };
        const nodes: AppNode[] = [{ id: d.anchorNodeId, type: "image", position: { x: start.node.position.x + 460 + 420 * d.version, y: start.node.position.y + 400 * start.spec.variants.indexOf(variant) }, data: { status: "done", name: `设计背景 ${variant.id} v${d.version}`, src: job.sourceSrc, posterDraft: job, designDelivery: origin } }, { id: d.outputNodeId, type: "image", position: { x: start.node.position.x + 880 + 420 * d.version, y: start.node.position.y + 400 * start.spec.variants.indexOf(variant) }, data: { status: "done", name: `设计成品 ${variant.id} v${d.version}`, src: job.previewSrc, designDelivery: origin } }];
        const missing = nodes.filter(n => !board.nodes.some(x => x.id === n.id));
        for (const n of nodes.filter(n => !missing.includes(n))) check(same(board.nodes.find(x => x.id === n.id)?.data, n.data), "独立交付节点已被手动修改，不能覆盖");
        if (missing.length) board.insertFragment(missing, []);
        guard(); assertPosterExportReady(job); check(adoptPoster(job) === d.groupId, "原海报采用返回了错误组身份");
      }
      verifyBoard(d); await flushAssets(); guard(); await flushBoards(); guard(); verifyBoard(d); await verifyParts(d); guard();
      // 文件可在保持同一路径时被外部覆盖；最终发布前再验实际字节，不仅比较图库地址。
      for (const ref of start.binding.sources) { const { bytes } = await fetchBytes(ref.path); guard(); check(await sha(bytes) === ref.sha256, "发布前源文件字节已变化"); guard(); }
      await update({ boardFingerprint: boardFingerprint(job, d.anchorNodeId, d.outputNodeId, d.groupId) });
      b = getAgentRun(runId).designBinding!; published = { variant: variant.id, id: d.id, previous: b.current[variant.id], previousSpec: b.acceptedSpec ? structuredClone(b.acceptedSpec) : undefined };
      await save(old => ({ ...old, acceptedSpec: structuredClone(start.spec), current: { ...old.current, [variant.id]: d!.id }, deliveries: old.deliveries.map(x => x.id === d!.id ? { ...x, status: "current" } : x.id === published!.previous ? { ...x, status: "historical" } : x) }));
      guard(); verifyBoard(getAgentRun(runId).designBinding!.deliveries.find(x => x.id === d!.id)!);
      const finalFonts = await posterFonts(true); guard(); check(start.binding.fonts.every(f => finalFonts.some(live => same(selectedFont(live), f))), "最终保存期间本机冻结字体登记已变化");
      await verifyParts(getAgentRun(runId).designBinding!.deliveries.find(x => x.id === d!.id)!); guard();
      for (const ref of start.binding.sources) { const { bytes } = await fetchBytes(ref.path); guard(); check(await sha(bytes) === ref.sha256, "最终保存期间源文件字节已变化"); guard(); }
      await verifyAgentDesignCurrentDelivery(runId, variant.id, signal); guard();
      out.push(structuredClone(getAgentRun(runId).designBinding!.deliveries.find(x => x.id === d!.id)!)); active = undefined; published = undefined;
    }
    return out;
  } catch (error) {
    // 保存失败/晚到只保留候选；不能删除已保存资产，也不能撤销别人刚发布的新版本。
    if (active) {
      quarantineDesign(runId, active, error);
      try { await changeAgentRun(runId, r => { const b = r.designBinding; if (!b) return r; const current = { ...b.current }, owns = published && current[published.variant] === published.id; if (owns && published) { if (published.previous) current[published.variant] = published.previous; else delete current[published.variant]; } return { ...r, designBinding: { ...b, current, ...(owns ? { acceptedSpec: acceptedFromCurrent(b, current, published?.previousSpec) } : {}), deliveries: b.deliveries.map(d => d.id === active ? { ...d, status: "needs_review", error: String(error).slice(0, 500) } : published?.previous === d.id && current[published.variant] === d.id ? { ...d, status: "current" } : d) } }; }); }
      catch (saveError) { throw Error(`${published ? "设计交付发布状态未能撤回，待核对" : "设计交付状态无法确认，待核对"}；状态保存也失败：${String(saveError).slice(0, 200)}；原错误：${String(error).slice(0, 200)}`); }
    }
    throw error;
  } finally { locks.delete(runId); }
}

/** PSD 后置步骤可在原运行所有权内交付设计；已有本次成品只复核，不重复渲染。 */
export async function ensureAgentPsdDesignDeliveries(runId: string, signal: AbortSignal = new AbortController().signal): Promise<AgentDesignDelivery[]> {
  signal.throwIfAborted();
  const run = getAgentRun(runId), binding = run.designBinding;
  if (!binding) return [];
  const layout = run.tasks.find(task => task.id === binding.taskId), latest = layout?.attempts[layout.attempts.length - 1];
  check(layout?.status === "succeeded" && !layout.contentReviewPending && latest?.status === "done", "设计布局尚未通过原校验，不能导出 PSD");
  let owner: { taskId: string; layoutTaskId: string; revision: number } | undefined;
  if (run.status === "running") {
    const tasks = run.tasks.filter(task => task.kind === "psdExport" && task.status === "running" && task.dependsOn.includes(binding.taskId));
    check(tasks.length === 1 && run.authorization?.revision === run.revision && !psdDesignOwners.has(runId), "只有本轮正在执行的唯一 PSD 后置步骤可以保存设计交付");
    owner = { taskId: tasks[0].id, layoutTaskId: binding.taskId, revision: run.revision };
    psdDesignOwners.set(runId, owner);
  }
  try {
    const targets = binding.variantRework ? binding.contract.variants.filter(variant => variant.id === binding.variantRework!.variantId) : binding.contract.variants;
    const current = targets.map(variant => binding.deliveries.find(delivery => delivery.id === binding.current[variant.id] && delivery.status === "current" && delivery.attemptId === latest.id));
    if (current.every(Boolean)) {
      const verified: AgentDesignDelivery[] = [];
      for (const variant of targets) { signal.throwIfAborted(); verified.push(await verifyAgentDesignCurrentDelivery(runId, variant.id, signal)); }
      return verified;
    }
    return await renderAgentDesignDeliveries(runId, { signal });
  } finally { if (owner && psdDesignOwners.get(runId) === owner) psdDesignOwners.delete(runId); }
}
