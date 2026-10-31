import { PROJECTIVE_WORK_MAXIMUM } from "./projectiveWork";
/** 六fit/三held的固定一次三次；不接收自由控制、不搜索多个解。 */
import type { VectorObservedCurve } from "../types";
import { projectRationalCubic, flattenRationalCubic, type Point, type Cubic, type RationalCubic, type WorkBudget, type FlattenedCubicSegment } from "./projectiveProjection";
import { validateObservedLine, observedReferencePointBox, observedPointDistanceUpper, certifyObservedCurveOutput, type ObservedLineBinding, type ObservedCurveOutputCertificate } from "./observedLine";
type Visit=()=>void;
export interface ObservedCurveEvaluation { pointId:string;role:"fit"|"holdout";parameter:number;bracket:[number,number];bracketWidth:number;iterations:number;reason:"endpoint"|"fixed-64"|"interval-axis-undecidable"|"float-stagnation";upperBoundPx:number }
export interface ObservedCurveReport { definition:VectorObservedCurve;algorithm?:"manual-monotone-cubic-chord-qr-v1";fit?:{origin:Point;chordLength:number;pointIds:string[];parameters:number[];rank:2;singularValues:[number,number];condition:number;algebraicResidualsPx:number[]};controls?:Cubic;evaluations?:ObservedCurveEvaluation[];output?:FlattenedCubicSegment[];maxSourceApproximationPx?:number;actualOutput?:ObservedCurveOutputCertificate;pathId?:string;pathData?:string }
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=1e7;
function fail(m:string):never{throw Error(m);}
function visitor(b:WorkBudget,s?:AbortSignal):Visit{if(!Number.isInteger(b.remaining)||b.remaining<0||b.remaining>PROJECTIVE_WORK_MAXIMUM)fail(`观测三次预算须0..${PROJECTIVE_WORK_MAXIMUM}`);return()=>{if(s?.aborted){const e=Error("操作已取消");e.name="AbortError";throw e;}if(b.remaining<1)fail("观测三次共享工作预算已耗尽");b.remaining--;};}
function text(v:unknown):boolean{return typeof v==="string"&&!!v.trim()&&v.length<=512;}
/** 借用line同一绑定/ROI/原样未知守卫；临时DTO不引入控制点或虚构端点观测。 */
export function validateObservedCurve(v:unknown,binding:ObservedLineBinding,visit:Visit=visitor({remaining:PROJECTIVE_WORK_MAXIMUM}),observe:(n:number)=>void=()=>{}):asserts v is VectorObservedCurve{
  if(!v||typeof v!=="object"||Array.isArray(v))fail("观测三次须对象");const c=v as VectorObservedCurve,allowed=["id","inventoryId","status","origin","evidence","reason","masterStatus","masterReason","binding","roi","endpoints","samples","supportDepth","incidentFaceIDs","monotoneAxis","monotoneSign"];
  for(const k in c){visit();if(!Object.prototype.hasOwnProperty.call(c,k)||!allowed.includes(k))fail("观测三次含未声明字段/自由控制");}
  if(!["visible","hidden","unknown"].includes(c.status)||!["x","y"].includes(c.monotoneAxis)||(c.monotoneSign!==1&&c.monotoneSign!==-1)||!Array.isArray(c.samples)||c.samples.length>9)fail("观测三次状态/轴/方向或9样本上限无效");
  const samples=c.samples.map(p=>(visit(),p)),fit=samples.filter(p=>(visit(),p.role==="fit")),held=samples.filter(p=>(visit(),p.role==="holdout"));
  if(c.endpoints!==null){if(!Array.isArray(c.endpoints)||c.endpoints.length!==2)fail("观测三次边界须精确两个引用");for(const e of c.endpoints){visit();if(!e||typeof e!=="object"||Object.keys(e).some(k=>(visit(),!["sampleId","kind"].includes(k)))||!text(e.sampleId)||!["corner","T","framecut","visible-boundary"].includes(e.kind))fail("观测三次边界引用/分类无效");}}
  // validateObservedLine只验证DTO，unknown状态避免把引用两端重复计入fit中段。
  const {monotoneAxis:_axis,monotoneSign:_sign,endpoints:_ends,...common}=c;
  validateObservedLine({...common,status:"unknown",endpoints:null},binding,visit,observe);
  if(c.status!=="visible")return;
  if(c.samples.length!==9||fit.length!==6||held.length!==3||c.endpoints===null||c.samples[0].role!=="fit"||c.samples[8].role!=="fit"||c.endpoints[0].sampleId!==fit[0].id||c.endpoints[1].sampleId!==fit[5].id)fail("visible三次须6fit含两端/3held，边界引用首末fit");
  const axis=c.monotoneAxis==="x"?0:1,locations=new Set<string>();let previous=-Infinity;
  for(const p of samples){visit();if(p.source!=="measured"||p.reference===null)fail("visible三次全部样本须measured完整");const location=p.reference.join(","),a=c.monotoneSign*p.reference[axis];if(locations.has(location)||a<=previous)fail("观测三次样本须按预冻结主轴严格有序，不换轴/调点");locations.add(location);previous=a;}
  const first=c.monotoneSign*fit[0].reference![axis],last=c.monotoneSign*fit[5].reference![axis];for(const p of held){visit();const a=c.monotoneSign*p.reference![axis];if(a<=first||a>=last)fail("held必须在两可见端轴域内部，不clamp");}
}
/** 四行两列同一Householder QR处理两个坐标；没有法方程求逆或二次解。 */
export function solveObservedCurveQR(A:number[][],D:Point[],budget:WorkBudget,signal?:AbortSignal):{controls:[Point,Point];singularValues:[number,number];condition:number}{
  const visit=visitor(budget,signal);visit();if(A.length!==4||D.length!==4||A.some(r=>r.length!==2)||D.some(r=>r.length!==2))fail("观测三次QR只接受四行两列");
  const R=A.map(row=>row.map(x=>(visit(),x))),Y=D.map(row=>row.map(x=>(visit(),x)));
  for(let j=0;j<2;j++){
    visit();let norm=0;for(let i=j;i<4;i++){visit();if(!Number.isFinite(R[i][j]))fail("QR非有限输入");norm=Math.hypot(norm,R[i][j]);}if(norm===0)fail("观测三次QR秩不足");
    const alpha=R[j][j]>=0?-norm:norm,v:number[]=[];for(let i=j;i<4;i++){visit();v.push(R[i][j]-(i===j?alpha:0));}const vn=Math.hypot(...v);if(!Number.isFinite(vn)||vn===0)fail("观测三次Householder退化");for(let i=0;i<v.length;i++){visit();v[i]/=vn;}
    for(let k=j;k<2;k++){let dot=0;for(let i=j;i<4;i++){visit();dot+=v[i-j]*R[i][k];}for(let i=j;i<4;i++){visit();R[i][k]-=2*v[i-j]*dot;}}
    for(let k=0;k<2;k++){let dot=0;for(let i=j;i<4;i++){visit();dot+=v[i-j]*Y[i][k];}for(let i=j;i<4;i++){visit();Y[i][k]-=2*v[i-j]*dot;}}
  }
  const scale=Math.max(Math.abs(R[0][0]),Math.abs(R[0][1]),Math.abs(R[1][1]));if(!Number.isFinite(scale)||scale===0)fail("QR秩不足/非有限");
  const a=R[0][0]/scale,b=R[0][1]/scale,d=R[1][1]/scale,aa=a*a,bb=b*b+d*d,cross=a*b,maximum=Math.sqrt((aa+bb+Math.hypot(aa-bb,2*cross))/2),minimum=Math.abs(a*d)/maximum,condition=maximum/minimum;
  if(!Number.isFinite(condition)||minimum<=0||condition>1e8)fail("观测三次QR秩不足或条件数超过1e8");
  const z1:Point=[0,0],z2:Point=[0,0];for(let k=0;k<2;k++){visit();z2[k]=Y[1][k]/R[1][1];z1[k]=(Y[0][k]-R[0][1]*z2[k])/R[0][0];if(!Number.isFinite(z1[k]+z2[k]))fail("QR控制非有限");}
  return{controls:[z1,z2],singularValues:[minimum*scale,maximum*scale],condition};
}
export function fitObservedCurve(points:Point[],budget:WorkBudget,signal?:AbortSignal):{controls:Cubic;fit:NonNullable<ObservedCurveReport["fit"]>}{
  const visit=visitor(budget,signal);visit();if(points.length!==6)fail("观测三次固定六fit");const origin=points[0];let length=0;const cumulative=[0];for(let i=1;i<6;i++){visit();const chord=Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]);if(!Number.isFinite(chord)||chord<=0)fail("观测三次相邻fit零弦长");length+=chord;cumulative.push(length);}
  if(!Number.isFinite(length)||length<=1e-12*Math.max(1,...points.map(p=>(visit(),Math.hypot(...p)))))fail("观测三次总跨度退化");const t=cumulative.map((n,i)=>(visit(),i===5?1:n/length));for(let i=1;i<6;i++){visit();if(t[i]<=t[i-1])fail("观测三次弦长参数间隔停滞");}
  const z=points.map(p=>(visit(),[(p[0]-origin[0])/length,(p[1]-origin[1])/length] as Point)),A:number[][]=[],D:Point[]=[];
  for(let i=1;i<5;i++){visit();const u=1-t[i],a=3*u*u*t[i],b=3*u*t[i]*t[i];A.push([a,b]);D.push([z[i][0]-t[i]**3*z[5][0],z[i][1]-t[i]**3*z[5][1]]);}
  const solved=solveObservedCurveQR(A,D,budget,signal),controls:Cubic=[points[0],[origin[0]+length*solved.controls[0][0],origin[1]+length*solved.controls[0][1]],[origin[0]+length*solved.controls[1][0],origin[1]+length*solved.controls[1][1]],points[5]],algebraicResidualsPx:number[]=[];
  for(let i=0;i<6;i++){visit();const u=1-t[i],weights=[u**3,3*u*u*t[i],3*u*t[i]*t[i],t[i]**3],p:Point=[0,0];for(let k=0;k<4;k++){visit();p[0]+=weights[k]*controls[k][0];p[1]+=weights[k]*controls[k][1];}algebraicResidualsPx.push(Math.hypot(p[0]-points[i][0],p[1]-points[i][1]));}
  return{controls,fit:{origin,chordLength:length,pointIds:[],parameters:t,rank:2,singularValues:solved.singularValues,condition:solved.condition,algebraicResidualsPx}};
}
export function invertObservedCurveAxis(c:Cubic,q:Point,axis:0|1,sign:1|-1,budget:WorkBudget,signal?:AbortSignal):Omit<ObservedCurveEvaluation,"pointId"|"role"|"upperBoundPx">{
  const visit=visitor(budget,signal),target=sign*q[axis],start=sign*c[0][axis],end=sign*c[3][axis];visit();if(target<start||target>end)fail("观测三次评价轴参数出域，不clamp或换轴");
  if(target===start)return{parameter:0,bracket:[0,0],bracketWidth:0,iterations:0,reason:"endpoint"};if(target===end)return{parameter:1,bracket:[1,1],bracketWidth:0,iterations:0,reason:"endpoint"};
  let lo=0,hi=1,reason:ObservedCurveEvaluation["reason"]="fixed-64",frozen=false;
  for(let i=0;i<64;i++){visit();if(frozen)continue;const mid=lo+(hi-lo)/2;if(mid===lo||mid===hi){reason="float-stagnation";frozen=true;continue;}const b=observedReferencePointBox(c,mid,budget,signal)[axis],lower=sign===1?b.lo:-b.hi,upper=sign===1?b.hi:-b.lo;if(upper<target)lo=mid;else if(lower>target)hi=mid;else{reason="interval-axis-undecidable";frozen=true;}}
  return{parameter:lo+(hi-lo)/2,bracket:[lo,hi],bracketWidth:hi-lo,iterations:64,reason};
}
export function buildObservedCurve(input:VectorObservedCurve,binding:ObservedLineBinding,budget:WorkBudget={remaining:PROJECTIVE_WORK_MAXIMUM},signal?:AbortSignal,gate=2,tolerance=.1):ObservedCurveReport{
  const visit=visitor(budget,signal);visit();if(!finite(gate)||gate<=0||gate>2||!finite(tolerance)||tolerance<=0||tolerance>.1)fail("观测三次保留2参考/0.1源像素门");validateObservedCurve(input,binding,visit);const definition=structuredClone(input);if(input.status!=="visible")return{definition};
  const fitPoints:Point[]=[],fitIds:string[]=[];for(const p of input.samples){visit();if(p.role==="fit"){fitPoints.push(p.reference!);fitIds.push(p.id);}}
  const {controls,fit}=fitObservedCurve(fitPoints,budget,signal);fit.pointIds=fitIds;const axis=input.monotoneAxis==="x"?0:1,sign=input.monotoneSign;let previous=-Infinity;
  for(const p of controls){visit();if(!p.every(finite)||p[0]<input.roi[0]||p[1]<input.roi[1]||p[0]>input.roi[0]+input.roi[2]||p[1]>input.roi[1]+input.roi[3])fail("一次LS控制凸包出冻结ROI，不clip或重解");const a=sign*p[axis];if(a<previous)fail("一次LS参考控制主轴不单调，不夹紧或换解");previous=a;}
  if(sign*(controls[3][axis]-controls[0][axis])<=0)fail("参考三次主轴无正跨度");const evaluations:ObservedCurveEvaluation[]=[];
  for(const sample of input.samples){visit();const inverse=invertObservedCurveAxis(controls,sample.reference!,axis,sign,budget,signal),box=observedReferencePointBox(controls,inverse.parameter,budget,signal),upperBoundPx=observedPointDistanceUpper(sample.reference!,box,budget,signal);if(upperBoundPx>gate)fail(`参考观测三次上界${upperBoundPx}未获<=${gate}认证`);evaluations.push({pointId:sample.id,role:sample.role,...inverse,upperBoundPx});}
  const rational=projectRationalCubic(controls.map(p=>(visit(),[p[0],p[1],1])) as RationalCubic,binding.referenceToSource),flattened=flattenRationalCubic(rational,tolerance,signal,budget),actualOutput=certifyObservedCurveOutput(binding.referenceToSource,controls,input.samples.map((p,i)=>(visit(),{reference:p.reference!,parameter:evaluations[i].parameter})),flattened.segments,axis,sign,gate,budget,signal);
  return{definition,algorithm:"manual-monotone-cubic-chord-qr-v1",fit,controls,evaluations,output:flattened.segments,maxSourceApproximationPx:flattened.maxCertifiedErrorPx,actualOutput};
}
