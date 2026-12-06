import { structuredTextSettings, validateStructuredTextDraft, validateStructuredTextLayer } from './structured/text';
import { normalizeFineVectorConfig } from './fineConfig';
import { normalizeUnlimitedSvgConfig } from '../comfyUnlimitedSvg';
import { auditSvg } from './svgAudit';
import { normalizeSmartVectorConfig, BASELINE_SMART_CONFIG, structuredColorOptions } from './smartConfig';
import { validateStructured, structuredSvg, STRUCTURED_CANDIDATE_LIMIT, copyStructureCorrections, disambiguateParts } from "./structuredCandidate";
import { PROJECTIVE_WORK_MAXIMUM } from "./projectiveWork";
import { estimateCost } from "../pricing";
import { isMockCard } from "../mockProviderPolicy";
import type { LlmSvgConfig, ModelCard } from "../types";
/**
 * 矢量重建 · 草稿纯逻辑（不依赖 store / Tauri，供 node 快测直击）
 *
 * 草稿存 node.data.vectorRebuild（ CONTRACT.md ）：打开面板时冻结
 * board/node/revision/source/current slot（SHA256 + 尺寸 + 节点 rev），
 * 运行/应用前都用同一套 sourceMatches 做版本守卫，源换/选图变/删节点/
 * 切画布/取消一律拒绝迟到写回。
 *
 * 草稿「操作版本」operationRevision：每次保存成功 +1（保存 CAS）。
 * 保存时持久值与输入不一致 → 冲突拒绝：陈旧 UI、复制节点借旧草稿写
 * 原节点、两个编辑窗口互踩，全部不能覆盖最新草稿。
 */
import type { VectorProjectiveRedrawPlan, VectorProjectiveRedrawObject, VectorRebuildCandidate, VectorRebuildDraft, VectorRebuildEngine, VectorRebuildObject } from "../types";
import { normalizeVectorTextPlan } from "./textPlan";
import { normalizeReferenceRebuild, normalizeVectorReference, normalizeVectorReferenceInput } from "./reference";
import { normalizeVectorStructureReview } from "./structureReview";
import { normalizeReferenceRedrawEditor } from "./referenceRedrawEditor";
import { snapshotProjectiveRedrawPlan, projectiveSurfaceCalibration, projectiveConnectorCalibration, projectiveSilhouetteCalibration, projectiveReferenceLineOutput, type ProjectiveRedrawSurfaceReport } from "./projectiveRedraw";
import { projectiveLineClipReport } from "./projectiveVisibility";
import type { WorkBudget } from "./projectiveProjection";
import { buildObservedLine, observedLinePathData } from "./observedLine";
import { normalizeProjectiveFailure } from "./projectiveDiagnostic";
import { buildObservedCurve } from "./observedCurve";

/** 打开时冻结的源探针（boardStore 侧填充） */
export type VectorSourceProbe = {
  src: string;
  hash: string;
  width: number;
  height: number;
  revision: number;
  hasTransparency?: boolean;
};

// 由源图探测的同一次解码提供，按内容哈希复用；不写入草稿，旧配置保持原样。
const transparencyCache = new Map<string, boolean>();
export function vectorSourceTransparency(hash: string, value?: boolean): boolean | undefined {
  if (value !== undefined) {
    if (transparencyCache.size >= 64) transparencyCache.delete(transparencyCache.keys().next().value!);
    transparencyCache.set(hash, value);
  }
  return transparencyCache.get(hash);
}

export const isRetiredVectorEngine = (engine: unknown): boolean => engine === "inkvec-constrained" || engine === "inkvec-quality";

const ENGINES: VectorRebuildEngine[] = ["structured-redraw", "inkvec-constrained", "inkvec-quality", "smart-vector", "vtracer-baseline", "fine-vector", "unlimited-svg", "llm-svg", "source-svg"];
export const ENGINE_LABELS = { "llm-svg": "AI 语义精绘" } as const;

export function normalizeLlmSvgConfig(input?: Partial<LlmSvgConfig> | null): LlmSvgConfig {
  const modelId = typeof input?.modelId === "string" ? input.modelId.trim() : "";
  const brief = typeof input?.brief === "string" ? Array.from(input.brief.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim()).slice(0, 600).join("") : "";
  return {
    maxRounds: input?.maxRounds === 1 || input?.maxRounds === 3 ? input.maxRounds : 2,
    thinking: input?.thinking !== false, gridGuide: input?.gridGuide !== false,
    paletteGuide: input?.paletteGuide !== false, preserveTextAsPaths: input?.preserveTextAsPaths === true,
    ...(modelId ? { modelId } : {}), ...(brief ? { brief } : {}),
  };
}

export function estimateLlmSvgCost(card: ModelCard, rounds: number): number {
  return card.protocol === "codex" || isMockCard(card) ? 0 : estimateCost(card.model, { inTok: 6000, outTok: 12000 }, card) * rounds;
}
const EXECUTIONS = ["idle", "running", "done", "failed", "canceled", "interrupted"] as const;
const ATTACHMENTS = ["draft", "applied", "stale"] as const;
const QUALITY_STATUSES = ["unchecked", "PASS", "NEEDS_REVIEW", "FAIL"] as const;

const num = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : d);
const bool = (v: unknown, d = false): boolean => (typeof v === "boolean" ? v : d);
const strArray = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const validFlatColors = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 2 && v <= 16;
const validStrokeLinecap = (v: unknown): v is NonNullable<VectorRebuildObject["strokeLinecap"]> => v === "butt" || v === "round" || v === "square";
const validStrokeLinejoin = (v: unknown): v is NonNullable<VectorRebuildObject["strokeLinejoin"]> => v === "miter" || v === "miter-clip" || v === "round" || v === "bevel";

/** v2持久化结构门：有界快照后才序列化；不在同步加载中冒称重算几何SHA。 */
function snapshotRedrawReports(value: unknown,visit:()=>void=()=>{}): unknown[] {
  let nodes = 0, chars = 0;
  const active = new Set<object>();
  const copy = (v: unknown, depth: number): unknown => {
    visit();
    if (++nodes > 100000 || depth > 32) throw Error("报告结构超限");
    if (v === null || typeof v === "boolean") return v;
    if (typeof v === "number") { if (!Number.isFinite(v)) throw Error("报告数值非有限"); return v; }
    if (typeof v === "string") { if ((chars += v.length) > 2_000_000) throw Error("报告字符串超限"); return v; }
    if (!v || typeof v !== "object" || active.has(v)) throw Error("报告不是JSON树");
    const array = Array.isArray(v), proto = Object.getPrototypeOf(v);
    if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) throw Error("报告须为普通JSON数据");
    active.add(v); const out: unknown[] | Record<string, unknown> = array ? [] : {};
    if (array) {
      if (v.length > 100000) throw Error("报告数组超限");
      for (let i=0;i<v.length;i++) { visit();const d=Object.getOwnPropertyDescriptor(v,String(i)); if (!d || !("value" in d) || !d.enumerable) throw Error("报告数组访问器或空洞"); (out as unknown[]).push(copy(d.value,depth+1)); }
    }
    let count=0;
    for (const k in v) {
      visit();
      if (!Object.prototype.hasOwnProperty.call(v,k)) throw Error("报告含继承字段");
      if (array) { if (!/^(?:0|[1-9]\d*)$/.test(k) || Number(k) >= v.length) throw Error("报告数组含额外字段"); continue; }
      if (++count>64 || k.length>128 || ["__proto__","prototype","constructor"].includes(k)) throw Error("报告字段超限");
      const d=Object.getOwnPropertyDescriptor(v,k); if (!d || !("value" in d) || !d.enumerable) throw Error("报告禁止访问器"); (out as Record<string,unknown>)[k]=copy(d.value,depth+1);
    }
    const own=Reflect.ownKeys(v); if (own.length !== (array ? v.length+1 : count) || own.some(k=>(visit(),typeof k!=="string"))) throw Error("报告含隐藏字段");
    active.delete(v); return out;
  };
  const result=copy(value,0); if (!Array.isArray(result)) throw Error("报告须为数组"); return result;
}
const dataRecord=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const exactFields=(v:unknown,fields:string[])=>dataRecord(v)&&Object.keys(v).length===fields.length&&fields.every(k=>Object.prototype.hasOwnProperty.call(v,k));

/** 简单面可兼容旧收据；新精化诊断与失败报告保持同一字段及数值边界。 */
function validProjectiveFitRefinement(v:unknown):boolean {
  if(!dataRecord(v)||!exactFields(v,["initialH","initialCost","finalCost","initialMaxPointResidualPx","iterations","acceptedSteps","stopReason","fixedIndex","lambdaFinal"]))return false;
  const nonnegative=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=0;
  const integer=(n:unknown):n is number=>nonnegative(n)&&Number.isInteger(n);
  return Array.isArray(v.initialH)&&v.initialH.length===9&&v.initialH.every(n=>typeof n==="number"&&Number.isFinite(n))
    &&nonnegative(v.initialCost)&&nonnegative(v.finalCost)&&v.finalCost<=v.initialCost
    &&nonnegative(v.initialMaxPointResidualPx)&&nonnegative(v.lambdaFinal)
    &&integer(v.iterations)&&v.iterations<=100&&integer(v.acceptedSteps)&&v.acceptedSteps<=v.iterations
    &&integer(v.fixedIndex)&&v.fixedIndex<=8&&typeof v.stopReason==="string"
    &&["relative-improvement","step-size","lambda-limit","iteration-limit","no-improvement"].includes(v.stopReason);
}

// 跨 JS 引擎可能产生浮点末位差异；容差只用于“重算值与收据一致”的核对，不是质量门。
// 在约 1000px 的坐标尺度上影响约为百万分之一像素。
const RECEIPT_RECOMPUTE_RELATIVE_TOLERANCE = 1e-9;
function sameJsonData(a: unknown,b: unknown,visit:()=>void=()=>{}): boolean {
  visit();
  if (a===b) return true;
  if (typeof a==="number" && typeof b==="number" && Number.isFinite(a) && Number.isFinite(b))
    return Math.abs(a-b) <= RECEIPT_RECOMPUTE_RELATIVE_TOLERANCE * Math.max(1,Math.abs(a),Math.abs(b));
  if (!a || !b || typeof a!=="object" || typeof b!=="object" || Array.isArray(a)!==Array.isArray(b)) return false;
  const ak=Object.keys(a),bk=Object.keys(b); return ak.length===bk.length&&ak.every(k=>(visit(),Object.prototype.hasOwnProperty.call(b,k)&&sameJsonData((a as Record<string,unknown>)[k],(b as Record<string,unknown>)[k],visit)));
}
/** 新合同重新核算校准指标，逐条绑定原输入与实际可见paint；不把报告JSON当几何批准。 */
function normalizeExtendedProjectiveObject(c:Record<string,unknown>,o:VectorProjectiveRedrawObject,r:unknown,oi:number,plan:VectorProjectiveRedrawPlan,budget:WorkBudget,pathIndex:number):number|undefined{
  const visit=()=>{if(budget.remaining<1)throw Error("receipt共享工作预算耗尽");budget.remaining--;};
  const same=(a:unknown,b:unknown)=>sameJsonData(a,b,visit);
  const fields=["id","master","surfaces",...(o.connectors!==undefined?["connectors"]:[]),...(o.silhouettes!==undefined?["silhouettes"]:[]),...(o.observedLines!==undefined?["observedLines"]:[]),...(o.observedCurves!==undefined?["observedCurves"]:[])];
  if(!dataRecord(r)||!exactFields(r,fields)||r.id!==o.id||!same(r.master,o.master)||!Array.isArray(r.surfaces)||r.surfaces.length!==o.surfaces.length)return;
  const rows:ProjectiveRedrawSurfaceReport[]=[];
  const approximation=(v:unknown,max:number)=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=max;
  const paint=(id:string,d:unknown,fill:string):boolean=>{
    visit();const path=(c.objects as unknown[])[pathIndex];if(typeof d!=="string"||!d.trim()||!dataRecord(path)||!exactFields(path,["id","tag","path","fill","fillRule","stroke","strokeWidth","strokeLinecap","strokeLinejoin","opacity",...(Object.prototype.hasOwnProperty.call(path,"transform")?["transform"]:[])])||path.transform!==undefined||path.id!==id||path.tag!=="path"||path.path!==d||path.fill!==fill||path.fillRule!==o.style.fillRule||path.stroke!==o.style.stroke||path.strokeWidth!==o.style.strokeWidthPx||path.strokeLinecap!==o.style.linecap||path.strokeLinejoin!==o.style.linejoin||path.opacity!==o.style.opacity)return false;
    if(!(c.svg as string).includes(`<path id="design-${pathIndex}" d="${d}" `))return false;pathIndex++;return true;
  };
  for(let si=0;si<o.surfaces.length;si++){
    visit();const s=o.surfaces[si],row=r.surfaces[si],expected=projectiveSurfaceCalibration(o,s,plan.maxResidualPx,budget);rows.push(expected);
    if(!dataRecord(row))return;
    if(s.status==="unknown"){if(!same(row,expected))return;continue;}
    const visible=s.visibleSpans===undefined||s.visibleSpans.some(span=>(visit(),span.status==="visible"));
    const extra=["maxSourceApproximationPx","maxEndpointAdjustmentBoundPx",...(visible?["pathId","pathData"]:[])];
    if(!exactFields(row,[...Object.keys(expected),...extra])||Object.keys(expected).some(k=>(visit(),!same(row[k],expected[k as keyof typeof expected]))))return;
    if(!approximation(row.maxSourceApproximationPx,plan.sourceApproximationPx)||!approximation(row.maxEndpointAdjustmentBoundPx,row.maxSourceApproximationPx as number))return;
    if(!visible){if(row.maxSourceApproximationPx!==0||row.maxEndpointAdjustmentBoundPx!==0)return;continue;}
    if(row.pathId!==`object-${oi}-surface-${si}`||!paint(row.pathId as string,row.pathData,o.style.fill))return;
  }
  if(o.connectors!==undefined){
    if(!Array.isArray(r.connectors)||r.connectors.length!==o.connectors.length)return;
    for(let ci=0;ci<o.connectors.length;ci++){
      visit();const definition=o.connectors[ci],row=r.connectors[ci],expected=projectiveConnectorCalibration(o,definition,rows,plan.maxResidualPx,visit);
      if(!dataRecord(row))return;
      if(definition.status!=="visible"){if(!same(row,expected))return;continue;}
      if(!exactFields(row,[...Object.keys(expected),"pathId","pathData","maxSourceApproximationPx"])||Object.keys(expected).some(k=>(visit(),!same(row[k],expected[k as keyof typeof expected])))||!approximation(row.maxSourceApproximationPx,plan.sourceApproximationPx)||row.pathId!==`object-${oi}-connector-${ci}`||!paint(row.pathId as string,row.pathData,"none"))return;
    }
  }
  if(o.silhouettes!==undefined){
    if(!Array.isArray(r.silhouettes)||r.silhouettes.length!==o.silhouettes.length)return;
    for(let k=0;k<o.silhouettes.length;k++){
      visit();const row=r.silhouettes[k],expected=projectiveSilhouetteCalibration(o,o.silhouettes[k],rows,visit);if(!dataRecord(row))return;
      if(expected.status!=="ok"){if(!same(row,expected))return;continue;}
      const output=projectiveReferenceLineOutput(expected.visibleReference!,plan.referenceToSource,plan.sourceApproximationPx,budget,visit),pathId=`object-${oi}-silhouette-${k}`;
      Object.assign(expected,{pathId,pathData:output.pathData,maxSourceApproximationPx:output.maxSourceApproximationPx},projectiveLineClipReport(c.svg as string,pathIndex,output.sourceEndpoints,visit));
      if(!same(row,expected)||!paint(pathId,expected.pathData,"none"))return;
    }
  }
  if(o.observedLines!==undefined){
    if(!Array.isArray(r.observedLines)||r.observedLines.length!==o.observedLines.length)return;
    for(let li=0;li<o.observedLines.length;li++){
      visit();const definition=o.observedLines[li],row=r.observedLines[li],expected=buildObservedLine(definition,plan,budget,undefined,plan.maxResidualPx,plan.sourceApproximationPx);if(!dataRecord(row))return;
      if(definition.status!=="visible"){if(!same(row,expected))return;continue;}
      if(!exactFields(row,[...Object.keys(expected),"pathId","pathData"])||Object.keys(expected).some(k=>(visit(),!same(row[k],expected[k as keyof typeof expected])))||row.pathId!==`object-${oi}-observed-line-${li}`||row.pathData!==observedLinePathData(expected.output!,visit)||!paint(row.pathId as string,row.pathData,"none"))return;
    }
  }
  if(o.observedCurves!==undefined){
    if(!Array.isArray(r.observedCurves)||r.observedCurves.length!==o.observedCurves.length)return;
    for(let ci=0;ci<o.observedCurves.length;ci++){
      visit();const definition=o.observedCurves[ci],row=r.observedCurves[ci],expected=buildObservedCurve(definition,plan,budget,undefined,plan.maxResidualPx,plan.sourceApproximationPx);if(!dataRecord(row))return;if(definition.status!=="visible"){if(!same(row,expected))return;continue;}
      if(!exactFields(row,[...Object.keys(expected),"pathId","pathData"])||Object.keys(expected).some(k=>(visit(),!same(row[k],expected[k as keyof typeof expected])))||row.pathId!==`object-${oi}-observed-curve-${ci}`||row.pathData!==observedLinePathData(expected.output!,visit)||!paint(row.pathId as string,row.pathData,"none"))return;
    }
  }
  return pathIndex;
}
export function normalizeProjectiveReceipt(c:Record<string,unknown>,calibration:unknown,reports:unknown,budget:WorkBudget={remaining:PROJECTIVE_WORK_MAXIMUM}):{calibration:VectorProjectiveRedrawPlan;reports:unknown[]}|undefined {
  try {
    if (c.engineVersion!=="projective-surface-v1" || c.objectsTruncated!==false || c.document!==undefined || c.textRecovery!==undefined) return;
    const plan=snapshotProjectiveRedrawPlan(calibration,budget),charge=()=>{if(budget.remaining<1)throw Error("receipt共享工作预算耗尽");budget.remaining--;};let extended=false;
    for(const o of plan.objects){charge();if(o.connectors!==undefined||o.silhouettes!==undefined||o.observedLines!==undefined||o.observedCurves!==undefined)extended=true;for(const s of o.surfaces){charge();if(s.lineGroups!==undefined||s.visibleSpans!==undefined)extended=true;}}
    const visit=extended?charge:()=>{},same=(a:unknown,b:unknown)=>sameJsonData(a,b,visit),rows=snapshotRedrawReports(reports,visit);
    if (new TextEncoder().encode(JSON.stringify({calibration:plan,reports:rows})).byteLength>2_000_000 || rows.length!==plan.objects.length || c.width!==plan.source.width || c.height!==plan.source.height || typeof c.svg!=="string" || !c.svg.trim() || new TextEncoder().encode(c.svg).byteLength>64*1024*1024 || !Array.isArray(c.objects) || c.objects.length>5000) return;
    const metricFields=["rmse","edgeIou","alphaIou","maxMeasuredBoundaryError","samplingStep"];
    // 共用旧normalizer会留下这些显式undefined槽；只接受空槽，不借此编造新路线评分。
    if (!dataRecord(c.quality) || Object.keys(c.quality).some(k=>(visit(),!["status","profile","issues",...metricFields].includes(k))) || metricFields.some(k=>(visit(),(c.quality as Record<string,unknown>)[k]!==undefined)) || c.quality.status!=="NEEDS_REVIEW" || c.quality.profile!=="projective-surface-v1" || !Array.isArray(c.quality.issues) || c.quality.issues.length>10000 || c.quality.issues.some(q=>(visit(),!dataRecord(q)||Object.keys(q).some(k=>(visit(),!["code","message","objectId","bounds"].includes(k)))||q.bounds!==undefined||typeof q.code!=="string"||q.code.length>512||typeof q.message!=="string"||q.message.length>2048||q.objectId!==undefined&&(typeof q.objectId!=="string"||q.objectId.length>512)))) return;
    const ids:string[]=[];let pathIndex=0;
    for (let oi=0;oi<plan.objects.length;oi++) {
      visit();const o=plan.objects[oi],r=rows[oi];
      if(o.connectors!==undefined||o.silhouettes!==undefined||o.observedLines!==undefined||o.observedCurves!==undefined||o.surfaces.some(s=>s.lineGroups!==undefined||s.visibleSpans!==undefined)){
        if(!o.master.shapeConfirmed)return;const next=normalizeExtendedProjectiveObject(c,o,r,oi,plan,budget,pathIndex);if(next===undefined)return;pathIndex=next;continue;
      }
      if (!o.master.shapeConfirmed || !exactFields(r,["id","master","surfaces"]) || !dataRecord(r) || r.id!==o.id || !same(r.master,o.master) || !Array.isArray(r.surfaces) || r.surfaces.length!==o.surfaces.length) return;
      for (let si=0;si<o.surfaces.length;si++) {
        visit();const s=o.surfaces[si],row=r.surfaces[si];
        const common=["id","role","status","reason","depthSource"];
        if (!dataRecord(row) || common.some(k=>row[k]!==s[k as keyof typeof s])) return;
        if (s.status==="unknown") { if (!exactFields(row,common)) return; continue; }
        const refinementFields=("fitAlgorithm" in row||"fitRefinement" in row)?["fitAlgorithm","fitRefinement"]:[];
        if (!exactFields(row,[...common,"fit","fitPointIds","holdout","maxSourceApproximationPx","maxEndpointAdjustmentBoundPx","sourceUncertaintyPx","pathId",...refinementFields])) return;
        if (refinementFields.length&&(typeof row.fitAlgorithm!=="string"||!["point-only","mixed-incidence-projector-dlt-v1","point-only+geometric-ls-lm-v1","mixed-incidence-projector-dlt-v1+geometric-ls-lm-v1"].includes(row.fitAlgorithm)||!validProjectiveFitRefinement(row.fitRefinement))) return;
        const fit=s.points.filter(p=>(visit(),p.role==="fit")),held=s.points.filter(p=>(visit(),p.role==="holdout")),used=s.points.filter(p=>(visit(),p.role!=="unused"));
        if (!same(row.fitPointIds,fit.map(p=>(visit(),p.id))) || !same(row.sourceUncertaintyPx,used.map(p=>(visit(),p.uncertaintyPx)))) return;
        const residuals=(v:unknown,count:number):v is number[]=>Array.isArray(v)&&v.length===count&&v.every(n=>(visit(),typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=plan.maxResidualPx));
        const f=row.fit,h=row.holdout;
        if (!exactFields(f,["H","residualsPx","maxResidualPx"]) || !dataRecord(f) || !Array.isArray(f.H) || f.H.length!==9 || !f.H.every(n=>(visit(),typeof n==="number"&&Number.isFinite(n))) || !residuals(f.residualsPx,fit.length) || f.maxResidualPx!==Math.max(...f.residualsPx)) return;
        if (!exactFields(h,["pointIds","residualsPx","maxResidualPx"]) || !dataRecord(h) || !same(h.pointIds,held.map(p=>(visit(),p.id))) || !residuals(h.residualsPx,held.length) || h.maxResidualPx!==Math.max(...h.residualsPx)) return;
        if (typeof row.maxSourceApproximationPx!=="number" || row.maxSourceApproximationPx<0 || row.maxSourceApproximationPx>plan.sourceApproximationPx || typeof row.maxEndpointAdjustmentBoundPx!=="number" || row.maxEndpointAdjustmentBoundPx<0 || row.maxEndpointAdjustmentBoundPx>row.maxSourceApproximationPx || row.pathId!==`object-${oi}-surface-${si}`) return;
        ids.push(row.pathId as string);
        const path=c.objects[pathIndex++];
        if (!dataRecord(path) || !exactFields(path,["id","tag","path","fill","fillRule","stroke","strokeWidth","strokeLinecap","strokeLinejoin","opacity",...(Object.prototype.hasOwnProperty.call(path,"transform")?["transform"]:[])]) || path.transform!==undefined || path.id!==row.pathId || path.tag!=="path" || typeof path.path!=="string" || !path.path.trim() || path.fill!==o.style.fill || path.fillRule!==o.style.fillRule || path.stroke!==o.style.stroke || path.strokeWidth!==o.style.strokeWidthPx || path.strokeLinecap!==o.style.linecap || path.strokeLinejoin!==o.style.linejoin || path.opacity!==o.style.opacity) return;
      }
    }
    if (!pathIndex || pathIndex!==c.objects.length) return;
    return {calibration:plan,reports:rows};
  } catch { return; }
}

// Zustand 草稿按不可变对象发布；缓存绑定源合同，不跨源复用校验结果。
const candidateCache = new WeakMap<object, Map<string, VectorRebuildCandidate | undefined>>();
const draftCache = new WeakMap<object, VectorRebuildDraft | undefined>();
type CandidateSource = { hash:string; width:number; height:number; revision?:number };
export function normalizeVectorCandidate(v:unknown,source?:CandidateSource):VectorRebuildCandidate|undefined {
  if (!v || typeof v !== 'object') return undefined;
  const key=JSON.stringify(source?[source.hash,source.width,source.height,source.revision]:null);
  let cache=candidateCache.get(v);
  if(cache?.has(key))return cache.get(key);
  const value=validateVectorCandidate(v,source);
  if(!cache){cache=new Map();candidateCache.set(v,cache);}
  if(cache.size>=4)cache.delete(cache.keys().next().value!);
  cache.set(key,value);
  if(value)candidateCache.set(value,new Map([[key,value]]));
  return value;
}
function isNewEngine(engine: unknown): boolean {
  return engine === "fine-vector" || engine === "unlimited-svg" || engine === "source-svg" || engine === "llm-svg";
}

function advancedSettings(config: Record<string, unknown>, source?: CandidateSource) {
  const { fine, unlimited, llmSvg, textMode, textDraft } = config as Partial<VectorRebuildDraft["config"]>;
  if ([fine, unlimited, llmSvg].some(value => value !== undefined && (!value || typeof value !== "object" || Array.isArray(value)))) {
    throw Error("扩展引擎的配置无效");
  }
  return {
    ...(fine !== undefined ? { fine: normalizeFineVectorConfig(fine) } : {}),
    ...(unlimited !== undefined ? { unlimited: normalizeUnlimitedSvgConfig(unlimited) } : {}),
    ...(llmSvg !== undefined || config.engine === "llm-svg" ? { llmSvg: normalizeLlmSvgConfig(llmSvg) } : {}),
    ...(textMode === "trace" && (isNewEngine(config.engine) || fine !== undefined || unlimited !== undefined) ? { textMode } : {}),
    ...(textDraft !== undefined ? { textDraft: validateStructuredTextDraft(textDraft, source) } : {}),
  };
}

function candidateExtensions(c: Record<string, unknown>): Partial<VectorRebuildCandidate> {
  const value: Partial<VectorRebuildCandidate> = {};
  if (c.llmSvgReport !== undefined) {
    const report = c.llmSvgReport as NonNullable<VectorRebuildCandidate["llmSvgReport"]>;
    if (!report || typeof report.model !== "string" || !report.model.trim() || report.model.length > 512 || typeof report.thinking !== "boolean" ||
      (report.brief !== undefined && typeof report.brief !== "string") || !Array.isArray(report.rounds) || report.rounds.length < 1 || report.rounds.length > 3 ||
      report.rounds.some((round, index) => !round || round.round !== index + 1 ||
        [round.rmse, round.edgeIou, round.alphaIou].some(metric => !Number.isFinite(metric) || metric < 0 || metric > 1) ||
        !Number.isSafeInteger(round.elementCount) || round.elementCount < 1 || !Number.isSafeInteger(round.byteLength) || round.byteLength < 1 ||
        !Number.isFinite(round.elapsedMs) || round.elapsedMs < 0 || typeof round.selected !== "boolean" ||
        (round.repaired !== undefined && typeof round.repaired !== "boolean") ||
        (round.note !== undefined && (typeof round.note !== "string" || round.note.length > 2048))) ||
      report.rounds.filter(round => round.selected).length !== 1) throw Error("AI 语义精绘轮次报告无效");
    const { brief } = normalizeLlmSvgConfig({ brief: report.brief });
    value.llmSvgReport = { model: report.model, thinking: report.thinking, rounds: report.rounds.map(round => ({ ...round })), ...(brief ? { brief } : {}) };
  }
  if (c.baseSvg !== undefined) {
    if (typeof c.baseSvg !== "string" || c.baseSvg.length > 16 * 1024 * 1024 || new TextEncoder().encode(c.baseSvg).byteLength > 16 * 1024 * 1024 || !auditSvg(c.baseSvg).ok) {
      throw Error("候选底稿 SVG 无效");
    }
    value.baseSvg = c.baseSvg;
  }
  if (c.textLayer !== undefined) {
    if (!value.baseSvg) throw Error("文字层缺少矢量底稿");
    value.textLayer = validateStructuredTextLayer(c.textLayer, num(c.width), num(c.height));
  }
  if (c.unlimitedWarnings !== undefined) {
    if (!Array.isArray(c.unlimitedWarnings) || c.unlimitedWarnings.length > 4096 ||
      c.unlimitedWarnings.some(w => typeof w !== "string" || w.length > 2048)) throw Error("候选警告无效");
    value.unlimitedWarnings = [...c.unlimitedWarnings];
  }
  if (c.productionParts !== undefined) {
    const parts = c.productionParts as NonNullable<VectorRebuildCandidate["productionParts"]>;
    if (!Array.isArray(parts) || parts.length > 5000 || parts.some(p =>
      !p || typeof p.id !== "string" || !p.id || p.id.length > 256 || typeof p.name !== "string" || p.name.length > 256 ||
      !["base", "title", "logo", "decor", "text", "custom"].includes(p.role) ||
      !Array.isArray(p.itemIndices) || p.itemIndices.length > 5000 ||
      p.itemIndices.some((i: number) => !Number.isSafeInteger(i) || i < 0) ||
      (p.hidden !== undefined && typeof p.hidden !== "boolean") ||
      (p.offset !== undefined && (!Array.isArray(p.offset) || p.offset.length !== 2 || !p.offset.every(Number.isFinite)))) ||
      new Set(parts.map(p => p.id)).size !== parts.length ||
      parts.reduce((total, p) => total + p.itemIndices.length, 0) > 5000) throw Error("制作件分组无效");
    value.productionParts = parts.map(({ id, name, role, itemIndices, hidden, offset }) => ({
      id, name, role, itemIndices: [...itemIndices],
      ...(hidden !== undefined ? { hidden } : {}),
      ...(offset ? { offset: [...offset] } : {}),
    }));
  }
  return value;
}

function validateVectorCandidate(v: unknown, source?: { hash: string; width: number; height: number; revision?: number }): VectorRebuildCandidate | undefined {
  if (!v || typeof v !== "object") return undefined;
  const c = v as Record<string, unknown>;
  if (typeof c.id !== "string" || !c.id) return undefined;
  const engine = c.engine === "svg-background" ? "svg-background" : c.engine === "reference-calibrated" ? "reference-calibrated" : ENGINES.includes(c.engine as VectorRebuildEngine) ? (c.engine as VectorRebuildEngine) : undefined;
  if (!engine) return undefined;
  if (isNewEngine(engine) && (typeof c.svg !== "string" || !auditSvg(c.svg).ok || num(c.width) <= 0 || num(c.height) <= 0 ||
    (engine !== "source-svg" && source && (c.width !== source.width || c.height !== source.height)))) return undefined;
  const extensions = candidateExtensions(c);
  const parameters = c.parameters && typeof c.parameters === "object"
    ? structuredClone(c.parameters) as VectorRebuildDraft["config"] : undefined;
  if (parameters && (isNewEngine(engine) || parameters.fine !== undefined || parameters.unlimited !== undefined || parameters.llmSvg !== undefined)) {
    Object.assign(parameters, structuredTextSettings(parameters), advancedSettings(parameters, source));
  }
  // 背景后处理只有SVG和真实回渲副本，不继承描摹几何、文字恢复或旧质量证明。
  if (engine === "svg-background" && (c.engineVersion !== "background-adjustment-v1" || !source || c.width !== source.width || c.height !== source.height
    || typeof c.previewHash !== "string" || !/^[a-f0-9]{64}$/.test(c.previewHash) || typeof c.parentCandidateId !== "string"
    || c.structured !== undefined || c.document !== undefined || c.referenceInput !== undefined || c.referenceRedraw !== undefined || c.textRecovery !== undefined
    || (c.quality as { status?: string })?.status !== "NEEDS_REVIEW")) return undefined;
  let structured: VectorRebuildCandidate["structured"];
  let namedStructuredSvg: string | undefined;
  if (engine === "structured-redraw" || c.structured !== undefined) {
    if (engine !== "structured-redraw") throw Error("结构化数据不能附在其他引擎候选上");
    structured = validateStructured(c.structured,num(c.width),num(c.height));
    copyStructureCorrections(structured.corrections,num(c.width),num(c.height));
    if (new TextEncoder().encode(JSON.stringify(c)).byteLength > STRUCTURED_CANDIDATE_LIMIT) throw Error("结构化单候选超过5MB预算");
    if (!source || c.width !== source.width || c.height !== source.height || c.svg !== structuredSvg(structured, source.width, source.height)) throw Error("结构化候选尺寸或SVG与部件计划不一致");
    // I3a旧稿只迁移显示名称与连接说明；先验证旧SVG，几何/引擎/偏移保持。
    const parts=disambiguateParts(structured.parts).map(p=>({...p,paths:p.paths.map(path=>{
      if(path.connectedTo||!path.role.startsWith('joint-'))return path;
      const relation=structured!.plan.find(l=>l.upper===p.id&&path.id.startsWith(`occlusion-${l.lower}-into-${p.id}-`));
      return relation?{...path,connectedTo:relation.lower}:path;
    })}));
    structured={...structured,parts};namedStructuredSvg=structuredSvg(structured,source.width,source.height);
    if (c.referenceInput !== undefined || c.referenceRedraw !== undefined || c.document !== undefined || c.textRecovery !== undefined || (c.quality as {status?:string})?.status !== "NEEDS_REVIEW") throw Error("结构化候选包含未知合同或质量状态");
  }
  const referenceInput = c.referenceInput === undefined || !source || source.revision === undefined ? undefined : normalizeVectorReferenceInput(c.referenceInput, { ...source, src: "", revision: source.revision });
  if (c.referenceInput !== undefined && (!referenceInput || engine !== "inkvec-quality" || c.operation !== "trace")) return undefined;
  let referenceRedraw: VectorRebuildCandidate["referenceRedraw"];
  if (engine === "reference-calibrated") {
    if (!source || source.revision === undefined || !c.referenceRedraw || typeof c.referenceRedraw !== "object" || c.operation !== "trace" || c.referenceInput !== undefined) return undefined;
    const receipt = c.referenceRedraw as NonNullable<VectorRebuildCandidate["referenceRedraw"]>;
    const frozen = normalizeVectorReference(receipt.reference, { ...source, src: "", revision: source.revision });
    const calibrationDescriptor=Object.getOwnPropertyDescriptor(receipt,"calibration"),reportsDescriptor=Object.getOwnPropertyDescriptor(receipt,"reports");
    if (!calibrationDescriptor || !("value" in calibrationDescriptor) || !reportsDescriptor || !("value" in reportsDescriptor)) return;
    const calibration = calibrationDescriptor.value as NonNullable<VectorRebuildCandidate["referenceRedraw"]>["calibration"];
    // 几何预算只计校准与误差报告；冻结参考可能是工程包按原字节内联的PNG，
    // 其大小/内容由media的96MiB单图、256MiB总量与SHA守卫，不占校准JSON预算。
    if (!frozen || !calibration || typeof calibration!=="object") return;
    if (Object.getOwnPropertyDescriptor(calibration,"schemaVersion")?.value===2) {
      const checked=normalizeProjectiveReceipt(c,calibration,reportsDescriptor.value); if (!checked) return;
      const p=checked.calibration;if(p.source.hash!==source.hash||p.source.width!==source.width||p.source.height!==source.height||p.source.revision!==source.revision||p.reference.hash!==frozen.hash||p.reference.width!==frozen.width||p.reference.height!==frozen.height||p.referenceToSource.some((n,i)=>n!==frozen.referenceToSource[i]))return;
      referenceRedraw={...checked,reference:frozen};
    } else {
      if (calibration.schemaVersion!==1 || c.engineVersion==="projective-surface-v1" || calibration.source?.hash!==source.hash || calibration.source.width!==source.width || calibration.source.height!==source.height || calibration.source.revision!==source.revision || calibration.reference?.hash!==frozen.hash || calibration.reference.width!==frozen.width || calibration.reference.height!==frozen.height || !Array.isArray(calibration.objects) || !calibration.objects.length || calibration.objects.length>16 || !Array.isArray(receipt.reports) || receipt.reports.length!==calibration.objects.length || JSON.stringify({calibration,reports:receipt.reports}).length>2_000_000) return;
      referenceRedraw={calibration:structuredClone(calibration),reference:frozen,reports:structuredClone(receipt.reports)};
    }
  } else if (c.referenceRedraw !== undefined) return undefined;
  const textRecovery = c.textRecovery === undefined || !source ? undefined : normalizeVectorTextPlan(c.textRecovery, source);
  if (c.textRecovery !== undefined && !textRecovery) return undefined;
  if(c.outlineSvg!==undefined&&(typeof c.outlineSvg!=="string"||!c.outlineSvg.trim()||new TextEncoder().encode(c.outlineSvg).byteLength>16*1024*1024))return undefined;
  const q = (c.quality && typeof c.quality === "object" ? c.quality : {}) as Record<string, unknown>;
  const issues = Array.isArray(q.issues)
    ? q.issues.filter((i): i is NonNullable<typeof i> => !!i && typeof i === "object").map((i) => {
        const r = i as Record<string, unknown>;
        const b = (r.bounds && typeof r.bounds === "object" ? r.bounds : null) as Record<string, unknown> | null;
        return {
          code: str(r.code), message: str(r.message),
          objectId: typeof r.objectId === "string" ? r.objectId : undefined,
          bounds: b && [b.x, b.y, b.width, b.height].every((n) => typeof n === "number")
            ? { x: num(b.x), y: num(b.y), width: num(b.width), height: num(b.height) }
            : undefined,
        };
      })
    : [];
  // 明示的未知描边枚举拒绝整份候选；旧稿缺字段仍保留默认行为。
  if (Array.isArray(c.objects) && c.objects.some((o: unknown) => {
    if (!o || typeof o !== "object") return false;
    const r = o as Record<string, unknown>;
    return (r.strokeLinecap !== undefined && !validStrokeLinecap(r.strokeLinecap))
      || (r.strokeLinejoin !== undefined && !validStrokeLinejoin(r.strokeLinejoin));
  })) return undefined;
  const objects = Array.isArray(c.objects)
    ? c.objects.filter((o): o is Record<string, unknown> => !!o && typeof o === "object")
        .map((o) => ({
          id: str(o.id), tag: str(o.tag),
          path: typeof o.path === "string" ? o.path : undefined,
          fill: typeof o.fill === "string" ? o.fill : undefined,
          fillRule: typeof o.fillRule === "string" ? o.fillRule : undefined,
          transform: typeof o.transform === "string" ? o.transform : undefined,
          stroke: typeof o.stroke === "string" ? o.stroke : undefined,
          strokeWidth: typeof o.strokeWidth === "number" ? o.strokeWidth : undefined,
          strokeLinecap: validStrokeLinecap(o.strokeLinecap) ? o.strokeLinecap : undefined,
          strokeLinejoin: validStrokeLinejoin(o.strokeLinejoin) ? o.strokeLinejoin : undefined,
          opacity: typeof o.opacity === "number" ? o.opacity : undefined,
        }))
        .filter((o) => o.id !== "" && o.tag !== "")
    : [];
  const status = q.status === "PASS" ? "NEEDS_REVIEW" : QUALITY_STATUSES.includes(q.status as typeof QUALITY_STATUSES[number]) ? (q.status as VectorRebuildCandidate["quality"]["status"]) : "unchecked";
  return {
    id: c.id, engine,
    ...extensions,
    ...(structured ? { structured } : {}),
    ...(textRecovery ? { textRecovery } : {}),
    ...(referenceInput ? { referenceInput } : {}),
    ...(referenceRedraw ? { referenceRedraw } : {}),
    ...(c.smartReport && typeof c.smartReport === "object" ? { smartReport: { productionReady: typeof (c.smartReport as Record<string,unknown>).productionReady === "boolean" ? (c.smartReport as {productionReady:boolean}).productionReady : undefined, qualityScore: typeof (c.smartReport as Record<string,unknown>).qualityScore === "number" ? (c.smartReport as {qualityScore:number}).qualityScore : undefined, report: str((c.smartReport as Record<string,unknown>).report), reportDetail: str((c.smartReport as Record<string,unknown>).reportDetail) } } : {}),
    engineVersion: str(c.engineVersion),
    svg: namedStructuredSvg ?? str(c.svg),
    ...(typeof c.outlineSvg==="string"?{outlineSvg:c.outlineSvg}:{}),
    preview: str(c.preview),
    previewHash: typeof c.previewHash === "string" && /^[a-f0-9]{64}$/.test(c.previewHash) ? c.previewHash : undefined,
    width: num(c.width), height: num(c.height), elapsedMs: num(c.elapsedMs),
    objects,
    document: c.document && typeof c.document === "object" && !Array.isArray(c.document) ? c.document as Record<string, unknown> : undefined,
    parameters,
    protectedRegions: Array.isArray(c.protectedRegions) ? structuredClone(c.protectedRegions) as VectorRebuildDraft["protectedRegions"] : undefined,
    operation: c.operation === "refit" ? "refit" : "trace",
    parentCandidateId: typeof c.parentCandidateId === "string" ? c.parentCandidateId : undefined,
    createdAt: typeof c.createdAt === "number" ? num(c.createdAt) : undefined,
    objectsTruncated: bool(c.objectsTruncated),
    quality: {
      status, profile: str(q.profile), issues,
      rmse: typeof q.rmse === "number" && Number.isFinite(q.rmse) ? q.rmse : undefined,
      edgeIou: typeof q.edgeIou === "number" && Number.isFinite(q.edgeIou) ? q.edgeIou : undefined,
      alphaIou: typeof q.alphaIou === "number" && Number.isFinite(q.alphaIou) ? q.alphaIou : undefined,
      maxMeasuredBoundaryError: typeof q.maxMeasuredBoundaryError === "number" && Number.isFinite(q.maxMeasuredBoundaryError) ? q.maxMeasuredBoundaryError : undefined,
      samplingStep: typeof q.samplingStep === "number" && Number.isFinite(q.samplingStep) ? q.samplingStep : undefined,
    },
  };
}

/**
 * 规范化草稿：验证数组/对象/枚举/数值边界并修复（旧缺字段默认 0），
 * 不浅信任持久化数据。结构性不可用（无 id/源/配置骨架）返回 undefined。
 */
export function asVectorRebuildDraft(value: unknown): VectorRebuildDraft | undefined {
  if (!value || typeof value !== 'object') return undefined;
  if(draftCache.has(value))return draftCache.get(value);
  const result=validateVectorDraft(value);
  draftCache.set(value,result);
  if(result)draftCache.set(result,result);
  return result;
}
function validateVectorDraft(value: unknown): VectorRebuildDraft | undefined {
  if (!value || typeof value !== "object") return undefined;
  const d = value as Record<string, unknown>;
  if (d.schemaVersion !== 1) return undefined;
  if (d.operationRevision !== undefined && (!Number.isSafeInteger(d.operationRevision) || Number(d.operationRevision) < 0 || Number(d.operationRevision) >= Number.MAX_SAFE_INTEGER)) return undefined;
  if (typeof d.id !== "string" || !d.id || typeof d.boardId !== "string" || typeof d.nodeId !== "string" || !d.nodeId) return undefined;
  const s = (d.source && typeof d.source === "object" ? d.source : null) as Record<string, unknown> | null;
  if (!s || typeof s.hash !== "string") return undefined;
  const cfg = (d.config && typeof d.config === "object" ? d.config : {}) as Record<string, unknown>;
  if (cfg.engine === "structured-redraw" && cfg.tolerance !== undefined && ![0.5,1,1.5].includes(cfg.tolerance as number)) throw Error("结构化细节设置无效：仅支持精细、标准和简洁");
  // 新分区偏好显式损坏时拒绝整份草稿，不能静默丢字段后覆盖旧记录。
  const hasFlatColors = Object.prototype.hasOwnProperty.call(cfg, "flatColors");
  if (hasFlatColors && !validFlatColors(cfg.flatColors)) return undefined;
  const engine = isRetiredVectorEngine(cfg.engine) ? "structured-redraw" : cfg.engine === "vtracer-baseline" ? "smart-vector" : ENGINES.includes(cfg.engine as VectorRebuildEngine) ? (cfg.engine as VectorRebuildEngine) : "structured-redraw";
  const smart = cfg.engine === "vtracer-baseline" ? { ...BASELINE_SMART_CONFIG } : cfg.smart !== undefined || engine === "smart-vector" ? normalizeSmartVectorConfig(cfg.smart) : undefined;
  const execution = EXECUTIONS.includes(d.execution as typeof EXECUTIONS[number]) ? (d.execution as VectorRebuildDraft["execution"]) : "idle";
  const attachment = ATTACHMENTS.includes(d.attachment as typeof ATTACHMENTS[number]) ? (d.attachment as VectorRebuildDraft["attachment"]) : "draft";
  const source = { hash: s.hash, width: num(s.width), height: num(s.height), revision: num(s.revision) };
  const referenceRedrawEditor = d.referenceRedrawEditor === undefined ? undefined : normalizeReferenceRedrawEditor(d.referenceRedrawEditor);
  if (d.referenceRedrawEditor !== undefined && !referenceRedrawEditor) return undefined;
  const structureReview = d.structureReview === undefined ? undefined : normalizeVectorStructureReview(d.structureReview, { src: str(s.src), ...source });
  if (d.structureReview !== undefined && !structureReview) return undefined;
  const referenceRebuild = d.referenceRebuild === undefined ? undefined : normalizeReferenceRebuild(d.referenceRebuild);
  if (d.referenceRebuild !== undefined && !referenceRebuild) return undefined;
  const textRecovery = d.textRecovery === undefined ? undefined : normalizeVectorTextPlan(d.textRecovery, source);
  if (d.textRecovery !== undefined && !textRecovery) return undefined;
  const reference = d.reference === undefined ? undefined : normalizeVectorReference(d.reference, { src: str(s.src), ...source, revision: num(s.revision) });
  if (d.reference !== undefined && !reference) return undefined;
  const projectiveFailure = d.projectiveFailure === undefined ? undefined : normalizeProjectiveFailure(d.projectiveFailure, { id:d.id,boardId:d.boardId,nodeId:d.nodeId,operationRevision:num(d.operationRevision),source:{src:str(s.src),...source},reference });
  if (d.projectiveFailure !== undefined && !projectiveFailure) return undefined;
  // 新图文字段损坏时保留整份原记录，不能裁掉文字/候选后静默保存。
  if (Array.isArray(d.candidates) && d.candidates.some((c) => c && typeof c === "object" && ((isNewEngine((c as Record<string, unknown>).engine) || ["baseSvg", "textLayer", "productionParts", "unlimitedWarnings"].some(key => key in c)) || (c as Record<string, unknown>).engine === "structured-redraw" || (c as Record<string, unknown>).structured !== undefined || (c as Record<string, unknown>).engine === "reference-calibrated" || (c as Record<string, unknown>).textRecovery !== undefined || (c as Record<string, unknown>).referenceInput !== undefined || (c as Record<string, unknown>).referenceRedraw !== undefined) && !normalizeVectorCandidate(c, source))) return undefined;
  const candidates = Array.isArray(d.candidates) ? d.candidates.map((c) => normalizeVectorCandidate(c, source)).filter((c): c is VectorRebuildCandidate => !!c) : [];
  const regions = Array.isArray(d.protectedRegions)
    ? d.protectedRegions.filter((r): r is Record<string, unknown> => !!r && typeof r === "object" && typeof (r as Record<string, unknown>).id === "string")
        .map((r) => ({ id: str(r.id), x: num(r.x), y: num(r.y), width: num(r.width), height: num(r.height) }))
    : [];
  const selectedCandidateId = typeof d.selectedCandidateId === "string" && candidates.some((c) => c.id === d.selectedCandidateId)
    ? d.selectedCandidateId
    : undefined;
  const tolerance = isRetiredVectorEngine(cfg.engine) ? 1 : num(cfg.tolerance, engine === "structured-redraw" ? 1 : 2);
  const host = d.host && typeof d.host === "object" ? d.host as Record<string, unknown> : s;
  return {
    schemaVersion: 1,
    ...(d.structureCorrections !== undefined ? {structureCorrections:copyStructureCorrections(d.structureCorrections,num(s.width),num(s.height))} : {}),
    id: d.id, boardId: d.boardId, nodeId: d.nodeId,
    ...(referenceRedrawEditor ? { referenceRedrawEditor } : {}),
    ...(structureReview ? { structureReview } : {}),
    ...(textRecovery ? { textRecovery } : {}),
    ...(reference ? { reference } : {}),
    ...(referenceRebuild ? { referenceRebuild } : {}),
    ...(projectiveFailure ? { projectiveFailure } : {}),
    source: { src: str(s.src), hash: s.hash, width: num(s.width), height: num(s.height), revision: num(s.revision) },
    host: { src: str(host.src), hash: str(host.hash), width: num(host.width), height: num(host.height), revision: num(host.revision) },
    config: { ...structuredColorOptions(cfg), ...structuredTextSettings(cfg), ...advancedSettings(cfg,
      isNewEngine(engine) ? source : undefined), computeDevice: cfg.computeDevice==='gpu'||cfg.computeDevice==='cpu'?cfg.computeDevice:'auto', ...(cfg.engine === "vtracer-baseline" || cfg.smartBaseline === true ? { smartBaseline: true as const } : {}), ...(smart ? { smart } : {}), outputBackground: /^#[0-9a-f]{6}$/i.test(str(cfg.outputBackground)) ? str(cfg.outputBackground) : "preserve", engine, protectDetails: bool(cfg.protectDetails), tolerance, lockedPalette: strArray(cfg.lockedPalette), ...(hasFlatColors ? { flatColors: cfg.flatColors as number } : {}) },
    execution, attachment,
    ...compactVectorCandidates(candidates,selectedCandidateId),
    protectedRegions: regions,
    selectedObjectIds: strArray(d.selectedObjectIds),
    operationRevision: num(d.operationRevision),
    error: typeof d.error === "string" ? d.error : undefined,
  };
}

/**
 * 源版本守卫：同一性 = 内容 SHA256 + 尺寸 + 节点 rev。
 * 不比较 src 字符串本身 —— 重开工程后同一图片可能被 blobStore 重新水合/
 * 换成等价 dataURL，内容 hash 才是身份。
 */
export function sourceMatches(frozen: VectorRebuildDraft["source"], probe: VectorSourceProbe): boolean {
  return (
    frozen.hash === probe.hash &&
    frozen.width === probe.width &&
    frozen.height === probe.height &&
    frozen.revision === probe.revision
  );
}

/** 重新打开面板：旧的 running（多为关软件时任务被掐断）标 interrupted，落库由调用方做 */
export function markInterruptedIfRunning(draft: VectorRebuildDraft): VectorRebuildDraft {
  return draft.execution === "running" ? { ...draft, execution: "interrupted", error: draft.error ?? "任务被中断（重新打开时标记）" } : draft;
}

/** 新建草稿：源变化时旧候选全部作废，保留用户引擎偏好；操作版本从 0 起 */
export function createVectorRebuildDraft(args: {
  nodeId: string;
  boardId: string;
  probe: VectorSourceProbe;
  previous?: VectorRebuildDraft;
}): VectorRebuildDraft {
  const prev = args.previous;
  return {
    schemaVersion: 1,
    id: `vrd_${crypto.randomUUID()}`,
    boardId: args.boardId,
    nodeId: args.nodeId,
    ...(prev?.referenceRedrawEditor ? { referenceRedrawEditor: structuredClone(prev.referenceRedrawEditor) } : {}),
    source: { src: args.probe.src, hash: args.probe.hash, width: args.probe.width, height: args.probe.height, revision: args.probe.revision },
    host: { src: args.probe.src, hash: args.probe.hash, width: args.probe.width, height: args.probe.height, revision: args.probe.revision },
    config: {
      computeDevice: prev?.config.computeDevice??'auto',
      ...(prev?.config.fine ? { fine: normalizeFineVectorConfig(prev.config.fine) } : {}),
      ...(prev?.config.llmSvg || prev?.config.engine === "llm-svg" ? { llmSvg: normalizeLlmSvgConfig(prev.config.llmSvg) } : {}),
      ...(prev?.config.unlimited ? { unlimited: normalizeUnlimitedSvgConfig(prev.config.unlimited) } : {}),
      ...(prev?.config.textMode === "trace" && (isNewEngine(prev.config.engine) || prev.config.fine || prev.config.unlimited) ? { textMode: "trace" as const } : {}),
      ...(prev?{...structuredColorOptions(prev.config),...(prev.source.hash===args.probe.hash?structuredTextSettings(prev.config):{})}:{gradient:'auto' as const,layering:'stacked' as const}),
      engine: isRetiredVectorEngine(prev?.config?.engine) ? "structured-redraw" : prev?.config?.engine === "vtracer-baseline" ? "smart-vector" : prev?.config?.engine === "source-svg" ? "structured-redraw" : prev?.config?.engine ?? ("structured-redraw" as VectorRebuildEngine),
      ...(prev?.config.smartBaseline || prev?.config.engine === "vtracer-baseline" ? { smartBaseline: true as const } : {}),
      ...(prev?.config.engine === "vtracer-baseline" ? { smart: { ...BASELINE_SMART_CONFIG } } : prev?.config.smart ? { smart: structuredClone(prev.config.smart) } : {}),
      protectDetails: prev?.config?.protectDetails ?? false,
      tolerance: isRetiredVectorEngine(prev?.config?.engine) ? 1 : prev?.config?.tolerance ?? 1,
      outputBackground: prev?.config.outputBackground ?? "preserve",
      lockedPalette: Array.isArray(prev?.config?.lockedPalette) ? [...prev.config.lockedPalette] : [],
      // 只保留旧草稿的分区偏好；新草稿不注入已下线引擎的参数。
      ...(prev?.config.flatColors !== undefined ? { flatColors: prev.config.flatColors } : {}),
    },
    execution: "idle",
    attachment: "draft",
    candidates: [],
    protectedRegions: [],
    selectedObjectIds: [],
    operationRevision: 0,
  };
}

/** 生成本轮实际执行快照；未支持的设置保留在权威草稿，绝不写回或删除。 */
export function getVectorRebuildExecutionPlan(draft: VectorRebuildDraft) {
  const config = structuredClone(draft.config);
  if (config.engine === "vtracer-baseline") { config.engine = "smart-vector"; config.smart = { ...BASELINE_SMART_CONFIG }; config.smartBaseline = true; config.tolerance = 2; }
  if (config.engine === "smart-vector") config.smart = normalizeSmartVectorConfig(config.smart);
  if (isRetiredVectorEngine(config.engine)) { config.engine = "structured-redraw"; config.tolerance = 1; }
  if (config.engine === "fine-vector") config.fine = normalizeFineVectorConfig(config.fine);
  if (config.engine === "unlimited-svg") config.unlimited = normalizeUnlimitedSvgConfig(config.unlimited);
  if (config.engine === "llm-svg") config.llmSvg = normalizeLlmSvgConfig(config.llmSvg);
  const inactiveReasons: string[] = [];
  if (config.protectDetails) inactiveReasons.push("细节保护");
  if (draft.protectedRegions.length) inactiveReasons.push(`保护框 ${draft.protectedRegions.length} 个`);
  if (config.lockedPalette.length) inactiveReasons.push(`锁定色板 ${config.lockedPalette.length} 色`);
  if (draft.textRecovery?.enabled) inactiveReasons.push("文字恢复");
  if (Object.prototype.hasOwnProperty.call(config, "flatColors")) {
    inactiveReasons.push("平面主体色分区");
    delete config.flatColors;
  }
  return {
    config: { ...config, protectDetails: false, lockedPalette: [], tolerance: config.tolerance },
    protectedRegions: [],
    textRecovery: undefined,
    inactiveReasons,
  };
}

/** 对实际执行值严格拒绝未支持的约束；保留此门，调用方须先明确投影和告知。 */
export function constraintRefusal(draft: VectorRebuildDraft): string | null {
  if (isRetiredVectorEngine(draft.config.engine)) return "旧引擎已下线，不能局部重算或编辑共边；请使用结构化重绘建立新候选";
  if (Object.prototype.hasOwnProperty.call(draft.config, "flatColors")) {
    if (!validFlatColors(draft.config.flatColors)) return "主体色数必须为2～16的整数（含背景）";
    return "平面主体色分区属于已下线引擎，当前仅保留历史偏好";
  }
  if (draft.textRecovery?.enabled) return "旧图文重建引擎已下线，历史文字候选仍可导出";
  if (draft.config.engine === "source-svg") return null;
  if (draft.config.engine === "fine-vector" || draft.config.engine === "unlimited-svg" || draft.config.engine === "llm-svg") return null;
  if (draft.config.engine === "structured-redraw" && ![0.5,1,1.5].includes(draft.config.tolerance)) return "结构化细节容差须为0.5、1或1.5";
  if (!Number.isFinite(draft.config.tolerance)) return "误差参数必须是有限数值";
  if (draft.config.protectDetails || draft.protectedRegions.length || draft.config.lockedPalette.length) return "旧路径保护与锁定色板不参与当前引擎执行";
  if (draft.config.tolerance < 0.5 || draft.config.tolerance > 8) return "实验描摹参数范围为0.5～8";
  return null;
}

export const VECTOR_REBUILD_ENGINES: VectorRebuildEngine[] = ENGINES.filter(e => e !== "vtracer-baseline" && e !== "source-svg" && !isRetiredVectorEngine(e));

const candidateKeys=new WeakMap<VectorRebuildCandidate,string>();
function candidateKey(c:VectorRebuildCandidate):string {
  const hit=candidateKeys.get(c);if(hit)return hit;
  const stable=(v:unknown):unknown=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable((v as Record<string,unknown>)[k])])):v;
  let hash=2166136261;for(let i=0;i<c.svg.length;i++)hash=Math.imul(hash^c.svg.charCodeAt(i),16777619);
  const key=JSON.stringify([c.engine,c.width,c.height,stable(c.parameters),stable(c.structured?.corrections),...(isNewEngine(c.engine) ? [c.parentCandidateId ?? null] : []),...(c.productionParts ? [stable(c.productionParts)] : []),c.svg.length,hash>>>0]);candidateKeys.set(c,key);return key;
}
/** 哈希只作索引，命中后仍比较原 SVG，避免碰撞吞掉不同结果；不改原数组和撤销历史。 */
export function compactVectorCandidates(input:VectorRebuildCandidate[],selectedCandidateId?:string) {
  const buckets=new Map<string,VectorRebuildCandidate[]>(),unique:VectorRebuildCandidate[]=[];
  for(const c of input){const key=candidateKey(c),bucket=buckets.get(key)??[],same=bucket.find(p=>p.svg===c.svg && p.baseSvg===c.baseSvg);
    if(same){if(selectedCandidateId===c.id)selectedCandidateId=same.id;continue;}
    bucket.push(c);buckets.set(key,bucket);unique.push(c);
  }
  const recent=new Set(unique.slice(-3));
  return {candidates:unique.filter(c=>recent.has(c)||c.id===selectedCandidateId),selectedCandidateId};
}
