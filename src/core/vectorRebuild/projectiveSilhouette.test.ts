// 合成轮廓线快测：node --experimental-strip-types src/core/vectorRebuild/projectiveSilhouette.test.ts
// @ts-ignore 独立 Node 快测；产品 tsconfig 不要求安装 Node 类型。
import assert from "node:assert/strict";
// @ts-ignore 为现有无扩展名产品模块提供本进程内的 Node 解析，不改产品入口。
import { registerHooks, stripTypeScriptTypes } from "node:module";
import type { VectorProjectiveRedrawObject, VectorProjectiveRedrawPlan, VectorProjectiveSilhouette } from "../types.ts";
import type { Cubic, Homography, Point } from "./projectiveProjection.ts";
registerHooks({resolve(specifier:string,context:unknown,nextResolve:(s:string,c:unknown)=>unknown){
  try{return nextResolve(specifier,context);}catch(error){if(specifier.startsWith(".")&&!/\.[a-z]+$/i.test(specifier))return nextResolve(`${specifier}.ts`,context);throw error;}
},load(url:string,context:unknown,nextLoad:(s:string,c:unknown)=>{format:string;source:unknown}){
  const loaded=nextLoad(url,context);
  // 现有异常类使用参数属性；仅在快测进程内以 Node 自带转换器处理。
  return url.endsWith(".ts")?{format:"module",source:stripTypeScriptTypes(String(loaded.source),{mode:"transform",sourceUrl:url})}:loaded;
}});
const product=await import("./projectiveRedraw.ts");
const k=4*(Math.SQRT2-1)/3;
const curve:Cubic=[[100,0],[100,100*k],[100*k,100],[0,100]];
const front:Homography=[1.1,.12,120,.08,.9,100,.0007,-.0004,1];
const shift:Point=[-24,36];
const back=front.map((x,i)=>i<3?x+shift[0]*front[i+6]:i<6?x+shift[1]*front[i+3]:x) as Homography;
// 独立 Bernstein 多项式 + 有限差分导数；稠密扫描插值真值，不调用产品求根/求导。
function at(h:Homography,t:number):Point{
  const u=1-t,x=u*u*u*curve[0][0]+3*u*u*t*curve[1][0]+3*u*t*t*curve[2][0]+t*t*t*curve[3][0],y=u*u*u*curve[0][1]+3*u*u*t*curve[1][1]+3*u*t*t*curve[2][1]+t*t*t*curve[3][1],w=h[6]*x+h[7]*y+h[8];
  return[(h[0]*x+h[1]*y+h[2])/w,(h[3]*x+h[4]*y+h[5])/w];
}
function brute():number{
  const g=(t:number)=>{const a=at(front,t),b=at(back,t),l=at(front,t-1e-5),r=at(front,t+1e-5);return(r[0]-l[0])*(b[1]-a[1])-(r[1]-l[1])*(b[0]-a[0]);};
  let t0=.05,g0=g(t0);for(let i=1;i<=100000;i++){const t1=.05+.9*i/100000,g1=g(t1);if(g0*g1<0)return t0+(t1-t0)*g0/(g0-g1);t0=t1;g0=g1;}throw Error("合成真值未找到根");
}
const truth=brute(),A=at(front,truth),B=at(back,truth);
const along=(t:number):Point=>[A[0]+t*(B[0]-A[0]),A[1]+t*(B[1]-A[1])];
function definition():VectorProjectiveSilhouette{return{id:"轮廓",fromSurfaceId:"front",toSurfaceId:"back",segment:{contour:0,segment:0,tBracket:[.05,.95]},status:"visible",ends:[{kind:"tangent"},{kind:"tangent"}],samples:[.2,.5,.8].map((t,i)=>({id:`样本${i}`,reference:along(t),source:"measured",uncertaintyPx:null,evidence:"合成真值"})),evidence:"合成",reason:"合成"};}
function object():VectorProjectiveRedrawObject{return{id:"合成",geometry:{kind:"bezier",contours:[{closed:false,segments:[curve]}]},master:{id:"合成",version:"1",sha256:"a".repeat(64),shapeConfirmed:true},surfaces:[],style:{stroke:"#fff",strokeWidthPx:1,linecap:"butt",linejoin:"round",fill:"none",fillRule:"nonzero",opacity:1},silhouettes:[definition()]};}
const rows=([front,back] as Homography[]).map((H,i)=>({id:i?"back":"front",role:i?"back" as const:"front" as const,status:"known" as const,reason:"合成",depthSource:"derived" as const,fit:{H,residualsPx:[],maxResidualPx:0}}));
assert.equal(typeof product.projectiveSilhouetteCalibration,"function","产品须提供轮廓线校准");
const result=product.projectiveSilhouetteCalibration(object(),definition(),rows,()=>{});
assert.equal(result.status,"ok");assert.ok(Math.abs(result.tStar!-truth)<=1e-6);
for(const [actual,expected] of [[result.A!,A],[result.B!,B]])assert.ok(Math.hypot(actual[0]-expected[0],actual[1]-expected[1])<=1e-6);
console.log("ok 合成单应与独立稠密真值");
let passed=1;
const test=(name:string,fn:()=>void)=>{fn();passed++;console.log("ok",name);};
const calibrate=(s=definition(),o=object(),r=rows)=>product.projectiveSilhouetteCalibration(o,s,r,()=>{});
const near=(a:number,b:number,epsilon=1e-6)=>assert.ok(Math.abs(a-b)<=epsilon,`${a} 与 ${b} 的误差超过 ${epsilon}`);
test("背面根、根差与背面相切夹角只作报告",()=>{
  near(result.backRootT!,result.tStar!);near(result.backRootDeltaT!,0);near(result.backAngleDeg!,0);
});
test("样本在线上、偏移1px与越界标记",()=>{
  for(const d of result.sampleResidualsPx!)near(d,0);
  const s=definition(),L=Math.hypot(...shift),p=along(.5);s.samples[1].reference=[p[0]+shift[1]/L,p[1]-shift[0]/L];s.samples[2].reference=along(1.2);
  const r=calibrate(s);near(r.sampleResidualsPx![1],1);assert.equal(r.sampleOutOfRange![2],true);near(r.maxPerpendicularPx!,1);
  // 残差不作为门，超过原有2px点门也只报告。
  s.samples[1].reference=[p[0]+20*shift[1]/L,p[1]-20*shift[0]/L];near(calibrate(s).maxPerpendicularPx!,20);
});
test("参考终止端正交投影、中段参数及垂距",()=>{
  const s=definition(),p=along(.65),L=Math.hypot(...shift);s.ends[1]={kind:"reference-termination",reference:[p[0]+3*shift[1]/L,p[1]-3*shift[0]/L],uncertaintyPx:null};
  const r=calibrate(s);assert.equal(r.status,"ok");near(r.t1!,.65);near(r.endReferenceDistancesPx![1]!,3);near(r.visibleReference![1][0],p[0]);near(r.visibleReference![1][1],p[1]);assert.equal(r.sampleOutOfRange![2],true);
});
test("越界、倒置和重合终止端返回invalid-ends而不抛错",()=>{
  for(const [t0,t1] of [[0,1.2],[.8,.4],[.5,.5]]){
    const s=definition();s.ends=[{kind:"reference-termination",reference:along(t0),uncertaintyPx:0},{kind:"reference-termination",reference:along(t1),uncertaintyPx:0}];
    const r=calibrate(s);assert.equal(r.status,"invalid-ends");assert.equal(r.pathId,undefined);
  }
});
test("无根区间返回unsolved",()=>{
  const s=definition();s.segment.tBracket=[.01,.08];assert.equal(calibrate(s).status,"unsolved");
});
const identity:Homography=[1,0,0,0,1,0,0,0,1],horizontal:Homography=[1,0,20,0,1,0,0,0,1];
const doubleCurve:Cubic=[[0,0],[100/3,6.25],[200/3,-100/24],[100,100/48]];
test("两次变号不猜根；采样点的精确零根不会重复计数",()=>{
  const o=object();o.geometry={kind:"bezier",contours:[{closed:false,segments:[doubleCurve]}]};const r=rows.map((r,i)=>({...r,fit:{...r.fit,H:i?horizontal:identity}})),s=definition();s.segment.tBracket=[0,1];
  assert.equal(calibrate(s,o,r).status,"unsolved");s.segment.tBracket=[0,.5];near(calibrate(s,o,r).tStar!,.25);
});
test("零平台和仅接触零点不算变号",()=>{
  const o=object();o.geometry={kind:"bezier",contours:[{closed:false,segments:[[[0,-.125],[1/3,.125],[2/3,-.125],[1,.125]]]}]};const r=rows.map((r,i)=>({...r,fit:{...r.fit,H:i?horizontal:identity}}));
  assert.equal(calibrate(definition(),o,r).status,"unsolved");assert.equal(calibrate(definition(),o,rows.map(r=>({...r,fit:{...r.fit,H:identity}}))).status,"unsolved");
});
test("hidden/unknown不求根、不要求已拟合面",()=>{
  for(const status of ["hidden","unknown"] as const){const s=definition();s.status=status;const r=calibrate(s,object(),[]);assert.deepEqual(r,{definition:s,status:"not-visible"});}
});
test("分母跨零和近消失线保持现有拒绝门",()=>{
  for(const H of [[1,0,0,0,1,0,.02,0,-1],[1,0,0,0,1,0,0,0,1e-14]] as Homography[]){assert.throws(()=>calibrate(definition(),object(),[{...rows[0],fit:{...rows[0].fit,H}},rows[1]]),/分母|极点|病态/);}
});
function validationObject():VectorProjectiveRedrawObject{
  const o=object();o.surfaces=rows.map(r=>({id:r.id,role:r.role,status:"known",reason:"合成",points:[],supportDepth:[0,0,1],depthSource:"derived",incidentFaceIDs:[]}));return o;
}
test("严格校验合法定义与白名单",()=>{
  product.validateProjectiveRedrawExtensions(validationObject());
  const o=validationObject();Object.assign(o.silhouettes![0],{t0:1,t1:0});assert.throws(()=>product.validateProjectiveRedrawExtensions(o),/未声明字段/);
});
test("直线段、非法bracket、少于3个样本均拒绝",()=>{
  const mutations:((o:VectorProjectiveRedrawObject)=>void)[]=[
    o=>{o.geometry={kind:"bezier",contours:[{closed:false,segments:[[[0,0],[1,1],[2,2],[3,3]]]}]};},
    ...([[-.1,.5],[.8,.2],[.2,.24],[.2,1.1],[.2,.2]] as [number,number][]).map(bracket=>(o:VectorProjectiveRedrawObject)=>{o.silhouettes![0].segment.tBracket=bracket;}),
    o=>{o.silhouettes![0].samples.pop();},
  ];for(const mutate of mutations){const o=validationObject();mutate(o);assert.throws(()=>product.validateProjectiveRedrawExtensions(o));}
});
test("ID、面角色、段索引、数量、端点和样本来源严格校验",()=>{
  const mutations:((o:VectorProjectiveRedrawObject)=>void)[]=[
    o=>{o.silhouettes!.push(structuredClone(o.silhouettes![0]));},
    o=>{o.silhouettes=Array.from({length:65},(_,i)=>({...definition(),id:`线${i}`}));},
    o=>{o.silhouettes![0].fromSurfaceId="back";},o=>{o.silhouettes![0].toSurfaceId="缺失";},
    o=>{o.silhouettes![0].segment.segment=2;},o=>{o.surfaces[1].status="unknown";},
    o=>{o.silhouettes![0].ends[1]={kind:"reference-termination",reference:[NaN,0],uncertaintyPx:0};},
    o=>{o.silhouettes![0].ends[1]={kind:"reference-termination",reference:[0,0],uncertaintyPx:-1};},
    o=>{o.silhouettes![0].samples[1].id=o.silhouettes![0].samples[0].id;},
    o=>{o.silhouettes![0].samples[1].reference=[Infinity,0];},
    o=>{Object.assign(o.silhouettes![0].samples[1],{source:"derived"});},
    o=>{o.surfaces[1].supportDepth=[0,0,2];},
  ];for(const mutate of mutations){const o=validationObject();mutate(o);assert.throws(()=>product.validateProjectiveRedrawExtensions(o));}
});
test("校验与数值求根均走visit预算",()=>{
  for(const run of [(visit:()=>void)=>product.validateProjectiveRedrawExtensions(validationObject(),visit),(visit:()=>void)=>product.projectiveSilhouetteCalibration(object(),definition(),rows,visit)]){
    let remaining=30;assert.throws(()=>run(()=>{if(--remaining<0)throw Error("合成预算耗尽");}),/合成预算耗尽/);
  }
});

const editor=await import("./referenceRedrawEditor.ts"),draft=await import("./draft.ts"),visibility=await import("./projectiveVisibility.ts");
function project(h:Homography,p:Point):Point{const w=h[6]*p[0]+h[7]*p[1]+h[8];return[(h[0]*p[0]+h[1]*p[1]+h[2])/w,(h[3]*p[0]+h[4]*p[1]+h[5])/w];}
async function plan():Promise<VectorProjectiveRedrawPlan>{
  const o=validationObject(),models:Point[]=[[0,0],[100,0],[100,100],[0,100],[25,35],[70,40]];
  for(let i=0;i<2;i++)o.surfaces[i].points=models.map((p,j)=>({id:`点${j}`,model:p,reference:project(i?back:front,p),role:j<4?"fit":"holdout",source:"measured",uncertaintyPx:0}));
  o.master.sha256=await editor.hashMasterGeometry(o.geometry,o.style.fillRule);
  return{schemaVersion:2,route:"projective-surface-v1",source:{hash:"b".repeat(64),width:800,height:800,revision:1},reference:{hash:"c".repeat(64),width:800,height:800},referenceToSource:identity,maxResidualPx:2,sourceApproximationPx:.1,cameraId:"camera",frameId:"frame",objects:[o],scene:{coordinateFrame:"source-pixel",cameraId:"camera",frameId:"frame",faces:[{id:"scene",objectId:o.id,cameraId:"camera",frameId:"frame",kind:"planar",role:"front",source:"derived",regions:[{outer:[[0,0],[800,0],[800,800],[0,800]],holes:[]}],inverseDepth:[0,0,1]}]},occlusionPolicies:[{faceId:"scene",policy:"non-occluding"}]};
}
const p=await plan(),built=await product.buildProjectiveRedraw(p,p.source,p.reference),sil=built.reports[0].silhouettes![0];
test("最小合成计划贯通快照、拟合、路径、0.1px门和无遮挡报告",()=>{
  assert.deepEqual(product.snapshotProjectiveRedrawPlan(p).objects[0].silhouettes,p.objects[0].silhouettes);
  assert.equal(sil.status,"ok");near(sil.tStar!,truth);assert.equal(sil.pathId,"object-0-silhouette-0");
  assert.equal(built.objects.length,3);assert.equal(built.objects[2].path,sil.pathData);assert.ok(sil.maxSourceApproximationPx!<=.1);
  assert.equal(sil.clipApplied,false);assert.equal(sil.clippedFraction,0);assert.equal(built.visibility.paths[2].style.fill,"none");
});
const candidate={engineVersion:built.engineVersion,objectsTruncated:false,width:800,height:800,objects:built.objects,svg:built.svg,quality:built.quality};
test("receipt保存回开与可编辑计划保留；重算拒绝篡改根/报告/输出",()=>{
  const saved=JSON.parse(JSON.stringify({candidate,calibration:built.calibration,reports:built.reports}));
  const receipt=draft.normalizeProjectiveReceipt(saved.candidate,saved.calibration,saved.reports);assert.ok(receipt);assert.deepEqual(receipt!.reports,built.reports);assert.equal(saved.candidate.svg,built.svg);
  assert.ok(editor.normalizeReferenceRedrawEditor({schemaVersion:1,plan:p}));
  for(const key of ["tStar","backRootT","clippedFraction"]){const bad=structuredClone(saved.reports);bad[0].silhouettes[0][key]+=.01;assert.equal(draft.normalizeProjectiveReceipt(saved.candidate,saved.calibration,bad),undefined);}
  const bad=structuredClone(saved);bad.candidate.objects[2].path+=" M 1 1";bad.reports[0].silhouettes[0].pathData=bad.candidate.objects[2].path;assert.equal(draft.normalizeProjectiveReceipt(bad.candidate,bad.calibration,bad.reports),undefined);
});
for(const status of ["hidden","unknown","unsolved","invalid-ends"] as const){
  const q=structuredClone(p),s=q.objects[0].silhouettes![0];if(status==="hidden"||status==="unknown")s.status=status;else if(status==="unsolved")s.segment.tBracket=[.01,.08];else s.ends[1]={kind:"reference-termination",reference:along(1.5),uncertaintyPx:null};
  const b=await product.buildProjectiveRedraw(q,q.source,q.reference),r=b.reports[0].silhouettes![0];
  test(`${status}不输出轮廓路径；问题写入并可重放`,()=>{
    assert.equal(b.objects.length,2);assert.equal(r.pathId,undefined);assert.equal(r.status,status==="hidden"||status==="unknown"?"not-visible":status);
    const code=status==="unknown"?"REFERENCE_UNKNOWN_SILHOUETTE":status==="unsolved"?"SILHOUETTE_UNSOLVED":status==="invalid-ends"?"SILHOUETTE_END_INVALID":null;if(code)assert.ok(b.quality.issues.some(i=>i.code===code));
    assert.ok(draft.normalizeProjectiveReceipt({...candidate,objects:b.objects,svg:b.svg,quality:b.quality},b.calibration,b.reports));
  });
}
const clippedPlan=structuredClone(p),normal:Point=[shift[1],-shift[0]],normalLength=Math.hypot(...normal),unit:Point=[normal[0]/normalLength,normal[1]/normalLength];
const corners=[along(.3),along(.7)].flatMap(p=>[[p[0]+20*unit[0],p[1]+20*unit[1]],[p[0]-20*unit[0],p[1]-20*unit[1]]] as Point[]);
clippedPlan.scene.faces.push({id:"occluder",objectId:"挡板",cameraId:"camera",frameId:"frame",kind:"planar",role:"front",source:"derived",regions:[{outer:[corners[0],corners[1],corners[3],corners[2]],holes:[]}],inverseDepth:[0,0,2]});clippedPlan.occlusionPolicies.push({faceId:"occluder",policy:"opaque-hidden-line"});
const clipped=await product.buildProjectiveRedraw(clippedPlan,clippedPlan.source,clippedPlan.reference);
test("真实可见性管线的多边形clip回填中心线裁剪40%并保留d",()=>{
  const s=clipped.reports[0].silhouettes![0];assert.equal(s.clipApplied,true);assert.equal(s.clipCount,1);near(s.clippedFraction!,.4);assert.equal(s.pathData,sil.pathData);assert.ok(clipped.svg.includes("clip-path="));
  assert.ok(draft.normalizeProjectiveReceipt({...candidate,objects:clipped.objects,svg:clipped.svg,quality:clipped.quality},clipped.calibration,clipped.reports));
});
test("裁剪诊断按clip交集、同mask并集、孔和深度半平面计长度",()=>{
  const ring=(x0:number,x1:number)=>`M ${x0} -2 L ${x1} -2 L ${x1} 2 L ${x0} 2 Z`,box=ring(-2,12);
  const svg=`<svg><defs><clipPath id="a" clipPathUnits="userSpaceOnUse"><path d="${box} ${ring(2,8)} ${ring(4,6)}" clip-rule="evenodd"/></clipPath><clipPath id="b" clipPathUnits="userSpaceOnUse"><path d="${box} ${ring(8,10)}" clip-rule="evenodd"/><path d="${ring(9,12)}"/></clipPath></defs><g clip-path="url(#a)"><g clip-path="url(#b)"><path id="design-0" d="M 0 0 C 3 0 6 0 10 0" /></g></g></svg>`;
  near(visibility.projectiveLineClipReport(svg,0,[[0,0],[10,0]],()=>{}).clippedFraction,.5);
});
const connectorPlan=structuredClone(p);connectorPlan.objects[0].connectors=[{id:"合成连接",fromSurfaceId:"front",toSurfaceId:"back",anchor:{contour:0,segment:0,t:0},status:"visible",t0:0,t1:1,referenceEndpoints:[at(front,0),at(back,0)],uncertaintyPx:[0,0],source:"measured",evidence:"合成",reason:"合成"}];
const connected=await product.buildProjectiveRedraw(connectorPlan,connectorPlan.source,connectorPlan.reference);
test("旧连接线共用管线且与轮廓线按原顺序保存重放",()=>{
  assert.equal(connected.objects[2].id,"object-0-connector-0");assert.equal(connected.objects[3].id,"object-0-silhouette-0");assert.equal(connected.reports[0].silhouettes![0].pathData,sil.pathData);
  assert.ok(draft.normalizeProjectiveReceipt({...candidate,objects:connected.objects,svg:connected.svg,quality:connected.quality},connected.calibration,connected.reports));
});
connectorPlan.objects[0].connectors![0].referenceEndpoints![0][0]+=3;
await assert.rejects(()=>product.buildProjectiveRedraw(connectorPlan,connectorPlan.source,connectorPlan.reference),/连接可见两端残差/);passed++;console.log("ok 旧连接线2px门保持生效");
const projectiveSourcePlan=structuredClone(p);projectiveSourcePlan.referenceToSource=[1.2,.1,8,-.1,.9,12,.0003,.0002,1];
const projected=await product.buildProjectiveRedraw(projectiveSourcePlan,projectiveSourcePlan.source,projectiveSourcePlan.reference);
test("非仿射referenceToSource的输出、近似门及receipt重放",()=>{
  const row=projected.reports[0].silhouettes![0],path=projected.objects[2].path!,start=project(projectiveSourcePlan.referenceToSource,row.visibleReference![0]);
  assert.ok(path.startsWith(`M ${start[0]} ${start[1]} C `));assert.ok(row.maxSourceApproximationPx!<=.1);assert.equal(row.clippedFraction,0);
  assert.ok(draft.normalizeProjectiveReceipt({...candidate,objects:projected.objects,svg:projected.svg,quality:projected.quality},projected.calibration,projected.reports));
});
console.log(`projectiveSilhouette: ${passed} passed`);
