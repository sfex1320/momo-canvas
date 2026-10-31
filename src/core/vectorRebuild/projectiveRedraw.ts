import { PROJECTIVE_WORK_MAXIMUM } from "./projectiveWork";
/** schema2严格编译：数值/来源/预算关卡不等同于视觉或生产批准。 */
import type { VectorProjectiveRedrawPlan, VectorProjectiveRedrawObject, VectorProjectiveRedrawSurface, VectorProjectiveLineGroup, VectorProjectiveConnector, VectorProjectiveSilhouette, VectorProjectiveVisibleSpan, VectorRebuildObject, VectorRebuildQuality, VectorStructureSource } from "../types";
import { hashMasterGeometry } from "./referenceRedrawEditor";
import { fitProjectiveTransform, fitProjectiveTransformWithLines, refineProjectiveTransformGeometric, evaluateProjectiveLineResiduals, projectRationalCubic, flattenRationalCubic, type Cubic, type Point, type Homography, type RationalCubic, type ProjectiveTransformFit, type ProjectiveTransformWithLinesFit, type ProjectiveGeometricRefinement, type ProjectiveLinePair, type ProjectiveLineEvaluation, type WorkBudget } from "./projectiveProjection";
import { buildProjectiveVisibility, projectivePathData, projectiveLineClipReport, type ProjectiveVisibilityPathInput, type ProjectiveVisibilityResult } from "./projectiveVisibility";
import { buildObservedLine, validateObservedLine, type ObservedLineBinding, type ObservedLineReport } from "./observedLine";
import { buildObservedCurve, validateObservedCurve, type ObservedCurveReport } from "./observedCurve";
import { ProjectiveCalibrationFailure, type ProjectiveFailureFirst, type ProjectiveFailureLocation, type ProjectiveFailureReport } from "./projectiveDiagnostic";

type Source = VectorStructureSource & { revision: number };
type RecordValue = Record<string, unknown>;
export interface ProjectiveRedrawSurfaceReport {
  id: string; role: VectorProjectiveRedrawSurface["role"]; status: "known" | "unknown"; reason: string;
  depthSource: VectorProjectiveRedrawSurface["depthSource"];
  fit?: ProjectiveTransformFit; fitPointIds?: string[];
  holdout?: { pointIds: string[]; residualsPx: number[]; maxResidualPx: number };
  maxSourceApproximationPx?: number; maxEndpointAdjustmentBoundPx?: number;
  sourceUncertaintyPx?: (number | null)[];
  pathId?: string;
  fitAlgorithm?: NonNullable<ProjectiveFailureReport["fit"]["algorithm"]>;
  fitRefinement?: ProjectiveGeometricRefinement["diagnostics"];
  lineGroups?: ProjectiveLineGroupReport[];
  visibleSpans?: VectorProjectiveVisibleSpan[];
  pathData?: string;
}
export interface ProjectiveLineGroupReport { definition: VectorProjectiveLineGroup; evaluation?: ProjectiveLineEvaluation; members?: { contour: number; segment: number; evaluation: ProjectiveLineEvaluation }[] }
export interface ProjectiveConnectorReport { definition: VectorProjectiveConnector; projected?: [Point,Point]; visibleReference?: [Point,Point]; residualsPx?: [number,number]; pathId?: string; pathData?: string; maxSourceApproximationPx?: number }
export interface ProjectiveSilhouetteReport {
  definition: VectorProjectiveSilhouette; status: "ok" | "unsolved" | "invalid-ends" | "not-visible";
  tStar?: number; A?: Point; B?: Point; t0?: number; t1?: number; visibleReference?: [Point,Point];
  endReferenceDistancesPx?: [number|null,number|null]; sampleResidualsPx?: number[]; sampleParameters?: number[]; sampleOutOfRange?: boolean[]; maxPerpendicularPx?: number;
  backRootT?: number|null; backRootDeltaT?: number|null; backAngleDeg?: number|null;
  pathId?: string; pathData?: string; maxSourceApproximationPx?: number;
  clipApplied?: boolean; clipCount?: number; clippedFraction?: number; clippingBasis?: string;
}
export interface ProjectiveRedrawObjectReport {
  id: string;
  /** 绑定实际校验过的母版；形状确认仍是人工声明，不是视觉批准。 */
  master: VectorProjectiveRedrawObject["master"];
  surfaces: ProjectiveRedrawSurfaceReport[];
  connectors?: ProjectiveConnectorReport[];
  silhouettes?: ProjectiveSilhouetteReport[];
  observedLines?: ObservedLineReport[];
  observedCurves?: ObservedCurveReport[];
}
export interface ProjectiveRedrawResult {
  engineVersion: "projective-surface-v1"; svg: string; objects: VectorRebuildObject[];
  reports: ProjectiveRedrawObjectReport[]; calibration: VectorProjectiveRedrawPlan; quality: VectorRebuildQuality;
  visibility: ProjectiveVisibilityResult;
  renderingContract: ProjectiveVisibilityResult["renderingContract"];
  accounting: { workUsed: number; budgetRemaining: number; units: string; synchronousBoundary: string };
  accuracyScope: { referenceResiduals: string; sourceApproximation: string; serialization: string; physicalStrokeProjection: false };
}
const MAX_WORK=PROJECTIVE_WORK_MAXIMUM, MAX_NODES=100000, MAX_BYTES=1048576;
const rec=(v:unknown):v is RecordValue=>!!v&&typeof v==="object"&&!Array.isArray(v);
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=1e7;
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
function fail(message:string):never{throw Error(message);}
function checkAbort(signal?:AbortSignal):void{if(signal?.aborted){const e=Error("操作已取消");e.name="AbortError";throw e;}}
function checkBudget(b:WorkBudget):void{if(!Number.isInteger(b.remaining)||b.remaining<0||b.remaining>MAX_WORK)fail(`工作预算须为0..${PROJECTIVE_WORK_MAXIMUM}的整数`);}
function visitor(budget:WorkBudget,signal?:AbortSignal):()=>void{return()=>{checkAbort(signal);if(budget.remaining<1)fail("共享工作预算已耗尽，不能省略点、孔、验证或输出");budget.remaining--;};}
function text(v:unknown,label:string,allowEmpty=false):asserts v is string{if(typeof v!=="string"||(!allowEmpty&&!v.trim())||v.length>512)fail(`${label}须为有界字符串`);}
function keys(v:unknown,allowed:string[],visit:()=>void,label:string):asserts v is RecordValue{
  if(!rec(v))fail(`${label}结构无效`);
  const known=new Set(allowed);for(const k in v){visit();if(!Object.prototype.hasOwnProperty.call(v,k)||!known.has(k))fail(`${label}含未声明字段${k}`);}
}
function tuple(v:unknown,n:number,label:string,visit:()=>void):asserts v is number[]{
  if(!Array.isArray(v)||v.length!==n)fail(`${label}必须是精确${n}项元组`);
  for(const x of v){visit();if(!finite(x))fail(`${label}含非有限或超范围坐标`);}
}
function identity(v:unknown,revision:boolean,visit:()=>void):asserts v is Source{
  keys(v,["hash","width","height",...(revision?["revision"]:[])],visit,"图像身份");
  if(!hash(v.hash)||!Number.isSafeInteger(v.width)||Number(v.width)<=0||Number(v.width)>1e7||!Number.isSafeInteger(v.height)||Number(v.height)<=0||Number(v.height)>1e7||revision&&(!Number.isSafeInteger(v.revision)||Number(v.revision)<0))fail("图像身份hash/尺寸/revision无效");
}
/** 只访问身份的data descriptor，src等媒体载荷不进入几何JSON或复制预算。 */
function callerIdentity(v:unknown,revision:boolean,visit:()=>void):Source{
  if(!rec(v))fail("调用者图像身份无效");const out:RecordValue={};
  for(const k of ["hash","width","height",...(revision?["revision"]:[])]){visit();const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!("value"in d))fail("调用者图像身份不允许访问器");out[k]=d.value;}
  identity(out,revision,visit);return out as Source;
}
/** 同步有界快照供public runner在第一次媒体await前使用；不信任prepared标签。 */
export function snapshotProjectiveRedrawPlan(value:unknown,budget:WorkBudget={remaining:MAX_WORK},signal?:AbortSignal):VectorProjectiveRedrawPlan{
  checkBudget(budget);checkAbort(signal);const visit=visitor(budget,signal),active=new Set<object>();let nodes=0,chars=0;
  const copy=(v:unknown,depth:number):unknown=>{
    visit();if(++nodes>MAX_NODES||depth>32)fail("JSON输入节点或深度超限");
    if(v===null||typeof v==="boolean")return v;
    if(typeof v==="number"){if(!Number.isFinite(v))fail("JSON输入含非有限数");return v;}
    if(typeof v==="string"){chars+=v.length;if(v.length>512||chars>MAX_BYTES)fail("JSON输入字符串超限");return v;}
    if(typeof v!=="object"||!v)fail("JSON输入含函数/undefined或非数据值");
    if(active.has(v))fail("JSON输入含循环");
    const array=Array.isArray(v),proto=Object.getPrototypeOf(v);
    if(array?proto!==Array.prototype:proto!==Object.prototype&&proto!==null)fail("JSON输入只允许普通数据结构");
    if(Object.getOwnPropertyDescriptor(v,"toJSON"))fail("JSON输入禁止toJSON方法");
    active.add(v);const out:unknown[]|RecordValue=array?[]:{};
    if(array){
      if(v.length>MAX_NODES)fail("JSON输入数组长度超限");
      for(let i=0;i<v.length;i++){visit();const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d||!("value"in d)||!d.enumerable)fail("JSON输入含稀疏数组或访问器");(out as unknown[]).push(copy(d.value,depth+1));}
    }
    // for-in逐实际可枚举key短路，先取得descriptor而非触发getter；不先对任意输入Object.keys。
    let count=0;
    for(const k in v){
      visit();if(!Object.prototype.hasOwnProperty.call(v,k))fail("JSON输入含继承字段");
      if(array){if(!/^(?:0|[1-9]\d*)$/.test(k)||Number(k)>=(v as unknown[]).length)fail("JSON数组含额外字段");continue;}
      if(++count>64||k.length>128||["__proto__","prototype","constructor"].includes(k))fail("JSON输入字段数量或名称异常");
      const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!("value"in d)||!d.enumerable)fail("JSON输入禁止访问器");
      (out as RecordValue)[k]=copy(d.value,depth+1);
    }
    // 原生ownKeys元数据枚举是不可中断的JS运行时primitive；不声称任意恶意
    // 非JSON对象的隐藏key表会按几何预算逐key生成。先在可枚举树短路后立即
    // 拒绝隐藏字段/Symbol；可接受JSON结构的表长已由64字段/数组长度限定。
    const ownKeys=Reflect.ownKeys(v);
    if(ownKeys.length!==(array?(v as unknown[]).length+1:count))fail("JSON输入含不可枚举字段/Symbol或异常数组结构");
    for(const k of ownKeys){visit();if(typeof k!=="string")fail("JSON输入不允许Symbol字段");const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!("value"in d)||(!d.enumerable&&!(array&&k==="length")))fail("JSON输入禁止隐藏字段或访问器");}
    active.delete(v);return out;
  };
  const result=copy(value,0);
  // 树已被有界且逐节点计账；JSON/UTF8是最多1MiB的字节primitive，非FLOP预算。
  if(new TextEncoder().encode(JSON.stringify(result)).byteLength>MAX_BYTES)fail("校准JSON输入超过1MiB");
  validatePlan(result,visit);return result as unknown as VectorProjectiveRedrawPlan;
}
function validatePlan(value:unknown,visit:()=>void):void{
  keys(value,["schemaVersion","route","source","reference","referenceToSource","maxResidualPx","sourceApproximationPx","cameraId","frameId","objects","scene","occlusionPolicies"],visit,"投影校准");const p=value;
  if(p.schemaVersion!==2||p.route!=="projective-surface-v1")fail("投影校准只接受schemaVersion2/projective-surface-v1");
  identity(p.source,true,visit);identity(p.reference,false,visit);tuple(p.referenceToSource,9,"referenceToSource",visit);
  if(!finite(p.maxResidualPx)||p.maxResidualPx<=0||p.maxResidualPx>2||!finite(p.sourceApproximationPx)||p.sourceApproximationPx<=0||p.sourceApproximationPx>.1)fail("残差门≤2参考像素、近似门≤0.1源像素且须为正数");
  text(p.cameraId,"cameraId");text(p.frameId,"frameId");
  keys(p.scene,["coordinateFrame","cameraId","frameId","faces"],visit,"场景");
  if(p.scene.coordinateFrame!=="source-pixel"||p.scene.cameraId!==p.cameraId||p.scene.frameId!==p.frameId)fail("场景相机camera/frame须与计划同一source-pixel约定");
  if(!Array.isArray(p.scene.faces)||!p.scene.faces.length||p.scene.faces.length>5000)fail("场景scene必须显式提供1..5000个已知或unknown面；请补充场景数据，不会自动猜深度");
  if(!Array.isArray(p.occlusionPolicies)||p.occlusionPolicies.length>5000)fail("场景遮挡策略数量无效");
  if(!Array.isArray(p.objects)||!p.objects.length||p.objects.length>16)fail("对象数量须为1..16");
  const ids=new Set<string>();let totalPoints=0;
  for(const o of p.objects){
    visit();keys(o,["id","label","geometry","master","surfaces","style","connectors","silhouettes","observedLines","observedCurves"],visit,"对象");text(o.id,"对象id");if(ids.has(o.id))fail("对象ID重复");ids.add(o.id);if(o.label!==undefined)text(o.label,"对象label");
    keys(o.master,["id","version","sha256","sourceSha256","adapterVersion","shapeConfirmed","importInfo"],visit,"母版");
    text(o.master.id,"母版id");text(o.master.version,"母版version");if(!hash(o.master.sha256)||o.master.sourceSha256!==undefined&&!hash(o.master.sourceSha256)||typeof o.master.shapeConfirmed!=="boolean")fail("母版SHA或形状确认字段无效");if(o.master.adapterVersion!==undefined)text(o.master.adapterVersion,"母版adapterVersion");
    if(o.master.importInfo!==undefined){const i=o.master.importInfo;keys(i,["viewBox","unit","transformBaked","elementId","elementIndex","subpathIds"],visit,"母版导入信息");tuple(i.viewBox,4,"母版viewBox",visit);if(i.viewBox[2]<=0||i.viewBox[3]<=0||i.unit!=="px"||i.transformBaked!==true||!Number.isSafeInteger(i.elementIndex)||Number(i.elementIndex)<0||!Array.isArray(i.subpathIds)||i.subpathIds.length>256)fail("母版导入信息无效");text(i.elementId,"母版elementId");for(const id of i.subpathIds){visit();text(id,"subpathId");}}
    validateGeometry(o.geometry,visit);
    keys(o.style,["stroke","strokeWidthPx","linecap","linejoin","miterLimit","fill","fillRule","opacity"],visit,"样式");
    for(const k of ["fill","stroke"]){visit();if(typeof o.style[k]!=="string"||!/^(?:none|#[a-f0-9]{3}|#[a-f0-9]{6})$/i.test(String(o.style[k])))fail("填充/描边颜色须为none或明确RGB");}
    if(!finite(o.style.strokeWidthPx)||o.style.strokeWidthPx<0||o.style.strokeWidthPx>100000||!["butt","round","square"].includes(String(o.style.linecap))||!["miter","round","bevel"].includes(String(o.style.linejoin))||!["nonzero","evenodd"].includes(String(o.style.fillRule))||!finite(o.style.opacity)||o.style.opacity<0||o.style.opacity>1||o.style.miterLimit!==undefined&&(!finite(o.style.miterLimit)||o.style.miterLimit<1||o.style.miterLimit>64)||o.style.linejoin==="miter"&&o.style.miterLimit===undefined)fail("描边、fillRule或透明度样式无效");
    if(!Array.isArray(o.surfaces)||!o.surfaces.length||o.surfaces.length>32)fail("独立面数量须为1..32");const faceIds=new Set<string>();
    for(const s of o.surfaces){
      visit();keys(s,["id","role","status","reason","points","supportDepth","depthSource","incidentFaceIDs","lineGroups","visibleSpans"],visit,"独立面");text(s.id,"面id");text(s.reason,"面的来源/未知原因",s.status==="known");
      if(faceIds.has(s.id)||!["front","back","side"].includes(String(s.role))||!["known","unknown"].includes(String(s.status))||!["measured","derived","estimated","unknown"].includes(String(s.depthSource)))fail("独立面ID、角色、状态或深度来源无效");faceIds.add(s.id);
      if(s.supportDepth!==null)tuple(s.supportDepth,3,"supportDepth",visit);
      if(!Array.isArray(s.incidentFaceIDs)||s.incidentFaceIDs.length>5000||!Array.isArray(s.points)||(totalPoints+=s.points.length)>2048)fail("独立面关联或全局测点数量超限");
      const incidentIds=new Set<string>();for(const id of s.incidentFaceIDs){visit();text(id,"incidentFaceID");if(incidentIds.has(id))fail("incidentFaceID重复");incidentIds.add(id);}
      const pointIds=new Set<string>();let fit=0,holdout=0;
      for(const q of s.points){
        visit();keys(q,["id","model","reference","role","source","uncertaintyPx","note"],visit,"测点");text(q.id,"测点id");if(pointIds.has(q.id))fail("测点ID重复");pointIds.add(q.id);
        if(q.model!==null)tuple(q.model,2,"母版点",visit);if(q.reference!==null)tuple(q.reference,2,"参考点",visit);
        if(!["fit","holdout","unused"].includes(String(q.role))||!["measured","derived","estimated","unknown"].includes(String(q.source))||q.uncertaintyPx!==null&&(!finite(q.uncertaintyPx)||q.uncertaintyPx<0))fail("测点角色/来源/不确定度无效");if(q.note!==undefined)text(q.note,"测点说明",true);
        if(q.role==="fit")fit++;if(q.role==="holdout")holdout++;
        if(s.status==="known"&&q.role!=="unused"&&(q.model===null||q.reference===null||!["measured","derived"].includes(String(q.source))))fail("拟合/留出点须坐标完整且来源为measured/derived");
      }
      if(s.status==="known"&&(fit<4||fit>64||holdout<2||holdout>64))fail("每个已知面须4..64个拟合点及2..64个独立留出点，不截断或抽样");
      if(s.status==="known"&&(s.supportDepth===null||!["measured","derived"].includes(String(s.depthSource))))fail("已知面须明确可靠深度supportDepth；不会由正面/厚度猜测");
    }
    validateProjectiveRedrawExtensions(o as unknown as VectorProjectiveRedrawObject,visit,n=>{totalPoints+=n;if(totalPoints>2048)fail("全局点与线支持/连接观测超过2048上限");},p as unknown as ObservedLineBinding);
  }
}
function validateGeometry(g:unknown,visit:()=>void):void{
  if(!rec(g))fail("母版几何结构无效");
  if(g.kind==="rectangle"){keys(g,["kind","x","y","width","height"],visit,"矩形");for(const k of ["x","y","width","height"]){visit();if(!finite(g[k]))fail("矩形几何含非有限数");}if(Number(g.width)<=0||Number(g.height)<=0)fail("矩形须正尺寸");return;}
  keys(g,["kind","contours"],visit,"曲线母版");if(g.kind!=="bezier"||!Array.isArray(g.contours)||!g.contours.length||g.contours.length>256)fail("曲线母版contours无效");let count=0;
  for(const c of g.contours){visit();keys(c,["closed","segments"],visit,"子路径");if(typeof c.closed!=="boolean"||!Array.isArray(c.segments)||!c.segments.length||(count+=c.segments.length)>8192)fail("子路径闭合/曲线数量无效");let end:Point|undefined;
    for(const curve of c.segments){visit();if(!Array.isArray(curve)||curve.length!==4)fail("每段Bezier须精确4控制点");for(const p of curve)tuple(p,2,"三次控制点",visit);if(end&&(end[0]!==curve[0][0]||end[1]!==curve[0][1]))fail("母版C0不连续，禁止静默修补断开线段");end=curve[3] as Point;}
    if(c.closed&&end&&(end[0]!==c.segments[0][0][0]||end[1]!==c.segments[0][0][1]))fail("closed母版子路径须显式闭合C0；请版本化保留SVG关闭边语义，禁止静默snap");
  }
}
const eq=(a:Point,b:Point)=>a[0]===b[0]&&a[1]===b[1];
const outwardValue=new Float64Array(1),outwardBits=new BigUint64Array(outwardValue.buffer);
function nextUp(value:number):number{if(value===Number.POSITIVE_INFINITY||Number.isNaN(value))return value;if(value===0)return Number.MIN_VALUE;outwardValue[0]=value;outwardBits[0]+=value>0?1n:-1n;return outwardValue[0];}
function projectPoint(h:Homography,p:Point):Point{const w=h[6]*p[0]+h[7]*p[1]+h[8];if(!Number.isFinite(w)||w===0)fail("单应在对应点分母为零/非有限");const r:Point=[(h[0]*p[0]+h[1]*p[1]+h[2])/w,(h[3]*p[0]+h[4]*p[1]+h[5])/w];if(!r.every(finite))fail("单应对应点投影超范围");return r;}
function contours(o:VectorProjectiveRedrawObject):{closed:boolean;segments:Cubic[]}[]{
  if(o.geometry.kind==="bezier")return o.geometry.contours;
  const g=o.geometry,p:Point[]=[[g.x,g.y],[g.x+g.width,g.y],[g.x+g.width,g.y+g.height],[g.x,g.y+g.height]];
  return[{closed:true,segments:p.map((a,i)=>{const b=p[(i+1)%4];return[a,[a[0]+(b[0]-a[0])/3,a[1]+(b[1]-a[1])/3],[a[0]+2*(b[0]-a[0])/3,a[1]+2*(b[1]-a[1])/3],b];})}];
}
function masterCurve(o:VectorProjectiveRedrawObject,ci:unknown,si:unknown,visit:()=>void):Cubic{
  visit();if(!Number.isSafeInteger(ci)||Number(ci)<0||!Number.isSafeInteger(si)||Number(si)<0)fail("母版contour/segment须为非负整数");
  const c=contours(o)[Number(ci)]?.segments[Number(si)];if(!c)fail("母版contour/segment索引越界");return c;
}
function support(curve:Cubic,visit:()=>void):{a:Point;b:Point;dx:number;dy:number;length:number}{
  visit();const a=curve[0],b=curve[3],dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
  if(length<=1e-9||!Number.isFinite(length))fail("母版直边端点退化");
  for(const p of curve){visit();if(Math.abs((p[0]-a[0])*(dy/length)-(p[1]-a[1])*(dx/length))>1e-9)fail("lineGroups只能绑定字面共线控制点，不能把曲线当直线");}
  return{a,b,dx,dy,length};
}
function sameSupport(a:Cubic,b:Cubic,visit:()=>void):boolean{
  const line=support(a,visit);for(const p of b){visit();if(Math.abs((p[0]-line.a[0])*(line.dy/line.length)-(p[1]-line.a[1])*(line.dx/line.length))>1e-9)return false;}return true;
}
function fraction(v:unknown):v is number{return finite(v)&&v>=0&&v<=1;}
function uncertainty(v:unknown):boolean{return v===null||finite(v)&&v>=0;}
/** 编辑器和生成器共用新字段的严格数据门；不拟合，不冒充视觉批准。 */
export function validateProjectiveRedrawExtensions(o:VectorProjectiveRedrawObject,visit?:()=>void,observe?:(n:number)=>void,binding?:ObservedLineBinding):void{
  let localWork=PROJECTIVE_WORK_MAXIMUM,localObservations=0;visit??=()=>{if(localWork<1)fail("扩展验证工作预算已耗尽");localWork--;};observe??=n=>{localObservations+=n;if(localObservations>2048)fail("扩展验证全局观测超过2048");};
  if(o.connectors===undefined&&o.silhouettes===undefined&&o.observedLines===undefined&&o.observedCurves===undefined&&o.surfaces.every(s=>s.lineGroups===undefined&&s.visibleSpans===undefined))return;
  validateGeometry(o.geometry,visit);
  for(const s of o.surfaces){
    visit();
    if(s.lineGroups!==undefined){
      if(!Array.isArray(s.lineGroups)||s.lineGroups.length>64)fail("每面lineGroups上限64");
      const ids=new Set<string>(),sampleIds=new Set<string>(),referenceLocations=new Set<string>(),groupLines:Cubic[]=[];
      for(const q of s.points){visit();if(q.role!=="unused"&&q.reference)referenceLocations.add(q.reference.join(","));}
      for(const g of s.lineGroups){
        visit();keys(g,["id","status","role","source","uncertaintyPx","evidence","reason","members"],visit,"直线组");text(g.id,"直线组id");text(g.evidence,"直线组依据");text(g.reason,"直线组原因");
        if(ids.has(g.id)||!["known","unknown"].includes(g.status)||!["fit","holdout","unused"].includes(g.role)||!["measured","derived","estimated","unknown"].includes(g.source)||!uncertainty(g.uncertaintyPx))fail("直线组ID/状态/角色/来源无效");ids.add(g.id);
        if(g.status==="known"&&!["measured","derived"].includes(g.source))fail("known直线组须有measured/derived来源");
        if(!Array.isArray(g.members)||!g.members.length||g.members.length>256)fail("直线组有限成员须1..256");
        let first:Cubic|undefined,total=0;const members=new Set<string>();
        for(const member of g.members){
          visit();keys(member,["contour","segment","samples"],visit,"有限直边成员");const c=masterCurve(o,member.contour,member.segment,visit);support(c,visit);
          const key=`${member.contour}:${member.segment}`;if(members.has(key))fail("同组有限成员重复");members.add(key);
          if(first&&!sameSupport(first,c,visit))fail("同组成员必须是同一canonical支撑直线");first??=c;
          if(!Array.isArray(member.samples)||member.samples.length>64||g.status==="known"&&member.samples.length<3)fail("known有限成员须3..64个直接支持；unknown不凑点");
          total+=member.samples.length;observe(member.samples.length);
          for(const sample of member.samples){
            visit();keys(sample,["id","reference","source","uncertaintyPx","evidence"],visit,"线支持");text(sample.id,"线支持id");text(sample.evidence,"线支持依据");tuple(sample.reference,2,"线支持参考坐标",visit);
            if(sampleIds.has(sample.id)||!["measured","derived","estimated","unknown"].includes(sample.source)||!uncertainty(sample.uncertaintyPx)||g.status==="known"&&!["measured","derived"].includes(sample.source))fail("线支持ID/来源/不确定度无效");sampleIds.add(sample.id);
            if(g.status==="known"&&g.role!=="unused"){const location=sample.reference.join(",");if(referenceLocations.has(location))fail("线支持不能重复参考像素或复用原fit/held点");referenceLocations.add(location);}
          }
        }
        if(total>64)fail("每个支撑线组最多64支持，不截断");
        for(const previous of groupLines){visit();if(sameSupport(previous,first!,visit))fail("同一canonical支撑直线只能一个组/角色，不能拆fit/held或复制增权");}groupLines.push(first!);
      }
    }
    if(s.visibleSpans!==undefined){
      if(!Array.isArray(s.visibleSpans)||!s.visibleSpans.length||s.visibleSpans.length>16384)fail("可见区间须1..16384，禁止漏列母版段");
      const ids=new Set<string>(),bySegment=new Map<string,VectorProjectiveVisibleSpan[]>();
      for(const span of s.visibleSpans){
        visit();keys(span,["id","contour","segment","t0","t1","status","evidence","reason"],visit,"可见区间");text(span.id,"区间id");text(span.evidence,"区间依据");text(span.reason,"区间原因");masterCurve(o,span.contour,span.segment,visit);
        if(ids.has(span.id)||!fraction(span.t0)||!fraction(span.t1)||span.t0>=span.t1||!["visible","hidden","unknown"].includes(span.status))fail("可见区间ID/状态/范围无效");ids.add(span.id);const key=`${span.contour}:${span.segment}`,list=bySegment.get(key)??[];list.push(span);bySegment.set(key,list);
      }
      const cs=contours(o);
      for(let ci=0;ci<cs.length;ci++)for(let si=0;si<cs[ci].segments.length;si++){
        visit();const list=bySegment.get(`${ci}:${si}`);if(!list)fail("visibleSpans须覆盖每个母版段，包括hidden/unknown");list.sort((a,b)=>(visit(),a.t0-b.t0));let t=0;
        for(const span of list){visit();if(span.t0!==t)fail("visibleSpans分区有间隙或重叠");t=span.t1;}if(t!==1)fail("visibleSpans分区未覆盖到1");
      }
    }
  }
  if(o.connectors!==undefined){
    if(!Array.isArray(o.connectors)||o.connectors.length>4096)fail("显式连接上限4096");const ids=new Set<string>();
    for(const c of o.connectors){
      visit();keys(c,["id","fromSurfaceId","toSurfaceId","anchor","status","t0","t1","referenceEndpoints","uncertaintyPx","source","evidence","reason"],visit,"显式连接");text(c.id,"连接id");text(c.fromSurfaceId,"连接起面");text(c.toSurfaceId,"连接终面");text(c.evidence,"连接依据");text(c.reason,"连接原因");
      if(ids.has(c.id)||c.fromSurfaceId===c.toSurfaceId||!["visible","hidden","unknown"].includes(c.status)||!["measured","derived","estimated","unknown"].includes(c.source)||!fraction(c.t0)||!fraction(c.t1)||c.t0>=c.t1)fail("连接ID/面/状态/参数无效");ids.add(c.id);
      keys(c.anchor,["contour","segment","t"],visit,"连接同母版锚点");masterCurve(o,c.anchor.contour,c.anchor.segment,visit);if(!fraction(c.anchor.t))fail("连接锚点t须0..1");
      let from:VectorProjectiveRedrawSurface|undefined,to:VectorProjectiveRedrawSurface|undefined;for(const s of o.surfaces){visit();if(s.id===c.fromSurfaceId)from=s;if(s.id===c.toSurfaceId)to=s;}if(!from||!to)fail("连接引用未知surface ID");
      if(!Array.isArray(c.uncertaintyPx)||c.uncertaintyPx.length!==2||!c.uncertaintyPx.every(uncertainty))fail("连接两端不确定度无效");
      if(c.referenceEndpoints!==null){if(!Array.isArray(c.referenceEndpoints)||c.referenceEndpoints.length!==2)fail("连接参考端点须精确两个");for(const p of c.referenceEndpoints)tuple(p,2,"连接参考端点",visit);observe(2);}
      if(c.status==="visible"){
        if(from.status!=="known"||to.status!=="known"||c.referenceEndpoints===null||!["measured","derived"].includes(c.source))fail("visible连接须两个独立已校准面及直接端点观测");
        if(JSON.stringify(from.supportDepth)!==JSON.stringify(to.supportDepth)||JSON.stringify(from.incidentFaceIDs)!==JSON.stringify(to.incidentFaceIDs))fail("当前二维连接须相同显式支持平面/incident，不猜物理连接深度");
      }
    }
  }
  if(o.silhouettes!==undefined){
    if(!Array.isArray(o.silhouettes)||o.silhouettes.length>64)fail("每对象投影轮廓线最多64条");const ids=new Set<string>();
    for(const s of o.silhouettes){
      visit();keys(s,["id","fromSurfaceId","toSurfaceId","segment","status","ends","samples","evidence","reason"],visit,"投影轮廓线");
      for(const k of ["id","fromSurfaceId","toSurfaceId","evidence","reason"] as const){visit();text(s[k],`轮廓线${k}`);}
      if(ids.has(s.id)||!["visible","hidden","unknown"].includes(s.status))fail("轮廓线ID重复或状态无效");ids.add(s.id);
      const from=o.surfaces.find(f=>(visit(),f.id===s.fromSurfaceId)),to=o.surfaces.find(f=>(visit(),f.id===s.toSurfaceId));
      if(from?.role!=="front"||to?.role!=="back")fail("轮廓线须引用存在的front起面及back终面");
      keys(s.segment,["contour","segment","tBracket"],visit,"轮廓母版段");const c=masterCurve(o,s.segment.contour,s.segment.segment,visit);
      // 与直线组相同的共线精度；退化点段也没有可辨认的轮廓根。
      let curved=false;for(let i=0;i<4;i++)for(let j=i+1;j<4;j++)for(let k=j+1;k<4;k++){
        visit();const dx=c[j][0]-c[i][0],dy=c[j][1]-c[i][1],length=Math.hypot(dx,dy);
        if(length>1e-9&&Math.abs((c[k][0]-c[i][0])*(dy/length)-(c[k][1]-c[i][1])*(dx/length))>1e-9)curved=true;
      }
      if(!curved)fail("直线段或退化段没有投影侧壁轮廓");
      tuple(s.segment.tBracket,2,"轮廓根区间",visit);const [lo,hi]=s.segment.tBracket;
      if(!fraction(lo)||!fraction(hi)||lo>=hi||hi-lo<.05)fail("轮廓根区间须0≤lo<hi≤1且宽度至少0.05");
      if(!Array.isArray(s.ends)||s.ends.length!==2)fail("轮廓线ends须精确两端");
      for(const end of s.ends){
        visit();keys(end,rec(end)&&end.kind==="tangent"?["kind"]:["kind","reference","uncertaintyPx"],visit,"轮廓线端点");
        if(end.kind==="reference-termination"){tuple(end.reference,2,"轮廓终止参考点",visit);if(!uncertainty(end.uncertaintyPx))fail("轮廓终止点不确定度无效");observe(1);}
        else if(end.kind!=="tangent")fail("轮廓端点须tangent或reference-termination");
      }
      if(!Array.isArray(s.samples)||s.samples.length>64||s.status==="visible"&&s.samples.length<3)fail("visible轮廓线须3..64个样本");observe(s.samples.length);const sampleIds=new Set<string>();
      for(const q of s.samples){
        visit();keys(q,["id","reference","source","uncertaintyPx","evidence"],visit,"轮廓样本");text(q.id,"轮廓样本id");text(q.evidence,"轮廓样本依据");tuple(q.reference,2,"轮廓参考样本",visit);
        if(sampleIds.has(q.id)||q.source!=="measured"||!uncertainty(q.uncertaintyPx))fail("轮廓样本ID/来源/不确定度无效");sampleIds.add(q.id);
      }
      if(s.status==="visible"){
        if(from.status!=="known"||to.status!=="known")fail("visible轮廓线须两个独立已校准面");
        if(JSON.stringify(from.supportDepth)!==JSON.stringify(to.supportDepth)||JSON.stringify(from.incidentFaceIDs)!==JSON.stringify(to.incidentFaceIDs))fail("二维轮廓线须与连接线相同的显式支持平面/incident约定");
        if(o.style.stroke==="none"||o.style.strokeWidthPx<=0||o.style.opacity<=0)fail("visible轮廓线须有实际可见描边");
      }
    }
  }
  if(o.observedLines!==undefined){
    if(!binding)fail("观测线须有父计划原图/参考/R绑定");if(!Array.isArray(o.observedLines)||o.observedLines.length>64)fail("每对象直接观测有限线最多64");const ids=new Set<string>(),inventoryIds=new Set<string>();
    for(const line of o.observedLines){visit();validateObservedLine(line,binding,visit,observe);if(ids.has(line.id)||inventoryIds.has(line.inventoryId))fail("观测线id/inventory重复，同一有限边不能多来源重复输出");ids.add(line.id);inventoryIds.add(line.inventoryId);if(line.status==="visible"&&(o.style.stroke==="none"||o.style.strokeWidthPx<=0||o.style.opacity<=0))fail("visible观测有限线须有实际可见的父对象描边，不能输出透明/无描边冒充");}
  }
  if(o.observedCurves!==undefined){
    if(!binding)fail("观测三次须有父计划原图/参考/R绑定");if(!Array.isArray(o.observedCurves)||o.observedCurves.length>16)fail("每对象固定观测三次最多16");const ids=new Set<string>(),inventoryIds=new Set<string>();
    for(const curve of o.observedCurves){visit();validateObservedCurve(curve,binding,visit,observe);if(ids.has(curve.id)||inventoryIds.has(curve.inventoryId))fail("观测三次id/inventory重复");ids.add(curve.id);inventoryIds.add(curve.inventoryId);for(const line of o.observedLines??[]){visit();if(line.inventoryId===curve.inventoryId)fail("同一有限边不能同时用line和curve重复输出");}if(curve.status==="visible"&&(o.style.stroke==="none"||o.style.strokeWidthPx<=0||o.style.opacity<=0))fail("visible观测三次须有实际可见描边");}
  }
}
function linePair(o:VectorProjectiveRedrawObject,g:VectorProjectiveLineGroup,visit:()=>void):ProjectiveLinePair{
  const first=masterCurve(o,g.members[0].contour,g.members[0].segment,visit),basis=support(first,visit);let lo=0,hi=basis.length;let a=first[0],b=first[3];const reference:Point[]=[];
  for(const member of g.members){visit();const c=masterCurve(o,member.contour,member.segment,visit);for(const p of [c[0],c[3]]){visit();const t=((p[0]-basis.a[0])*basis.dx+(p[1]-basis.a[1])*basis.dy)/basis.length;if(t<lo){lo=t;a=p;}if(t>hi){hi=t;b=p;}}for(const q of member.samples){visit();reference.push(q.reference);}}
  return{model:[a,b],reference};
}
function lineGate(e:ProjectiveLineEvaluation,gate:number):void{
  if(e.maxSourceEndpointDistancePx>gate||e.maxSupportPerpendicularDistancePx>gate||e.maxSupportSegmentDistancePx>gate)fail(`直线三类残差须分别<=${gate}参考像素（端点${e.maxSourceEndpointDistancePx}，垂距${e.maxSupportPerpendicularDistancePx}，有限段${e.maxSupportSegmentDistancePx}）`);
}
/** 私有纯评价：只读本次原H；永不拟合、输出几何或提供prepared-fit入口。 */
function collectSurfaceFailure(o:VectorProjectiveRedrawObject,s:VectorProjectiveRedrawSurface,gate:number,fit:ProjectiveTransformFit|undefined,mixed:ProjectiveTransformWithLinesFit|undefined,prior:ProjectiveRedrawSurfaceReport,refinementError:string|null,first:ProjectiveFailureFirst,budget:WorkBudget,signal:AbortSignal|undefined,initialRemaining:number):ProjectiveFailureReport{
  const visit=visitor(budget,signal),report:ProjectiveFailureReport={schemaVersion:1,kind:"projective-calibration-failure",notCandidate:true,objectId:o.id,surfaceId:s.id,gatePx:gate,firstFailure:first,
    fit:{H:fit?.H??null,algorithm:prior.fitAlgorithm??null,residualsPx:fit?.residualsPx??null,maxResidualPx:fit?.maxResidualPx??null,diagnostics:mixed?.diagnostics??null,refinement:prior.fitRefinement??null,refinementError},points:[],lines:[],partial:false,interruption:null,
    unmeasured:{pointNext:0,pointTotal:s.points.length,lineNext:0,lineTotal:s.lineGroups?.length??0,memberNext:null,memberTotal:null},accounting:{initialRemaining,budgetRemaining:budget.remaining,workUsed:initialRemaining-budget.remaining,units:"shared visitor units"}};
  const interrupted=(error:unknown)=>{report.partial=true;report.interruption={name:error instanceof Error?error.name:"Error",message:(error instanceof Error?error.message:String(error)).slice(0,2048)};};
  if(!fit){report.partial=true;report.interruption={name:"FitUnavailable",message:"原计算未返回H，未补算"};return report;}
  try{
    for(let i=0;i<s.points.length;i++){
      visit();const q=s.points[i];
      if(q.role==="unused")report.points.push({id:q.id,role:q.role,model:q.model,reference:q.reference,uncertaintyPx:q.uncertaintyPx,status:"unused",projected:null,dx:null,dy:null,residualPx:null});
      else{const projected=projectPoint(fit.H,q.model!),dx=projected[0]-q.reference![0],dy=projected[1]-q.reference![1];report.points.push({id:q.id,role:q.role,model:q.model,reference:q.reference,uncertaintyPx:q.uncertaintyPx,status:"evaluated",projected,dx,dy,residualPx:Math.hypot(dx,dy)});}
      report.unmeasured.pointNext=i+1;
    }
    for(let i=0;i<(s.lineGroups?.length??0);i++){
      visit();const g=s.lineGroups![i],cached=prior.lineGroups?.[i];
      const row:ProjectiveFailureReport["lines"][number]={id:g.id,role:g.role,status:g.status==="unknown"?"unknown":g.role==="unused"?"unused":"evaluated",uncertaintyPx:g.uncertaintyPx,evaluation:null,error:null,members:[]};report.lines.push(row);
      if(g.status!=="known"||g.role==="unused"){report.unmeasured.lineNext=i+1;continue;}
      report.unmeasured.memberNext=0;report.unmeasured.memberTotal=g.members.length;
      try{row.evaluation=cached?.evaluation??evaluateProjectiveLineResiduals(fit.H,[linePair(o,g,visit)],{budget,signal});}
      catch(error){row.status="error";row.error=(error instanceof Error?error.message:String(error)).slice(0,2048);if(signal?.aborted||budget.remaining===0)throw error;interrupted(error);}
      for(let j=0;j<g.members.length;j++){
        visit();const member=g.members[j],samples=member.samples.map(q=>(visit(),{id:q.id,reference:q.reference,source:q.source,uncertaintyPx:q.uncertaintyPx}));
        const item:ProjectiveFailureReport["lines"][number]["members"][number]={contour:member.contour,segment:member.segment,samples,evaluation:null,status:"evaluated",error:null};row.members.push(item);
        try{const old=cached?.members?.find(m=>(visit(),m.contour===member.contour&&m.segment===member.segment));if(old)item.evaluation=old.evaluation;else{const c=masterCurve(o,member.contour,member.segment,visit);item.evaluation=evaluateProjectiveLineResiduals(fit.H,[{model:[c[0],c[3]],reference:samples.map(q=>(visit(),q.reference))}],{budget,signal});}}
        catch(error){item.status="error";item.error=(error instanceof Error?error.message:String(error)).slice(0,2048);if(signal?.aborted||budget.remaining===0)throw error;interrupted(error);}
        report.unmeasured.memberNext=j+1;
      }
      report.unmeasured.lineNext=i+1;report.unmeasured.memberNext=null;report.unmeasured.memberTotal=null;
    }
  }catch(error){interrupted(error);}
  report.accounting.budgetRemaining=budget.remaining;report.accounting.workUsed=initialRemaining-budget.remaining;return report;
}
/** 新receipt复核与生成共用计算；只用fit观测，held绝不入拟合。 */
export function projectiveSurfaceCalibration(o:VectorProjectiveRedrawObject,s:VectorProjectiveRedrawSurface,gate:number,budget:WorkBudget,signal?:AbortSignal):ProjectiveRedrawSurfaceReport{
  const initialRemaining=budget.remaining;
  const visit=visitor(budget,signal),row:ProjectiveRedrawSurfaceReport={id:s.id,role:s.role,status:s.status,reason:s.reason,depthSource:s.depthSource};
  let fit:ProjectiveTransformFit|undefined,mixed:ProjectiveTransformWithLinesFit|undefined;
  let refinementError:string|null=null;
  let location:ProjectiveFailureLocation={gate:"calculation",pointId:null,lineId:null,contour:null,segment:null},qualityFailure=false;
  try{
  if(s.visibleSpans!==undefined)row.visibleSpans=structuredClone(s.visibleSpans);
  if(s.lineGroups!==undefined)row.lineGroups=s.lineGroups.map(definition=>(visit(),{definition:structuredClone(definition)}));
  if(s.status==="unknown")return row;
  const fitPoints:typeof s.points=[],held:typeof s.points=[],models=new Set<string>(),references=new Set<string>();
  for(const q of s.points){visit();if(q.role==="unused")continue;const mk=q.model!.join(","),rk=q.reference!.join(",");if(models.has(mk)||references.has(rk))fail("拟合与留出点须独立位置");models.add(mk);references.add(rk);(q.role==="fit"?fitPoints:held).push(q);}
  const fitLines:ProjectiveLinePair[]=[];for(const g of s.lineGroups??[]){visit();if(g.status==="known"&&g.role==="fit")fitLines.push(linePair(o,g,visit));}
  const pairs=fitPoints.map(q=>(visit(),{model:q.model!,reference:q.reference!}));
  row.fitAlgorithm=fitLines.length?"mixed-incidence-projector-dlt-v1+geometric-ls-lm-v1":"point-only+geometric-ls-lm-v1";
  mixed=fitLines.length?fitProjectiveTransformWithLines(pairs,fitLines,{budget,signal}):undefined;
  fit=mixed?{H:mixed.H,residualsPx:mixed.residualsPx,maxResidualPx:mixed.maxResidualPx}:fitProjectiveTransform(pairs,{budget,signal});
  try{const refined=refineProjectiveTransformGeometric(fit.H,pairs,fitLines,{budget,signal});fit={H:refined.H,residualsPx:refined.residualsPx,maxResidualPx:refined.maxResidualPx};row.fitRefinement=refined.diagnostics;}
  catch(error){refinementError=error instanceof Error?error.message:String(error);throw error;}
  if(fit.maxResidualPx>gate){qualityFailure=true;location={gate:"fit-point",pointId:fitPoints[fit.residualsPx.indexOf(fit.maxResidualPx)]?.id??null,lineId:null,contour:null,segment:null};fail(`${o.id}/${s.id}拟合残差${fit.maxResidualPx}超出${gate}参考像素门`);}
  const residualsPx:number[]=[],holdoutIds:string[]=[];let maxResidualPx=0;
  for(const q of held){visit();const p=projectPoint(fit.H,q.model!),r=Math.hypot(p[0]-q.reference![0],p[1]-q.reference![1]);if(!Number.isFinite(r))fail("留出残差非有限");residualsPx.push(r);holdoutIds.push(q.id);maxResidualPx=Math.max(maxResidualPx,r);}
  if(maxResidualPx>gate){qualityFailure=true;location={gate:"holdout-point",pointId:holdoutIds[residualsPx.indexOf(maxResidualPx)]??null,lineId:null,contour:null,segment:null};fail(`${o.id}/${s.id}独立留出残差${maxResidualPx}超出${gate}参考像素门`);}
  row.fit=fit;row.fitPointIds=fitPoints.map(q=>(visit(),q.id));row.holdout={pointIds:holdoutIds,residualsPx,maxResidualPx};row.sourceUncertaintyPx=[];
  for(const q of s.points){visit();if(q.role!=="unused")row.sourceUncertaintyPx.push(q.uncertaintyPx);}
  if(s.lineGroups!==undefined){
    for(let i=0;i<s.lineGroups.length;i++){
      visit();const g=s.lineGroups[i],r=row.lineGroups![i];if(g.status!=="known"||g.role==="unused")continue;
      location={gate:"line-group",pointId:null,lineId:g.id,contour:null,segment:null};
      r.evaluation=evaluateProjectiveLineResiduals(fit.H,[linePair(o,g,visit)],{budget,signal});
      try{lineGate(r.evaluation,gate);}catch(error){qualityFailure=true;throw error;}r.members=[];
      for(const member of g.members){visit();location={gate:"line-member",pointId:null,lineId:g.id,contour:member.contour,segment:member.segment};const c=masterCurve(o,member.contour,member.segment,visit),reference=member.samples.map(q=>(visit(),q.reference));const evaluation=evaluateProjectiveLineResiduals(fit.H,[{model:[c[0],c[3]],reference}],{budget,signal});r.members.push({contour:member.contour,segment:member.segment,evaluation});try{lineGate(evaluation,gate);}catch(error){qualityFailure=true;throw error;}}
    }
  }
  return row;
  }catch(error){
    const first:ProjectiveFailureFirst={...location,message:(error instanceof Error?error.message:String(error)).slice(0,2048),qualityFailure};
    const report=collectSurfaceFailure(o,s,gate,fit,mixed,row,refinementError,first,budget,signal,initialRemaining);
    const failure=new ProjectiveCalibrationFailure(first,report);
    if(!qualityFailure&&error instanceof Error&&error.name==="AbortError")failure.name="AbortError";
    throw failure;
  }
}
function lerp(a:Point,b:Point,t:number):Point{return[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])];}
function splitCurve(c:Cubic,t:number,visit:()=>void):[Cubic,Cubic]{
  visit();const a=lerp(c[0],c[1],t),b=lerp(c[1],c[2],t),d=lerp(c[2],c[3],t),e=lerp(a,b,t),f=lerp(b,d,t),p=lerp(e,f,t);return[[c[0],a,e,p],[p,f,d,c[3]]];
}
function trimCurve(c:Cubic,t0:number,t1:number,visit:()=>void):Cubic{
  if(t0===0&&t1===1)return c;const left=t1===1?c:splitCurve(c,t1,visit)[0];return t0===0?left:splitCurve(left,t0/t1,visit)[1];
}
function selectedContours(o:VectorProjectiveRedrawObject,s:VectorProjectiveRedrawSurface,visit:()=>void):{closed:boolean;segments:Cubic[]}[]{
  const cs=contours(o);if(s.visibleSpans===undefined)return cs;
  const bySegment=new Map<string,VectorProjectiveVisibleSpan[]>();for(const span of s.visibleSpans){visit();const key=`${span.contour}:${span.segment}`,list=bySegment.get(key)??[];list.push(span);bySegment.set(key,list);}
  const result:{closed:boolean;segments:Cubic[]}[]=[];
  for(let ci=0;ci<cs.length;ci++){
    visit();const contour=cs[ci],runs:Cubic[][]=[];let current:Cubic[]=[];let allVisible=true;
    for(let si=0;si<contour.segments.length;si++){
      visit();const spans=bySegment.get(`${ci}:${si}`)!.sort((a,b)=>(visit(),a.t0-b.t0));
      let remainder=contour.segments[si],previous=0;
      for(const span of spans){
        visit();let c:Cubic;if(span.t1===1)c=remainder;else{const split=splitCurve(remainder,(span.t1-previous)/(1-previous),visit);c=split[0];remainder=split[1];}previous=span.t1;
        if(span.status!=="visible"){allVisible=false;if(current.length){runs.push(current);current=[];}continue;}
        if(current.length&&!eq(current[current.length-1][3],c[0]))fail("可见区间C0边界不一致，拒绝静默snap");current.push(c);
      }
    }
    if(current.length)runs.push(current);
    if(contour.closed&&!allVisible&&runs.length>1){const first=runs[0],last=runs[runs.length-1];if(eq(last[last.length-1][3],first[0][0])){visit();runs[0]=[...last,...first];runs.pop();}}
    for(const run of runs){visit();const closed=contour.closed&&allVisible;if(!closed&&o.style.fill!=="none")fail("部分open可见区间不允许fill自动闭合补画");result.push({closed,segments:run});}
  }
  return result;
}
export function projectiveConnectorCalibration(o:VectorProjectiveRedrawObject,c:VectorProjectiveConnector,rows:ProjectiveRedrawSurfaceReport[],gate:number,visit:()=>void):ProjectiveConnectorReport{
  visit();const r:ProjectiveConnectorReport={definition:structuredClone(c)};if(c.status!=="visible")return r;
  const a=rows.find(s=>(visit(),s.id===c.fromSurfaceId)),b=rows.find(s=>(visit(),s.id===c.toSurfaceId));if(!a?.fit||!b?.fit)fail("visible连接的独立面校准缺失");
  const base=masterCurve(o,c.anchor.contour,c.anchor.segment,visit),point=trimCurve(base,0,c.anchor.t===0?1:c.anchor.t,visit)[3];
  const anchor=c.anchor.t===0?base[0]:point,projected:[Point,Point]=[projectPoint(a.fit.H,anchor),projectPoint(b.fit.H,anchor)];
  if(Math.hypot(projected[1][0]-projected[0][0],projected[1][1]-projected[0][1])<=1e-9)fail("连接投影端点重合，拒绝零长度");
  // 同一原线段的分母必须同号/远离极点；T1随后核referenceToSource。
  const visibleReference:[Point,Point]=[lerp(projected[0],projected[1],c.t0),lerp(projected[0],projected[1],c.t1)];
  const residualsPx=visibleReference.map((p,i)=>(visit(),Math.hypot(p[0]-c.referenceEndpoints![i][0],p[1]-c.referenceEndpoints![i][1]))) as [number,number];
  if(residualsPx.some(x=>!Number.isFinite(x)||x>gate))fail(`连接可见两端残差超出${gate}参考像素门`);return{...r,projected,visibleReference,residualsPx};
}
/** 只以唯一变号确定根；采样点恰为零时跨过该点核对两侧符号，不重复计根。 */
function silhouetteRoot(g:(t:number)=>number,bracket:[number,number],visit:()=>void):number|null{
  let previousT=bracket[0],previous=g(previousT),interval:[number,number]|undefined,count=0;
  for(let i=1;i<=128;i++){
    visit();const t=bracket[0]+(bracket[1]-bracket[0])*i/128,value=g(t);
    if(value===0)continue;
    if(previous!==0&&Math.sign(value)!==Math.sign(previous)){count++;interval=[previousT,t];}
    previousT=t;previous=value;
  }
  if(count!==1||!interval)return null;let [lo,hi]=interval,low=g(lo);
  while(hi-lo>1e-12){visit();const mid=(lo+hi)/2,value=g(mid);if(value===0)return mid;if(Math.sign(value)===Math.sign(low)){lo=mid;low=value;}else hi=mid;}
  return(lo+hi)/2;
}
/** 齐次三次的解析商导数；projectRationalCubic先执行现有整段分母符号/近极点门。 */
function silhouetteJet(c:RationalCubic,t:number,visit:()=>void):{point:Point;tangent:Point}{
  visit();const u=1-t,n=[0,0,0],d=[0,0,0],w=[u*u*u,3*u*u*t,3*u*t*t,t*t*t],dw=[-3*u*u,3*u*u-6*u*t,6*u*t-3*t*t,3*t*t];
  for(let i=0;i<4;i++){visit();for(let j=0;j<3;j++){visit();n[j]+=w[i]*c[i][j];d[j]+=dw[i]*c[i][j];}}
  if(!Number.isFinite(n[2])||n[2]===0)fail("轮廓线投影分母为零或非有限");
  const point:Point=[n[0]/n[2],n[1]/n[2]],tangent:Point=[(d[0]*n[2]-n[0]*d[2])/(n[2]*n[2]),(d[1]*n[2]-n[1]*d[2])/(n[2]*n[2])];
  if(!point.every(finite)||!tangent.every(Number.isFinite))fail("轮廓线投影或解析导数非有限/超界");return{point,tangent};
}
export function projectiveSilhouetteCalibration(o:VectorProjectiveRedrawObject,s:VectorProjectiveSilhouette,rows:ProjectiveRedrawSurfaceReport[],visit:()=>void):ProjectiveSilhouetteReport{
  visit();const r:ProjectiveSilhouetteReport={definition:structuredClone(s),status:"not-visible"};if(s.status!=="visible")return r;
  const front=rows.find(f=>(visit(),f.id===s.fromSurfaceId)),back=rows.find(f=>(visit(),f.id===s.toSurfaceId));if(!front?.fit||!back?.fit)fail("visible轮廓线的独立面校准缺失");
  const base=masterCurve(o,s.segment.contour,s.segment.segment,visit),lifted=base.map(p=>(visit(),[p[0],p[1],1])) as RationalCubic;
  const a=projectRationalCubic(lifted,front.fit.H),b=projectRationalCubic(lifted,back.fit.H);
  const crossAt=(t:number,useBack=false)=>{visit();const A=silhouetteJet(a,t,visit),B=silhouetteJet(b,t,visit),d=useBack?B.tangent:A.tangent,value=d[0]*(B.point[1]-A.point[1])-d[1]*(B.point[0]-A.point[0]);if(!Number.isFinite(value))fail("轮廓相切条件非有限");return value;};
  const tStar=silhouetteRoot(t=>crossAt(t),s.segment.tBracket,visit);if(tStar===null)return{...r,status:"unsolved"};
  const A=silhouetteJet(a,tStar,visit).point,bJet=silhouetteJet(b,tStar,visit),B=bJet.point,dx=B[0]-A[0],dy=B[1]-A[1],length=Math.hypot(dx,dy);
  const backRootT=silhouetteRoot(t=>crossAt(t,true),s.segment.tBracket,visit),tangentLength=Math.hypot(...bJet.tangent);
  const backAngleDeg=length>1e-9&&tangentLength>1e-9?Math.atan2(Math.abs(dx*bJet.tangent[1]-dy*bJet.tangent[0]),Math.abs(dx*bJet.tangent[0]+dy*bJet.tangent[1]))*180/Math.PI:null;
  Object.assign(r,{status:"invalid-ends",tStar,A,B,backRootT,backRootDeltaT:backRootT===null?null:backRootT-tStar,backAngleDeg});
  if(length<=1e-9)return r;
  const parameters:number[]=[],distances:(number|null)[]=[];
  for(let i=0;i<2;i++){visit();const end=s.ends[i];if(end.kind==="tangent"){parameters.push(i);distances.push(null);}else{const x=end.reference[0]-A[0],y=end.reference[1]-A[1];parameters.push((x*dx+y*dy)/(length*length));distances.push(Math.abs(x*(dy/length)-y*(dx/length)));}}
  const [t0,t1]=parameters;Object.assign(r,{t0,t1,endReferenceDistancesPx:distances});
  if(!fraction(t0)||!fraction(t1)||t0>=t1||length*(t1-t0)<=1e-9)return r;
  const visibleReference:[Point,Point]=[lerp(A,B,t0),lerp(A,B,t1)],sampleResidualsPx:number[]=[],sampleParameters:number[]=[],sampleOutOfRange:boolean[]=[];
  for(const q of s.samples){visit();const x=q.reference[0]-A[0],y=q.reference[1]-A[1],t=(x*dx+y*dy)/(length*length);sampleResidualsPx.push(Math.abs(x*(dy/length)-y*(dx/length)));sampleParameters.push(t);sampleOutOfRange.push(t<t0||t>t1);}
  return{...r,status:"ok",visibleReference,sampleResidualsPx,sampleParameters,sampleOutOfRange,maxPerpendicularPx:Math.max(...sampleResidualsPx)};
}
function pointDisplacement(a:Point,b:Point):number{
  // 对实际浮点控制点差作外向舍入；L1>=Euclidean，无sqrt/hypot误差假设。
  // Bernstein非负权重之和为1，最大控制位移的此上界包住整个扰动曲线。
  const dx=nextUp(Math.abs(a[0]-b[0])),dy=nextUp(Math.abs(a[1]-b[1]));
  return nextUp(dx+dy);
}
function alignEndpoints(curves:Cubic[],start:Point,end:Point,visit:()=>void):number{
  const first=curves[0],last=curves[curves.length-1],old=curves.map(c=>{visit();return c.map(p=>{visit();return[p[0],p[1]] as Point;}) as Cubic;});
  if(!eq(first[0],start)){const dx=start[0]-first[0][0],dy=start[1]-first[0][1];first[0]=start;first[1]=[first[1][0]+dx,first[1][1]+dy];}
  if(!eq(last[3],end)){const dx=end[0]-last[3][0],dy=end[1]-last[3][1];last[3]=end;last[2]=[last[2][0]+dx,last[2][1]+dy];}
  let bound=0;for(let i=0;i<curves.length;i++)for(let j=0;j<4;j++){visit();if(!eq(old[i][j],curves[i][j]))bound=Math.max(bound,pointDisplacement(old[i][j],curves[i][j]));}return bound;
}
/** 连接线与轮廓线共用原有T1管线；receipt也重放同一输出，不接受任意pathData。 */
export function projectiveReferenceLineOutput(endpoints:[Point,Point],referenceToSource:Homography,sourceApproximationPx:number,budget:WorkBudget,visit:()=>void,signal?:AbortSignal):{curves:Cubic[];maxSourceApproximationPx:number;pathData:string;sourceEndpoints:[Point,Point]}{
  const line:Cubic=[endpoints[0],lerp(endpoints[0],endpoints[1],1/3),lerp(endpoints[0],endpoints[1],2/3),endpoints[1]],lifted=line.map(q=>(visit(),[q[0],q[1],1])) as RationalCubic;
  const sourceLine=projectRationalCubic(lifted,referenceToSource),flattened=flattenRationalCubic(sourceLine,sourceApproximationPx*.9,signal,budget),sourceEndpoints:[Point,Point]=[projectPoint(referenceToSource,endpoints[0]),projectPoint(referenceToSource,endpoints[1])];
  const adjustment=alignEndpoints(flattened.curves,...sourceEndpoints,visit),certified=nextUp(flattened.maxCertifiedErrorPx+adjustment);
  if(!Number.isFinite(certified)||certified>sourceApproximationPx)fail("连接/轮廓投影近似超出0.1源像素门");
  return{curves:flattened.curves,maxSourceApproximationPx:certified,pathData:projectivePathData([{closed:false,curves:flattened.curves}],budget),sourceEndpoints};
}
async function yieldEvent(signal?:AbortSignal):Promise<void>{checkAbort(signal);await new Promise<void>(r=>setTimeout(r,0));checkAbort(signal);}

export async function buildProjectiveRedraw(input:unknown,source:Source,reference:VectorStructureSource,signal?:AbortSignal,budget:WorkBudget={remaining:MAX_WORK}):Promise<ProjectiveRedrawResult>{
  checkBudget(budget);const initial=budget.remaining,visit=visitor(budget,signal);
  const p=snapshotProjectiveRedrawPlan(input,budget,signal),s=callerIdentity(source,true,visit),r=callerIdentity(reference,false,visit);
  for(const k of ["hash","width","height","revision"] as const){visit();if(p.source[k]!==s[k])fail("原图身份与冻结校准绑定不符");}
  for(const k of ["hash","width","height"] as const){visit();if(p.reference[k]!==r[k])fail("参考身份与冻结校准绑定不符");}
  const paths:ProjectiveVisibilityPathInput[]=[],reports:ProjectiveRedrawObjectReport[]=[],issues:VectorRebuildQuality["issues"]=[];
  let outputCurves=0;
  for(let objectIndex=0;objectIndex<p.objects.length;objectIndex++){
    visit();const object=p.objects[objectIndex];if(!object.master.shapeConfirmed)fail(`母版${object.id}尚未人工确认当前版本形状`);
    const actual=await hashMasterGeometry(object.geometry,object.style.fillRule,visit);checkAbort(signal);
    if(actual!==object.master.sha256)fail(`母版${object.id}实际canonical geometry SHA不符，同名不能替换`);
    visit();const report:ProjectiveRedrawObjectReport={id:object.id,master:object.master,surfaces:[]};reports.push(report);
    for(let surfaceIndex=0;surfaceIndex<object.surfaces.length;surfaceIndex++){
      visit();const surface=object.surfaces[surfaceIndex],row=projectiveSurfaceCalibration(object,surface,p.maxResidualPx,budget,signal);report.surfaces.push(row);
      if(surface.status==="unknown"){issues.push({code:"REFERENCE_UNKNOWN_SURFACE",objectId:object.id,message:`${surface.role}/${surface.id}：${surface.reason}`});continue;}
      const fit=row.fit!;
      if(surface.lineGroups!==undefined||surface.visibleSpans!==undefined||object.connectors!==undefined||object.silhouettes!==undefined||object.observedLines!==undefined||object.observedCurves!==undefined){
        // hidden/unknown选择也不能藏住整个母版域的极点；不因漏画而省验证。
        let modelSign=0,sourceSign=0;
        for(const contour of contours(object))for(const curve of contour.segments){
          visit();const lifted=curve.map(q=>(visit(),[q[0],q[1],1])) as RationalCubic,referenceCurve=projectRationalCubic(lifted,fit.H);projectRationalCubic(referenceCurve,p.referenceToSource);
          for(let i=0;i<4;i++){visit();const q=curve[i],r=referenceCurve[i],wm=fit.H[6]*q[0]+fit.H[7]*q[1]+fit.H[8],ws=p.referenceToSource[6]*r[0]+p.referenceToSource[7]*r[1]+p.referenceToSource[8]*r[2];if(modelSign&&modelSign!==Math.sign(wm)||sourceSign&&sourceSign!==Math.sign(ws))fail("完整母版控制凸包跨分母符号，拒绝隐藏极点");modelSign=Math.sign(wm);sourceSign=Math.sign(ws);}
        }
      }
      const subpaths:ProjectiveVisibilityPathInput["subpaths"]=[];let maxError=0,maxAdjustment=0;
      const anchors=new Map<string,Point>();
      const anchor=(point:Point):Point=>{visit();const key=point.join(",");let q=anchors.get(key);if(!q){q=projectPoint(p.referenceToSource,projectPoint(fit.H,point));anchors.set(key,q);}return q;};
      await yieldEvent(signal);
      for(const contour of selectedContours(object,surface,visit)){
        visit();const projectedCurves:Cubic[]=[];
        for(const curve of contour.segments){
          visit();const lifted=curve.map(q=>{visit();return[q[0],q[1],1];}) as RationalCubic;
          visit();const inReference=projectRationalCubic(lifted,fit.H);visit();const inSource=projectRationalCubic(inReference,p.referenceToSource);
          const flattened=flattenRationalCubic(inSource,p.sourceApproximationPx*.9,signal,budget);
          const adjustment=alignEndpoints(flattened.curves,anchor(curve[0]),anchor(curve[3]),visit);
          const certified=nextUp(flattened.maxCertifiedErrorPx+adjustment);
          if(!Number.isFinite(certified)||certified>p.sourceApproximationPx)fail("统一共享投影端点后的控制扰动证书超出0.1源像素门，拒绝snap");
          maxError=Math.max(maxError,certified);maxAdjustment=Math.max(maxAdjustment,adjustment);
          for(const c of flattened.curves){visit();projectedCurves.push(c);if(++outputCurves>5000)fail("投影普通Bezier总输出超过5000上限");}
          await yieldEvent(signal);
        }
        subpaths.push({closed:contour.closed,curves:projectedCurves});
      }
      row.maxSourceApproximationPx=maxError;row.maxEndpointAdjustmentBoundPx=maxAdjustment;
      if(!subpaths.length)continue;
      const pathId=`object-${objectIndex}-surface-${surfaceIndex}`;row.pathId=pathId;
      const incidentFaceIDs=surface.incidentFaceIDs.map(id=>{visit();return id;});visit();
      paths.push({id:pathId,designEdgeId:pathId,supportDepth:[...surface.supportDepth!],incidentFaceIDs,subpaths,approximationErrorPx:maxError,style:{...object.style}});
    }
    if(object.connectors!==undefined){
      report.connectors=[];
      for(let ci=0;ci<object.connectors.length;ci++){
        visit();const connector=object.connectors[ci],row=projectiveConnectorCalibration(object,connector,report.surfaces,p.maxResidualPx,visit);report.connectors.push(row);
        if(connector.status!=="visible"){if(connector.status==="unknown")issues.push({code:"REFERENCE_UNKNOWN_CONNECTOR",objectId:object.id,message:`${connector.id}：${connector.reason}`});continue;}
        const flattened=projectiveReferenceLineOutput(row.visibleReference!,p.referenceToSource,p.sourceApproximationPx,budget,visit,signal),certified=flattened.maxSourceApproximationPx;
        for(let i=0;i<flattened.curves.length;i++){visit();if(++outputCurves>5000)fail("投影普通Bezier总输出超过5000上限");}
        const pathId=`object-${objectIndex}-connector-${ci}`,from=object.surfaces.find(s=>(visit(),s.id===connector.fromSurfaceId))!;row.pathId=pathId;row.maxSourceApproximationPx=certified;
        paths.push({id:pathId,designEdgeId:pathId,supportDepth:[...from.supportDepth!],incidentFaceIDs:from.incidentFaceIDs.map(id=>(visit(),id)),subpaths:[{closed:false,curves:flattened.curves}],approximationErrorPx:certified,style:{...object.style,fill:"none"}});await yieldEvent(signal);
      }
    }
    if(object.silhouettes!==undefined){
      report.silhouettes=[];
      for(let k=0;k<object.silhouettes.length;k++){
        visit();const s=object.silhouettes[k],row=projectiveSilhouetteCalibration(object,s,report.surfaces,visit);report.silhouettes.push(row);
        if(s.status!=="visible"){if(s.status==="unknown")issues.push({code:"REFERENCE_UNKNOWN_SILHOUETTE",objectId:object.id,message:`${s.id}：${s.reason}`});continue;}
        if(row.status!=="ok"){issues.push({code:row.status==="unsolved"?"SILHOUETTE_UNSOLVED":"SILHOUETTE_END_INVALID",objectId:object.id,message:`${s.id}：${row.status==="unsolved"?"区间内没有唯一变号根":"终止参数越界、倒置或可见长度退化"}`});continue;}
        const output=projectiveReferenceLineOutput(row.visibleReference!,p.referenceToSource,p.sourceApproximationPx,budget,visit,signal);
        for(const _curve of output.curves){visit();if(++outputCurves>5000)fail("投影普通Bezier总输出超过5000上限");}
        const pathId=`object-${objectIndex}-silhouette-${k}`,from=object.surfaces.find(f=>(visit(),f.id===s.fromSurfaceId))!;row.pathId=pathId;row.maxSourceApproximationPx=output.maxSourceApproximationPx;
        paths.push({id:pathId,designEdgeId:pathId,supportDepth:[...from.supportDepth!],incidentFaceIDs:from.incidentFaceIDs.map(id=>(visit(),id)),subpaths:[{closed:false,curves:output.curves}],approximationErrorPx:output.maxSourceApproximationPx,style:{...object.style,fill:"none"}});await yieldEvent(signal);
      }
    }
    if(object.observedLines!==undefined){
      report.observedLines=[];
      for(let li=0;li<object.observedLines.length;li++){
        visit();const line=object.observedLines[li],row=buildObservedLine(line,p,budget,signal,p.maxResidualPx,p.sourceApproximationPx);report.observedLines.push(row);
        if(line.status!=="visible"){if(line.status==="unknown")issues.push({code:"REFERENCE_UNKNOWN_OBSERVED_LINE",objectId:object.id,message:`${line.id}：${line.reason}`});continue;}
        const curves:Cubic[]=[];for(const segment of row.output!){visit();curves.push(segment.curve);if(++outputCurves>5000)fail("投影普通Bezier总输出超过5000上限");}
        const pathId=`object-${objectIndex}-observed-line-${li}`;row.pathId=pathId;paths.push({id:pathId,designEdgeId:pathId,supportDepth:[...line.supportDepth],incidentFaceIDs:line.incidentFaceIDs.map(id=>(visit(),id)),subpaths:[{closed:false,curves}],approximationErrorPx:row.maxSourceApproximationPx!,style:{...object.style,fill:"none"}});
        issues.push({code:"REFERENCE_MANUAL_OBSERVED_LINE",objectId:object.id,message:`${line.id}为手工确认的有限二维直线；母版/背面身份及物理Z未知，不代表自动恢复。`});await yieldEvent(signal);
      }
    }
    if(object.observedCurves!==undefined){
      report.observedCurves=[];
      for(let ci=0;ci<object.observedCurves.length;ci++){
        visit();const curve=object.observedCurves[ci],row=buildObservedCurve(curve,p,budget,signal,p.maxResidualPx,p.sourceApproximationPx);report.observedCurves.push(row);if(curve.status!=="visible"){if(curve.status==="unknown")issues.push({code:"REFERENCE_UNKNOWN_OBSERVED_CURVE",objectId:object.id,message:`${curve.id}：${curve.reason}`});continue;}
        const curves:Cubic[]=[];for(const segment of row.output!){visit();curves.push(segment.curve);if(++outputCurves>5000)fail("投影普通Bezier总输出超过5000上限");}const pathId=`object-${objectIndex}-observed-curve-${ci}`;row.pathId=pathId;
        paths.push({id:pathId,designEdgeId:pathId,supportDepth:[...curve.supportDepth],incidentFaceIDs:curve.incidentFaceIDs.map(id=>(visit(),id)),subpaths:[{closed:false,curves}],approximationErrorPx:row.maxSourceApproximationPx!,style:{...object.style,fill:"none"}});issues.push({code:"REFERENCE_MANUAL_OBSERVED_CURVE",objectId:object.id,message:`${curve.id}为手工确认、固定一次拟合的有限二维弧；母版/背面身份和物理Z未知，不代表自动恢复。`});await yieldEvent(signal);
      }
    }
  }
  if(!paths.length)fail("没有可输出的已知面路径；unknown不补画为完成候选");
  const visibility=await buildProjectiveVisibility({scene:p.scene,viewBox:[0,0,s.width,s.height],paths,occlusionPolicies:p.occlusionPolicies},budget,signal);checkAbort(signal);
  const pathData=new Map<string,string>(),clipCounts=new Map<string,number>();for(const path of visibility.paths){visit();pathData.set(path.id,path.d);clipCounts.set(path.id,path.clipPathIds.length);}
  for(let oi=0;oi<reports.length;oi++){
    visit();const o=p.objects[oi],report=reports[oi];if(o.connectors===undefined&&o.silhouettes===undefined&&o.observedLines===undefined&&o.observedCurves===undefined&&o.surfaces.every(s=>s.lineGroups===undefined&&s.visibleSpans===undefined))continue;
    for(const row of report.surfaces){visit();if(row.pathId)row.pathData=pathData.get(row.pathId);}
    for(const row of report.connectors??[]){visit();if(row.pathId)row.pathData=pathData.get(row.pathId);}
    for(const row of report.silhouettes??[]){visit();if(row.pathId){
      row.pathData=pathData.get(row.pathId);const index=visibility.paths.findIndex(path=>(visit(),path.id===row.pathId)),endpoints=row.visibleReference!.map(q=>(visit(),projectPoint(p.referenceToSource,q))) as [Point,Point];
      Object.assign(row,projectiveLineClipReport(visibility.svg,index,endpoints,visit));
    }}
    for(const row of report.observedLines??[]){visit();if(row.pathId){if(clipCounts.get(row.pathId)!==0)fail("已按可见边界确认的有限观测线又被clip；实际可见路径距离尚未认证，拒绝复用裁前证书");row.pathData=pathData.get(row.pathId);}}
    for(const row of report.observedCurves??[]){visit();if(row.pathId){if(clipCounts.get(row.pathId)!==0)fail("有限观测三次又被clip，裁后实际可见路径距离未认证");row.pathData=pathData.get(row.pathId);}}
  }
  const objects:VectorRebuildObject[]=visibility.paths.map(path=>{visit();return{id:path.id,tag:"path",path:path.d,fill:path.style.fill,fillRule:path.style.fillRule,stroke:path.style.stroke,strokeWidth:path.style.strokeWidthPx,strokeLinecap:path.style.linecap,strokeLinejoin:path.style.linejoin,opacity:path.style.opacity};});
  for(const unknown of visibility.unresolved){visit();issues.push({code:"REFERENCE_UNRESOLVED_VISIBILITY",message:unknown.reason,...(unknown.pathId?{objectId:unknown.pathId}:{})});}
  visit();issues.push({code:"REFERENCE_PROJECTIVE_CANDIDATE",message:"逐面拟合/独立留出及给定浮点有理曲线的近似已核；来源定位、完整主体/遮挡、保存回开与最终视觉仍须独立审阅。裸路径禁止局部命中/重算，导出保留完整clip链。"});
  return{engineVersion:"projective-surface-v1",svg:visibility.svg,objects,reports,calibration:p,quality:{status:"NEEDS_REVIEW",profile:"projective-surface-v1",issues},visibility,renderingContract:visibility.renderingContract,
    accounting:{workUsed:initial-budget.remaining,budgetRemaining:budget.remaining,units:"实际JSON/key/point/row/curve/output访问；Jacobi每次固定9维内核迭代；有界JSON/UTF8/SHA字节primitive，非FLOPs",synchronousBoundary:"初始有界快照及单次≤64点fit/单条T1 flatten同步；面与原曲线之间真实event-loop yield可取消"},
    accuracyScope:{referenceResiduals:"拟合及独立留出分别≤2参考像素；测点来源不确定度另列，不证明真实恢复误差",sourceApproximation:"仅给定浮点有理曲线→普通三次的T1全段证书，加共享端点实际控制扰动凸包上界；H拟合、测量与矩阵算术误差不包含在该证书",serialization:"T3a以String(number)输出有限double，可round-trip还原同一控制数值，无额外十进制量化",physicalStrokeProjection:false}};
}
