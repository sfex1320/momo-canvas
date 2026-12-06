/** 创作助手的单功能入口：复用画布节点、运行闸门和本地拆分，不另做规划。 */
import type { CapabilityDef, CallerCtx } from './capability/types';
import { CapabilityPreconditionError } from './capability/precondition';
import { AI_PRESETS } from './aiPresets';
import { isStickerPreset, isAnimalStickerSubject, normalizeStickerCaptions, normalizeStickerExpressions, normalizeStickerStyle, normalizeStickerSubject, STICKER_STYLE_LIMIT, STICKER_SUBJECT_LIMIT } from './stickerPresets';
import { CAPTION_FIELD_SCHEMAS, CAPTION_FONTS, CARTOON_CAPTION_FONTS } from './imageCaption';
import { useBoard, defaultData } from './stores/boardStore';
import { useSettings, providersOfRole, resolveModelCard } from './stores/settingsStore';
import { resolveAssistantModelKey } from './modelKeys';
import { imageTierControl } from './imageTierControls';
import { useAgent } from './stores/agentStore';
import { imageFamily, grsaiGptRoute, transparentBackgroundSupport, gptQualities } from './modelMeta';
import { nodeMainImage } from './nodeImages';
import { absoluteNodePosition } from './groupLayout';
import { uid } from './utils';
import { estimateCost, unitPriceFor } from './pricing';
import { isMockCard } from './mockProviderPolicy';
import type { AgentResult, AppNode, ImageGenData, ModelCard } from './types';
import type { StickerBackground } from './stickerSplit';

export type AssistantPresetArgs = {
  preset: string; expressions?: string[]; captions?: string[]; captionPosition?: 'bottom' | 'top';
  captionStyle?: 'default' | 'cartoon'; style?: string; subject?: string; background?: StickerBackground;
  modelId?: string; quality?: string; target?: '4k' | '8k';
};
const ids = [...AI_PRESETS.map(preset => preset.id), 'upscale', 'vectorize'];
export const assistantPresetSchema = {
  type: 'object' as const,
  properties: {
    preset: { type: 'string', enum: ids },
    expressions: { type: 'array', maxItems: 16, items: { type: 'string', minLength: 1, maxLength: 40 } },
    captions: { type: 'array', maxItems: 16, items: { anyOf: [{ type: 'string', const: '' }, CAPTION_FIELD_SCHEMAS.text] } },
    captionPosition: { type: 'string', enum: ['bottom', 'top'] }, captionStyle: { type: 'string', enum: ['default', 'cartoon'] },
    style: { type: 'string', maxLength: STICKER_STYLE_LIMIT, description: '画风关键特点，最多60字' }, subject: { type: 'string', maxLength: STICKER_SUBJECT_LIMIT, description: '角色外观与改动要求，建议160字以内；较长描述自动整理' },
    background: { type: 'string', enum: ['transparent', 'key'] }, modelId: { type: 'string', minLength: 1, maxLength: 300, description: '可填服务商名::型号或型号名；同名型号有多家时写服务商名::型号' },
    quality: { type: 'string', enum: gptQualities('gpt-image-2.6-flare').map(row => row.value), description: '画质；max/xhigh仅GPT Image 2.5/2.6，其他GPT可选auto/high/medium/low' },
    target: { type: 'string', enum: ['4k', '8k'] },
  }, required: ['preset'],
};

/** 字段封闭，先检查完整描述，再按模板容量整理合理的外观要求。 */
export function validateAssistantPreset(raw: unknown): AssistantPresetArgs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('请选择一个要运行的功能');
  const data = raw as Record<string, unknown>;
  const unknown = Object.keys(data).filter(field => !Object.prototype.hasOwnProperty.call(assistantPresetSchema.properties, field));
  if (unknown.length) throw Error('不支持的参数：' + unknown.join('、'));
  if (typeof data.preset !== 'string' || !ids.includes(data.preset)) throw Error('请选择现有创意模板、本地放大或矢量');
  const style = data.style === undefined ? undefined : normalizeStickerStyle(data.style as string);
  const subject = normalizeStickerSubject(data.subject as string | undefined);
  if (data.modelId !== undefined && (typeof data.modelId !== 'string' || data.modelId.length > 300 || !data.modelId.trim() || /[\u0000-\u001f\u007f-\u009f]|data:/i.test(data.modelId))) throw Error('模型须为不超过300字的简短文字');
  if (data.quality !== undefined && (typeof data.quality !== 'string' || !data.quality.trim() || data.quality.length > 40)) throw Error('画质（quality）须为简短的档位名称');
  if (['upscale', 'vectorize'].includes(data.preset) && data.quality !== undefined) throw Error('本地放大和矢量不支持画质参数（quality）');
  if (data.quality !== undefined && !assistantPresetSchema.properties.quality.enum.includes(data.quality as string)) throw Error('画质参数 quality 不合法，可选档位：' + assistantPresetSchema.properties.quality.enum.join('、'));
  const sticker = isStickerPreset(data.preset);
  if (sticker) {
    const n = data.preset === 'ai-sticker16' ? 4 : 3;
    normalizeStickerExpressions(n, data.expressions as string[] | undefined);
    normalizeStickerCaptions(n, data.captions as string[] | undefined);
    if (data.background !== undefined && data.background !== 'transparent' && data.background !== 'key') throw Error('背景请选择透明或纯色去底');
    if (data.captionPosition !== undefined && data.captionPosition !== 'top' && data.captionPosition !== 'bottom') throw Error('配字位置请选择顶部或底部');
    if (data.captionStyle !== undefined && data.captionStyle !== 'default' && data.captionStyle !== 'cartoon') throw Error('配字样式请选择默认或卡通');
  } else if (['expressions', 'captions', 'captionPosition', 'captionStyle', 'background'].some(field => data[field] !== undefined)) throw Error('表情和配字选项仅用于表情包模板');
  if (data.preset === 'upscale') {
    if (data.target !== undefined && data.target !== '4k' && data.target !== '8k') throw Error('放大目标请选择4K或8K');
  } else if (data.target !== undefined) throw Error('目标尺寸仅用于本地放大');
  if (['upscale', 'vectorize'].includes(data.preset) && ['modelId', 'style', 'subject'].some(field => data[field] !== undefined)) throw Error('本地处理无需绘画模型、风格或主体描述');
  return { ...data, ...(data.style !== undefined ? { style } : {}), ...(data.subject !== undefined ? { subject } : {}) } as AssistantPresetArgs;
}

function currentTurn(ctx: CallerCtx) {
  ctx.signal?.throwIfAborted();
  const board = useBoard.getState(), agent = useAgent.getState(), turn = ctx.assistantTurn;
  const user = [...agent.messages].reverse().find(message => message.role === 'user');
  if (!turn || !ctx.boardId || !board.loaded || board.activeId !== ctx.boardId || !board.boards[ctx.boardId] || board.archived[ctx.boardId]
    || agent.conversationId !== turn.conversationId || user?.id !== turn.userMessageId
    || !agent.messages.some(message => message.id === turn.messageId && message.role === 'assistant')
    || (user.images ?? []).length !== turn.images.length || turn.images.some((image, index) => user?.images?.[index] !== image)) throw new CapabilityPreconditionError('画布、对话或本轮附件已变化，请在当前画布重新发送要求');
  if (turn.images.length !== 1) throw new CapabilityPreconditionError(turn.images.length ? '这项功能每次处理一张图片，请只附上要处理的那张图' : '请附上要处理的图片，或点击结果卡上的「编辑这张图」再发送要求');
  return { board, turn };
}
function selectedModel(args: AssistantPresetArgs, onDefault?: () => void): ModelCard | undefined {
  if (args.preset === 'upscale' || args.preset === 'vectorize') return;
  const requested = args.modelId === undefined ? useAgent.getState().imageModelId
    : resolveAssistantModelKey('image', args.modelId, providersOfRole('image'), { defaultKey: useAgent.getState().imageModelId, onDefault });
  const card = resolveModelCard('image', requested);
  if (requested && requested !== card.id && requested !== `${card.id}::${card.model}`) throw new CapabilityPreconditionError('所选绘画模型已不可用，请重新选择；本次没有改用其他模型');
  return card;
}
/** 优先使用配字字体表里的中文名，未收录的本机名称保持原样。 */
function captionFontLabel(font: string): string {
  return [...CAPTION_FONTS, ...CARTOON_CAPTION_FONTS].find(row => row.value.toLowerCase() === font.toLowerCase())?.label ?? font;
}
/** 档位与节点共用型号元数据；通道是否接收质量沿用生成栏的能力判断。 */
function selectedQuality(args: AssistantPresetArgs, card?: ModelCard): { quality?: string; qualityNotice?: string } {
  if (args.quality === undefined || !card) return {};
  const supportsQuality = imageFamily(card) === 'gpt' && !imageTierControl(card, useSettings.getState().settings.customProtocols ?? []).notice;
  if (!supportsQuality) return { qualityNotice: '该模型不支持画质档位，已按默认生成。' };
  const choices = gptQualities(card.model);
  if (!choices.some(row => row.value === args.quality)) throw new CapabilityPreconditionError(`该模型不支持画质档位「${args.quality}」，可选档位：${choices.map(row => row.value).join('、')}`);
  return { quality: args.quality };
}

type Prepared = { signature: string; card?: ModelCard; quality?: string; qualityNotice?: string; modelNotice?: string; cost?: number; priceKnown: boolean };
const preparations = new WeakMap<CallerCtx, Prepared>();
/** 确认前后核对相同模型和本轮来源；不把模型提供的字段当作附件授权。 */
function prepare(args: AssistantPresetArgs, ctx: CallerCtx): Prepared {
  currentTurn(ctx);
  let usedDefault = false;
  const card = selectedModel(args, () => { usedDefault = true; }), quality = selectedQuality(args, card);
  const signature = JSON.stringify([args, ctx.boardId, ctx.assistantTurn?.conversationId, ctx.assistantTurn?.userMessageId, ctx.assistantTurn?.messageId, card, quality]);
  const old = preparations.get(ctx);
  if (old && old.signature !== signature) throw new CapabilityPreconditionError('确认期间功能选项或绘画模型已变化，请重新发送要求');
  const perImage = old ? undefined : card && unitPriceFor(card.model).perImage;
  const prepared = old ?? { signature, card, ...quality,
    modelNotice: usedDefault ? `使用 ${card!.name} · ${card!.model}（创作助手默认绘画模型）。` : undefined,
    cost: card ? estimateCost(card.model, { images: 1 }, card) : undefined,
    priceKnown: typeof perImage === 'number' && Number.isFinite(perImage) && perImage >= 0,
  };
  preparations.set(ctx, prepared); return prepared;
}

export async function runAssistantPreset(args: AssistantPresetArgs, ctx: CallerCtx) {
  const prepared = prepare(args, ctx), { board, turn } = currentTurn(ctx);
  // 用户原话中的动物要求同样进入生成与完成复验，避免模型只填外观时漏掉身体约束。
  const userText = useAgent.getState().messages.find(message => message.id === turn.userMessageId)?.text ?? '';
  const stickerSubject = isStickerPreset(args.preset) && isAnimalStickerSubject(userText) && !isAnimalStickerSubject(args.subject ?? '')
    ? normalizeStickerSubject(`保持动物身体结构与自然四足姿态，不拟人化，爪不当手用；${args.subject ?? ''}`) : args.subject;
  const controller = new AbortController(), signal = controller.signal;
  const abort = () => controller.abort(ctx.signal?.reason ?? new DOMException('处理已取消', 'AbortError'));
  ctx.signal?.addEventListener('abort', abort, { once: true });
  let sourceId: string | undefined, source: string | undefined, nodeId: string | undefined;
  let expectedInput: string | undefined, generatedSource: string | undefined;
  let resultSnapshot: Array<{ id: string; parentId?: string; src?: string; caption: unknown }> | undefined;
  let resultGroupId: string | undefined;
  const check = () => {
    signal.throwIfAborted(); currentTurn(ctx);
    const state = useBoard.getState(), node = state.nodes.find(row => row.id === nodeId);
    if (sourceId && (!state.nodes.some(row => row.id === sourceId) || nodeMainImage(state.nodes.find(row => row.id === sourceId), state.nodes, state.edges) !== source)) throw new DOMException('原图已变化，处理已取消', 'AbortError');
    if (nodeId && (!node || expectedInput !== undefined && inputSignature(node, state.nodes, state.edges) !== expectedInput)) throw new DOMException('处理节点或选项已变化，处理已取消', 'AbortError');
    if (generatedSource && nodeMainImage(node) !== generatedSource) throw new DOMException('生成整图已变化，处理已取消', 'AbortError');
    if (resultSnapshot && (resultGroupId && !state.nodes.some(row => row.id === resultGroupId) || resultSnapshot.some(saved => {
      const actual = state.nodes.find(row => row.id === saved.id);
      return !actual || actual.parentId !== saved.parentId || nodeMainImage(actual) !== saved.src || JSON.stringify(actual.data.caption) !== JSON.stringify(saved.caption);
    }))) throw new DOMException('结果图片已变化，处理已取消', 'AbortError');
    const card = selectedModel(args);
    if (JSON.stringify(selectedQuality(args, card)) !== JSON.stringify({ quality: prepared.quality, qualityNotice: prepared.qualityNotice })) throw new DOMException('画质选项已变化，处理已取消', 'AbortError');
    if (JSON.stringify(card) !== JSON.stringify(prepared.card)) throw new DOMException('绘画模型已变化，处理已取消', 'AbortError');
  };
  const watch = () => { try { check(); } catch (error) { controller.abort(error); } };
  const unsubscribes = [useBoard.subscribe(watch), useAgent.subscribe(watch)];
  try {
    check();
    const { ensureAgentConversationAttachments } = await import('./agentRuntime/conversationAttachments'); check();
    const attachments = await ensureAgentConversationAttachments({ boardId: ctx.boardId!, conversationId: turn.conversationId, images: [...turn.images], signal, expectedNodes: board.nodes, expectedEdges: board.edges }); check();
    sourceId = attachments[0];
    const state = useBoard.getState(), input = state.nodes.find(row => row.id === sourceId);
    source = nodeMainImage(input, state.nodes, state.edges);
    if (!input || !source) throw Error('本轮图片未准备完成，请重新附图');
    const preset = AI_PRESETS.find(row => row.id === args.preset);
    const modelId = prepared.card ? `${prepared.card.id}::${prepared.card.model}` : undefined;
    const { spawnStickerPresetNode, createStickerGroup, groupImageMembers } = await import('./stickerWorkflow'); check();
    const { spawnAiPresetNode, createStoryboardGroup } = await import('./nodeEdit'); check();
    if (preset) {
      nodeId = isStickerPreset(preset.gridPresetId)
        ? await spawnStickerPresetNode(sourceId, preset, args.style ?? '', args.expressions, args.background, signal, { captions: args.captions, captionPosition: args.captionPosition, captionStyle: args.captionStyle }, { modelId, subject: stickerSubject })
        : spawnAiPresetNode(sourceId, preset, [args.subject, args.style].filter(Boolean).join('，'), modelId);
    } else if (args.preset === 'upscale') {
      const before = new Set(state.nodes.map(row => row.id)); state.spawnEdit(sourceId, 'enhanceLocal');
      nodeId = useBoard.getState().nodes.find(row => !before.has(row.id) && row.type === 'enhanceLocal')?.id;
      if (nodeId) useBoard.getState().updateData(nodeId, { engine: 'local', modelId: undefined, target: args.target ?? '4k', preset: 'balanced', name: '本地放大' });
    } else {
      // spawnEdit 已关闭旧矢量菜单入口；沿现有运行器接受的节点格式直接铺下游节点。
      const position = absoluteNodePosition(state.nodes, input), id = 'n_' + uid(8);
      state.insertFragment([{ id, type: 'vectorize', position: { x: position.x + (input.measured?.width ?? 320) + 140, y: position.y }, data: { ...defaultData('vectorize'), name: '矢量' } }], [{ id: 'e_' + uid(8), source: sourceId, target: id, sourceHandle: 'out', targetHandle: 'in' }], { expectedBoardId: ctx.boardId!, preserveSelection: true });
      nodeId = id;
    }
    if (!nodeId) throw Error('未能创建处理节点，请检查当前图片');
    if (preset && args.quality !== undefined) useBoard.getState().updateData(nodeId, { quality: prepared.quality });
    const created = useBoard.getState();
    expectedInput = inputSignature(created.nodes.find(row => row.id === nodeId)!, created.nodes, created.edges); check();
    const { runFlow, runCanvasTaskNode } = await import('./runner'); check();
    let submissions = 0;
    const completed = await runFlow(nodeId, signal, {
      beforeNode: id => { check(); if (id !== nodeId) throw Error('本次只运行所选功能，请附上已完成的图片'); },
      runNode: async id => {
        const result = await runCanvasTaskNode(id, { boardId: ctx.boardId!, signal, assertCurrent: check, beforeSubmit: async () => { check(); if (++submissions > 1) throw Error('本次功能只允许一次生成，已停止重复请求'); } });
        check(); if (result.status !== 'done') throw Error(result.error ?? '这次处理未完成，已保留画布上的图片和处理节点');
      },
      afterNode: check,
    }); check();
    const live = useBoard.getState(), generated = live.nodes.find(row => row.id === nodeId)!;
    if (!completed || generated.data.status !== 'done') throw Error(String(generated.data.error ?? '这次处理未完成，请查看画布上的处理节点'));
    let resultNodeId = nodeId, outputs: Array<{ src: string; w: number; h: number }>, checks: Array<{ rule: string; passed: boolean }>;
    const { imageDims } = await import('./imageInfo'); check();
    if (preset) {
      const { buildAgentCreativePreset, creativePresetCapability } = await import('./agentRuntime/derivedCapabilities/creativePreset'); check();
      const { inspectAgentCreativePreset } = await import('./agentRuntime/multiStepPreset'); check();
      const data = generated.data as ImageGenData, sticker = isStickerPreset(preset.gridPresetId);
      const presetData = { presetId: preset.id, scene: args.style ?? '', modelId, ...(sticker && stickerSubject ? { subject: stickerSubject } : {}), ...(sticker ? { expressions: data.stickerExpressions, background: data.stickerBackground, captions: args.captions, captionPosition: args.captionPosition, captionStyle: args.captionStyle } : { scene: [args.subject, args.style].filter(Boolean).join('，') }) };
      const plan = buildAgentCreativePreset(presetData, imageFamily(prepared.card!), { transparentSupported: transparentBackgroundSupport(grsaiGptRoute(prepared.card!)).supported, keyColor: data.stickerKeyColor });
      const sheet = nodeMainImage(generated)!; generatedSource = sheet;
      let members: AppNode[] = [];
      if (sticker) {
        const groupId = await createStickerGroup(nodeId, signal); check();
        if (!groupId) throw Error('表情拆分未完成，生成整图已保留');
        resultNodeId = groupId;
        const after = useBoard.getState(); members = groupImageMembers(after.nodes, after.edges, groupId);
      } else if (plan.expectedCount > 1) {
        const before = new Set(useBoard.getState().nodes.map(row => row.id));
        const cuts = Array.from({ length: plan.cols + 1 }, (_, index) => index / plan.cols);
        await createStoryboardGroup(nodeId, Array.from({ length: plan.expectedCount }, (_, index) => `${Math.floor(index / plan.cols)}-${index % plan.cols}`), cuts, cuts, signal); check();
        const after = useBoard.getState(), group = after.nodes.find(row => !before.has(row.id) && row.type === 'group');
        if (!group) throw Error('宫格拆分未完成，生成整图已保留');
        resultNodeId = group.id; members = groupImageMembers(after.nodes, after.edges, group.id);
      }
      if (members.length) { resultGroupId = resultNodeId; resultSnapshot = members.map(row => ({ id: row.id, parentId: row.parentId, src: nodeMainImage(row), caption: structuredClone(row.data.caption) })); }
      const sources = plan.expectedCount === 1 ? [sheet] : members.map(row => nodeMainImage(row)!);
      outputs = [];
      for (const src of sources) { const size = await imageDims(src); check(); if (!size) throw Error('无法读取实际结果尺寸'); outputs.push({ src, ...size }); }
      const split = useBoard.getState().nodes.find(row => row.id === resultNodeId)?.data.stickerSplit;
      const saved = { presetId: plan.presetId, gridPresetId: plan.gridPresetId, expectedCount: plan.expectedCount, actualCount: outputs.length, childNodeId: nodeId, prompt: data.prompt, generatedSource: sheet,
        ...(plan.sticker ? { sticker: { ...plan.sticker, ...(split as object), cells: members.map((row, index) => ({ ...(row.data.stickerSplit as object), index, ...(row.data.caption ? { caption: row.data.caption } : {}) })) } } : {}) };
      const facts = await inspectAgentCreativePreset(outputs, presetData, saved, signal, { transparentSupported: plan.sticker?.background === 'transparent', keyColor: data.stickerKeyColor }); check();
      const verifiedData = { ...presetData, status: 'done', results: outputs.map(row => row.src) };
      checks = outputs.flatMap((row, index) => creativePresetCapability.outputChecks(verifiedData, { width: row.w, height: row.h, outputIndex: index, multiStepFacts: facts })).map(({ rule, passed }) => ({ rule, passed }));
      if (!outputs.length || outputs.length !== plan.expectedCount || checks.some(row => !row.passed)) throw Error('结果未通过张数、尺寸或图片检查；原图、整图和已拆出的图片均保留，请在画布查看');
    } else {
      const src = nodeMainImage(generated); if (!src) throw Error('处理节点没有可读取的结果');
      const size = await imageDims(src); check(); if (!size) throw Error('处理结果尺寸无法读取');
      outputs = [{ src, ...size }];
      const { getAgentDerivedCapability } = await import('./agentRuntime/derivedCapabilities'); check();
      const sourceSize = await imageDims(source); check();
      checks = getAgentDerivedCapability(args.preset === 'upscale' ? 'enhanceLocal' : 'vectorize')!.outputChecks(generated.data, { width: size.w, height: size.h, sourceWidth: sourceSize?.w, sourceHeight: sourceSize?.h, svg: typeof generated.data.svg === 'string' ? generated.data.svg : undefined }).map(({ rule, passed }) => ({ rule, passed }));
      if (checks.some(row => !row.passed)) throw Error('处理结果仍需检查，请查看画布上的结果说明');
    }
    check();
    const captionNodes = useBoard.getState().nodes.filter(row => row.parentId === resultNodeId && row.data.caption);
    const fallback = captionNodes.some(row => (row.data.caption as { fontFallback?: boolean }).fontFallback);
    const fonts = [...new Set(captionNodes.map(row => captionFontLabel(String((row.data.caption as { fontUsed: string }).fontUsed))))];
    const label = preset?.label ?? (args.preset === 'upscale' ? `本地放大 · ${(args.target ?? '4k').toUpperCase()}` : '矢量');
    const results: AgentResult[] = outputs.map((row, index) => ({ kind: 'image', src: row.src, prompt: isStickerPreset(args.preset) ? args.captions?.[index] || normalizeStickerExpressions(args.preset === 'ai-sticker16' ? 4 : 3, args.expressions)[index] : label }));
    return { text: `已完成${label}，${outputs.length}张结果已放到画布，图片检查通过。${prepared.modelNotice ?? ''}${prepared.qualityNotice ?? ''}${generated.data.stickerBackground === 'key' ? '使用纯色去底，结果为透明图片。' : ''}${fonts.length ? `已在本机配字，${fallback ? '本机未找到卡通字体，已使用默认字体；' : ''}实际字体：${fonts.join('、')}。` : ''}`, data: { kind: 'preset-result' as const, boardId: ctx.boardId!, nodeId: resultNodeId, results, checks: { passed: true, rows: checks }, imageCalls: preset ? submissions : 0 } };
  } finally { unsubscribes.forEach(unsubscribe => unsubscribe()); ctx.signal?.removeEventListener('abort', abort); preparations.delete(ctx); }
}

function inputSignature(node: AppNode, _nodes: AppNode[], edges: ReturnType<typeof useBoard.getState>['edges']) {
  const keys = ['prompt', 'modelId', 'count', 'parallel', 'background', 'gridPresetId', 'stickerExpressions', 'stickerBackground', 'stickerKeyColor', 'stickerCaptions', 'stickerCaptionPosition', 'stickerCaptionStyle', 'stickerSubject', 'engine', 'target', 'preset', 'size', 'width', 'height', 'aspect', 'resolution', 'quality', 'negative', 'creativity', 'seed', 'lang', 'imageOperation', 'gridAspect', 'outputFormat', 'gifFrameCount', 'gifFrameMs', 'complexity', 'tileSize', 'detailStrength', 'contentMode', 'dejpeg', 'faceRestore', 'bitDepth', 'flatColors', 'colorMode', 'hierarchical', 'colorPrecision', 'filterSpeckle', 'pathPrecision', 'geometry', 'ignored'];
  return JSON.stringify([node.id, node.type, Object.fromEntries(keys.map(key => [key, node.data[key]])), edges.filter(edge => edge.target === node.id).map(edge => [edge.source, edge.sourceHandle, edge.targetHandle])]);
}

export const assistantPresetCapability: CapabilityDef<AssistantPresetArgs> = {
  id: 'canvas.run_preset', title: '运行创意功能', description: `单张附图直达，subject写外观改动。表情包一次生图、本地拆分配字，模型不画字；captions逐字保留原配字，按指定风格（如拟声词）自拟每格≤6字。preset：${AI_PRESETS.map(row => row.id + '（' + row.label + '）').join('、')}、upscale（本地4k/8k）、vectorize（矢量）。background=transparent/key；modelId默认助手绘画模型，重名写「服务商名::型号」；quality=auto/high/medium/low，2.5/2.6另有max/xhigh。`,
  meta: { category: 'generate', costClass: 'api', output: 'canvas', landsOnCanvas: true }, risk: 'spend', agentSpendAllowed: true,
  inputSchema: assistantPresetSchema, validate: validateAssistantPreset, validationIsPure: true,
  estimate(args, ctx) { const { card, cost } = prepare(args, ctx!); return card ? { cost: cost!, label: '生成1张模板整图', ...(isMockCard(card) ? { billing: 'test' as const } : card.protocol === 'codex' ? { billing: 'subscription' as const } : {}) } : null; },
  confirm(channel, args, ctx) {
    const { card, cost, priceKnown } = prepare(args, ctx!);
    if (channel !== 'assistant' || !card || isMockCard(card) || card.protocol === 'codex') return { type: 'immediate' };
    const fee = priceKnown ? `预计约 ¥${cost!.toFixed(2)}` : '费用以服务商账单为准';
    return { type: 'inline', prompt: `将用「${card.name} · ${card.model}」生成 1 张整图（${fee}），再在本机拆分和配字。` };
  },
  run: runAssistantPreset,
  verify: result => (result.data as { checks?: { passed?: boolean } } | undefined)?.checks?.passed === true ? [] : ['实际图片检查尚未通过'],
};
