import { PROJECTIVE_WORK_MAXIMUM } from "./projectiveWork";
/** 失败证据合同：不含候选、SVG或可供拟合绕门的prepared结果。 */
import type { VectorProjectiveFailureDiagnostic, VectorRebuildDraft } from "../types";
import type { Homography, Point, ProjectiveGeometricRefinement, ProjectiveLineEvaluation, ProjectiveTransformWithLinesFit } from "./projectiveProjection";

export type ProjectiveFailureLocation = { gate: "fit-point" | "holdout-point" | "line-group" | "line-member" | "calculation"; pointId: string | null; lineId: string | null; contour: number | null; segment: number | null };
export type ProjectiveFailureFirst = ProjectiveFailureLocation & { message: string; qualityFailure: boolean };
type Sample = { id: string; reference: Point; source: string; uncertaintyPx: number | null };
export interface ProjectiveFailureReport {
  schemaVersion: 1; kind: "projective-calibration-failure"; notCandidate: true;
  objectId: string; surfaceId: string; gatePx: number; firstFailure: ProjectiveFailureFirst;
  fit: { H: Homography | null; algorithm: "point-only" | "mixed-incidence-projector-dlt-v1" | "point-only+geometric-ls-lm-v1" | "mixed-incidence-projector-dlt-v1+geometric-ls-lm-v1" | null; residualsPx: number[] | null; maxResidualPx: number | null; diagnostics: NonNullable<ProjectiveTransformWithLinesFit["diagnostics"]> | null; refinement?: ProjectiveGeometricRefinement["diagnostics"] | null; refinementError?: string | null };
  points: { id: string; role: string; model: Point | null; reference: Point | null; uncertaintyPx: number | null; status: "evaluated" | "unused"; projected: Point | null; dx: number | null; dy: number | null; residualPx: number | null }[];
  lines: { id: string; role: string; status: "evaluated" | "unknown" | "unused" | "error"; uncertaintyPx: number | null; evaluation: ProjectiveLineEvaluation | null; error: string | null; members: { contour: number; segment: number; samples: Sample[]; evaluation: ProjectiveLineEvaluation | null; status: "evaluated" | "error"; error: string | null }[] }[];
  partial: boolean; interruption: { name: string; message: string } | null;
  /** 0起始输入位置；memberNext非null时lineNext组仍未完成，未知组从未评价。 */
  unmeasured: { pointNext: number; pointTotal: number; lineNext: number; lineTotal: number; memberNext: number | null; memberTotal: number | null };
  accounting: { initialRemaining: number; budgetRemaining: number; workUsed: number; units: "shared visitor units" };
}
const MAX_BYTES = 1048576;
export class ProjectiveCalibrationFailure extends Error {
  readonly diagnosticJson: string;
  readonly qualityFailure: boolean;
  constructor(first: ProjectiveFailureFirst, report: ProjectiveFailureReport) {
    super(first.message); this.name = "ProjectiveCalibrationFailure"; this.qualityFailure = first.qualityFailure;
    // 仅序列化已按原预算逐项收集的有界数据；这是字节primitive，不再评价/遍历几何。
    let json = JSON.stringify(report);
    if (new TextEncoder().encode(json).byteLength > MAX_BYTES) {
      report.partial = true; report.interruption = { name: "DiagnosticLimit", message: "诊断超过1MiB，明细未保存" };
      report.points = []; report.lines = [];
      report.unmeasured = { ...report.unmeasured, pointNext: 0, lineNext: 0, memberNext: null, memberTotal: null };
      json = JSON.stringify(report);
    }
    this.diagnosticJson = json;
  }
}

/** 仅本次内部异常可挂接已构造载荷；caller仍须先完成原source/R和CAS守卫。
 * 不解析载荷、不访问几何或补预算。重开草稿的外部数据另走严格结构验证。
 */
export function bindProjectiveFailure(error:ProjectiveCalibrationFailure,draft:VectorRebuildDraft,taskId:string):VectorProjectiveFailureDiagnostic|undefined {
  if(!(error instanceof ProjectiveCalibrationFailure)||!draft.reference||draft.reference.referenceToSource.length!==9||!/^vr_[a-zA-Z0-9_]+$/.test(taskId))return;
  const s=draft.source,r=draft.reference;
  return {schemaVersion:1,kind:"projective-calibration-failure",notCandidate:true,
    source:{hash:s.hash,width:s.width,height:s.height,revision:s.revision},reference:{hash:r.hash,width:r.width,height:r.height,revision:s.revision},
    referenceToSource:[...r.referenceToSource] as Homography,attempt:{draftId:draft.id,boardId:draft.boardId,nodeId:draft.nodeId,operationRevision:draft.operationRevision,taskId},reportJson:error.diagnosticJson};
}

const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const exact=(v:unknown,ks:string[]):v is Record<string,unknown>=>record(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.prototype.hasOwnProperty.call(v,k));
const number=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const nonnegative=(v:unknown):v is number=>number(v)&&v>=0;
const integer=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0;
const text=(v:unknown):v is string=>typeof v==="string"&&v.length<=2048;
const nums=(v:unknown,min:number,max=min):v is number[]=>Array.isArray(v)&&v.length>=min&&v.length<=max&&v.every(number);
const point=(v:unknown)=>nums(v,2);
const nullable=(v:unknown,check:(v:unknown)=>boolean)=>v===null||check(v);
function evaluation(v:unknown):boolean {
  if(!exact(v,["lineResiduals","maxSourceEndpointDistancePx","maxSupportPerpendicularDistancePx","maxSupportSegmentDistancePx"])||!nonnegative(v.maxSourceEndpointDistancePx)||!nonnegative(v.maxSupportPerpendicularDistancePx)||!nonnegative(v.maxSupportSegmentDistancePx)||!Array.isArray(v.lineResiduals)||v.lineResiduals.length!==1)return false;
  return v.lineResiduals.every(r=>exact(r,["measuredLine","predictedLine","projectedModel","sourceEndpointDistancesPx","maxSourceEndpointDistancePx","supportPerpendicularDistancesPx","maxSupportPerpendicularDistancePx","supportSegmentDistancesPx","maxSupportSegmentDistancePx","tlsSupportDistancesPx","maxTlsSupportDistancePx","supportSpanPx","covarianceEigenvalues"])&&nums(r.measuredLine,3)&&nums(r.predictedLine,3)&&Array.isArray(r.projectedModel)&&r.projectedModel.length===2&&r.projectedModel.every(point)&&nums(r.sourceEndpointDistancesPx,2)&&nums(r.supportPerpendicularDistancesPx,3,64)&&nums(r.supportSegmentDistancesPx,3,64)&&nums(r.tlsSupportDistancesPx,3,64)&&nums(r.covarianceEigenvalues,2)&&[r.maxSourceEndpointDistancePx,r.maxSupportPerpendicularDistancePx,r.maxSupportSegmentDistancePx,r.maxTlsSupportDistancePx,r.supportSpanPx].every(nonnegative));
}
/** 外部草稿重开/CAS读取的结构验证（独立于数学预算）；不运行估计器、投影或补算。 */
export function parseProjectiveFailureReport(json:unknown):ProjectiveFailureReport|undefined {
  if(typeof json!=="string"||json.length>MAX_BYTES||new TextEncoder().encode(json).byteLength>MAX_BYTES)return;
  let v:unknown;try{v=JSON.parse(json);}catch{return;}
  if(!exact(v,["schemaVersion","kind","notCandidate","objectId","surfaceId","gatePx","firstFailure","fit","points","lines","partial","interruption","unmeasured","accounting"])||v.schemaVersion!==1||v.kind!=="projective-calibration-failure"||v.notCandidate!==true||!text(v.objectId)||!text(v.surfaceId)||!number(v.gatePx)||v.gatePx<=0||v.gatePx>2||typeof v.partial!=="boolean")return;
  const f=v.firstFailure,h=v.fit,u=v.unmeasured,a=v.accounting;
  if(!exact(f,["gate","pointId","lineId","contour","segment","message","qualityFailure"])||!["fit-point","holdout-point","line-group","line-member","calculation"].includes(String(f.gate))||!text(f.message)||typeof f.qualityFailure!=="boolean"||![f.pointId,f.lineId].every(x=>nullable(x,text))||![f.contour,f.segment].every(x=>nullable(x,integer)))return;
  if(!(exact(h,["H","algorithm","residualsPx","maxResidualPx","diagnostics"])||exact(h,["H","algorithm","residualsPx","maxResidualPx","diagnostics","refinement","refinementError"]))||!nullable(h.H,x=>nums(x,9))||!nullable(h.algorithm,x=>["point-only","mixed-incidence-projector-dlt-v1","point-only+geometric-ls-lm-v1","mixed-incidence-projector-dlt-v1+geometric-ls-lm-v1"].includes(String(x)))||!nullable(h.residualsPx,x=>nums(x,4,64))||!nullable(h.maxResidualPx,nonnegative))return;
  if(h.diagnostics!==null){const d=h.diagnostics;if(!exact(d,["modelTransform","referenceTransform","featureBlockConditions","qrDiagonal","eigenvalues"])||!nums(d.modelTransform,9)||!nums(d.referenceTransform,9)||!nums(d.featureBlockConditions,4,128)||!nums(d.qrDiagonal,9)||!nums(d.eigenvalues,9))return;}
  if(typeof h.algorithm==="string"&&h.algorithm.endsWith("+geometric-ls-lm-v1")&&!("refinement" in h))return;
  if("refinement" in h){
    if(!nullable(h.refinementError,text))return;
    if(h.refinement!==null){const d=h.refinement;if(!exact(d,["initialH","initialCost","finalCost","initialMaxPointResidualPx","iterations","acceptedSteps","stopReason","fixedIndex","lambdaFinal"])||!nums(d.initialH,9)||![d.initialCost,d.finalCost,d.initialMaxPointResidualPx,d.lambdaFinal].every(nonnegative)||Number(d.finalCost)>Number(d.initialCost)||!integer(d.iterations)||Number(d.iterations)>100||!integer(d.acceptedSteps)||Number(d.acceptedSteps)>Number(d.iterations)||!integer(d.fixedIndex)||Number(d.fixedIndex)>8||!["relative-improvement","step-size","lambda-limit","iteration-limit","no-improvement"].includes(String(d.stopReason)))return;}
  }
  if(!Array.isArray(v.points)||v.points.length>2048||!v.points.every(p=>exact(p,["id","role","model","reference","uncertaintyPx","status","projected","dx","dy","residualPx"])&&text(p.id)&&["fit","holdout","unused"].includes(String(p.role))&&["evaluated","unused"].includes(String(p.status))&&[p.model,p.reference,p.projected].every(x=>nullable(x,point))&&nullable(p.uncertaintyPx,nonnegative)&&[p.dx,p.dy].every(x=>nullable(x,number))&&nullable(p.residualPx,nonnegative)))return;
  if(!Array.isArray(v.lines)||v.lines.length>64||!v.lines.every(l=>exact(l,["id","role","status","uncertaintyPx","evaluation","error","members"])&&text(l.id)&&["fit","holdout","unused"].includes(String(l.role))&&["evaluated","unknown","unused","error"].includes(String(l.status))&&nullable(l.uncertaintyPx,nonnegative)&&nullable(l.evaluation,evaluation)&&nullable(l.error,text)&&Array.isArray(l.members)&&l.members.length<=256&&l.members.every(m=>exact(m,["contour","segment","samples","evaluation","status","error"])&&integer(m.contour)&&integer(m.segment)&&["evaluated","error"].includes(String(m.status))&&nullable(m.error,text)&&nullable(m.evaluation,evaluation)&&Array.isArray(m.samples)&&m.samples.length<=64&&m.samples.every(s=>exact(s,["id","reference","source","uncertaintyPx"])&&text(s.id)&&point(s.reference)&&["measured","derived","estimated","unknown"].includes(String(s.source))&&nullable(s.uncertaintyPx,nonnegative)))))return;
  if(!nullable(v.interruption,x=>exact(x,["name","message"])&&text(x.name)&&text(x.message))||!exact(u,["pointNext","pointTotal","lineNext","lineTotal","memberNext","memberTotal"])||![u.pointNext,u.pointTotal,u.lineNext,u.lineTotal].every(integer)||!nullable(u.memberNext,integer)||!nullable(u.memberTotal,integer)||Number(u.pointTotal)>2048||Number(u.lineTotal)>64||Number(u.pointNext)>Number(u.pointTotal)||Number(u.lineNext)>Number(u.lineTotal))return;
  if(!exact(a,["initialRemaining","budgetRemaining","workUsed","units"])||![a.initialRemaining,a.budgetRemaining,a.workUsed].every(integer)||Number(a.initialRemaining)>PROJECTIVE_WORK_MAXIMUM||Number(a.budgetRemaining)>Number(a.initialRemaining)||a.workUsed!==Number(a.initialRemaining)-Number(a.budgetRemaining)||a.units!=="shared visitor units")return;
  return v as unknown as ProjectiveFailureReport;
}
/** 外壳绑定本草稿/原图/参考/原R和attempt；媒体URL不进入诊断。 */
export function normalizeProjectiveFailure(value:unknown,draft:Pick<VectorRebuildDraft,"id"|"boardId"|"nodeId"|"operationRevision"|"source"|"reference">):VectorProjectiveFailureDiagnostic|undefined {
  if(!exact(value,["schemaVersion","kind","notCandidate","source","reference","referenceToSource","attempt","reportJson"])||value.schemaVersion!==1||value.kind!=="projective-calibration-failure"||value.notCandidate!==true||!draft.reference||!parseProjectiveFailureReport(value.reportJson))return;
  const a=value.attempt,s=value.source,r=value.reference;
  if(!exact(a,["draftId","boardId","nodeId","operationRevision","taskId"])||a.draftId!==draft.id||a.boardId!==draft.boardId||a.nodeId!==draft.nodeId||!integer(a.operationRevision)||Number(a.operationRevision)>draft.operationRevision||!text(a.taskId)||!/^vr_[a-zA-Z0-9_]+$/.test(String(a.taskId)))return;
  if(!exact(s,["hash","width","height","revision"])||!exact(r,["hash","width","height","revision"])||["hash","width","height","revision"].some(k=>s[k]!==draft.source[k as keyof typeof draft.source])||r.hash!==draft.reference.hash||r.width!==draft.reference.width||r.height!==draft.reference.height||r.revision!==draft.source.revision||!nums(value.referenceToSource,9)||value.referenceToSource.some((n,i)=>n!==draft.reference!.referenceToSource[i]))return;
  return { schemaVersion:1,kind:"projective-calibration-failure",notCandidate:true,source:{...s} as VectorProjectiveFailureDiagnostic["source"],reference:{...r} as VectorProjectiveFailureDiagnostic["reference"],referenceToSource:[...value.referenceToSource] as Homography,attempt:{...a} as VectorProjectiveFailureDiagnostic["attempt"],reportJson:value.reportJson as string };
}
