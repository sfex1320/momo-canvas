import { structuredTextSvg, validateStructuredTextLayer, type StructuredTextLayer } from './structured/text';
/** I3 持久化与受控绘制合同；不改变 I1 算法，不保存可重算的逐段文字。 */
import {structuredColorOptions} from './smartConfig';
import type { DrawingPath, FitPath, StructuredRedrawResult } from './structured/types';
import type { StructureCorrection, PartRef } from './structured/types';
import { validateStructureCorrections } from './structured/corrections';
import { validateManualEdits, type ManualGeometry } from './structured/manual';
import type { PartAdjustments, PartMask, ComputeDevice, ComputeReport } from './structured/types';
import {drawingPaints} from './structured/render';
import {validateGradient} from './structured/gradientPaint';
import type {GradientFill,StructuredOptions,StructureOptimization} from './structured/types';
import {paintGroups,partGroupId} from './structured/svgObjects';
import {STRUCTURED_STAGES,type StructuredTimings} from './structured/types';

export type CompactAnchor = [number, number, number | null, number | null, number | null, number | null, number | null];
export type CompactPath = { id: string; role: string; closed: boolean; anchors: CompactAnchor[]; segments: ('line' | 'curve')[]; subpaths: { closed: boolean; anchors: CompactAnchor[]; segments: ('line' | 'curve')[] }[]; over: string[]; under: string[]; connectedTo?: string };
export type PartPaint = { d: string; fill: string; stroke: string; width: number; gradient?:GradientFill; compound?:boolean; fillRule?:'nonzero' };
export type CompactPart = { id: string; name: string; z: number; parentId: string | null; semantic: boolean; anchors: number; paths: CompactPath[]; paints: PartPaint[]; notes: string[]; crossings: { upper: number; strokes: number[]; basis: string }[]; reference?: PartRef & { bbox: number[] }; sourcePartId?:string };
export type StructuredCandidate = {
  textLayer?:StructuredTextLayer;
  textNotice?:string;
  optimization?:StructureOptimization;
  compute?: ComputeReport;
  timings?: StructuredTimings;
  manualEdits?: Record<string,ManualGeometry>;
  manualCanvas?: [number,number];
  adjustments?: PartAdjustments;
  refitMetrics?: Record<string, {maxDeviation:number;coreMissing:number;coreExtra:number;coreBlackPixels:number;coreColorPixels:number}>;
  replay?: { fingerprint:string; masks:(Omit<PartMask,'mask'> & {runs:number[]})[] };
  semantic?: boolean; modelVersion?: string;
  schemaVersion: 1; parts: CompactPart[]; paper: string;
  plan: { lower: string; upper: string; basis: string }[];
  metrics: { anchors: number; shoelaces: number; coreMissing: number; coreExtra: number; totalMs: number; coreBlackPixels?: number; coreColorPixels?: number };
  options: StructuredOptions & { tolerance: number }; corrections: StructureCorrection[]; offsets: Record<string, [number, number]>;
};
export const STRUCTURED_CANDIDATE_LIMIT = 5 * 1024 * 1024;
const escape = (s: string) => s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
const fit = (p: FitPath) => ({ closed: p.closed, anchors: p.anchors.map(a => [a.position[0], a.position[1], a.type === 'corner' ? a.angle ?? 0 : null, a.handleIn?.[0] ?? null, a.handleIn?.[1] ?? null, a.handleOut?.[0] ?? null, a.handleOut?.[1] ?? null] as CompactAnchor), segments: p.segments.map(s => s.type) });
export function compactResultParts(result: StructuredRedrawResult): CompactPart[] {
  return result.parts.map(p => {
    const source = result.plan.parts.find(s => s.id === p.id)!;
    const paints = drawingPaints(source,result.plan.options.layering).map(({d,fill,stroke,width,gradient,compound,fillRule})=>({d,fill,stroke,width,...(gradient?{gradient}:{}),...(compound?{compound:true}:{}),...(fillRule?{fillRule}:{})}));
    const box = source.detection?.box;
    return { id: p.id, name: p.name, z: p.z, parentId: p.parentId, semantic: p.semantic, anchors: p.anchors, paints,...(source.sourcePartId?{sourcePartId:source.sourcePartId}:{}),
      ...(box ? {reference:{part:source.part,near:[(box[0]+box[2])/2,(box[1]+box[3])/2] as [number,number],bbox:[...box]}} : {}),
      paths: source.paths.map((path: DrawingPath) => ({ id: path.id, role: path.role, ...fit(path), subpaths: (path.subpaths ?? []).map(fit), over: path.over ?? [], under: path.under ?? [], ...(path.jointLower?{connectedTo:path.jointLower}:{}) })),
      notes: source.semanticNotes, crossings: source.crossings.map(c => ({ upper: c.upperStroke, strokes: c.strokeIds, basis: c.basis })) };
  });
}
export function compactStructuredResult(result: StructuredRedrawResult, tolerance: number): StructuredCandidate {
  const {compute:_,...timings}=result.timings;
  return validateStructured({ ...(result.plan.textNotice?{textNotice:result.plan.textNotice}:{}), ...(result.plan.textLayer?{textLayer:result.plan.textLayer}:{}), ...(result.optimization?{optimization:result.optimization}:{}), schemaVersion: 1, timings, parts:disambiguateParts(compactResultParts(result)), paper: result.plan.transparent||result.plan.options.gradient==='auto'||result.plan.options.layering==='stacked' ? 'none' : result.plan.palette[result.plan.white].hex,
    plan: result.plan.layers.accepted.map(l => ({ lower: l.lower, upper: l.upper, basis: l.basis })),
    metrics: { anchors: result.metrics.anchors.total, shoelaces: result.metrics.shoelaceStrokes, coreMissing: result.metrics.core.coreMissingBlackPixels, coreExtra: result.metrics.core.coreExtraBlackPixels, coreBlackPixels:result.metrics.core.coreBlackPixels,coreColorPixels:result.metrics.core.coreColorPixels,totalMs: result.timings.total }, ...(result.timings.compute?{compute:result.timings.compute}:{}), options: { tolerance,structureOptimize:result.optimization?'auto':'off',...Object.fromEntries(['colorCount','gradient','layering','partEngine','partVisionModelId','structureOptimize','textMode'].filter(k=>result.plan.options[k as keyof StructuredOptions]!==undefined).map(k=>[k,result.plan.options[k as keyof StructuredOptions]])),...(result.plan.options.computeDevice?{computeDevice:result.plan.options.computeDevice}:{}) }, corrections: result.plan.structureCorrections??[], offsets: {} });
}

export function validatePartAdjustments(value:unknown,partIds:string[]):PartAdjustments {
  const fail=():never=>{throw Error('结构化草稿无效：调节部件不存在、字段无效，或容差/平滑度越界（0.3–3px、0–100）');};
  const plain=(v:unknown)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
  if(!plain(value))return fail();
  const result:PartAdjustments={};
  for(const key of Reflect.ownKeys(value as object)){
    const d=Object.getOwnPropertyDescriptor(value,key)!;
    if(typeof key!=='string'||['__proto__','constructor','prototype'].includes(key)||!partIds.includes(key)||!d.enumerable||!('value'in d)||!plain(d.value))return fail();
    const own=Reflect.ownKeys(d.value),fields=Object.getOwnPropertyDescriptors(d.value);
    if(own.length!==2||!own.includes('tolerance')||!own.includes('smoothing')||own.some(k=>typeof k!=='string'||!fields[k].enumerable||!('value'in fields[k])))return fail();
    const tolerance=fields.tolerance.value,smoothing=fields.smoothing.value;
    if(typeof tolerance!=='number'||!Number.isFinite(tolerance)||tolerance<.3||tolerance>3||typeof smoothing!=='number'||!Number.isFinite(smoothing)||smoothing<0||smoothing>100)return fail();
    result[key]={tolerance,smoothing};
  }
  return result;
}

/** 精确字段白名单：未知版本/键、坏坐标/路径、悬空引用一律抛出可显示原因。 */
export function validateStructured(value: unknown, width?:number, height?:number): StructuredCandidate {
  const fail = (why: string): never => { throw Error(`结构化草稿无效：${why}`); };
  let nodes = 0;
  const active = new Set<object>();
  const jsonTree = (v: unknown, depth = 0): void => {
    if (++nodes > 1_000_000 || depth > 32) fail('JSON结构超限');
    if (v === null || typeof v === 'string' || typeof v === 'boolean' || typeof v === 'number' && Number.isFinite(v)) return;
    if (!v || typeof v !== 'object' || active.has(v)) fail('必须为有限JSON树');
    const object = v as object, array = Array.isArray(object), proto = Object.getPrototypeOf(object);
    if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) fail('不支持的对象类型');
    active.add(object);
    for (const key of Reflect.ownKeys(object)) {
      if (array && key === 'length') continue;
      const d = Object.getOwnPropertyDescriptor(object,key)!;
      if (typeof key !== 'string' || !d.enumerable || !('value' in d) || ['__proto__','prototype','constructor'].includes(key)) fail('含未知字段或访问器');
      if (array && (!/^(0|[1-9]\d*)$/.test(String(key)) || Number(key) >= (object as unknown[]).length)) fail('数组含未知字段');
      jsonTree(d.value,depth+1);
    }
    active.delete(object);
  };
  jsonTree(value);
  let bytes: number;
  try { bytes = new TextEncoder().encode(JSON.stringify(value)).byteLength; } catch { return fail('必须为JSON数据'); }
  if (bytes > STRUCTURED_CANDIDATE_LIMIT) fail('单候选超过5MB，请降低细节');
  const record = (v: unknown, keys?: string[]): Record<string, unknown> => {
    if (!v || typeof v !== 'object' || Array.isArray(v) || ![Object.prototype, null].includes(Object.getPrototypeOf(v))) return fail('须为普通对象');
    const descriptors = Object.getOwnPropertyDescriptors(v), own = Reflect.ownKeys(v);
    if (own.some(k => typeof k !== 'string' || !descriptors[k].enumerable || !('value' in descriptors[k]) || ['__proto__','constructor','prototype'].includes(k))) fail('含不支持字段或访问器');
    if (keys && (own.length !== keys.length || keys.some(k => !Object.prototype.hasOwnProperty.call(v, k)))) fail(`字段不认识或缺失（应为 ${keys.join('、')}）`);
    return v as Record<string, unknown>;
  };
  const arr = (v: unknown): unknown[] => Array.isArray(v) && v.length <= 50000 && Object.keys(v).length === v.length ? v : fail('数组无效或超限');
  const num = (v: unknown): number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e9 ? v : fail('数值不是有限坐标');
  const count = (v: unknown): number => Number.isInteger(num(v)) && (v as number) >= 0 ? v as number : fail('计数无效');
  const str = (v: unknown): string => typeof v === 'string' && v.length < 2_000_000 ? v : fail('文字无效');
  const id = (v: unknown): string => /^[\w.-]{1,160}$/.test(str(v)) ? v as string : fail('标识无效');
  const color = (v: unknown): string => /^(?:#[\da-fA-F]{6}|none)$/.test(str(v)) ? v as string : fail('颜色无效');
  const strings = (v: unknown) => arr(v).map(str);
  const boolean = (v: unknown) => typeof v === 'boolean' ? v : fail('布尔值无效');
  const geometry = (v: unknown) => {
    const p = record(v, ['closed','anchors','segments']);
    return { closed: boolean(p.closed), anchors: arr(p.anchors).map(a => {
      const row = arr(a); if (row.length !== 7) fail('锚点必须为7项');
      row.forEach((n, i) => { if (i < 2 || n !== null) num(n); });
      if ((row[3] === null) !== (row[4] === null) || (row[5] === null) !== (row[6] === null)) fail('手柄坐标不完整');
      return row.slice() as CompactAnchor;
    }), segments: arr(p.segments).map(s => s === 'line' || s === 'curve' ? s : fail('未知分段类型')) };
  };
  const s = record(value, ['schemaVersion','parts','paper','plan','metrics','options','corrections','offsets',...['timings','optimization','compute','semantic','modelVersion','adjustments','refitMetrics','replay','manualEdits','manualCanvas','textLayer','textNotice'].filter(k=>value && typeof value==='object' && k in value)]);
  const detection = {...(s.semantic!==undefined?{semantic:boolean(s.semantic)}:{}),...(s.modelVersion!==undefined?{modelVersion:str(s.modelVersion)}:{})};
  if(s.textNotice!==undefined){if(typeof s.textNotice!=='string'||s.textNotice.length>400)fail('文字状态无效');Object.assign(detection,{textNotice:s.textNotice});}
  if(s.textLayer!==undefined)Object.assign(detection,{textLayer:validateStructuredTextLayer(s.textLayer,width,height)});
  if(s.optimization!==undefined){
    const raw=record(s.optimization),o=record(raw,['before','after','revertedObjects','elapsedMs','tolerance','attempts','active',...['alternate','failure'].filter(k=>k in raw)]);
    const measure=(v:unknown)=>{const m=record(v,['objects','anchors','mae']);if(num(m.mae)<0)fail('优化色差无效');return {objects:count(m.objects),anchors:count(m.anchors),mae:num(m.mae)};};
    const failure=o.failure===undefined?undefined:str(o.failure);let alternate:StructureOptimization['alternate'];
    if(failure!==undefined){if(!failure.trim()||failure.length>400||o.active!=='before'||o.alternate!==undefined)fail('优化失败记录无效');}
    else {
      const a=record(o.alternate,['encoding','data','rawBytes','bytes']),rawBytes=count(a.rawBytes),compressedBytes=count(a.bytes),data=str(a.data);
      if(a.encoding!=='gzip-base64'||rawBytes<1||rawBytes>STRUCTURED_CANDIDATE_LIMIT||compressedBytes<1||compressedBytes>STRUCTURED_CANDIDATE_LIMIT||data.length!==Math.ceil(compressedBytes/3)*4||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data))fail('优化压缩快照无效');
      alternate={encoding:'gzip-base64',data,rawBytes,bytes:compressedBytes};
    }
    if(!['before','after'].includes(str(o.active))||num(o.elapsedMs)<0||num(o.tolerance)<.3||num(o.tolerance)>8||count(o.attempts)<1)fail('优化记录无效');
    Object.assign(detection,{optimization:{before:measure(o.before),after:measure(o.after),revertedObjects:count(o.revertedObjects),elapsedMs:num(o.elapsedMs),tolerance:num(o.tolerance),attempts:count(o.attempts),active:o.active,...(failure!==undefined?{failure}:{alternate})}});
  }
  if (s.schemaVersion !== 1) fail('不支持此版本');
  const parts = arr(s.parts).map(v => {
    const p = record(v, ['id','name','z','parentId','semantic','anchors','paths','paints','notes','crossings',...['reference','sourcePartId'].filter(k=>v&&typeof v==='object'&&k in v)]);
    let reference: CompactPart['reference'];
    if(p.reference!==undefined){const r=record(p.reference,['part','near','bbox']),near=arr(r.near).map(num),bbox=arr(r.bbox).map(num);if(near.length!==2||bbox.length!==4||bbox[0]>=bbox[2]||bbox[1]>=bbox[3])fail('检测框无效');reference={part:str(r.part),near:near as [number,number],bbox};}
    return { id: id(p.id), name: str(p.name), z: count(p.z), parentId: p.parentId === null ? null : id(p.parentId), semantic: boolean(p.semantic), anchors: count(p.anchors), notes: strings(p.notes),...(reference?{reference}:{}),...(p.sourcePartId!==undefined?{sourcePartId:id(p.sourcePartId)}:{}),
      paints: arr(p.paints).map(v => { const paint = record(v, ['d','fill','stroke','width',...['gradient','compound','fillRule'].filter(k=>v&&typeof v==='object'&&k in v)]); const d = str(paint.d); if (!d || !/^[MmLlHhVvCcSsQqTtAaZz\deE+.,\s-]+$/.test(d)) fail('绘制路径含未知内容'); if (num(paint.width) < 0) fail('负线宽'); if(paint.fillRule!==undefined&&paint.fillRule!=='nonzero')fail('未知复合填充规则'); return { d, fill: color(paint.fill), stroke: color(paint.stroke), width: num(paint.width),...(paint.gradient!==undefined?{gradient:validateGradient(paint.gradient)}:{}),...(paint.compound!==undefined?{compound:boolean(paint.compound)}:{}),...(paint.fillRule!==undefined?{fillRule:'nonzero' as const}:{}) }; }),
      paths: arr(p.paths).map(v => { const path = record(v, ['id','role','closed','anchors','segments','subpaths','over','under',...(v&&typeof v==='object'&&'connectedTo' in v?['connectedTo']:[])]); if (!['silhouette','face','base-face','detail','shoelace','lace','occlusion-silhouette','occlusion-face','joint-rim','joint-face'].includes(str(path.role))) fail('未知路径角色'); return { id: id(path.id), role: str(path.role), ...geometry({closed:path.closed,anchors:path.anchors,segments:path.segments}), subpaths: arr(path.subpaths).map(geometry), over: strings(path.over), under: strings(path.under),...(path.connectedTo!==undefined?{connectedTo:id(path.connectedTo)}:{}) }; }),
      crossings: arr(p.crossings).map(v => { const c = record(v, ['upper','strokes','basis']); return { upper: count(c.upper), strokes: arr(c.strokes).map(count), basis: str(c.basis) }; }) };
  });
  const ids = new Set(parts.map(p => p.id));
  if (!parts.length || ids.size !== parts.length || parts.some(p => p.parentId !== null && (!ids.has(p.parentId)||(p.reference?.part==='鞋带'||p.paths.some(path=>path.role==='lace'))&&p.z<=(parts.find(q=>q.id===p.parentId)?.z??Infinity)) || p.paths.some(path=>path.connectedTo&&!ids.has(path.connectedTo)))) fail('部件为空、重复或父级缺失');
  const offsets: StructuredCandidate['offsets'] = {};
  for (const [key, v] of Object.entries(record(s.offsets))) { if (!ids.has(key)) fail('偏移部件不存在'); const pair = arr(v); if (pair.length !== 2) fail('偏移必须为二维'); offsets[key] = [num(pair[0]), num(pair[1])]; }
  const m=record(s.metrics),metrics = record(s.metrics, ['anchors','shoelaces','coreMissing','coreExtra','totalMs',...['coreBlackPixels','coreColorPixels'].filter(k=>k in m)]), options = record(s.options, ['tolerance',...['computeDevice','colorCount','gradient','layering','partEngine','partVisionModelId','structureOptimize','textMode'].filter(k=>k in record(s.options))]);
  structuredColorOptions(options);
  if(options.textMode!==undefined&&options.textMode!=='font'&&options.textMode!=='trace')fail('文字方式无效');
  if((options.textMode==='font')!==(s.textLayer!==undefined))fail('文字方式与文字层不一致');
  if(options.colorCount!==undefined&&(!Number.isInteger(options.colorCount)||num(options.colorCount)<2||num(options.colorCount)>32))fail('颜色数必须为2–32的整数');
  if(options.gradient!==undefined&&!['off','auto'].includes(str(options.gradient)))fail('渐变选项无效');
  if(options.layering!==undefined&&!['cutout','stacked'].includes(str(options.layering)))fail('孔洞叠放选项无效');
  if(options.computeDevice!==undefined&&!['auto','gpu','cpu'].includes(str(options.computeDevice)))fail('未知计算设备');
  if(s.compute!==undefined){const c=record(s.compute);record(c,['device',...['reason','renderer'].filter(k=>k in c)]);if(!['CPU','GPU'].includes(str(c.device)))fail('未知实际设备');Object.assign(detection,{compute:{device:c.device,...(c.reason!==undefined?{reason:str(c.reason).slice(0,400)}:{}),...(c.renderer!==undefined?{renderer:str(c.renderer).slice(0,400)}:{})}});}
  if(s.timings!==undefined){
    const t=record(s.timings),numeric=[...STRUCTURED_STAGES,'total',...['rasterMs','coreMs','pixelMetricsMs'].filter(k=>k in t)];record(t,[...numeric,...('parallelFit' in t?['parallelFit']:[])]);
    const timings=Object.fromEntries(numeric.map(k=>{const value=num(t[k]);if(value<0)fail('阶段用时不能为负');return [k,value];})) as unknown as StructuredTimings;
    if(t.parallelFit!==undefined){const p=record(t.parallelFit);record(p,['mode',...['threads','reason'].filter(k=>k in p)]);if(!['serial','parallel','serial-fallback'].includes(str(p.mode)))fail('未知几何调度');if(p.threads!==undefined&&(count(p.threads)<1||count(p.threads)>16))fail('几何线程越界');timings.parallelFit={mode:p.mode as NonNullable<StructuredTimings['parallelFit']>['mode'],...(p.threads!==undefined?{threads:count(p.threads)}:{}),...(p.reason!==undefined?{reason:str(p.reason).slice(0,400)}:{})};}
    Object.assign(detection,{timings});
  }
  if (![0.5,1,1.5].includes(num(options.tolerance))) fail('未知细节');
  const corrections=copyStructureCorrections(s.corrections);
  const adjustments=s.adjustments===undefined?{}:validatePartAdjustments(s.adjustments,[...ids]);
  const refitMetrics:NonNullable<StructuredCandidate['refitMetrics']>={};
  if(s.refitMetrics!==undefined)for(const [key,v] of Object.entries(record(s.refitMetrics))){
    if(!ids.has(key))fail('质量部件不存在');const m=record(v,['maxDeviation','coreMissing','coreExtra','coreBlackPixels','coreColorPixels']);
    if(num(m.maxDeviation)<0)fail('偏差不能为负');
    refitMetrics[key]={maxDeviation:num(m.maxDeviation),coreMissing:count(m.coreMissing),coreExtra:count(m.coreExtra),coreBlackPixels:count(m.coreBlackPixels),coreColorPixels:count(m.coreColorPixels)};
    if(refitMetrics[key].coreMissing>refitMetrics[key].coreBlackPixels||refitMetrics[key].coreExtra>refitMetrics[key].coreColorPixels)fail('部件质量计数超出分母');
  }
  let replay:StructuredCandidate['replay'];
  if(s.replay!==undefined){const r=record(s.replay,['fingerprint','masks']);if(!/^[a-f0-9]{64}$/.test(str(r.fingerprint)))fail('原几何指纹无效');
    const masks=arr(r.masks).map(v=>{const m=record(v);record(m,['label','score','bbox','runs',...('source' in m?['source']:[])]);
      const bbox=arr(m.bbox).map(num),runs=arr(m.runs).map(count);if(bbox.length!==4||bbox[0]<0||bbox[1]<0||bbox[0]>=bbox[2]||bbox[1]>=bbox[3]||!runs.length||runs.some((n,i)=>i>0&&n===0)||runs.reduce((n,v)=>n+v,0)<=0||runs.reduce((n,v)=>n+v,0)>16777216||num(m.score)<0||num(m.score)>1)fail('重建掩码无效');
      return {label:str(m.label),score:num(m.score),bbox,runs,...('source' in m?{source:str(m.source)}:{})};});
    if(masks.length>256)fail('重建掩码过量');replay={fingerprint:str(r.fingerprint),masks};
  }
  const plan = arr(s.plan).map(v => { const l = record(v, ['lower','upper','basis']); if (!ids.has(id(l.lower)) || !ids.has(id(l.upper))) fail('层序引用不存在'); return { lower: id(l.lower), upper: id(l.upper), basis: str(l.basis) }; });
  if (num(metrics.totalMs) < 0) fail('用时无效');
  if(s.manualEdits!==undefined){
    const size=arr(s.manualCanvas).map(num);if(size.length!==2||size.some(n=>!Number.isInteger(n)||n<=0||n>16777216)||(width!==undefined&&size[0]!==width)||(height!==undefined&&size[1]!==height))fail('手动编辑画布尺寸无效');
    const manualEdits=validateManualEdits(s.manualEdits,parts,size[0],size[1]);
    for(const part of parts)for(const path of part.paths)if(manualEdits[path.id]&&JSON.stringify(manualEdits[path.id])!==JSON.stringify({closed:path.closed,anchors:path.anchors,segments:path.segments,subpaths:path.subpaths}))fail('手动编辑与当前路径不一致');
    Object.assign(detection,{manualEdits,manualCanvas:size});
  }else if(s.manualCanvas!==undefined)fail('手动编辑画布缺少路径字典');
  Object.assign(detection,...(s.adjustments!==undefined?[{adjustments}]:[]),...(s.refitMetrics!==undefined?[{refitMetrics}]:[]),...(replay?[{replay}]:[]));
  return { schemaVersion: 1, ...detection, parts, paper: color(s.paper), plan, metrics: { anchors: count(metrics.anchors), shoelaces: count(metrics.shoelaces), coreMissing: count(metrics.coreMissing), coreExtra: count(metrics.coreExtra), totalMs: num(metrics.totalMs),...Object.fromEntries(['coreBlackPixels','coreColorPixels'].filter(k=>k in metrics).map(k=>[k,count(metrics[k])])) }, options: { tolerance: num(options.tolerance),...Object.fromEntries(['colorCount','gradient','layering','partEngine','partVisionModelId','structureOptimize','textMode'].filter(k=>options[k]!==undefined).map(k=>[k,options[k]])),...(options.computeDevice?{computeDevice:options.computeDevice as ComputeDevice}:{}) }, corrections, offsets };
}
export function structuredSvg(s: StructuredCandidate, width: number, height: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${s.paper==='none'?'':`<path id="背景纸张" data-element="背景纸张" fill="${s.paper}" d="M0,0L${width},0L${width},${height}L0,${height}Z"/>`}${s.parts.slice().sort((a,b)=>a.z-b.z).map(p => `<g id="${escape(partGroupId(p.name,p.id))}" data-part-id="${p.id}" data-part="${escape(p.name)}" data-z="${p.z}">${paintGroups(p.paints,p.id,s.offsets[p.id])}</g>`).join('')}${s.textLayer?structuredTextSvg(s.textLayer):''}</svg>`;
}
/** 只保存另一个版本的 gzip 正文，禁止把两套未压缩路径写进草稿。 */
export async function packStructureSnapshot(candidate:StructuredCandidate):Promise<NonNullable<StructureOptimization['alternate']>> {
  const {optimization:_,...body}=candidate,raw=new TextEncoder().encode(JSON.stringify(body));
  if(raw.length>STRUCTURED_CANDIDATE_LIMIT)throw Error('优化前快照超过5MB');
  const stream=new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip')),bytes=new Uint8Array(await new Response(stream).arrayBuffer());
  let binary='';for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return {encoding:'gzip-base64',data:btoa(binary),rawBytes:raw.length,bytes:bytes.length};
}
/** 解压有硬上限；切换只回放已验收的路径，主色与几何不再运行。 */
export async function switchStructureOptimization(raw:StructuredCandidate,active:'before'|'after'):Promise<StructuredCandidate> {
  const current=validateStructured(raw),optimization=current.optimization;if(!optimization||optimization.failure||!optimization.alternate||optimization.active===active)return current;
  const saved=optimization.alternate,binary=atob(saved.data),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
  if(bytes.length!==saved.bytes)throw Error('优化快照压缩长度不一致');
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>saved.rawBytes||size>STRUCTURED_CANDIDATE_LIMIT)throw Error('优化快照解压超限');chunks.push(value);}}finally{await reader.cancel();}
  if(size!==saved.rawBytes)throw Error('优化快照正文不完整');
  const decoded=new Uint8Array(size);let offset=0;for(const chunk of chunks){decoded.set(chunk,offset);offset+=chunk.length;}
  const body=JSON.parse(new TextDecoder().decode(decoded));if(body.optimization!==undefined)throw Error('优化快照不能嵌套');
  const next=validateStructured(body),alternate=await packStructureSnapshot(current);
  return validateStructured({...next,...(current.textLayer?{textLayer:current.textLayer,options:{...next.options,textMode:'font'}}:{}),optimization:{...optimization,active,alternate}});
}
/** 校对采用 I1b 原协议；白名单快照避免未知字段、访问器或过量输入进入草稿。 */
export function copyStructureCorrections(value: unknown, width=1e9, height=1e9): StructureCorrection[] {
  const fail=():never=>{throw Error('结构化人工校对无效：字段、数量或坐标越界');};
  const object=(v:unknown,keys:string[])=>{
    if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return fail();
    const ds=Object.getOwnPropertyDescriptors(v),own=Reflect.ownKeys(v);
    if(own.length!==keys.length||own.some(k=>typeof k!=='string'||!keys.includes(k)||!ds[k].enumerable||!('value' in ds[k])))return fail();
    return v as Record<string,unknown>;
  };
  const point=(v:unknown):[number,number]=>{if(!Array.isArray(v)||v.length!==2||!v.every(n=>typeof n==='number'&&Number.isFinite(n)))return fail();return [v[0],v[1]];};
  const ref=(v:unknown)=>{const r=object(v,['part','near']);if(typeof r.part!=='string'||r.part.length>200)return fail();return {part:r.part,near:point(r.near)};};
  if(!Array.isArray(value)||value.length>100)return fail();
  const result=value.map(v=>{
    const kind=v&&typeof v==='object'?Object.getOwnPropertyDescriptor(v,'kind')?.value:undefined;
    const optional=(keys:string[])=>keys.filter(k=>Object.getOwnPropertyDescriptor(v,k)!==undefined);
    const c=object(v,kind==='ownershipLine'?['kind','source','partA','partB','line','sideA']:kind==='paletteMerge'?['kind','source','from','into']:kind==='regionMerge'?['kind','source','box',...optional(['into','partial','mode'])]:['kind','source','shoe','box']);
    if(typeof c.source!=='string'||c.source.length>500)return fail();
    if(kind==='ownershipLine') {if(!Array.isArray(c.line)||c.line.length!==2)return fail();return {kind,source:c.source,partA:ref(c.partA),partB:ref(c.partB),line:[point(c.line[0]),point(c.line[1])],sideA:c.sideA} as StructureCorrection;}
    if(kind==='paletteMerge'){if(!Array.isArray(c.from)||c.from.length>256)return fail();return {kind,source:c.source,from:[...c.from],into:c.into} as StructureCorrection;}
    if(kind==='regionMerge'){if(!Array.isArray(c.box)||c.box.length!==4)return fail();return {kind,source:c.source,box:[...c.box],...('into' in c?{into:c.into}:{}),...('partial' in c?{partial:c.partial}:{}),...('mode' in c?{mode:c.mode}:{})} as StructureCorrection;}
    if(kind!=='laceRegion'||!Array.isArray(c.box)||c.box.length!==4)return fail();
    return {kind,source:c.source,shoe:ref(c.shoe),box:[...point(c.box.slice(0,2)),...point(c.box.slice(2,4))]} as StructureCorrection;
  });
  validateStructureCorrections(result,width,height);return result;
}
export function partBounds(p:CompactPart):[number,number,number,number] {
  if(p.reference)return p.reference.bbox as [number,number,number,number];
  const points=p.paths.flatMap(path=>[path,...path.subpaths].flatMap(g=>g.anchors));
  return [Math.min(...points.map(a=>a[0])),Math.min(...points.map(a=>a[1])),Math.max(...points.map(a=>a[0])),Math.max(...points.map(a=>a[1]))];
}
export function disambiguateParts(parts:CompactPart[]):CompactPart[] {
  return parts.map(p=>{const same=parts.filter(q=>q.name===p.name).sort((a,b)=>{const x=partBounds(a),y=partBounds(b);return (x[0]+x[2])-(y[0]+y[2])||a.id.localeCompare(b.id);});
    if(same.length<2)return p;const i=same.findIndex(q=>q.id===p.id);return {...p,name:same.length===2?`${p.name}（${i===0?'左':'右'}）`:`${p.name} ${i+1}`};});
}
/** 平均相邻点距在屏幕上达到16px才绘制编号；悬停信息始终可用。 */
export function anchorLabelsVisible(g:Pick<CompactPath,'anchors'|'closed'>,scale:number):boolean {
  const n=g.anchors.length,edges=n-(g.closed?0:1);if(edges<1)return true;
  let distance=0;for(let i=0;i<edges;i++){const a=g.anchors[i],b=g.anchors[(i+1)%n];distance+=Math.hypot(a[0]-b[0],a[1]-b[1]);}
  return distance/edges*scale>=16;
}
export type MoveHistory = { past: StructuredCandidate[]; future: StructuredCandidate[] };
function commitEdit(s:StructuredCandidate,next:StructuredCandidate,h:MoveHistory):StructuredCandidate {
  h.past.push(s);if(h.past.length>80)h.past.shift();h.future=[];return next;
}
export function commitPartRefit(s:StructuredCandidate,next:StructuredCandidate,h:MoveHistory):StructuredCandidate {
  return commitEdit(s,validateStructured(next),h);
}
export function commitPartMove(s: StructuredCandidate, id: string, offset: [number,number], history: MoveHistory): StructuredCandidate {
  if (!s.parts.some(p => p.id === id) || !offset.every(Number.isFinite)) throw Error('结构化移动部件或坐标无效');
  return commitEdit(s,{...s,offsets:{...s.offsets,[id]:offset}},history);
}
export function renameStructuredPart(s:StructuredCandidate,id:string,name:string,h:MoveHistory):StructuredCandidate {
  name=name.trim();if(!name||name.length>80)throw Error('部件名称须为1–80个字');
  if(!s.parts.some(p=>p.id===id))throw Error('找不到要改名的部件');
  if(s.parts.some(p=>p.id!==id&&p.name===name))throw Error('部件名称已存在，请换一个名称');
  if(s.parts.find(p=>p.id===id)!.name===name)return s;
  return commitEdit(s,{...s,parts:s.parts.map(p=>p.id===id?{...p,name}:p)},h);
}
export function reorderStructuredPart(s:StructuredCandidate,id:string,direction:'up'|'down',h:MoveHistory):StructuredCandidate {
  const ordered=s.parts.slice().sort((a,b)=>a.z-b.z),i=ordered.findIndex(p=>p.id===id),j=i+(direction==='up'?1:-1);
  if(i<0)throw Error('找不到要调层的部件');if(j<0||j>=ordered.length)return s;
  const a=ordered[i],b=ordered[j],z=new Map(s.parts.map(p=>[p.id,p.z]));z.set(a.id,b.z);z.set(b.id,a.z);
  for(const p of ordered)if(p.parentId&&(p.reference?.part==='鞋带'||p.paths.some(path=>path.role==='lace'))&&(z.get(p.id)!<=z.get(p.parentId)!))throw Error('鞋带必须位于其所属鞋之上，不能这样调层');
  return commitEdit(s,{...s,parts:s.parts.map(p=>({...p,z:z.get(p.id)!}))},h);
}
export function travelPartMove(s: StructuredCandidate, h: MoveHistory, direction: 'undo' | 'redo'): StructuredCandidate {
  const from=direction==='undo'?h.past:h.future,to=direction==='undo'?h.future:h.past,next=from.pop();
  if(!next)return s;to.push(s);return next;
}
export const hiddenPath=(p:CompactPath)=>p.role.startsWith('occlusion-');
const roleLabel = (role: string) => ({silhouette:'外轮廓',face:'面',detail:'内部笔触',stroke:'内部笔触',shoelace:'内部笔触',lace:'鞋带','occlusion-silhouette':'遮挡补全外轮廓','occlusion-face':'遮挡补全面','joint-rim':'连接处的黑边','joint-face':'连接处的白面'}[role] ?? role);
export function sortedPaths(p:CompactPart):CompactPath[] {
  const rank=(r:string)=>r==='silhouette'?0:r==='face'?1:['detail','shoelace','lace'].includes(r)?2:r.startsWith('joint-')?3:4;
  return p.paths.slice().sort((a,b)=>rank(a.role)-rank(b.role));
}
export function pathSummary(p: CompactPath,_part?:CompactPart,s?:StructuredCandidate): string {
  // compoundPath的主路径与subpaths[0]是同一几何，不能重复计数。
  const anchors=(p.subpaths.length?p.subpaths:[p]).flatMap(p=>p.anchors),corners=anchors.filter(a=>a[2]!==null);
  const lower=s&&p.connectedTo?[s.parts.find(part=>part.id===p.connectedTo)?.name].filter(Boolean):[];
  const label=p.role.startsWith('joint-')&&lower.length?`与${lower.join('、')}的连接处（${p.role==='joint-rim'?'黑边':'白面'}）`:roleLabel(p.role);
  return `${label}${hiddenPath(p)?'（不可见，移动部件时才会露出）':''}：${p.closed ? '闭合' : '开放'}路径，${anchors.length} 个点，${corners.length} 个转角${corners.length ? `（${corners.slice(0,8).map(a=>`${a[2]!.toFixed(0)}°`).join('、')}）` : ''}，${anchors.length-corners.length} 个平滑点`;
}
export function partSummary(s: StructuredCandidate, p: CompactPart): string {
  const connected=p.paths.map(path=>path.connectedTo).filter(Boolean);
  const upper=[...new Set(s.plan.filter(l=>l.upper===p.id&&(!connected.length||connected.includes(l.lower))).filter(l=>(s.parts.find(p=>p.id===l.lower)?.z??Infinity)<p.z).map(l=>s.parts.find(p=>p.id===l.lower)?.name).filter(Boolean))];
  const outlines=p.paths.filter(path=>path.role==='silhouette'),anchors=outlines.flatMap(path=>(path.subpaths.length?path.subpaths:[path]).flatMap(g=>g.anchors)),corners=anchors.filter(a=>a[2]!==null);
  const faces=p.paths.filter(path=>path.role==='face').length,strokes=p.paths.filter(path=>['detail','shoelace','lace'].includes(path.role)).length;
  return `${p.name}（第 ${p.z+1} 层${upper.length ? `，压在${upper.join('、')}上` : ''}）：外轮廓 ${outlines.length} 条，${anchors.length} 个点（${corners.length} 个转角${corners.length?' '+corners.map(a=>a[2]!.toFixed(0)+'°').join('/'):''}，${anchors.length-corners.length} 个平滑点）；面 ${faces} 块；内部笔触 ${strokes} 条。`;
}
export function pathInstructions(p: CompactPath): string[] {
  return (p.subpaths.length?p.subpaths:[p]).flatMap((g,gi)=>g.segments.map((kind,i)=>`${gi ? `子路径 ${gi} · ` : ''}P${i+1}→P${(i+1)%Math.max(1,g.anchors.length)+1} ${kind==='curve'?'曲线':'直线'}${g.anchors[i]?.[2] !== null && g.anchors[i]?.[2] !== undefined ? `，角点 ${g.anchors[i][2]!.toFixed(1)}°` : ''}`));
}
export function laceInstructions(p: CompactPath, part: CompactPart): string {
  const name=(id:string)=>`鞋带 #${Math.max(0,part.paths.filter(path=>path.role==='lace').findIndex(path=>path.id===id))+1}`;
  return `${name(p.id)}：${p.over.length ? `在 ${p.over.map(name).join('、')} 上方` : '无已记录的下层交叉'}；${p.under.length ? `在 ${p.under.map(name).join('、')} 下方` : '无已记录的上层交叉'}。${part.crossings.map(c=>`交叉根号 ${c.strokes.map(n=>`#${n+1}`).join('/')}，#${c.upper+1} 在上；依据：${c.basis}`).join('；') || '交叉关系未确定，不能视为像素连续证据'}。`;
}
export function structuredMarkdown(s: StructuredCandidate): string {
  const pathText=(path:CompactPath,p:CompactPart)=>`### ${pathSummary(path,p,s)}\n\n${path.role==='lace'?laceInstructions(path,p)+'\n\n':''}${pathInstructions(path).join('\n\n')}`;
  return `# 结构化重绘绘制说明\n\n状态：待复核${s.corrections.length?` · 含人工校对 ${s.corrections.length} 条`:''}\n\n${s.parts.slice().sort((a,b)=>b.z-a.z).map(p=>{
    const paths=sortedPaths(p),visible=paths.filter(path=>!hiddenPath(path)),hidden=paths.filter(hiddenPath);
    return `## ${p.name}\n\n${partSummary(s,p)}\n\n${s.offsets[p.id] ? `手动偏移：${s.offsets[p.id].join(', ')} px\n\n` : ''}${s.adjustments?.[p.id]?`已调节：容差 ${s.adjustments[p.id].tolerance}px，平滑度 ${s.adjustments[p.id].smoothing}\n\n`:""}${p.paths.some(path=>s.manualEdits?.[path.id])?"已手动编辑\n\n":""}${p.notes.join('\n')}\n\n${visible.map(path=>pathText(path,p)).join('\n\n')}${hidden.length?`\n\n<details>\n<summary>遮挡补全（不可见，移动部件时才会露出）</summary>\n\n${hidden.map(path=>pathText(path,p)).join('\n\n')}\n\n</details>`:''}`;
  }).join('\n\n')}`;
}
