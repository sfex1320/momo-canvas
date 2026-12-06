import { AI_PRESETS } from '../../aiPresets';
import { buildGridPrompt, gridSizePatch, presetById } from '../../gridPresets';
import { buildStickerPrompt, isStickerPreset, normalizeStickerExpressions, normalizeStickerCaptions, normalizeStickerSubject, normalizeStickerStyle, STICKER_SUBJECT_LIMIT } from '../../stickerPresets';
import type { StickerCaptionOptions } from '../../stickerCaption';
import { CAPTION_FIELD_SCHEMAS } from '../../imageCaption';
import type { StickerBackground, StickerKeyColor } from '../../stickerSplit';
import type { GridAspect } from '../../types';
import type { DerivedCapability } from './types';

export type AgentCreativePresetPlan = {
  presetId: string; label: string; gridPresetId?: string; expectedCount: number; rows: number; cols: number;
  imageData: Record<string, unknown>;
  sticker?: { n: number; expressions: string[]; background: StickerBackground; keyColor?: StickerKeyColor } & StickerCaptionOptions;
};
export type AgentCreativePresetBuildOptions = { transparentSupported?: boolean; keyColor?: StickerKeyColor };
const fields = ['presetId', 'scene', 'modelId', 'aspect', 'expressions', 'background', 'captions', 'captionPosition', 'captionStyle', 'subject'];
const aspects: GridAspect[] = ['16:9', '9:16', '1:1'];
const text = (value: unknown, max: number) => typeof value === 'string' && value.length <= max && !/data:[^;]+;base64,/i.test(value);

/** 只接受库中真实模板；提示词与宫格规格沿人工入口的同一函数生成。 */
export function validateAgentCreativePreset(data: Record<string, unknown>): void {
  if (Object.keys(data).some(key => !fields.includes(key))) throw Error('创意模板参数包含不支持的字段');
  if (typeof data.presetId !== 'string' || !AI_PRESETS.some(preset => preset.id === data.presetId)) throw Error('请选择创意模板列表中真实存在的模板');
  if (data.scene !== undefined && !text(data.scene, 12000)) throw Error('模板场景描述须为不超过12000字的文字');
  if (data.modelId !== undefined && (!text(data.modelId, 300) || !String(data.modelId).trim())) throw Error('模板绘画模型无效，请重新选择模型');
  if (data.aspect !== undefined && !aspects.includes(data.aspect as GridAspect)) throw Error('模板画幅请选择16:9、9:16或1:1');
  const preset = AI_PRESETS.find(row => row.id === data.presetId)!;
  if (!isStickerPreset(preset.gridPresetId)) {
    if (data.expressions !== undefined || data.background !== undefined || data.captions !== undefined || data.captionPosition !== undefined || data.captionStyle !== undefined || data.subject !== undefined) throw Error('表情列表、背景和配字参数仅用于表情包模板');
    return;
  }
  normalizeStickerStyle((data.scene ?? '') as string);
  normalizeStickerSubject(data.subject as string | undefined);
  if (data.captionStyle !== undefined && data.captionStyle !== 'default' && data.captionStyle !== 'cartoon') throw Error('表情配字样式请选择默认或卡通');
  if (data.aspect !== undefined && data.aspect !== '1:1') throw Error('表情包模板仅支持1:1方形画幅');
  normalizeStickerExpressions(presetById(preset.gridPresetId)!.n, data.expressions as string[] | undefined);
  normalizeStickerCaptions(presetById(preset.gridPresetId)!.n, data.captions as string[] | undefined);
  if (data.captionPosition !== undefined && data.captionPosition !== 'bottom' && data.captionPosition !== 'top') throw Error('表情配字位置请选择底部或顶部');
  if (data.background !== undefined && data.background !== 'transparent' && data.background !== 'key') throw Error('表情背景请选择透明或纯色去底');
}

export function buildAgentCreativePreset(data: Record<string, unknown>, family = 'generic', options: AgentCreativePresetBuildOptions = {}): AgentCreativePresetPlan {
  validateAgentCreativePreset(data);
  const preset = AI_PRESETS.find(row => row.id === data.presetId)!;
  const scene = String(data.scene ?? ''), aspect = (data.aspect ?? preset.aspect) as GridAspect;
  const imageData: Record<string, unknown> = { modelId: data.modelId, count: 1, parallel: 1, lang: 'zh', status: 'idle', error: undefined };
  if (preset.kind === 'grid') {
    const grid = presetById(preset.gridPresetId);
    if (!grid) throw Error('创意模板引用的宫格模板已不存在，请重新选择模板');
    if (isStickerPreset(grid.id)) {
      if (data.background === 'transparent' && options.transparentSupported !== true) throw Error('当前绘画模型不支持透明背景，请改用纯色去底');
      const background: StickerBackground = data.background === 'key' ? 'key' : options.transparentSupported === true ? 'transparent' : 'key';
      const expressions = normalizeStickerExpressions(grid.n, data.expressions as string[] | undefined);
      const captions = normalizeStickerCaptions(grid.n, data.captions as string[] | undefined), captionPosition = (data.captionPosition ?? 'bottom') as 'bottom' | 'top';
      const captionStyle = (data.captionStyle ?? 'default') as 'default' | 'cartoon';
      const keyColor = background === 'key' ? options.keyColor ?? '#00FF00' : undefined;
      if (keyColor !== undefined && keyColor !== '#00FF00' && keyColor !== '#FF00FF') throw Error('表情去底颜色无效');
      const subject = normalizeStickerSubject(data.subject as string | undefined);
      const sticker = { n: grid.n, expressions, background, ...(keyColor ? { keyColor } : {}), ...(captions ? { captions, captionPosition, captionStyle } : {}) };
      return { presetId: preset.id, label: preset.label, gridPresetId: grid.id, expectedCount: grid.n * grid.n, rows: grid.n, cols: grid.n, sticker,
        imageData: { ...imageData, prompt: buildStickerPrompt(grid.n, scene, expressions, background, keyColor, data.subject as string | undefined), gridPresetId: grid.id, gridAspect: '1:1',
          ...gridSizePatch(grid, family, '1:1'), stickerExpressions: expressions, ...(subject ? { stickerSubject: subject } : {}), stickerBackground: background, stickerKeyColor: keyColor, ...(captions ? { stickerCaptions: captions, stickerCaptionPosition: captionPosition, stickerCaptionStyle: captionStyle } : {}), background: background === 'transparent' ? 'transparent' : undefined } };
    }
    return { presetId: preset.id, label: preset.label, gridPresetId: grid.id, expectedCount: grid.n * grid.n, rows: grid.n, cols: grid.n,
      imageData: { ...imageData, prompt: buildGridPrompt(grid, scene, aspect), gridPresetId: grid.id, gridAspect: aspect, ...gridSizePatch(grid, family, aspect) } };
  }
  if (!preset.prompt) throw Error('创意模板缺少提示词，已停止生成');
  return { presetId: preset.id, label: preset.label, expectedCount: 1, rows: 1, cols: 1, imageData: { ...imageData, prompt: preset.prompt(scene), aspect } };
}

export const creativePresetCapability: DerivedCapability = {
  kind: 'creativePreset', nodeKind: 'imageEdit', multiStage: true, fields, requiredFields: ['presetId'],
  fieldSchema(field) {
    return field === 'presetId' ? { type: 'string', enum: AI_PRESETS.map(preset => preset.id) }
      : field === 'aspect' ? { enum: aspects }
      : field === 'expressions' ? { type: 'array', maxItems: 16, items: { type: 'string', minLength: 1, maxLength: 40 } }
      : field === 'background' ? { type: 'string', enum: ['transparent', 'key'] }
      : field === 'captions' ? { type: 'array', maxItems: 16, items: { anyOf: [{ type: 'string', const: '' }, CAPTION_FIELD_SCHEMAS.text] } }
      : field === 'captionPosition' ? { type: 'string', enum: ['bottom', 'top'] }
      : field === 'captionStyle' ? { type: 'string', enum: ['default', 'cartoon'] }
      : field === 'subject' ? { type: 'string', maxLength: STICKER_SUBJECT_LIMIT, description: '角色外观与改动要求，如保留脸型、去除配饰、不拟人化' }
      : fields.includes(field) ? { type: 'string', maxLength: field === 'modelId' ? 300 : 12000 } : undefined;
  },
  validate: validateAgentCreativePreset,
  source: { media: 'image', min: 1, max: 1, dependencyKinds: ['imageGen', 'comfy', 'enhanceLocal', 'imageEdit', 'creativePreset', 'storyboard', 'ecomImage', 'charCard', 'parts'] },
  costClass: 'paid', requestCount: () => 1, assertAvailable() {}, execute: context => context.original(context.id),
  outputPaths: data => Array.isArray(data.results) ? data.results.filter((value): value is string => typeof value === 'string' && !!value) : [],
  outputChecks(data, actual) {
    const facts = actual.multiStepFacts as Record<string, unknown> | undefined;
    const plan = buildAgentCreativePreset(Object.fromEntries(fields.filter(key => data[key] !== undefined).map(key => [key, data[key]])), 'generic', { transparentSupported: true });
    const index = Number(actual.outputIndex ?? 0), geometry = facts?.geometryFacts as { method?: string; reason?: string; background?: string; keyColor?: string; outputs?: Array<{ width?: number; height?: number; dimensionsPassed?: boolean; pixelsEqual?: boolean; corePixelsEqual?: boolean; corePixelCount?: number; edgePassed?: boolean; transparentPassed?: boolean; transparentRatio?: number; edgeChangedPixels?: number; edgeMaxDifference?: number; caption?: { text?: string; box?: { x: number; y: number; w: number; h: number }; fontUsed?: string; boxPassed?: boolean; metadataPassed?: boolean; outsidePixelsEqual?: boolean; preservedPixels?: number; changedInsidePixels?: number; renderedPixelsEqual?: boolean } }> } | undefined;
    const rows = geometry?.outputs;
    const row = rows?.[index];
    if (plan.sticker) return [
      { rule: 'derived-output', passed: data.status === 'done' && Array.isArray(data.results) && typeof data.results[index] === 'string' && !!data.results[index], evidence: '读取本次表情包结果的真实PNG图片' },
      { rule: 'multi-template', passed: facts?.templateMatched === true && facts.presetId === plan.presetId && facts.gridPresetId === plan.gridPresetId, evidence: `模板 ${plan.presetId} / 宫格 ${plan.gridPresetId}；表情与背景提示词逐字核对` },
      { rule: 'multi-count', passed: facts?.countPassed === true && facts.expectedCount === plan.expectedCount && facts.actualCount === plan.expectedCount && Array.isArray(data.results) && data.results.length === plan.expectedCount, evidence: `模板要求 ${plan.expectedCount} 张 / 实际 ${facts?.actualCount ?? '?'} 张` },
      { rule: 'derived-dimensions', passed: !!row?.dimensionsPassed && actual.width === row.width && actual.height === row.height, evidence: `实际图片 ${actual.width ?? '?'}×${actual.height ?? '?'}；${geometry?.method === 'object' ? '按对象拆分' : '按等分切开'}${geometry?.reason ? '：' + geometry.reason : ''}` },
      { rule: 'multi-grid-pixels', passed: row?.pixelsEqual === true && row.corePixelsEqual === true && Number(row.corePixelCount) > 0 && row.edgePassed === true, evidence: `不透明核心 ${row?.corePixelCount ?? 0} 像素与原整图一致；边缘改动 ${row?.edgeChangedPixels ?? '?'} 像素 / 最大通道差 ${row?.edgeMaxDifference ?? '?'}；${geometry?.background === 'transparent' ? '透明背景' : '纯色去底 ' + (geometry?.keyColor ?? '')}` },
      { rule: 'sticker-transparent', passed: row?.transparentPassed === true && Number(row.transparentRatio) > 0, evidence: `第${index + 1}张透明像素占比 ${typeof row?.transparentRatio === 'number' ? (row.transparentRatio * 100).toFixed(2) + '%' : '未读到'}；逐张重新读取PNG核对` },
      ...(plan.sticker.captions?.some(Boolean) ? [{ rule: 'sticker-caption', passed: !plan.sticker.captions[index] || (row?.caption?.text === plan.sticker.captions[index] && row.caption.boxPassed === true && row.caption.metadataPassed === true && row.caption.outsidePixelsEqual === true && Number(row.caption.preservedPixels) > 0 && Number(row.caption.changedInsidePixels) > 0 && row.caption.renderedPixelsEqual === true), evidence: plan.sticker.captions[index] ? `配字「${row?.caption?.text ?? ''}」；本机字体 ${row?.caption?.fontUsed ?? '未读到'}；外框 ${JSON.stringify(row?.caption?.box ?? null)}；框外像素核对与框内排字复验` : `第${index + 1}格未要求配字，沿原切片规则核验` }] : []),
    ];
    return [
      { rule: 'derived-output', passed: data.status === 'done' && Array.isArray(data.results) && typeof data.results[index] === 'string' && !!data.results[index], evidence: '读取本次模板结果的真实图片文件' },
      { rule: 'multi-template', passed: facts?.templateMatched === true && facts.presetId === plan.presetId && facts.gridPresetId === plan.gridPresetId, evidence: `模板 ${plan.presetId}${plan.gridPresetId ? ' / 宫格 ' + plan.gridPresetId : ''}；提示词与模板库逐字核对` },
      { rule: 'multi-count', passed: facts?.countPassed === true && facts.expectedCount === plan.expectedCount && facts.actualCount === plan.expectedCount && Array.isArray(data.results) && data.results.length === plan.expectedCount, evidence: `模板要求 ${plan.expectedCount} 张 / 实际 ${facts?.actualCount ?? '?'} 张` },
      { rule: 'derived-dimensions', passed: !!row?.dimensionsPassed && actual.width === row.width && actual.height === row.height, evidence: `实际图片 ${actual.width ?? '?'}×${actual.height ?? '?'}，按原整图与模板宫格重新计算` },
      { rule: 'multi-grid-pixels', passed: row?.pixelsEqual === true, evidence: plan.expectedCount > 1 ? '按模板阅读顺序逐格与原整图对应像素核对' : '单图与本次生成的原图片逐像素核对' },
    ];
  },
  requiredChecks: ['derived-output', 'multi-template', 'multi-count', 'derived-dimensions', 'multi-grid-pixels'],
  requiredChecksFor: data => ['derived-output', 'multi-template', 'multi-count', 'derived-dimensions', 'multi-grid-pixels', ...(isStickerPreset(String(data.presetId)) ? ['sticker-transparent', ...(Array.isArray(data.captions) && data.captions.some(Boolean) ? ['sticker-caption'] : [])] : [])],
  evidenceEngine: () => 'creativePreset', engines: ['creativePreset'], maxOutputs: 25, maxEvidenceAssets: 25, maxChecks: 160,
  outputKind: 'image', assetName: 'Agent 创意模板结果', sectionPattern: /模板|宫格|设定图|机位|时间演进|表情包/u,
  editActions: { '创意模板': true }, retainRejectedOutputs: true,
  plannerContext: { presets: AI_PRESETS.map(preset => ({ id: preset.id, label: preset.label, kind: preset.kind, ...(preset.gridPresetId ? { gridPresetId: preset.gridPresetId, count: presetById(preset.gridPresetId)!.n ** 2 } : { count: 1 }) })), stickers: '照片/角色图做静态表情包：选ai-sticker9/ai-sticker16，inputs填照片节点；expressions用点名表情否则默认，每格40字内；scene画风60字内。captions填用户给定的文字，或按用户要求的风格（如拟声词）为每格写不超过6字的短词；空串不配字，captionPosition默认bottom；captionStyle可选cartoon，subject写角色外观与改动要求（建议160字内，如去掉配饰、不拟人化）；本地排字，模型不写字。GIF每个表情另建imageGen并引用同图，只选imageFeatures.gif模型、不能透明。按实际请求数估算，超上限由任务卡请用户放宽，不少做表情。' },
  purpose: '选择现有创意模板presetId，用scene补充场景；在源图下游建立imageGen并填原模板提示词。单图交付一张，宫格按gridPresetId免费切出4/9/25张；照片/角色图的静态表情包用ai-sticker9/ai-sticker16和照片inputs，expressions用用户点名表情否则默认；captions填用户给定的文字，或按用户要求的风格（如拟声词）为每格写不超过6字的短词，在本机配字，模型不写字。GIF用逐表情imageGen；请求超限由任务卡请用户放宽。绘画沿原模型、预算与逐笔请求记录，不重投未知结果。',
};
