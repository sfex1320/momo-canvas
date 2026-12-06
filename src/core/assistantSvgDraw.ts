import type { CapabilityDef, CallerCtx } from './capability/types';
import { CapabilityPreconditionError } from './capability/precondition';
import { useBoard } from './stores/boardStore';
import { useAgent } from './stores/agentStore';
import { resolveModelCard } from './stores/settingsStore';
import { estimateCost } from './pricing';
import { isMockCard } from './mockProviderPolicy';
import { nodeMainImage } from './nodeImages';
import { findNodePlacement, visibleCanvasCenter } from './nodePlacement';
import { absoluteNodePosition } from './groupLayout';
import type { ModelCard } from './types';
import { normalizeSvgDrawBrief, SVG_DRAW_BRIEF_LIMIT } from './svgDrawInput';

export type AssistantSvgDrawArgs = { brief: string; size?: string; aspect?: string; style?: string; palette?: string; baseNodeId?: string };
export const assistantSvgDrawSchema = { type: 'object' as const, properties: {
  brief: { type: 'string', minLength: 1, maxLength: SVG_DRAW_BRIEF_LIMIT }, size: { type: 'string', maxLength: 20, description: '像素宽高，如512x512；每边1到8192' },
  aspect: { type: 'string', maxLength: 16, description: '宽高比例，如1:1或16:9' }, style: { type: 'string', maxLength: 80 }, palette: { type: 'string', maxLength: 160 },
  baseNodeId: { type: 'string', minLength: 1, maxLength: 128, description: '修改已有SVG时填真实图片节点ID；新图省略' },
}, required: ['brief'] };
export function validateAssistantSvgDraw(raw: unknown): AssistantSvgDrawArgs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('请简短描述要绘制的矢量图');
  const data = raw as Record<string, unknown>;
  if (Object.keys(data).some(key => !Object.prototype.hasOwnProperty.call(assistantSvgDrawSchema.properties, key))) throw Error('矢量绘制包含不支持的参数');
  const brief = normalizeSvgDrawBrief(data.brief);
  for (const [key, schema] of Object.entries(assistantSvgDrawSchema.properties)) {
    if (key === 'brief') continue;
    const value = data[key];
    if (value !== undefined && (typeof value !== 'string' || value.length > schema.maxLength || /[\u0000-\u001f]|data:|<svg\b/i.test(value))) throw Error('请用简短文字填写矢量要求、尺寸、风格和配色');
  }
  if (data.baseNodeId !== undefined && !String(data.baseNodeId).trim()) throw Error('请指定要修改的矢量图片');
  if (data.size !== undefined && (!/^\d{1,4}[x×]\d{1,4}$/i.test(String(data.size)) || String(data.size).split(/[x×]/i).some(value => +value < 1 || +value > 8192))) throw Error('尺寸请写成512x512，每边1到8192像素');
  if (data.aspect !== undefined && (!/^\d{1,5}:\d{1,5}$/.test(String(data.aspect)) || String(data.aspect).split(':').some(value => +value < 1))) throw Error('比例请写成1:1或16:9');
  return { ...data, brief } as AssistantSvgDrawArgs;
}
function current(ctx: CallerCtx, args: AssistantSvgDrawArgs) {
  ctx.signal?.throwIfAborted();
  const board = useBoard.getState(), agent = useAgent.getState(), turn = ctx.assistantTurn;
  const user = [...agent.messages].reverse().find(message => message.role === 'user');
  if (ctx.channel !== 'assistant' || !turn || !ctx.boardId || !board.loaded || board.activeId !== ctx.boardId || !board.boards[ctx.boardId] || board.archived[ctx.boardId]
    || agent.conversationId !== turn.conversationId || user?.id !== turn.userMessageId || !agent.messages.some(message => message.id === turn.messageId && message.role === 'assistant')
    || JSON.stringify(user.images ?? []) !== JSON.stringify(turn.images)) throw new CapabilityPreconditionError('画布或本轮对话已变化，请在当前画布重新发送绘制要求');
  const base = args.baseNodeId ? board.nodes.find(node => node.id === args.baseNodeId) : undefined;
  if (args.baseNodeId && (!base || !nodeMainImage(base))) throw new CapabilityPreconditionError('要修改的矢量图片已不存在，请重新选择');
  return { board, base, source: base ? nodeMainImage(base) : undefined };
}
type Prepared = { signature: string; card: ModelCard; modelKey: string; source?: string; cost: number };
const preparations = new WeakMap<CallerCtx, Prepared>();
function prepare(args: AssistantSvgDrawArgs, ctx: CallerCtx): Prepared {
  const { source } = current(ctx, args), key = useAgent.getState().modelId, card = resolveModelCard('chat', key);
  if (key && key !== card.id && key !== `${card.id}::${card.model}`) throw new CapabilityPreconditionError('所选对话模型已不可用，请重新选择');
  const userText = [...useAgent.getState().messages].reverse().find(message => message.role === 'user')?.text ?? '';
  const signature = JSON.stringify([args, ctx.boardId, ctx.assistantTurn, source, card, userText]);
  const previous = preparations.get(ctx);
  if (previous && previous.signature !== signature) throw new CapabilityPreconditionError('确认期间矢量要求、原图或对话模型已变化，请重新发送要求');
  const prepared = previous ?? { signature, card, modelKey: `${card.id}::${card.model}`, source, cost: card.protocol === 'codex' ? 0 : estimateCost(card.model, { inTok: 14000 + (source ? Math.ceil(512 * 1024 / 3) : 0), outTok: 16384 }, card) * 2 };
  preparations.set(ctx, prepared); return prepared;
}

export const assistantSvgDrawCapability: CapabilityDef<AssistantSvgDrawArgs> = {
  id: 'canvas.draw_svg', title: '直接绘制矢量', brief: '用对话模型绘制矢量图',
  description: '当前对话模型绘制可编辑SVG：图标、Logo、扁平插画、信息图、简单图表；照片/复杂光影用生图。brief建议400字内，超长自动整理；size/aspect、style、palette可选，baseNodeId改真实SVG并保留原版；不传代码或型号。',
  risk: 'spend', agentSpendAllowed: true, meta: { category: 'generate', costClass: 'api', output: 'canvas', landsOnCanvas: true },
  inputSchema: assistantSvgDrawSchema, validate: validateAssistantSvgDraw, validationIsPure: true,
  estimate(args, ctx) { const p = prepare(args, ctx!); return { cost: p.cost, label: '绘制1张矢量图（含最多一次输出修正）', ...(isMockCard(p.card) ? { billing: 'test' as const } : p.card.protocol === 'codex' ? { billing: 'subscription' as const } : {}) }; },
  confirm(_channel, args, ctx) {
    const p = prepare(args, ctx!);
    return isMockCard(p.card) || p.card.protocol === 'codex' ? { type: 'immediate' } : { type: 'inline', prompt: `将用「${p.card.name} · ${p.card.model}」直接绘制1张矢量图，无效输出最多修正一次。按对话Token计费，${p.cost ? `预估约 ¥${p.cost.toFixed(2)}` : '费用以服务商账单为准'}。` };
  },
  async run(args, ctx) {
    const p = prepare(args, ctx), start = current(ctx, args), controller = new AbortController();
    const signal = ctx.signal ? AbortSignal.any([ctx.signal, controller.signal]) : controller.signal;
    const check = () => { signal.throwIfAborted(); const now = current(ctx, args); if (now.source !== p.source || prepare(args, ctx).signature !== p.signature) throw Error('原图或对话模型已变化，已停止旧矢量绘制'); };
    const watch = () => { try { check(); } catch (error) { controller.abort(error); } };
    const subscriptions = [useBoard.subscribe(watch), useAgent.subscribe(watch)];
    try {
      check();
      const { agentUserCallLimits } = await import('./agentRuntime/userCallLimits'); check();
      const userText = [...useAgent.getState().messages].reverse().find(message => message.role === 'user')?.text ?? '';
      const limits = agentUserCallLimits(userText);
      if (limits.maxCalls === 0) throw Error('本轮要求零模型请求，未提交矢量绘制');
      const allowRepair = limits.maxRetries !== 0 && limits.maxCalls !== 1;
      const vp = start.board.boards[start.board.activeId]?.meta.viewport ?? { x: 0, y: 0, zoom: 1 };
      const bounds = document.querySelector('.react-flow')?.getBoundingClientRect() ?? document.querySelector('.canvas-wrap')?.getBoundingClientRect();
      const center = visibleCanvasCenter({ width: window.innerWidth, height: window.innerHeight, bounds });
      const anchor = start.base ? absoluteNodePosition(start.board.nodes, start.base) : { x: (center.x - (bounds?.left ?? 0) - vp.x) / vp.zoom - 160, y: (center.y - (bounds?.top ?? 0) - vp.y) / vp.zoom - 160 };
      const position = findNodePlacement({ nodes: start.board.nodes, anchor: start.base ? { x: anchor.x + 400, y: anchor.y } : anchor, size: { width: 320, height: 380 }, direction: 'down' });
      const id = start.board.addNode('image', position, { ...args, name: args.brief, modelId: p.modelKey, svgDraw: true, status: 'idle' }, ctx.boardId);
      const { runSvgDrawNode } = await import('./svgDrawExecution'); check();
      await runSvgDrawNode(id, { signal, assertCurrent: check, modelId: p.modelKey, sources: p.source ? [p.source] : [], allowRepair }); check();
      const node = useBoard.getState().nodes.find(row => row.id === id);
      if (node?.data.status !== 'done' || !node.data.svg || !node.data.src) throw Error('矢量结果尚未通过检查，请查看画布');
      return { text: String(node.data.report), data: { kind: 'svg-draw-result', boardId: ctx.boardId, nodeId: id, results: [{ kind: 'image', src: String(node.data.src), prompt: args.brief }], checks: { passed: true } } };
    } finally { subscriptions.forEach(unsubscribe => unsubscribe()); preparations.delete(ctx); }
  },
  verify: result => (result.data as { checks?: { passed?: boolean } } | undefined)?.checks?.passed === true ? [] : ['矢量文件检查尚未通过'],
};
