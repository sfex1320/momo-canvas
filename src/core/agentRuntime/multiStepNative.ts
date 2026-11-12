import type { CharCardData, CharDeliverable, CharProfile, EcomAnalysis, EcomSlide, StoryShot } from '../types';
import { DELIV_LABEL } from '../charPresets';
import { parseEcomAnalysis } from '../ecomPresets';
import { ecomContinuityPrompt } from '../ecomContinuity';
import { agentNativeStageOutputPaths, type AgentNativeStageKind } from './derivedCapabilities/multiNative';

export type AgentNativeStageImage = { src: string; w: number; h: number; assetId?: string };
export type AgentNativeStageRequest = { prompt: string; refs?: string[]; aspect?: string; resolution?: string; quality?: string; seed?: number; slot: string };
/** 只有执行宿主可注入收费端口；编排器不持有模型服务、预算开关或重试入口。 */
export type AgentNativeStagePorts = {
  texts: string[]; images: string[];
  generate: (request: AgentNativeStageRequest) => Promise<AgentNativeStageImage>;
  update: (patch: Record<string, unknown>) => void;
  assertCurrent: () => void; signal?: AbortSignal; confirmedSelection?: string[]; maxReferences?: number;
  edge?: (src: string, side: 'top' | 'bottom') => Promise<string>;
  stitch?: (sources: string[]) => Promise<AgentNativeStageImage>;
};
export type AgentNativeStageFacts = {
  kind: AgentNativeStageKind; expectedCount: number; actualCount: number;
  countPassed: boolean; sourcePassed: boolean; outputs: Array<{ src: string; w: number; h: number }>;
  selection?: string[]; selectionPassed?: boolean; continuityPassed?: boolean; stitchedPassed?: boolean;
  continuityRequests?: Array<{ slot: string; promptSha256: string; referenceRoles: string[]; edgeRole?: string }>;
};
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, label: string): string => { if (typeof v !== 'string' || !v.trim() || v.length > 12000 || /data:[^;]+;base64,/i.test(v)) throw Error(`${label}缺失、过长或含图片编码`); return v.trim(); };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const imageOkay = (v: AgentNativeStageImage | null | undefined) => !!v && typeof v.src === 'string' && !!v.src.trim() && Number.isSafeInteger(v.w) && Number.isSafeInteger(v.h) && v.w > 0 && v.h > 0;
const sha256 = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), v => v.toString(16).padStart(2, '0')).join('');
function parseObject(source: string): Record<string, unknown> | undefined {
  let clean = source.trim().replace(/^# 文字作品\s*/u, '');
  // 文字节点如实保留的引用/环境音尾注不属于分析JSON，最多剥离各一条程序尾注。
  for (let i = 0; i < 2; i++) clean = clean.replace(/\n\n(?:环境音|引用资产)：[^\n]*$/u, '').trim();
  clean = clean.replace(/^```(?:json)?\s*/u, '').replace(/\s*```$/u, '');
  try { const v: unknown = JSON.parse(clean); return record(v) ? v : undefined; } catch { return; }
}
function renderedShots(source: string): Record<string, unknown>[] | undefined {
  const clean = source.trim().replace(/^# 分镜\s*/u, '');
  const chunks = clean.split(/\n\s*\n(?=\d+\.\s*时段[：:])/u);
  if (!chunks.length || !/^1\.\s*时段[：:]/u.test(chunks[0])) return;
  const result: Record<string, unknown>[] = [];
  for (const [index, chunk] of chunks.entries()) {
    const head = chunk.match(/^(\d+)\.\s*时段[：:]\s*/u); if (!head || Number(head[1]) !== index + 1) throw Error('分镜正文序号缺失、重复或乱序');
    const body = chunk.slice(head[0].length).replace(/\n\n(?:环境音|引用资产)[：:][\s\S]*$/u, ''), row: Record<string, unknown> = {};
    const pieces = body.split(/\n(?=(?:机位|空间|动作|连续性)[：:])/u); if (pieces.length !== 5) throw Error('分镜正文缺少时段、机位、空间、动作或连续性');
    row.时段 = pieces[0];
    for (let i = 1; i < pieces.length; i++) { const m = pieces[i].match(/^(机位|空间|动作|连续性)[：:]\s*([\s\S]*)$/u); if (!m || row[m[1]] !== undefined) throw Error('分镜正文有重复或未知字段'); row[m[1]] = m[2]; }
    result.push(row);
  }
  return result;
}
function readShots(source: string): StoryShot[] | undefined {
  const root = parseObject(source), value = root?.shots ?? root?.content ?? renderedShots(source);
  if (!Array.isArray(value)) return;
  if (value.length < 2 || value.length > 16) throw Error('分镜正文数量须为2到16镜，不能静默删镜');
  return value.map((v, index) => {
    if (!record(v)) throw Error(`第${index + 1}镜正文无效`);
    if ('time' in v || 'prompt' in v) return { time: text(v.time, `第${index + 1}镜时间`), prompt: text(v.prompt, `第${index + 1}镜提示词`), ...(v.line === undefined || v.line === '' ? {} : { line: text(v.line, `第${index + 1}镜对白`) }) };
    const keys = ['时段', '机位', '空间', '动作', '连续性'];
    if (keys.some(k => !(k in v))) throw Error(`第${index + 1}镜缺少时段、机位、空间、动作或连续性`);
    return { time: text(v.时段, `第${index + 1}镜时间`), prompt: keys.slice(1).map(k => `${k}：${text(v[k], `第${index + 1}镜${k}`)}`).join('\n') };
  });
}
function readEcom(source: string): EcomAnalysis | undefined {
  const raw = parseObject(source); if (!raw || !Array.isArray(raw.slides)) return;
  if (raw.slides.length < 2 || raw.slides.length > 8) throw Error('电商长图正文切片数量须为2到8，不能丢弃多余切片');
  if (!record(raw.product) || typeof raw.product.name !== 'string' || !raw.product.name.trim()) throw Error('电商长图正文缺少产品或长图名称');
  for (const key of ['name', 'category', 'material', 'color', 'audience', 'styleTone']) if (raw.product[key] !== undefined) text(raw.product[key], '产品属性');
  for (const key of ['features', 'sellingPoints']) if (raw.product[key] !== undefined && (!Array.isArray(raw.product[key]) || (raw.product[key] as unknown[]).some(v => typeof v !== 'string'))) throw Error('产品特征和卖点须为文字列表');
  for (const [index, slide] of raw.slides.entries()) {
    if (!record(slide)) throw Error(`第${index + 1}片正文无效`);
    text(slide.title, `第${index + 1}片标题`); text(slide.prompt, `第${index + 1}片提示词`);
    text(slide.entryEdge, `第${index + 1}片顶部接缝`); text(slide.exitEdge, `第${index + 1}片底部接缝`);
    if (index && (raw.slides[index - 1] as Record<string, unknown>).exitEdge !== slide.entryEdge) throw Error(`第${index + 1}片接缝与上一片不一致，请先修正文，不自动改写`);
  }
  const result = parseEcomAnalysis(source); if (!result || result.slides.length !== raw.slides.length) throw Error('电商长图正文解析丢失切片，不继续生成'); return result;
}
function readChar(source: string): { profile: CharProfile; prompts: Partial<Record<CharDeliverable, string>> } | undefined {
  const raw = parseObject(source); if (!raw || !record(raw.profile) || !record(raw.prompts)) return;
  text(raw.profile.name, '角色名字');
  for (const key of ['appearance', 'outfit']) if (!Array.isArray(raw.profile[key]) || (raw.profile[key] as unknown[]).some(v => typeof v !== 'string')) throw Error(`角色正文${key === 'appearance' ? '外貌' : '服装'}须为文字列表`);
  for (const key of ['accessories', 'palette', 'keywords']) if (raw.profile[key] !== undefined && (!Array.isArray(raw.profile[key]) || (raw.profile[key] as unknown[]).some(v => typeof v !== 'string'))) throw Error('角色配饰、色卡和关键词须为文字列表');
  for (const key of ['nameEn', 'age', 'occupation', 'intro', 'artStyle']) if (raw.profile[key] !== undefined && typeof raw.profile[key] !== 'string') throw Error('角色档案信息须为文字');
  const allowed = ['turnaround', 'closeup', 'expressions', 'poses', 'outfits', 'breakdown', 'portrait', 'sheet'];
  const prompts = Object.fromEntries(Object.entries(raw.prompts).map(([key, value]) => { if (!allowed.includes(key)) throw Error('角色正文包含未支持的素材种类'); return [key, text(value, `${DELIV_LABEL[key as CharDeliverable]}提示词`)]; }));
  const profile: CharProfile = { ...raw.profile, name: text(raw.profile.name, '角色名字'), intro: typeof raw.profile.intro === 'string' ? raw.profile.intro : '', appearance: raw.profile.appearance as string[], outfit: raw.profile.outfit as string[], palette: raw.profile.palette as string[] ?? [], keywords: raw.profile.keywords as string[] ?? [] };
  return { profile: structuredClone(profile), prompts };
}
function uniquePlan<T>(texts: string[], parse: (source: string) => T | undefined, label: string): T {
  const results = texts.map(parse).filter((v): v is T => v !== undefined);
  if (results.length !== 1) throw Error(`${label}需要唯一一份已完成的上游正文，当前${results.length ? '有多份正文，无法确定来源' : '缺少可读取的正文'}；请先运行相连的文本节点`);
  return results[0];
}
/** 只采用上游真实正文；不会在这里补写脚本、调用聊天或根据目标凭空造分析。 */
export function prepareAgentNativeStages(kind: AgentNativeStageKind, data: Record<string, unknown>, texts: string[]): Record<string, unknown> {
  if (kind === 'storyboard') {
    const shots = uniquePlan(texts, readShots, '分镜'); if (shots.length !== data.count) throw Error(`分镜正文${shots.length}镜与要求${data.count}镜数量不一致`);
    return { shots };
  }
  if (kind === 'ecomImage') {
    const analysis = uniquePlan(texts, readEcom, '电商长图'); if (analysis.slides.length !== data.sliceCount) throw Error(`电商正文${analysis.slides.length}片与要求${data.sliceCount}片数量不一致`);
    return { analysis, slides: analysis.slides.map(s => ({ ...s })), result: undefined };
  }
  const parsed = uniquePlan(texts, readChar, '角色卡'), selected = data.deliverables as CharDeliverable[];
  if (!Array.isArray(selected) || !selected.length || selected.some(k => typeof parsed.prompts[k] !== 'string' || !parsed.prompts[k]?.trim())) throw Error('角色卡勾选素材缺少正文提示词，请先补齐正文');
  return { ...parsed, results: {} };
}
const params = (data: Record<string, unknown>) => ({ aspect: typeof data.aspect === 'string' && data.aspect !== 'auto' ? data.aspect : undefined, resolution: data.resolution as string | undefined, quality: data.quality as string | undefined, seed: data.seed as number | undefined });
function enrichChar(data: Record<string, unknown>, key: CharDeliverable, base: string, texts: string[]): string {
  const p = data.profile as CharProfile, parts = [base], anchor = [...(p.appearance ?? []), ...(p.outfit ?? []), ...(p.accessories ?? [])].join('；');
  if (anchor) parts.push(`角色外貌锚点（多张图必须逐字保持一致）：${anchor}`);
  if (p.artStyle) parts.push(`画风：${p.artStyle}`);
  // 原正文已经逐字进入提示词；不把JSON分析包当额外自然语言设定重投。
  const extra = texts.filter(s => !parseObject(s)); if (extra.length) parts.push(`用户补充设定（必须体现在画面中）：${extra.join('；')}`);
  if (key === 'expressions') {
    const ratio = String(data.aspect ?? '1:1').split(':').map(Number), r = ratio.length === 2 && ratio[0] > 0 && ratio[1] > 0 ? ratio[0] / ratio[1] : 1;
    const cols = Math.max(2, Math.min(5, Math.round(r * 2))), rows = Math.max(2, Math.min(5, Math.round(2 / r)));
    parts.push(`本图比例为${data.aspect && data.aspect !== 'auto' ? data.aspect : '1:1'}，请用${cols}×${rows}网格排列${cols * rows}种互不相同、差异明显的表情，每格区域充足、五官细节清晰。`);
  }
  if (key === 'turnaround' || key === 'portrait') parts.push('必须为完整全身画面（若参考图仅为半身，合理扩展补全下半身至全身，保持人物一致）');
  return parts.join('\n');
}
function enrichEcom(slide: EcomSlide, analysis: EcomAnalysis, hasRefs: boolean): string {
  const p = analysis.product, anchor = [p.name, p.category, p.material, p.color, ...(p.features ?? [])].filter(Boolean).join('，'), parts = [slide.prompt];
  if (anchor) parts.push(`产品/内容一致性锚点（必须与其它切片保持同一主体、同一品牌调性）：${anchor}`);
  if (p.styleTone) parts.push(`风格调性：${p.styleTone}`);
  if (hasRefs) parts.push('请参考所附参考图的整体风格、配色与版式质感，与其它切片保持统一。');
  if (slide.copy) parts.push(`请把以下文案以电商海报排版直接写进画面（产品旁空白区，清晰可读、不乱码不溢出）：「${slide.copy}」`);
  return parts.join('\n');
}
/** 与stitchVertical的width=min、gap=0、capHeight=8192一致，核验不把请求尺寸当实际尺寸。 */
export function agentNativeStitchSize(images: Array<{ w: number; h: number }>): { w: number; h: number } {
  if (!images.length || images.some(v => !Number.isSafeInteger(v.w) || !Number.isSafeInteger(v.h) || v.w <= 0 || v.h <= 0)) throw Error('长图切片缺少实际像素尺寸');
  let w = Math.round(Math.min(...images.map(v => v.w))), heights = images.map(v => Math.max(1, Math.round(v.h * w / v.w))), h = heights.reduce((a, b) => a + b, 0);
  if (h > 8192) { const scale = 8192 / h; w = Math.max(64, Math.round(w * scale)); heights = heights.map(v => Math.max(1, Math.round(v * scale))); h = heights.reduce((a, b) => a + b, 0); }
  return { w, h };
}
/** 逐笔调用宿主提供的同一严格生成入口；任一失败立即抛出，已产图片保留，不重试或换服务。 */
export async function runAgentNativeStages(kind: AgentNativeStageKind, data: Record<string, unknown>, ports: AgentNativeStagePorts): Promise<{ outputs: AgentNativeStageImage[]; facts: AgentNativeStageFacts; summary: string; patch: Record<string, unknown> }> {
  const check = () => { ports.signal?.throwIfAborted(); ports.assertCurrent(); }, update = (patch: Record<string, unknown>) => { check(); ports.update(patch); };
  check();
  const prepared = prepareAgentNativeStages(kind, data, ports.texts), current = { ...data, ...prepared }, outputs: AgentNativeStageImage[] = [], continuityRequests: NonNullable<AgentNativeStageFacts['continuityRequests']> = [];
  const maxReferences = ports.maxReferences ?? 8;
  if (!Number.isSafeInteger(maxReferences) || maxReferences < 0) throw Error('当前绘画模型参考图上限无效');
  if (kind === 'charCard' && !same(ports.confirmedSelection, data.deliverables)) throw Error('请先在角色卡节点确认素材勾选，再点击“已确认素材”继续；勾选变化后需要重新确认');
  if (kind === 'ecomImage' && (data.mode ?? 'product') === 'product' && !ports.images[0]) throw Error('电商长图产品模式缺少产品参考图');
  if (kind === 'ecomImage' && maxReferences < ((data.mode ?? 'product') === 'product' ? 2 : 1)) throw Error('当前绘画模型不能同时保留接缝和产品参考，请选择支持所需参考图数量的模型后重新规划');
  if (kind === 'storyboard' && new Set(ports.images).size + 1 > maxReferences) throw Error('当前绘画模型不能完整接收原素材和分镜风格参考，请先调整参考图数量');
  if (kind === 'charCard') {
    const refs = Array.isArray(data.genRefs) ? data.genRefs as string[] : ports.images.slice(0, 1);
    if (new Set(refs).size + ((data.deliverables as string[]).length > 1 ? 1 : 0) > Math.min(6, maxReferences)) throw Error('当前绘画模型不能完整接收角色素材与外貌参考，请先调整参考图数量');
  }
  update({ ...prepared, status: 'running', productionReady: false, progress: '准备逐项生成…' });
  const generate = async (request: AgentNativeStageRequest) => { check(); const value = await ports.generate(request); check(); if (!imageOkay(value)) throw Error('模型没有返回可读取的图片输出，已停止后续生成'); outputs.push(value); return value; };
  let patch: Record<string, unknown>;
  if (kind === 'storyboard') {
    const shots = (prepared.shots as StoryShot[]).map(s => ({ ...s })); let anchor: string | undefined;
    for (const [index, shot] of shots.entries()) {
      update({ progress: `生成第${index + 1}/${shots.length}镜…` });
      const refs = [...new Set([...ports.images, ...(anchor ? [anchor] : [])])], prompt = [[data.style, data.tone].filter(Boolean).join('，'), shot.prompt, shot.line ? `对白：${shot.line}` : ''].filter(Boolean).join('\n');
      const out = await generate({ ...params(data), prompt, refs, slot: `shot:${index}` }); shots[index] = { ...shot, img: out.src }; anchor ??= out.src; update({ shots: [...shots] });
    }
    patch = { shots };
  } else if (kind === 'ecomImage') {
    const analysis = prepared.analysis as EcomAnalysis, slides = (prepared.slides as EcomSlide[]).map(s => ({ ...s })), productImg = ports.images[0], mode = data.mode ?? 'product'; let anchor: string | undefined, previous: string | undefined;
    const edge = ports.edge ?? (await import('../ecomContinuity')).ecomEdge;
    for (const [index, slide] of slides.entries()) {
      update({ progress: `生成切片${index + 1}/${slides.length}：${slide.title}…` });
      const strip = previous ? await edge(previous, 'bottom') : undefined; check();
      // 与原ecomRefs顺序一致：接缝优先、上一片/首片风格参考在中、产品图保留在末位。
      const refs = [...new Set([strip, previous, anchor].filter((s): s is string => !!s))].slice(0, maxReferences - (mode === 'product' && productImg ? 1 : 0));
      if (mode === 'product' && productImg && !refs.includes(productImg)) refs.push(productImg);
      const prompt = enrichEcom(slide, analysis, refs.length > 0) + '\n' + ecomContinuityPrompt(slides, index, refs, strip);
      // 只保存引用角色和真实请求提示词摘要，避免把接缝裁条编码和长提示词重复塞入总控上下文。
      const edgeRole = strip ? `edge:${index - 1}:bottom` : undefined;
      const referenceRoles = refs.map(src => src === strip ? edgeRole! : src === productImg ? 'product:0' : `slice:${slides.findIndex(s => s.img === src)}`);
      continuityRequests.push({ slot: `slice:${index}`, promptSha256: await sha256(prompt), referenceRoles, ...(edgeRole ? { edgeRole } : {}) }); check();
      const out = await generate({ ...params(data), prompt, refs, slot: `slice:${index}` }); slides[index] = { ...slide, img: out.src, refs }; anchor ??= out.src; previous = out.src; update({ slides: [...slides] });
    }
    update({ progress: '拼接连续长图…' });
    const stitched = ports.stitch ? await ports.stitch(outputs.map(o => o.src)) : await (async () => { const value = await (await import('../stitchCanvas')).stitchVertical(outputs.map(o => o.src), { width: 'min', gap: 0, capHeight: 8192 }); return { src: value.dataUrl, w: value.w, h: value.h }; })(); check();
    if (!imageOkay(stitched)) throw Error('长图拼接没有得到可读取的图片输出');
    const expected = agentNativeStitchSize(outputs); if (stitched.w !== expected.w || stitched.h !== expected.h) throw Error('最终长图尺寸与切片和拼接规则不一致'); outputs.push(stitched); patch = { analysis, slides, result: stitched.src };
  } else {
    const selected = [...data.deliverables as CharDeliverable[]], results: Partial<Record<CharDeliverable, string[]>> = {}, prompts = prepared.prompts as CharCardData['prompts']; let anchor: string | undefined;
    for (const [index, key] of selected.entries()) {
      update({ progress: `生成${DELIV_LABEL[key]}（${index + 1}/${selected.length}）…` });
      const refs = [...new Set([...(Array.isArray(data.genRefs) ? data.genRefs as string[] : ports.images.slice(0, 1)), ...(anchor ? [anchor] : [])])].slice(0, 6);
      const out = await generate({ ...params(data), prompt: enrichChar(current, key, prompts[key]!, ports.texts), refs, slot: key }); anchor ??= out.src; results[key] = [out.src]; update({ results: { ...results } });
    }
    patch = { ...prepared, results };
  }
  const count = kind === 'storyboard' ? Number(data.count) : kind === 'ecomImage' ? Number(data.sliceCount) + 1 : (data.deliverables as string[]).length;
  const facts: AgentNativeStageFacts = { kind, expectedCount: count, actualCount: outputs.length, countPassed: outputs.length === count, sourcePassed: true, outputs: outputs.map(({ src, w, h }) => ({ src, w, h })), ...(kind === 'charCard' ? { selection: [...data.deliverables as string[]], selectionPassed: true } : {}), ...(kind === 'ecomImage' ? { continuityRequests, continuityPassed: true, stitchedPassed: true } : {}) };
  const summary = kind === 'storyboard' ? `Agent按正文生成了${data.count}镜，每镜1张图` : kind === 'ecomImage' ? `Agent生成了${data.sliceCount}个连续切片，并拼接成长图` : `Agent按确认的勾选生成了${outputs.length}种角色素材`;
  const final = { ...patch, status: 'done', progress: undefined, productionReady: true, agentSummary: summary, multiStepFacts: facts }; update(final); return { outputs, facts, summary, patch: final };
}
/** 审核时从原正文重建计划，再重新解码每份文件；不直接信任生成时的“通过”。 */
export async function inspectAgentNativeStages(kind: AgentNativeStageKind, data: Record<string, unknown>, ports: { texts: string[]; readImage: (src: string) => Promise<{ w: number; h: number } | null | undefined>; assertCurrent?: () => void; signal?: AbortSignal }): Promise<{ multiStepFacts: AgentNativeStageFacts }> {
  const check = () => { ports.signal?.throwIfAborted(); ports.assertCurrent?.(); }, prepared = prepareAgentNativeStages(kind, data, ports.texts), paths = agentNativeStageOutputPaths(kind, data), outputs: AgentNativeStageFacts['outputs'] = [];
  for (const src of paths) { check(); const dimensions = await ports.readImage(src); check(); outputs.push({ src, w: dimensions?.w ?? 0, h: dimensions?.h ?? 0 }); }
  const expected = kind === 'storyboard' ? Number(data.count) : kind === 'ecomImage' ? Number(data.sliceCount) + 1 : (data.deliverables as string[]).length;
  let sourcePassed = false, selectionPassed: boolean | undefined, continuityPassed: boolean | undefined, stitchedPassed: boolean | undefined;
  if (kind === 'storyboard') sourcePassed = same((data.shots as StoryShot[] | undefined)?.map(({ img: _img, ...s }) => s), prepared.shots);
  else if (kind === 'ecomImage') {
    sourcePassed = same((data.slides as EcomSlide[] | undefined)?.map(({ img: _img, refs: _refs, ...s }) => s), prepared.slides) && same(data.analysis, prepared.analysis);
    const slides = data.slides as EcomSlide[], prior = data.multiStepFacts as AgentNativeStageFacts | undefined, requests = prior?.continuityRequests;
    continuityPassed = !!slides?.length && slides.every((s, i) => !!s.entryEdge && !!s.exitEdge && (!i || s.entryEdge === slides[i - 1].exitEdge)) && !!requests && requests.length === slides.length;
    if (continuityPassed && requests) for (const [i, request] of requests.entries()) {
      check(); const validRoles = ['product:0', ...(i ? [`edge:${i - 1}:bottom`, `slice:${i - 1}`, 'slice:0'] : [])];
      const rolesOkay = Array.isArray(request.referenceRoles) && new Set(request.referenceRoles).size === request.referenceRoles.length && request.referenceRoles.every(r => validRoles.includes(r))
        && (!i || request.edgeRole === `edge:${i - 1}:bottom` && request.referenceRoles[0] === request.edgeRole) && ((data.mode ?? 'product') !== 'product' || request.referenceRoles.includes('product:0'));
      const expectedPrompt = rolesOkay ? enrichEcom(slides[i], prepared.analysis as EcomAnalysis, request.referenceRoles.length > 0) + '\n' + ecomContinuityPrompt(slides, i, request.referenceRoles, request.edgeRole) : '';
      if (request.slot !== `slice:${i}` || !rolesOkay || request.promptSha256 !== await sha256(expectedPrompt)) continuityPassed = false; check();
    }
    if (outputs.length === expected && outputs.every(o => imageOkay(o))) { const size = agentNativeStitchSize(outputs.slice(0, -1)), last = outputs[outputs.length - 1]; stitchedPassed = last.w === size.w && last.h === size.h; } else stitchedPassed = false;
  } else {
    sourcePassed = same(data.profile, prepared.profile) && same(data.prompts, prepared.prompts);
    const selection = data.deliverables as string[], prior = data.multiStepFacts as AgentNativeStageFacts | undefined, results = data.results as Record<string, unknown> | undefined;
    selectionPassed = !!prior && same(prior.selection, selection) && !!results && Object.keys(results).length === selection.length && selection.every(k => Array.isArray(results[k]) && (results[k] as unknown[]).length === 1 && typeof (results[k] as unknown[])[0] === 'string');
  }
  return { multiStepFacts: { kind, expectedCount: expected, actualCount: outputs.length, countPassed: outputs.length === expected && outputs.every(o => imageOkay(o)), sourcePassed, outputs, ...(kind === 'charCard' ? { selection: [...data.deliverables as string[]], selectionPassed } : {}), ...(kind === 'ecomImage' ? { continuityPassed, stitchedPassed } : {}) } };
}
