/**
 * 创作助手版式与海报直达能力：
 * 1. `canvas.replica_layout`：参考图 1:1 逆向解构与出血安全排版（交付 PS / CDR / AI 或离线增强智能对象 PSD）；
 * 2. `canvas.create_poster`：一句话创意生成含 3mm 出血与 5mm 安全线的可编辑分层海报组。
 *
 * 严格保持顶层静态依赖轻量纯净，重型编排与 PSD 编码全部在 `run()` 内按需动态 `import(...)` 加载。
 */
import type { CapabilityDef, CallerCtx } from './capability/types';
import { CapabilityPreconditionError } from './capability/precondition';
import { defaultData, useBoard } from './stores/boardStore';
import { useAgent } from './stores/agentStore';
import { resolveModelCard } from './stores/settingsStore';
import { estimateCost } from './pricing';
import { isMockCard } from './mockProviderPolicy';
import { nodeMainImage } from './nodeImages';
import { chatCaps } from './modelMeta';
import { sanitizeSvg } from './sanitizeSvg';
import { validateMediaPrompt } from './mediaPromptRules';
import { nanoid } from 'nanoid';
import type { AppNode, ModelCard } from './types';
import {
  createFreePosterFromBrief,
  validateFreePosterSpec,
  type FreePosterLayerSpec,
  type FreePosterSpec,
  type PosterAspectId,
} from './poster/freePosterSpec';

const REPLICA_TARGETS = ['photoshop', 'coreldraw', 'illustrator', 'offline-psd'] as const;
const REPLICA_PRESETS = [
  'a4-portrait',
  'a4-landscape',
  'poster-60x90cm',
  'rollup-80x180cm',
  'social-1080x1440',
  'custom',
] as const;
const BLEED_CHOICES = [0, 2, 3, 5] as const;
const POSTER_ASPECTS = ['3:4', '9:16', '1:1', '16:9', '4:5'] as const;
const FORBIDDEN_TEXT_RE = /[\u0000-\u001f\u007f]|data:|<svg\b/iu;

export type AssistantReplicaLayoutArgs = {
  target?: (typeof REPLICA_TARGETS)[number];
  presetId?: (typeof REPLICA_PRESETS)[number];
  bleedMm?: (typeof BLEED_CHOICES)[number];
  safeMm?: number;
  nodeId?: string;
  title?: string;
};

export const assistantReplicaLayoutSchema = {
  type: 'object' as const,
  properties: {
    target: { type: 'string', enum: [...REPLICA_TARGETS] },
    presetId: { type: 'string', enum: [...REPLICA_PRESETS] },
    bleedMm: { type: 'number', enum: [...BLEED_CHOICES] },
    safeMm: { type: 'number', minimum: 0, maximum: 20 },
    nodeId: { type: 'string', minLength: 1, maxLength: 128 },
    title: { type: 'string', minLength: 1, maxLength: 120 },
  },
};

export function validateAssistantReplicaLayout(raw: unknown): AssistantReplicaLayoutArgs {
  if (raw === undefined || raw === null) {
    return {};
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('1:1还原排版参数须为对象');
  }
  const data = raw as Record<string, unknown>;
  const unknown = Object.keys(data).filter(
    (k) => !Object.prototype.hasOwnProperty.call(assistantReplicaLayoutSchema.properties, k),
  );
  if (unknown.length > 0) {
    throw new Error(`1:1还原排版包含不支持的参数：${unknown.join('、')}`);
  }

  const out: AssistantReplicaLayoutArgs = {};

  if (data.target !== undefined) {
    if (
      typeof data.target !== 'string' ||
      !(REPLICA_TARGETS as readonly string[]).includes(data.target)
    ) {
      throw new Error('交付目标请选择 photoshop、coreldraw、illustrator 或 offline-psd');
    }
    out.target = data.target as AssistantReplicaLayoutArgs['target'];
  }

  if (data.presetId !== undefined) {
    if (
      typeof data.presetId !== 'string' ||
      !(REPLICA_PRESETS as readonly string[]).includes(data.presetId)
    ) {
      throw new Error('画幅预设不受支持');
    }
    out.presetId = data.presetId as AssistantReplicaLayoutArgs['presetId'];
  }

  if (data.bleedMm !== undefined) {
    if (
      typeof data.bleedMm !== 'number' ||
      !(BLEED_CHOICES as readonly number[]).includes(data.bleedMm)
    ) {
      throw new Error('出血边距 bleedMm 仅支持 0、2、3 或 5 毫米');
    }
    out.bleedMm = data.bleedMm as AssistantReplicaLayoutArgs['bleedMm'];
  }

  if (data.safeMm !== undefined) {
    if (
      typeof data.safeMm !== 'number' ||
      !Number.isFinite(data.safeMm) ||
      data.safeMm < 0 ||
      data.safeMm > 20
    ) {
      throw new Error('安全边距 safeMm 须在 0 至 20 毫米之间');
    }
    out.safeMm = Math.round(data.safeMm * 100) / 100;
  }

  if (data.nodeId !== undefined) {
    if (
      typeof data.nodeId !== 'string' ||
      !data.nodeId.trim() ||
      data.nodeId.length > 128 ||
      FORBIDDEN_TEXT_RE.test(data.nodeId)
    ) {
      throw new Error('参考图节点 ID 须为 1 至 128 位有效字符');
    }
    out.nodeId = data.nodeId.trim();
  }

  if (data.title !== undefined) {
    if (
      typeof data.title !== 'string' ||
      !data.title.trim() ||
      data.title.trim().length > 120 ||
      FORBIDDEN_TEXT_RE.test(data.title)
    ) {
      throw new Error('排版标题须为 1 至 120 字的有效文字');
    }
    out.title = data.title.trim();
  }

  return out;
}

export type AssistantFreePosterArgs = {
  brief: string;
  aspect?: PosterAspectId;
  style?: string;
  headline?: string;
  subheadline?: string;
  cta?: string;
  bleedMm?: (typeof BLEED_CHOICES)[number];
};

export const assistantFreePosterSchema = {
  type: 'object' as const,
  properties: {
    brief: { type: 'string', minLength: 1, maxLength: 300 },
    aspect: { type: 'string', enum: [...POSTER_ASPECTS] },
    style: { type: 'string', maxLength: 80 },
    headline: { type: 'string', maxLength: 40 },
    subheadline: { type: 'string', maxLength: 60 },
    cta: { type: 'string', maxLength: 24 },
    bleedMm: { type: 'number', enum: [...BLEED_CHOICES] },
  },
  required: ['brief'],
};

export function validateAssistantFreePoster(raw: unknown): AssistantFreePosterArgs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('请提供海报创意描述');
  }
  const data = raw as Record<string, unknown>;
  const unknown = Object.keys(data).filter(
    (k) => !Object.prototype.hasOwnProperty.call(assistantFreePosterSchema.properties, k),
  );
  if (unknown.length > 0) {
    throw new Error(`一键做海报包含不支持的参数：${unknown.join('、')}`);
  }

  if (typeof data.brief !== 'string' || FORBIDDEN_TEXT_RE.test(data.brief)) {
    throw new Error('请用简短纯文字描述海报主题与视觉创意');
  }
  const brief = data.brief.trim();
  if (!brief || brief.length > 300 || Array.from(brief).length > 300) {
    throw new Error('海报创意描述须为 1 至 300 字');
  }

  const out: AssistantFreePosterArgs = { brief };

  if (data.aspect !== undefined) {
    if (
      typeof data.aspect !== 'string' ||
      !(POSTER_ASPECTS as readonly string[]).includes(data.aspect)
    ) {
      throw new Error('海报画幅比例仅支持 3:4、9:16、1:1、16:9 或 4:5');
    }
    out.aspect = data.aspect as PosterAspectId;
  }

  const optionalStrings: Array<['style' | 'headline' | 'subheadline' | 'cta', number, string]> = [
    ['style', 80, '风格描述'],
    ['headline', 40, '主标题'],
    ['subheadline', 60, '副标题'],
    ['cta', 24, '行动号召语'],
  ];
  for (const [field, maxLen, label] of optionalStrings) {
    const val = data[field];
    if (val !== undefined) {
      if (typeof val !== 'string' || val.length > maxLen || FORBIDDEN_TEXT_RE.test(val)) {
        throw new Error(`${label}须为不超过 ${maxLen} 字的简短文字`);
      }
      const trimmed = val.trim();
      if (trimmed) {
        out[field] = trimmed;
      }
    }
  }

  if (data.bleedMm !== undefined) {
    if (
      typeof data.bleedMm !== 'number' ||
      !(BLEED_CHOICES as readonly number[]).includes(data.bleedMm)
    ) {
      throw new Error('海报出血边距 bleedMm 仅支持 0、2、3 或 5 毫米');
    }
    out.bleedMm = data.bleedMm as AssistantFreePosterArgs['bleedMm'];
  }

  // 复用 freePosterSpec 纯规则做端到端结构与提示词合规预核验
  createFreePosterFromBrief({
    brief: out.brief,
    aspect: out.aspect,
    style: out.style,
    headline: out.headline,
    subheadline: out.subheadline,
    cta: out.cta,
    bleedMm: out.bleedMm,
  });

  return out;
}

type PreparedContext = {
  signature: string;
  card: ModelCard;
  modelKey: string;
  cost: number;
};

const replicaPreparations = new WeakMap<CallerCtx, PreparedContext>();

function verifyAssistantTurn(ctx: CallerCtx) {
  ctx.signal?.throwIfAborted();
  const board = useBoard.getState();
  const agent = useAgent.getState();
  const turn = ctx.assistantTurn;
  const user = [...agent.messages].reverse().find((m) => m.role === 'user');
  if (
    ctx.channel !== 'assistant' ||
    !turn ||
    !ctx.boardId ||
    !board.loaded ||
    board.activeId !== ctx.boardId ||
    !board.boards[ctx.boardId] ||
    board.archived[ctx.boardId] ||
    agent.conversationId !== turn.conversationId ||
    user?.id !== turn.userMessageId ||
    !agent.messages.some((m) => m.id === turn.messageId && m.role === 'assistant') ||
    JSON.stringify(user.images ?? []) !== JSON.stringify(turn.images)
  ) {
    throw new CapabilityPreconditionError('画布或本轮对话已变化，请在当前画布重新发送要求');
  }
  return { board, agent, turn };
}

function resolveChatCardChecked(): { card: ModelCard; modelKey: string } {
  const key = useAgent.getState().modelId;
  const card = resolveModelCard('chat', key);
  if (key && key !== card.id && key !== `${card.id}::${card.model}`) {
    throw new CapabilityPreconditionError('所选对话模型已不可用，请重新选择');
  }
  return { card, modelKey: `${card.id}::${card.model}` };
}

function prepareReplica(args: AssistantReplicaLayoutArgs, ctx: CallerCtx): PreparedContext {
  const { board } = verifyAssistantTurn(ctx);
  if (args.nodeId) {
    const targetNode = board.nodes.find((n) => n.id === args.nodeId);
    if (!targetNode || !nodeMainImage(targetNode)) {
      throw new CapabilityPreconditionError('指定的参考图节点已不存在或不含有效图片');
    }
  }
  const { card, modelKey } = resolveChatCardChecked();
  const signature = JSON.stringify([args, ctx.boardId, ctx.assistantTurn, card]);
  const prev = replicaPreparations.get(ctx);
  if (prev && prev.signature !== signature) {
    throw new CapabilityPreconditionError('确认期间排版参数或模型已变化，请重新发送要求');
  }
  const cost =
    card.protocol === 'codex' || isMockCard(card) || !chatCaps(card).vision
      ? 0
      : estimateCost(card.model, { inTok: 12000, outTok: 6000, images: 1 }, card);
  const prepared: PreparedContext = prev ?? { signature, card, modelKey, cost };
  replicaPreparations.set(ctx, prepared);
  return prepared;
}

function resolveReplicaSourceImage(args: AssistantReplicaLayoutArgs, ctx: CallerCtx): string {
  const board = useBoard.getState();
  if (args.nodeId) {
    const node = board.nodes.find((n) => n.id === args.nodeId);
    const img = node ? nodeMainImage(node) : undefined;
    if (!img) {
      throw new CapabilityPreconditionError('指定的参考图节点已不存在或不含有效图片');
    }
    return img;
  }
  const selectedIds = ctx.selectedNodeIds ?? board.nodes.filter((n) => n.selected).map((n) => n.id);
  for (const id of selectedIds) {
    const node = board.nodes.find((n) => n.id === id);
    const img = node ? nodeMainImage(node) : undefined;
    if (img) {
      return img;
    }
  }
  const turnImages = ctx.assistantTurn?.images ?? [];
  if (turnImages.length === 1) {
    return turnImages[0];
  }
  if (turnImages.length > 1) {
    throw new CapabilityPreconditionError('1:1 还原排版每次处理一张参考图，请仅附上一张参考图或指定目标图片节点');
  }
  throw new CapabilityPreconditionError('请先在画布选中一张参考图片，或在本轮消息中附上要 1:1 还原的参考图');
}

export const assistantReplicaLayoutCapability: CapabilityDef<AssistantReplicaLayoutArgs> = {
  id: 'canvas.replica_layout',
  title: '1:1还原排版',
  brief: '1:1排版',
  description: '按参考图重建出血版式并导出可编辑工程。',
  risk: 'spend',
  agentSpendAllowed: true,
  validationIsPure: true,
  meta: { category: 'layout', costClass: 'api', output: 'asset', landsOnCanvas: true },
  inputSchema: assistantReplicaLayoutSchema,
  validate: validateAssistantReplicaLayout,
  estimate(args, ctx) {
    const p = prepareReplica(args, ctx!);
    return {
      cost: p.cost,
      label: '1:1 版式解构与超分矢量排版',
      ...(isMockCard(p.card)
        ? { billing: 'test' as const }
        : p.card.protocol === 'codex'
          ? { billing: 'subscription' as const }
          : {}),
    };
  },
  confirm(channel, args, ctx) {
    if (channel !== 'assistant') {
      return { type: 'immediate' };
    }
    const p = prepareReplica(args, ctx!);
    if (isMockCard(p.card) || !chatCaps(p.card).vision || p.card.protocol === 'codex') {
      return { type: 'immediate' };
    }
    return {
      type: 'inline',
      prompt: `将使用「${p.card.name} · ${p.card.model}」对参考图执行 1:1 分层解构、300DPI 超分与出血排版，${p.cost ? `预计约 ¥${p.cost.toFixed(2)}` : '费用以服务商账单为准'}。`,
    };
  },
  async run(args, ctx) {
    try {
      const prepared = prepareReplica(args, ctx);
      const sourceImage = resolveReplicaSourceImage(args, ctx);
      const { runOneToOneLayoutReplica } = await import('./hostLayout/orchestrator');
      const { findNodePlacement, visibleCanvasCenter } = await import('./nodePlacement');
      ctx.signal?.throwIfAborted();

      const outcome = await runOneToOneLayoutReplica({
        sourceImage,
        visionModelKey: prepared.modelKey,
        title: args.title,
        target: args.target ?? 'photoshop',
        presetId: args.presetId ?? 'a4-portrait',
        page: {
          ...(args.bleedMm !== undefined ? { bleedMm: args.bleedMm } : {}),
          ...(args.safeMm !== undefined ? { safeMm: args.safeMm } : {}),
        },
        signal: ctx.signal,
      });

      const { board } = verifyAssistantTurn(ctx);
      const vp = board.boards[board.activeId]?.meta.viewport ?? { x: 0, y: 0, zoom: 1 };
      const center =
        typeof window !== 'undefined'
          ? visibleCanvasCenter({ width: window.innerWidth, height: window.innerHeight })
          : { x: 480, y: 360 };
      const anchor = { x: (center.x - vp.x) / vp.zoom - 160, y: (center.y - vp.y) / vp.zoom - 160 };
      const position = findNodePlacement({
        nodes: board.nodes,
        anchor,
        size: { width: 340, height: 420 },
        direction: 'down',
      });
      const recordNodeId = 'n_' + nanoid(8);
      const { page } = outcome.blueprint;
      const scale = 420 / (page.trimHeightMm + 2 * page.bleedMm);
      const name = outcome.blueprint.title || '1:1 还原排版';
      board.insertFragment([{
        id: recordNodeId, type: 'group', position, selected: true,
        style: { width: (page.trimWidthMm + 2 * page.bleedMm) * scale, height: 420 },
        data: {
          name, title: name, groupRole: 'artboard', replicaBlueprint: outcome.blueprint,
          artboard: { widthMm: page.trimWidthMm, heightMm: page.trimHeightMm, dpi: page.dpi,
            bleedMm: page.bleedMm, safeMm: page.safeMm, scale, background: '#FFFFFF' },
          bleedMm: page.bleedMm, safeMm: page.safeMm, status: 'done', agentSummary: outcome.summaryText,
        },
      }], [], { expectedBoardId: ctx.boardId!, preserveSelection: true });

      return {
        text: outcome.summaryText,
        data: {
          kind: 'replica-layout-result',
          boardId: ctx.boardId,
          nodeId: recordNodeId,
          channelUsed: outcome.channelUsed,
          target: outcome.target,
          documentPath: outcome.documentPath,
          psdVerified: outcome.psdVerified,
          psdDownloaded: outcome.psdDownloaded,
          refinementRounds: outcome.refinementRounds,
          checks: { passed: outcome.channelUsed !== 'offline-file' || (outcome.psdVerified === true && Boolean(outcome.documentPath || outcome.psdDownloaded)) },
        },
      };
    } finally {
      replicaPreparations.delete(ctx);
    }
  },
  verify: (result) =>
    (result.data as { checks?: { passed?: boolean } } | undefined)?.checks?.passed === true
      ? []
      : ['1:1 还原排版产物校验未通过'],
};


type PosterBoard = Pick<ReturnType<typeof useBoard.getState>, 'insertFragment'>;
type PosterEdge = Parameters<PosterBoard['insertFragment']>[1][number];

function posterLayerSvg(layer: FreePosterLayerSpec, spec: FreePosterSpec): string {
  if (layer.svgMarkup) {
    const clean = sanitizeSvg(layer.svgMarkup);
    if (clean) return clean;
  }
  const color = /^#[0-9a-f]{6}$/i.test(layer.fillHex ?? '') ? layer.fillHex! : spec.palette.backgroundHex;
  const next = /^#[0-9a-f]{6}$/i.test(layer.secondaryFillHex ?? '') ? layer.secondaryFillHex : undefined;
  const deg = Number.isFinite(layer.gradientAngleDeg) ? layer.gradientAngleDeg : 0;
  const definition = next
    ? '<defs><linearGradient id="fill" gradientTransform="rotate(' + deg + ' .5 .5)">'
      + '<stop offset="0%" stop-color="' + color + '"/><stop offset="100%" stop-color="' + next + '"/>'
      + '</linearGradient></defs>' : '';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none">'
    + definition + '<rect width="100" height="100" fill="' + (next ? 'url(#fill)' : color) + '"/></svg>';
}

/** Build the poster and its members as one board transaction and one undo step. */
export function instantiatePosterSpecOnBoard(
  board: PosterBoard, input: FreePosterSpec, anchorPos: { x: number; y: number }, boardId: string,
): string {
  const spec = validateFreePosterSpec(input);
  const groupId = 'n_' + nanoid(8);
  const widthMm = spec.trimWidthMm + 2 * spec.bleedMm;
  const heightMm = spec.trimHeightMm + 2 * spec.bleedMm;
  const scale = 640 / Math.max(widthMm, heightMm);
  const size = { width: widthMm * scale, height: heightMm * scale };
  const name = spec.layers.find(layer => layer.role === 'headline')?.text || spec.brief.slice(0, 20);
  const group: AppNode = {
    id: groupId, type: 'group', position: anchorPos, style: size, selected: true,
    data: {
      name, title: name, groupRole: 'posterJob', freePosterSpec: spec, aspect: spec.aspect,
      bleedMm: spec.bleedMm, safeMm: spec.safeMm, status: 'done',
      artboard: { widthMm: spec.trimWidthMm, heightMm: spec.trimHeightMm, scale, dpi: spec.dpi,
        bleedMm: spec.bleedMm, safeMm: spec.safeMm, background: spec.palette.backgroundHex },
    },
  };
  const edges: PosterEdge[] = [];
  const nodes: AppNode[] = [group];
  // An actual upstream image edge makes the reference available to the normal imageGen runner.
  const referenceId = spec.referenceImageUrl ? groupId + '_ref' : undefined;
  for (const [index, layer] of [...spec.layers].sort((a, b) => a.zIndex - b.zIndex).entries()) {
    const { xMm, yMm, widthMm, heightMm } = layer.boxMm;
    const id = groupId + '_layer_' + index;
    const type = layer.kind === 'subject' ? 'imageGen' : layer.kind === 'text' ? 'prompt' : 'image';
    const data: Record<string, unknown> = {
      ...defaultData(type), name: layer.name, title: layer.name,
      posterLayerId: layer.id, posterLayerRole: layer.role,
    };
    if (type === 'imageGen') {
      const prompt = layer.prompt ?? spec.subjectPrompt ?? '';
      data.prompt = prompt && !validateMediaPrompt(prompt, { kind: 'image', localCaption: true }).length
        ? prompt : '独立海报主体，清晰轮廓，透明背景，无文字';
      const ratio = widthMm / heightMm;
      const aspects = ['1:1', '3:4', '4:5', '9:16', '16:9', '4:3', '3:2', '2:3'];
      const distance = (aspect: string) => {
        const [w, h] = aspect.split(':').map(Number);
        return Math.abs(Math.log(ratio / (w / h)));
      };
      data.aspect = [...aspects].sort((a, b) => distance(a) - distance(b))[0];
      data.size = data.aspect;
      if (referenceId) edges.push({ id: id + '_ref', source: referenceId, target: id,
        sourceHandle: 'out', targetHandle: 'in' });
    } else if (type === 'prompt') {
      Object.assign(data, { text: layer.text ?? '', fontSizePt: layer.fontSizePt, fontWeight: layer.fontWeight,
        colorHex: layer.colorHex, align: layer.align, status: 'done' });
    } else {
      data.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(posterLayerSvg(layer, spec));
      data.status = 'done';
    }
    nodes.push({
      id, type, data, parentId: groupId, extent: 'parent', zIndex: index + 1,
      position: { x: (xMm + spec.bleedMm) * scale, y: (yMm + spec.bleedMm) * scale },
      style: { width: widthMm * scale, height: heightMm * scale },
    });
  }
  if (referenceId && edges.length) nodes.push({
    id: referenceId, type: 'image', parentId: groupId, extent: 'parent', hidden: true,
    position: { x: 0, y: 0 }, data: { src: spec.referenceImageUrl, status: 'done', name: '主体参考图' },
  });
  board.insertFragment(nodes, edges, { expectedBoardId: boardId, preserveSelection: true });
  return groupId;
}

export const assistantFreePosterCapability: CapabilityDef<AssistantFreePosterArgs> = {
  id: 'canvas.create_poster',
  title: '一键做海报',
  brief: '分层海报',
  description: '按创意创建带出血的可编辑海报组。',
  risk: 'write',
  validationIsPure: true,
  meta: { category: 'generate', costClass: 'free-local', output: 'canvas', landsOnCanvas: true },
  inputSchema: assistantFreePosterSchema,
  validate: validateAssistantFreePoster,
  confirm: () => ({ type: 'none' }),
  async run(args, ctx) {
    const { turn } = verifyAssistantTurn(ctx);
    const spec = createFreePosterFromBrief({ ...args, referenceImageUrl: turn.images[0] });
    const { findNodePlacement, visibleCanvasCenter } = await import('./nodePlacement');
    const { board } = verifyAssistantTurn(ctx);
    const vp = board.boards[ctx.boardId!]?.meta.viewport ?? { x: 0, y: 0, zoom: 1 };
    const center = typeof window !== 'undefined'
      ? visibleCanvasCenter({ width: window.innerWidth, height: window.innerHeight }) : { x: 480, y: 360 };
    const width = spec.trimWidthMm + 2 * spec.bleedMm, height = spec.trimHeightMm + 2 * spec.bleedMm;
    const scale = 640 / Math.max(width, height);
    const size = { width: width * scale, height: height * scale };
    const anchor = { x: (center.x - vp.x) / vp.zoom - size.width / 2, y: (center.y - vp.y) / vp.zoom - size.height / 2 };
    const position = findNodePlacement({ nodes: board.nodes, anchor, size, direction: 'down' });
    const groupId = instantiatePosterSpecOnBoard(board, spec, position, ctx.boardId!);
    return {
      text: '已创建 ' + spec.aspect + ' 分层海报，含 ' + spec.layers.length + ' 个图层、'
        + spec.bleedMm + 'mm 出血和 ' + spec.safeMm + 'mm 安全距。主视觉可在生图节点中生成。',
      data: { kind: 'free-poster-result', boardId: ctx.boardId, nodeId: groupId, posterId: spec.id,
        aspect: spec.aspect, layerCount: spec.layers.length, checks: { passed: true } },
    };
  },
};
