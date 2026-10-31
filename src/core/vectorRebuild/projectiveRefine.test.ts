// 合成几何精化快测：node --experimental-strip-types src/core/vectorRebuild/projectiveRefine.test.ts
// @ts-ignore 独立 Node 快测；产品无需 Node 类型。
import assert from "node:assert/strict";
// @ts-ignore 仅为快测解析无扩展名模块和参数属性。
import { registerHooks, stripTypeScriptTypes } from "node:module";
import type { Homography, Point, ProjectivePair, ProjectiveLinePair } from "./projectiveProjection.ts";
import type { VectorProjectiveRedrawObject, VectorProjectiveRedrawSurface } from "../types.ts";
registerHooks({resolve(specifier:string,context:unknown,nextResolve:(s:string,c:unknown)=>unknown){
  try{return nextResolve(specifier,context);}catch(error){if(specifier.startsWith(".")&&!/\.[a-z]+$/i.test(specifier))return nextResolve(`${specifier}.ts`,context);throw error;}
},load(url:string,context:unknown,nextLoad:(s:string,c:unknown)=>{format:string;source:unknown}){
  const loaded=nextLoad(url,context);return url.endsWith(".ts")?{format:"module",source:stripTypeScriptTypes(String(loaded.source),{mode:"transform",sourceUrl:url})}:loaded;
}});
const projection=await import("./projectiveProjection.ts"),product=await import("./projectiveRedraw.ts"),diagnostic=await import("./projectiveDiagnostic.ts");
let passed=0,failed=0;
const test=(name:string,fn:()=>void)=>{try{fn();passed++;console.log("ok",name);}catch(error){failed++;console.error("FAIL",name,error);}};
const near=(a:number,b:number,e=1e-8)=>assert.ok(Math.abs(a-b)<=e,`${a} != ${b}`);
function project(H:Homography,[x,y]:Point):Point{const w=H[6]*x+H[7]*y+H[8];return[(H[0]*x+H[1]*y+H[2])/w,(H[3]*x+H[4]*y+H[5])/w];}
const H:Homography=[1.3,.22,420,-.12,1.1,310,.0018,-.0012,1];
const models:Point[]=[[0,0],[200,0],[200,150],[0,150],[30,25],[150,35],[165,120],[40,110]];
function data(matrix=H,points=models,noise=.3):{pairs:ProjectivePair[];lines:ProjectiveLinePair[]}{
  let seed=713;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed/4294967296-.5)*2*noise;};
  const noisy=(p:Point):Point=>{const q=project(matrix,p);return[q[0]+random(),q[1]+random()];};
  return{pairs:points.map(model=>({model,reference:noisy(model)})),lines:([[[0,0],[200,0]],[[200,0],[200,150]],[[0,150],[200,150]]] as [Point,Point][]).map(model=>({model,reference:[0,.25,.5,.75,1].map(t=>noisy([model[0][0]+t*(model[1][0]-model[0][0]),model[0][1]+t*(model[1][1]-model[0][1])]))}))};
}
// 独立TLS角度/质心与像素目标，不使用产品评价器计算期望代价。
function cost(matrix:Homography,pairs:ProjectivePair[],lines:ProjectiveLinePair[]):number{
  let value=0;for(const pair of pairs){const q=project(matrix,pair.model);value+=(q[0]-pair.reference[0])**2+(q[1]-pair.reference[1])**2;}
  for(const line of lines){const n=line.reference.length,c:Point=[line.reference.reduce((s,p)=>s+p[0],0)/n,line.reference.reduce((s,p)=>s+p[1],0)/n];let xx=0,xy=0,yy=0;
    for(const p of line.reference){xx+=(p[0]-c[0])**2;xy+=(p[0]-c[0])*(p[1]-c[1]);yy+=(p[1]-c[1])**2;}
    const angle=.5*Math.atan2(2*xy,xx-yy);for(const p of line.model){const q=project(matrix,p);value+=(-Math.sin(angle)*(q[0]-c[0])+Math.cos(angle)*(q[1]-c[1]))**2;}
  }return value;
}
test("提供几何精化接口",()=>assert.equal(typeof projection.refineProjectiveTransformGeometric,"function"));
const refine=projection.refineProjectiveTransformGeometric,d=data(),dlt=projection.fitProjectiveTransformWithLines(d.pairs,d.lines);
const refined=refine(dlt.H,d.pairs,d.lines);
test("8点3线含0.3px确定噪声：代价单调、恢复透视且逐位确定",()=>{
  assert.equal(refined.algorithm,"geometric-ls-lm-v1");assert.ok(refined.diagnostics.finalCost<=refined.diagnostics.initialCost);
  near(refined.diagnostics.initialCost,cost(dlt.H,d.pairs,d.lines));near(refined.diagnostics.finalCost,cost(refined.H,d.pairs,d.lines));
  for(const p of [...models,[100,70] as Point]){const a=project(H,p),b=project(refined.H,p);assert.ok(Math.hypot(a[0]-b[0],a[1]-b[1])<.5);}
  assert.deepEqual(refined,refine(dlt.H,d.pairs,d.lines));assert.deepEqual(refined.diagnostics.initialH,dlt.H);assert.equal(refined.diagnostics.initialMaxPointResidualPx,dlt.maxResidualPx);
  assert.ok(refined.diagnostics.acceptedSteps>0);assert.ok(refined.diagnostics.iterations<=100);
  assert.deepEqual({...projection.evaluateProjectiveLineResiduals(refined.H,d.lines)}, {lineResiduals:refined.lineResiduals,maxSourceEndpointDistancePx:refined.maxSourceEndpointDistancePx,maxSupportPerpendicularDistancePx:refined.maxSupportPerpendicularDistancePx,maxSupportSegmentDistancePx:refined.maxSupportSegmentDistancePx});
});
// 偏斜点簇、较大平移与单个异常点，专门暴露代数目标和像素目标的差别。
const skew=data([1.3,.22,4200,-.12,1.1,3100,.008,-.003,1],[[0,0],[200,0],[200,150],[0,150],[5,5],[10,8],[12,10],[16,13]],.3);
skew.pairs[3].reference[0]+=3;skew.pairs[3].reference[1]-=2;
const skewDlt=projection.fitProjectiveTransformWithLines(skew.pairs,skew.lines),skewRefined=refine(skewDlt.H,skew.pairs,skew.lines);
test("几何代价与fit最大残差明显优于代数DLT",()=>{
  console.log(`  代价 ${skewRefined.diagnostics.initialCost} -> ${skewRefined.diagnostics.finalCost}；最大点残差 ${skewDlt.maxResidualPx} -> ${skewRefined.maxResidualPx}`);
  assert.ok(skewRefined.diagnostics.finalCost<.8*skewRefined.diagnostics.initialCost);
  assert.ok(skewRefined.maxResidualPx<.9*skewDlt.maxResidualPx);
});
test("独立数值邻域检查：八个自由方向及确定随机方向均无下降",()=>{
  const base=skewRefined.H.map(x=>x/skewRefined.H[8]) as Homography,minimum=cost(base,skew.pairs,skew.lines);
  const scales=[1,1,200,1,1,200,.001,.001];let seed=37;
  const directions=Array.from({length:8},(_,i)=>scales.map((s,j)=>i===j?s:0));
  for(let i=0;i<128;i++)directions.push(scales.map(s=>{seed=(Math.imul(seed,1103515245)+12345)>>>0;return s*(seed/4294967296-.5);}));
  for(const direction of directions)for(const sign of [-1,1]){const h=base.map((v,i)=>v+(i<8?sign*1e-5*direction[i]:0)) as Homography;assert.ok(cost(h,skew.pairs,skew.lines)>=minimum-1e-8);}
});
test("无直线分支也降低几何代价",()=>{
  const initial=projection.fitProjectiveTransform(d.pairs),r=refine(initial.H,d.pairs,[]);assert.ok(r.diagnostics.finalCost<r.diagnostics.initialCost);assert.deepEqual(r.lineResiduals,[]);
});
test("非法初值：跨极点、近极点、奇异和非有限均抛中文错误",()=>{
  for(const h of [[1,0,0,0,1,0,.01,0,-1],[1,0,0,0,1,0,0,0,1e-14],[1,0,0,0,0,0,0,0,1],[NaN,0,0,0,1,0,0,0,1]] as Homography[])assert.throws(()=>refine(h,d.pairs,d.lines),/[\u4e00-\u9fff]/);
  assert.throws(()=>refine([1,0,0,0,1,0,-.003,0,1],d.pairs,[{model:[[400,0],[500,0]],reference:d.lines[0].reference}]),/分母异号/);
});
test("极点另一侧的观测不能使精化返回分母异号结果",()=>{
  const pairs=models.map(model=>({model,reference:project([1,0,0,0,1,0,.008,0,-1],model)}));
  const r=refine([1,0,0,0,1,0,0,0,1],pairs,[]),weights=models.map(([x,y])=>r.H[6]*x+r.H[7]*y+r.H[8]);
  assert.ok(weights.every(w=>Math.sign(w)===Math.sign(weights[0])));assert.ok(r.H.every(Number.isFinite));assert.ok(r.diagnostics.finalCost<=r.diagnostics.initialCost);
  assert.ok(r.diagnostics.iterations>r.diagnostics.acceptedSteps,"包含拒绝步");
});
test("共享预算消耗、耗尽和取消",()=>{
  const budget={remaining:1000000};refine(dlt.H,d.pairs,d.lines,{budget});assert.ok(budget.remaining<1000000);
  for(const remaining of [1,200,400,1000000-budget.remaining-1])assert.throws(()=>refine(dlt.H,d.pairs,d.lines,{budget:{remaining}}),/预算已耗尽/);
  const controller=new AbortController();controller.abort();assert.throws(()=>refine(dlt.H,d.pairs,d.lines,{budget:{remaining:1000000},signal:controller.signal}),{name:"AbortError"});
});
function object(withLines=true):VectorProjectiveRedrawObject{
  const s:VectorProjectiveRedrawSurface={id:"front",role:"front",status:"known",reason:"合成",supportDepth:[0,0,1],depthSource:"derived",incidentFaceIDs:[],points:[...d.pairs.map((p,i)=>({id:`fit${i}`,model:p.model,reference:p.reference,role:"fit" as const,source:"measured" as const,uncertaintyPx:0})),...([[75,65],[120,90]] as Point[]).map((model,i)=>({id:`held${i}`,model,reference:project(H,model),role:"holdout" as const,source:"measured" as const,uncertaintyPx:0}))]};
  if(withLines)s.lineGroups=d.lines.map((line,i)=>({id:`line${i}`,status:"known",role:"fit",source:"measured",uncertaintyPx:0,evidence:"合成",reason:"合成",members:[{contour:0,segment:i,samples:line.reference.map((reference,j)=>({id:`sample${i}-${j}`,reference,source:"measured",uncertaintyPx:0,evidence:"合成"}))}]}));
  return structuredClone<VectorProjectiveRedrawObject>({id:"合成",geometry:{kind:"bezier",contours:[{closed:false,segments:d.lines.map(l=>[l.model[0],[l.model[0][0]+(l.model[1][0]-l.model[0][0])/3,l.model[0][1]+(l.model[1][1]-l.model[0][1])/3],[l.model[0][0]+2*(l.model[1][0]-l.model[0][0])/3,l.model[0][1]+2*(l.model[1][1]-l.model[0][1])/3],l.model[1]])}]},master:{id:"合成",version:"1",sha256:"a".repeat(64),shapeConfirmed:true},surfaces:[s],style:{stroke:"#fff",strokeWidthPx:1,linecap:"butt",linejoin:"round",fill:"none",fillRule:"nonzero",opacity:1}});
}
const calibrate=(o=object())=>product.projectiveSurfaceCalibration(o,o.surfaces[0],2,{remaining:1000000});
test("校准两种分支报告组合算法与DLT原H；holdout不入拟合",()=>{
  for(const lines of [true,false]){const o=object(lines),r=calibrate(o),initial=lines?dlt:projection.fitProjectiveTransform(d.pairs);
    assert.equal(r.fitAlgorithm,lines?"mixed-incidence-projector-dlt-v1+geometric-ls-lm-v1":"point-only+geometric-ls-lm-v1");assert.deepEqual(r.fitRefinement!.initialH,initial.H);
    o.surfaces[0].points[8].reference![0]+=.2;assert.deepEqual(calibrate(o).fit!.H,r.fit!.H);
    const g=object().surfaces[0].lineGroups![0];g.id="独立留出线";g.role="holdout";for(const p of g.members[0].samples)p.reference[1]+=.1;
    (o.surfaces[0].lineGroups??=[]).push(g);assert.deepEqual(calibrate(o).fit!.H,r.fit!.H);
  }
});
function failure(o:VectorProjectiveRedrawObject){let caught:unknown;try{calibrate(o);}catch(error){caught=error;}assert.ok(caught instanceof diagnostic.ProjectiveCalibrationFailure);const report=diagnostic.parseProjectiveFailureReport((caught as InstanceType<typeof diagnostic.ProjectiveCalibrationFailure>).diagnosticJson);assert.ok(report);return report!;}
test("fit点、holdout点和fit/holdout线门仍分别失败并保存精化证据",()=>{
  const fit=object();fit.surfaces[0].points[4].reference![0]+=20;const fr=failure(fit);assert.equal(fr.firstFailure.gate,"fit-point");assert.ok(fr.fit.refinement);assert.deepEqual(fr.fit.refinement!.initialH,projection.fitProjectiveTransformWithLines(fit.surfaces[0].points.filter(p=>p.role==="fit").map(p=>({model:p.model!,reference:p.reference!})),d.lines).H);
  const held=object();held.surfaces[0].points[8].reference![0]+=20;assert.equal(failure(held).firstFailure.gate,"holdout-point");
  for(const role of ["fit","holdout"] as const){const o=object();const g=structuredClone(o.surfaces[0].lineGroups![0]);g.id="外延线";g.role=role;
    // 沿原支持线外延，垂距目标不变，有限段门必须继续拦截。
    const a=g.members[0].samples[0].reference,b=g.members[0].samples[4].reference;g.members[0].samples.forEach((p,i)=>{p.reference=[a[0]+(1.1+.2*i)*(b[0]-a[0]),a[1]+(1.1+.2*i)*(b[1]-a[1])];});
    o.surfaces[0].lineGroups!.push(g);const r=failure(o);assert.equal(r.firstFailure.gate,"line-group");assert.equal(r.firstFailure.lineId,"外延线");
  }
});
test("失败诊断严格接受新旧算法，拒绝未知算法和非法精化字段",()=>{
  const o=object();o.surfaces[0].points[8].reference![0]+=20;const r=failure(o);
  for(const algorithm of ["point-only","mixed-incidence-projector-dlt-v1","point-only+geometric-ls-lm-v1","mixed-incidence-projector-dlt-v1+geometric-ls-lm-v1"]){const q=structuredClone(r);q.fit.algorithm=algorithm as typeof q.fit.algorithm;assert.ok(diagnostic.parseProjectiveFailureReport(JSON.stringify(q)));}
  const legacy=structuredClone(r) as unknown as {fit:Record<string,unknown>};legacy.fit.algorithm="mixed-incidence-projector-dlt-v1";delete legacy.fit.refinement;delete legacy.fit.refinementError;assert.ok(diagnostic.parseProjectiveFailureReport(JSON.stringify(legacy)));
  legacy.fit.algorithm="mixed-incidence-projector-dlt-v1+geometric-ls-lm-v1";assert.equal(diagnostic.parseProjectiveFailureReport(JSON.stringify(legacy)),undefined);
  for(const mutate of [(q:typeof r)=>{q.fit.algorithm="unknown" as typeof q.fit.algorithm;},(q:typeof r)=>{q.fit.refinement!.stopReason="unknown" as typeof refined.diagnostics.stopReason;},(q:typeof r)=>{q.fit.refinement!.finalCost=q.fit.refinement!.initialCost+1;},(q:typeof r)=>{q.fit.refinement!.iterations=101;}]){const q=structuredClone(r);mutate(q);assert.equal(diagnostic.parseProjectiveFailureReport(JSON.stringify(q)),undefined);}
});
test("整组线门通过后，局部支持外推不符仍被成员线门拦截",()=>{
  const o=object(false),s=o.surfaces[0];for(const p of s.points)p.reference=[...p.model!];
  o.geometry={kind:"bezier",contours:[{closed:false,segments:[[[0,0],[100/3,0],[200/3,0],[100,0]],[[100,0],[400/3,0],[500/3,0],[200,0]]]}]};
  s.lineGroups=[{id:"分组",status:"known",role:"holdout",source:"measured",uncertaintyPx:0,evidence:"合成",reason:"合成",members:([[ [40,-1],[50,0],[60,1] ],[ [140,0],[150,0],[160,0] ]] as Point[][]).map((points,i)=>({contour:0,segment:i,samples:points.map((reference,j)=>({id:`局部${i}-${j}`,reference,source:"measured",uncertaintyPx:0,evidence:"合成"}))}))}];
  const r=failure(o);assert.equal(r.firstFailure.gate,"line-member");assert.equal(r.firstFailure.segment,0);assert.ok(r.lines[0].evaluation!.maxSupportSegmentDistancePx<2);
});
test("精化初值非法时保留DLT并附null诊断与原始错误",()=>{
  const o=object(false),pole:Homography=[1,0,0,0,1,0,.008,0,-1];for(const p of o.surfaces[0].points)p.reference=project(pole,p.model!);
  const r=failure(o);assert.equal(r.fit.algorithm,"point-only+geometric-ls-lm-v1");assert.equal(r.fit.refinement,null);assert.ok(r.fit.H);assert.match(r.fit.refinementError!,/分母异号/);assert.equal(r.firstFailure.message,r.fit.refinementError);
});
console.log(`projectiveRefine: ${passed} passed, ${failed} failed`);assert.equal(failed,0);
