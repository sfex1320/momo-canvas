import { PROJECTIVE_WORK_MAXIMUM } from "./projectiveWork";
/** 有来源的有限二维手工线；不是母版/背面推断，不接收自由控制点。 */
import type { VectorObservedLine } from "../types";
import { projectRationalCubic, flattenRationalCubic, type Point, type Cubic, type Homography, type RationalCubic, type FlattenedCubicSegment, type WorkBudget } from "./projectiveProjection";

export type ObservedLineBinding=VectorObservedLine["binding"];
type IV={lo:number;hi:number};
export type ObservedInterval=IV;
type Visit=()=>void;
export interface ObservedLineOutputCertificate {
  inverseReferenceToSource: IV[];
  endpointUpperBoundsPx: number[]; fitUpperBoundsPx: number[]; heldUpperBoundsPx: number[];
  monotonicDerivativeLowerBounds: number[][]; monotonicSpanLowerBounds: number[];
  convention: "outward-ieee754-de-casteljau-inverse-R; fixed-nearest-TLS-parameter; source-chord-monotonic-v1";
}
interface ObservedLineDistances { pointIds:string[]; perpendicularDistancesPx:number[]; finiteDistancesPx:number[]; parameters:number[]; maxPerpendicularPx:number; maxFinitePx:number }
export interface ObservedLineReport {
  definition:VectorObservedLine; algorithm?:"manual-finite-line-tls-v1";
  tls?:{center:Point;normal:Point;line:[number,number,number];eigenvalues:[number,number];supportSpanPx:number;scatterDistancesPx:number[]};
  projectedEndpoints?:[Point,Point]; endpointDisplacementsPx?:[number,number]; fit?:ObservedLineDistances; held?:ObservedLineDistances;
  output?:FlattenedCubicSegment[]; maxSourceApproximationPx?:number; actualOutput?:ObservedLineOutputCertificate;
  pathId?:string; pathData?:string;
}
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=1e7;
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
function fail(message:string):never{throw Error(message);}
function visitor(budget:WorkBudget,signal?:AbortSignal):Visit{
  if(!Number.isInteger(budget.remaining)||budget.remaining<0||budget.remaining>PROJECTIVE_WORK_MAXIMUM)fail(`有限观测线工作预算须0..${PROJECTIVE_WORK_MAXIMUM}`);
  return()=>{if(signal?.aborted){const e=Error("操作已取消");e.name="AbortError";throw e;}if(budget.remaining<1)fail("有限观测线共享工作预算已耗尽");budget.remaining--;};
}
function keys(v:unknown,fields:string[],visit:Visit,label:string):asserts v is Record<string,unknown>{
  visit();if(!record(v))fail(`${label}须为对象`);for(const k in v){visit();if(!Object.prototype.hasOwnProperty.call(v,k)||!fields.includes(k))fail(`${label}含未声明字段${k}`);}
}
function text(v:unknown,label:string):void{if(typeof v!=="string"||!v.trim()||v.length>512)fail(`${label}须有有界依据文字`);}
function tuple(v:unknown,n:number,visit:Visit,label:string):asserts v is number[]{if(!Array.isArray(v)||v.length!==n)fail(`${label}元组长度无效`);for(const p of v){visit();if(!finite(p))fail(`${label}坐标非有限或超界`);}}
function identity(v:unknown,revision:boolean,visit:Visit):void{
  keys(v,["hash","width","height",...(revision?["revision"]:[])],visit,"观测图身份");if(!hash(v.hash)||!Number.isSafeInteger(v.width)||!finite(v.width)||v.width<=0||!Number.isSafeInteger(v.height)||!finite(v.height)||v.height<=0||revision&&(!Number.isSafeInteger(v.revision)||Number(v.revision)<0))fail("观测图身份/尺寸/revision无效");
}
/** 不调用TLS。unknown保留null，visible才要求完整measured；原像素绑定必须精确。 */
export function validateObservedLine(value:unknown,binding:ObservedLineBinding,visit:Visit=visitor({remaining:PROJECTIVE_WORK_MAXIMUM}),observe:(n:number)=>void=()=>{}):asserts value is VectorObservedLine{
  keys(value,["id","inventoryId","status","origin","evidence","reason","masterStatus","masterReason","binding","roi","endpoints","samples","supportDepth","incidentFaceIDs"],visit,"有限观测线");
  const l=value;for(const k of ["id","inventoryId","evidence","reason","masterReason"]){visit();text(l[k],k);}
  if(!["visible","hidden","unknown"].includes(String(l.status))||l.origin!=="manual-measured"||l.masterStatus!=="unknown")fail("观测线须明确manual-measured/unknown master，不能冒称自动背面");
  keys(l.binding,["source","reference","referenceToSource"],visit,"观测线绑定");identity(l.binding.source,true,visit);identity(l.binding.reference,false,visit);tuple(l.binding.referenceToSource,9,visit,"观测线R");
  for(const side of ["source","reference"] as const){const actual=l.binding[side] as Record<string,unknown>,expected=binding[side];for(const k of ["hash","width","height",...(side==="source"?["revision"]:[])]){visit();if(actual[k]!==expected[k as keyof typeof expected])fail("观测线source/reference与父计划绑定不符");}}
  for(let i=0;i<9;i++){visit();if(l.binding.referenceToSource[i]!==binding.referenceToSource[i])fail("观测线R与父计划不一致");}
  tuple(l.roi,4,visit,"观测线ROI");const roi=l.roi;if(roi[0]<0||roi[1]<0||roi[2]<=0||roi[3]<=0||roi[0]+roi[2]>binding.reference.width||roi[1]+roi[3]>binding.reference.height)fail("观测线ROI须在同一参考像素内");
  tuple(l.supportDepth,3,visit,"观测线显式二维支持平面");if(!Array.isArray(l.incidentFaceIDs)||l.incidentFaceIDs.length>5000)fail("观测线incident数量无效");const incident=new Set<string>();for(const id of l.incidentFaceIDs){visit();text(id,"incidentFaceID");if(incident.has(String(id)))fail("观测线incident重复");incident.add(String(id));}
  const ids=new Set<string>(),locations=new Set<string>();let fit=0,held=0;
  const point=(q:unknown,endpoint:boolean):void=>{
    keys(q,["id","reference","source","uncertaintyPx","evidence",endpoint?"kind":"role"],visit,"观测线支持/边界");text(q.id,"支持/边界id");text(q.evidence,"支持/边界依据");
    if(ids.has(String(q.id))||!["measured","unknown"].includes(String(q.source))||q.uncertaintyPx!==null&&(!finite(q.uncertaintyPx)||q.uncertaintyPx<0))fail("观测线支持/边界id、来源或不确定度无效");ids.add(String(q.id));
    if(endpoint){if(!["corner","T","framecut","visible-boundary"].includes(String(q.kind)))fail("有限观测边界分类无效，T不能冒充后角");}else{if(!["fit","holdout"].includes(String(q.role)))fail("有限观测支持角色无效");if(q.role==="fit")fit++;else held++;}
    if(q.reference!==null){tuple(q.reference,2,visit,"观测线原参考读值");const p=q.reference;if(p[0]<roi[0]||p[1]<roi[1]||p[0]>roi[0]+roi[2]||p[1]>roi[1]+roi[3])fail("观测线读值落在冻结ROI之外");
      if(l.status==="visible"){const key=p.join(",");if(locations.has(key))fail("两端/fit/held不能重复同一参考像素凑支持");locations.add(key);}
    }
    if(l.status==="visible"&&(q.reference===null||q.source!=="measured"))fail("visible有限线须全部直接measured读值");
  };
  if(l.endpoints!==null){if(!Array.isArray(l.endpoints)||l.endpoints.length!==2)fail("有限观测线须精确两个边界");observe(2);for(const p of l.endpoints)point(p,true);}
  if(!Array.isArray(l.samples)||l.samples.length>64)fail("有限观测线支持上限64");observe(l.samples.length);for(const p of l.samples)point(p,false);
  if(l.status==="visible"&&(l.endpoints===null||fit<3||held<2))fail("visible有限线须两端及至少3fit+2held中段支持");
}
const bitsValue=new Float64Array(1),bits=new BigUint64Array(bitsValue.buffer);
function up(v:number):number{if(!Number.isFinite(v))fail("实际路径区间非有限，未认证");if(v===0)return Number.MIN_VALUE;bitsValue[0]=v;bits[0]+=v>0?1n:-1n;return bitsValue[0];}
const down=(v:number)=>-up(-v);
const literal=(v:number):IV=>({lo:v,hi:v});
function intervalOps(visit:Visit){
  const add=(a:IV,b:IV):IV=>(visit(),{lo:down(a.lo+b.lo),hi:up(a.hi+b.hi)});
  const sub=(a:IV,b:IV):IV=>(visit(),{lo:down(a.lo-b.hi),hi:up(a.hi-b.lo)});
  const mul=(a:IV,b:IV):IV=>{visit();const v=[a.lo*b.lo,a.lo*b.hi,a.hi*b.lo,a.hi*b.hi];return{lo:down(Math.min(...v)),hi:up(Math.max(...v))};};
  const div=(a:IV,b:IV):IV=>{visit();if(b.lo<=0&&b.hi>=0)fail("逆R区间分母含零，实际路径未认证");const v=[a.lo/b.lo,a.lo/b.hi,a.hi/b.lo,a.hi/b.hi];return{lo:down(Math.min(...v)),hi:up(Math.max(...v))};};
  return{add,sub,mul,div};
}
/** 对输入double矩阵的精确实数逆作外向包围，不把近似逆矩阵当无误差。 */
function inverseInterval(h:Homography,visit:Visit):IV[]{
  const {add,sub,mul,div}=intervalOps(visit),m=h.map(x=>(visit(),literal(x)));
  const minor=(a:number,b:number,c:number,d:number)=>sub(mul(m[a],m[b]),mul(m[c],m[d]));
  const adj=[minor(4,8,5,7),minor(2,7,1,8),minor(1,5,2,4),minor(5,6,3,8),minor(0,8,2,6),minor(2,3,0,5),minor(3,7,4,6),minor(1,6,0,7),minor(0,4,1,3)];
  const det=add(add(mul(m[0],adj[0]),mul(m[1],adj[3])),mul(m[2],adj[6]));return adj.map(a=>(visit(),div(a,det)));
}
function curveInterval(c:Cubic,t:IV,visit:Visit):[IV,IV]{
  const {add,sub,mul}=intervalOps(visit),oneMinus=sub(literal(1),t);let p=c.map(q=>(visit(),[literal(q[0]),literal(q[1])] as [IV,IV]));
  for(let count=3;count>0;count--){const next:[IV,IV][]=[];for(let i=0;i<count;i++){visit();next.push([add(mul(oneMinus,p[i][0]),mul(t,p[i+1][0])),add(mul(oneMinus,p[i][1]),mul(t,p[i+1][1]))]);}p=next;}return p[0];
}
function inversePoint(p:[IV,IV],inverse:IV[],visit:Visit):[IV,IV]{
  const {add,mul,div}=intervalOps(visit),row=(i:number)=>add(add(mul(inverse[i],p[0]),mul(inverse[i+1],p[1])),inverse[i+2]);const w=row(6);return[div(row(0),w),div(row(3),w)];
}
function upperDistance(q:Point,p:[IV,IV],visit:Visit):number{
  const {sub,mul,add}=intervalOps(visit),x=sub(literal(q[0]),p[0]),y=sub(literal(q[1]),p[1]),dx=Math.max(Math.abs(x.lo),Math.abs(x.hi)),dy=Math.max(Math.abs(y.lo),Math.abs(y.hi)),squared=add(mul(literal(dx),literal(dx)),mul(literal(dy),literal(dy))).hi;
  // 不能只假定Math.sqrt正确舍入：实际乘法外向下界复核u²>=squared。
  // 极小数平方下溢时一次保守倍增仍须通过同一证明；不改控制或采样参数。
  let u=Math.sqrt(Math.max(0,squared));for(let i=0;i<4;i++){visit();u=up(u);if(mul(literal(u),literal(u)).lo>=squared)return u;}
  u=up(2*u);if(mul(literal(u),literal(u)).lo>=squared)return u;return fail("实际路径距离平方根上界未认证");
}
/** 独立可测试的实际输出门；不重新拟合、改控制或搜索最近参数。 */
export function certifyObservedLineOutput(R:Homography,projected:[Point,Point],ends:[Point,Point],fit:{reference:Point;parameter:number}[],held:{reference:Point;parameter:number}[],segments:FlattenedCubicSegment[],gate:number,budget:WorkBudget={remaining:PROJECTIVE_WORK_MAXIMUM},signal?:AbortSignal):ObservedLineOutputCertificate{
  const visit=visitor(budget,signal);visit();if(!finite(gate)||gate<=0||gate>2||!Array.isArray(segments)||!segments.length||segments.length>5000||fit.length>64||held.length>64)fail("实际输出认证门/数量无效");
  const {add,sub,mul,div}=intervalOps(visit);tuple(R,9,visit,"实际输出R");for(const p of projected)tuple(p,2,visit,"TLS有限端点");for(const p of ends)tuple(p,2,visit,"原边界观测");
  const guardCurve:Cubic=[projected[0],[projected[0][0]+(projected[1][0]-projected[0][0])/3,projected[0][1]+(projected[1][1]-projected[0][1])/3],[projected[0][0]+2*(projected[1][0]-projected[0][0])/3,projected[0][1]+2*(projected[1][1]-projected[0][1])/3],projected[1]];projectRationalCubic(guardCurve.map(p=>(visit(),[p[0],p[1],1])) as RationalCubic,R);
  const inverse=inverseInterval(R,visit),first=segments[0].curve[0],last=segments[segments.length-1].curve[3],V:[IV,IV]=[sub(literal(last[0]),literal(first[0])),sub(literal(last[1]),literal(first[1]))];
  const derivative:number[][]=[],spans:number[]=[];let previous=0,previousEnd:Point|undefined;
  for(const segment of segments){
    visit();if(!finite(segment.t0)||!finite(segment.t1)||segment.t0!==previous||segment.t0>=segment.t1||segment.t1>1||!finite(segment.certifiedErrorPx)||segment.certifiedErrorPx<0||segment.certifiedErrorPx>.1||!Array.isArray(segment.curve)||segment.curve.length!==4)fail("实际输出参数/证书无效或分区断开");
    for(const p of segment.curve)tuple(p,2,visit,"实际导出控制点");if(previousEnd&&(previousEnd[0]!==segment.curve[0][0]||previousEnd[1]!==segment.curve[0][1]))fail("实际导出曲线C0断开，未认证");
    const dot=(a:Point,b:Point)=>add(mul(sub(literal(b[0]),literal(a[0])),V[0]),mul(sub(literal(b[1]),literal(a[1])),V[1]));const lower:number[]=[];
    for(let k=0;k<3;k++){visit();const d=dot(segment.curve[k],segment.curve[k+1]);if(d.lo<0)fail("实际导出控制方向可能回退/成环，未认证");lower.push(d.lo);}
    const span=dot(segment.curve[0],segment.curve[3]);if(span.lo<=0)fail("实际导出非空段无可认证正向跨度");derivative.push(lower);spans.push(span.lo);previous=segment.t1;previousEnd=segment.curve[3];
  }
  if(previous!==1)fail("实际导出参数未覆盖0..1");
  const bound=(q:Point,tau:number):number=>{
    visit();tuple(q,2,visit,"实际路径检查观测");if(!finite(tau)||tau<0||tau>1)fail("实际路径检查参数无效");let segment:FlattenedCubicSegment|undefined;for(const s of segments){visit();if(tau>=s.t0&&tau<=s.t1){segment=s;break;}}if(!segment)fail("实际路径未找到固定参数区间");
    const ratio=div(sub(literal(tau),literal(segment.t0)),sub(literal(segment.t1),literal(segment.t0))),t={lo:Math.max(0,ratio.lo),hi:Math.min(1,ratio.hi)};if(t.lo>t.hi)fail("实际输出局部参数区间未认证");
    const point=inversePoint(curveInterval(segment.curve,t,visit),inverse,visit),u=upperDistance(q,point,visit);if(u>gate)fail(`实际导出路径回映距离上界${u}未获<=${gate}参考像素认证`);return u;
  };
  const endpointUpperBoundsPx=[bound(ends[0],0),bound(ends[1],1)],fitUpperBoundsPx=fit.map(q=>(visit(),bound(q.reference,q.parameter))),heldUpperBoundsPx=held.map(q=>(visit(),bound(q.reference,q.parameter)));
  return{inverseReferenceToSource:inverse,endpointUpperBoundsPx,fitUpperBoundsPx,heldUpperBoundsPx,monotonicDerivativeLowerBounds:derivative,monotonicSpanLowerBounds:spans,convention:"outward-ieee754-de-casteljau-inverse-R; fixed-nearest-TLS-parameter; source-chord-monotonic-v1"};
}
export function buildObservedLine(input:VectorObservedLine,binding:ObservedLineBinding,budget:WorkBudget={remaining:PROJECTIVE_WORK_MAXIMUM},signal?:AbortSignal,gate=2,tolerance=.1):ObservedLineReport{
  const visit=visitor(budget,signal);visit();if(!finite(gate)||gate<=0||gate>2||!finite(tolerance)||tolerance<=0||tolerance>.1)fail("有限观测线保留2参考像素/0.1源像素门");validateObservedLine(input,binding,visit);
  const definition=structuredClone(input),r:ObservedLineReport={definition};if(input.status!=="visible")return r;
  const fit:typeof input.samples=[],held:typeof input.samples=[];for(const p of input.samples){visit();(p.role==="fit"?fit:held).push(p);}
  const origin=fit[0].reference!;let dx=0,dy=0;for(const p of fit){visit();dx+=(p.reference![0]-origin[0])/fit.length;dy+=(p.reference![1]-origin[1])/fit.length;}const center:Point=[origin[0]+dx,origin[1]+dy];let xx=0,xy=0,yy=0;
  for(const p of fit){visit();const x=p.reference![0]-center[0],y=p.reference![1]-center[1];xx+=x*x/fit.length;xy+=x*y/fit.length;yy+=y*y/fit.length;}
  const gap=Math.hypot(xx-yy,2*xy),maximum=(xx+yy+gap)/2,minimum=Math.max(0,(xx+yy-gap)/2);if(!Number.isFinite(maximum)||maximum<=1e-12||gap<=1e-12*Math.max(1,maximum))fail("有限观测线TLS无跨度/方向退化");
  const angle=Math.atan2(2*xy,xx-yy)/2;let nx=-Math.sin(angle),ny=Math.cos(angle);if(nx<0||(nx===0&&ny<0)){nx=-nx;ny=-ny;}nx=nx||0;ny=ny||0;const normal:Point=[nx,ny];
  const signed=(p:Point)=>nx*(p[0]-center[0])+ny*(p[1]-center[1]),ends=input.endpoints!.map(p=>p.reference!) as [Point,Point],projected=ends.map(p=>{visit();const d=signed(p);return[p[0]-nx*d,p[1]-ny*d] as Point;}) as [Point,Point];
  const D:Point=[projected[1][0]-projected[0][0],projected[1][1]-projected[0][1]],length=Math.hypot(...D);if(!Number.isFinite(length)||length<=1e-12*Math.max(1,Math.hypot(...projected[0]),Math.hypot(...projected[1])))fail("有限观测线投影两端重合或极近");
  const endpointDisplacementsPx=projected.map((p,i)=>(visit(),Math.hypot(p[0]-ends[i][0],p[1]-ends[i][1]))) as [number,number];if(endpointDisplacementsPx.some(d=>d>gate))fail("有限观测线边界投影位移超过2参考像素门");
  let lo=Infinity,hi=-Infinity;const scatterDistancesPx:number[]=[];for(const p of fit){visit();scatterDistancesPx.push(Math.abs(signed(p.reference!)));const along=(-ny*(p.reference![0]-center[0])+nx*(p.reference![1]-center[1]));lo=Math.min(lo,along);hi=Math.max(hi,along);}
  const distances=(samples:typeof input.samples,label:string):ObservedLineDistances=>{
    const row:ObservedLineDistances={pointIds:[],perpendicularDistancesPx:[],finiteDistancesPx:[],parameters:[],maxPerpendicularPx:0,maxFinitePx:0};for(const p of samples){visit();const q=p.reference!,perpendicular=Math.abs(signed(q)),tau=Math.max(0,Math.min(1,((q[0]-projected[0][0])*(D[0]/length)+(q[1]-projected[0][1])*(D[1]/length))/length)),finiteDistance=Math.hypot(q[0]-projected[0][0]-tau*D[0],q[1]-projected[0][1]-tau*D[1]);if(!Number.isFinite(perpendicular+finiteDistance)||perpendicular>gate||finiteDistance>gate)fail(`有限观测线${label}法向/有限段距离超过${gate}参考像素门`);row.pointIds.push(p.id);row.perpendicularDistancesPx.push(perpendicular);row.finiteDistancesPx.push(finiteDistance);row.parameters.push(tau);row.maxPerpendicularPx=Math.max(row.maxPerpendicularPx,perpendicular);row.maxFinitePx=Math.max(row.maxFinitePx,finiteDistance);}return row;
  };
  const fitDistances=distances(fit,"fit"),heldDistances=distances(held,"held"),curve:Cubic=[projected[0],[projected[0][0]+D[0]/3,projected[0][1]+D[1]/3],[projected[0][0]+2*D[0]/3,projected[0][1]+2*D[1]/3],projected[1]];
  const rational=projectRationalCubic(curve.map(p=>(visit(),[p[0],p[1],1])) as RationalCubic,binding.referenceToSource),flattened=flattenRationalCubic(rational,tolerance,signal,budget);
  const actualOutput=certifyObservedLineOutput(binding.referenceToSource,projected,ends,fit.map((p,i)=>(visit(),{reference:p.reference!,parameter:fitDistances.parameters[i]})),held.map((p,i)=>(visit(),{reference:p.reference!,parameter:heldDistances.parameters[i]})),flattened.segments,gate,budget,signal);
  return{definition,algorithm:"manual-finite-line-tls-v1",tls:{center,normal,line:[nx,ny,(-nx*center[0]-ny*center[1])||0],eigenvalues:[minimum,maximum],supportSpanPx:hi-lo,scatterDistancesPx},projectedEndpoints:projected,endpointDisplacementsPx,fit:fitDistances,held:heldDistances,output:flattened.segments,maxSourceApproximationPx:flattened.maxCertifiedErrorPx,actualOutput};
}
/** 与T3a相同String(double)无量化；receipt将实际paint和确定重算的控制点逐字绑定。 */
export function observedLinePathData(output:FlattenedCubicSegment[],visit:Visit=visitor({remaining:PROJECTIVE_WORK_MAXIMUM})):string{
  if(!output.length||output.length>5000)fail("观测线输出数量无效");const start=output[0].curve[0],parts=[`M ${String(start[0])} ${String(start[1])}`];
  for(const segment of output){visit();const c=segment.curve;parts.push(`C ${String(c[1][0])} ${String(c[1][1])} ${String(c[2][0])} ${String(c[2][1])} ${String(c[3][0])} ${String(c[3][1])}`);}return parts.join(" ");
}
/** 新三次分支复用同一外向算术；不改变有限line旧算法/计账。 */
export function observedReferencePointBox(curve:Cubic,t:number,budget:WorkBudget,signal?:AbortSignal):[IV,IV]{const visit=visitor(budget,signal);visit();if(!finite(t)||t<0||t>1)fail("参考曲线参数超域");return curveInterval(curve,literal(t),visit);}
export function observedPointDistanceUpper(q:Point,p:[IV,IV],budget:WorkBudget,signal?:AbortSignal):number{return upperDistance(q,p,visitor(budget,signal));}
export interface ObservedCurveOutputCertificate { inverseReferenceToSource:IV[];upperBoundsPx:number[];axisControlRanges:IV[][];weightRanges:IV[][];axisDifferenceLowerBounds:number[][];axisSpanLowerBounds:number[];convention:"actual-inverse-R-positive-rational-control-order-v1" }
/** 正权有理控制轴序是实际回映单调的充分条件；未获符号证明即拒绝。 */
export function certifyObservedCurveOutput(R:Homography,referenceCurve:Cubic,samples:{reference:Point;parameter:number}[],segments:FlattenedCubicSegment[],axis:0|1,sign:1|-1,gate:number,budget:WorkBudget,signal?:AbortSignal):ObservedCurveOutputCertificate{
  const visit=visitor(budget,signal);visit();if(!Array.isArray(samples)||samples.length>9||!segments.length||segments.length>5000||!finite(gate)||gate<=0||gate>2||(axis!==0&&axis!==1)||(sign!==1&&sign!==-1))fail("实际三次输出认证输入无效");
  projectRationalCubic(referenceCurve.map(p=>(visit(),[p[0],p[1],1])) as RationalCubic,R);const inverse=inverseInterval(R,visit),{add,sub,mul,div}=intervalOps(visit),neg=(x:IV):IV=>({lo:-x.hi,hi:-x.lo});
  const axisControlRanges:IV[][]=[],weightRanges:IV[][]=[],axisDifferenceLowerBounds:number[][]=[],axisSpanLowerBounds:number[]=[];let previous=0,previousEnd:Point|undefined,globalSign=0;
  for(const segment of segments){
    visit();if(segment.t0!==previous||!finite(segment.t1)||segment.t0>=segment.t1||segment.t1>1||!finite(segment.certifiedErrorPx)||segment.certifiedErrorPx<0||segment.certifiedErrorPx>.1||segment.curve.length!==4)fail("实际三次参数/证书分区无效");for(const p of segment.curve)tuple(p,2,visit,"实际三次控制");
    if(previousEnd&&(previousEnd[0]!==segment.curve[0][0]||previousEnd[1]!==segment.curve[0][1]))fail("实际三次C0断开");
    const nums:IV[]=[],weights:IV[]=[],ranges:IV[]=[];
    for(const p of segment.curve){
      visit();const row=(i:number)=>add(add(mul(inverse[i],literal(p[0])),mul(inverse[i+1],literal(p[1]))),inverse[i+2]);let n=row(axis===0?0:3),w=row(6);const ws=w.lo>0?1:w.hi<0?-1:0;
      if(!ws||globalSign&&globalSign!==ws)fail("实际三次逆R权重不同号或含零，未认证");globalSign=ws;if(ws<0){n=neg(n);w=neg(w);}if(sign<0)n=neg(n);nums.push(n);weights.push(w);ranges.push(div(n,w));
    }
    const difference=(i:number,j:number):IV=>sub(mul(nums[j],weights[i]),mul(nums[i],weights[j])),lower:number[]=[];
    for(let k=0;k<3;k++){visit();const p=segment.curve[k],q=segment.curve[k+1],d=p[0]===q[0]&&p[1]===q[1]?literal(0):difference(k,k+1);if(d.lo<0)fail("实际三次有理控制主轴倒退或符号未认证");lower.push(d.lo);}
    const span=difference(0,3);if(span.lo<=0)fail("实际三次无可靠主轴正跨度");axisControlRanges.push(ranges);weightRanges.push(weights);axisDifferenceLowerBounds.push(lower);axisSpanLowerBounds.push(span.lo);previous=segment.t1;previousEnd=segment.curve[3];
  }
  if(previous!==1)fail("实际三次参数未覆盖0..1");
  const upperBoundsPx=samples.map(sample=>{
    visit();const t=sample.parameter;if(!finite(t)||t<0||t>1)fail("实际三次检查参数超域");let segment:FlattenedCubicSegment|undefined;for(const s of segments){visit();if(t>=s.t0&&t<=s.t1){segment=s;break;}}if(!segment)fail("实际三次固定参数未找到输出段");
    const ratio=div(sub(literal(t),literal(segment.t0)),sub(literal(segment.t1),literal(segment.t0))),local={lo:Math.max(0,ratio.lo),hi:Math.min(1,ratio.hi)};if(local.lo>local.hi)fail("实际三次局部参数未认证");const p=inversePoint(curveInterval(segment.curve,local,visit),inverse,visit),u=upperDistance(sample.reference,p,visit);if(u>gate)fail(`实际三次回映上界${u}未获<=${gate}认证`);return u;
  });
  return{inverseReferenceToSource:inverse,upperBoundsPx,axisControlRanges,weightRanges,axisDifferenceLowerBounds,axisSpanLowerBounds,convention:"actual-inverse-R-positive-rational-control-order-v1"};
}
