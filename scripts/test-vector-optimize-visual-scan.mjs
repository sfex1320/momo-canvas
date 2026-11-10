/** W21：真实八图 × 挖空/叠放 × 缺省/自动渐变；可见块门独立于全图 MAE。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {loadOptimizeApi,backend,fixtureRoot} from './vector-structure-optimize-utils.mjs';
import {shardCases} from './qa/shard.mjs';
const api=await loadOptimizeApi(),cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-optguard'),out=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-vector-optimize-visual-scan");
const resultOut=path.resolve(process.env.MOMO_QA_OUT??out);
await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});await fs.mkdir(resultOut,{recursive:true});
const require=createRequire(path.resolve('package.json')),entry=(await fs.readdir('node_modules/.pnpm')).find(n=>/^@napi-rs\+canvas@1\./.test(n)),{createCanvas}=require(path.resolve('node_modules/.pnpm',entry,'node_modules/@napi-rs/canvas'));
// 先跑已暴露的叠放锚点回归，再覆盖其余全部组合。
const samples=[
 {id:'balloon',name:'金色气球',file:fixtureRoot+'real-20261106/assets/1793900229269_iKXdwk.png'},
 {id:'duck',name:'小鸭',file:'work/build-cache/vector-samples/duck-192.png'},
 {id:'board-1',name:'画板 1',file:'转矢量测试/画板 1.png'},
 {id:'board-2',name:'画板 2',file:'转矢量测试/画板 2.png'},
 {id:'board-3',name:'画板 3',file:'转矢量测试/画板 3.png'},
 {id:'qihang',name:'启航（云形）',file:fixtureRoot+'real-20261106/assets/1793975966184_gPwZZ1.png'},
 {id:'autumn',name:'秋日',file:fixtureRoot+'autumn-poster-crop.png'},
 {id:'newyear',name:'新春',file:fixtureRoot+'real-20261106/assets/1793975819938_oRx6gO.png'},
];
// 故意保留参考探针的朴素方窗腐蚀，不能用产品自己的计数为自己背书。
function referenceDifference(a,b,w,h,r=2){
 const diff=new Uint8Array(w*h),core=new Uint8Array(w*h);let changedPixels=0,corePixels=0;
 for(let i=0;i<w*h;i++){const p=i*4;if([0,1,2,3].some(c=>Math.abs(a[p+c]-b[p+c])>48)){diff[i]=1;changedPixels++;}}
 for(let y=r;y<h-r;y++)for(let x=r;x<w-r;x++)if(diff[y*w+x]){let all=true;for(let dy=-r;dy<=r&&all;dy++)for(let dx=-r;dx<=r;dx++)if(!diff[(y+dy)*w+x+dx]){all=false;break;}if(all){core[y*w+x]=1;corePixels++;}}
 return {diff,core,changedPixels,corePixels};
}
async function comparison(file,images,difference,w,h){
 const diff=new Uint8ClampedArray(w*h*4);for(let i=0;i<w*h;i++)diff.set(difference.core[i]?[210,0,90,255]:difference.diff[i]?[255,160,0,255]:[248,248,248,255],i*4);
 const scale=Math.min(2,1920/(w*4),1200/h),pw=Math.max(1,Math.round(w*scale)),ph=Math.max(1,Math.round(h*scale)),canvas=createCanvas(pw*4,ph+30),ctx=canvas.getContext('2d');
 ctx.fillStyle='#eeeeee';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#222222';ctx.font='14px Arial';
 for(const [i,title]of ['Source','Optimize off','Optimize auto','Difference / core'].entries())ctx.fillText(title,i*pw+8,20);
 for(const [j,pixels]of [...images,diff].entries()){
  for(let y=0;y<ph;y+=12)for(let x=0;x<pw;x+=12){ctx.fillStyle=(Math.floor(x/12)+Math.floor(y/12))%2?'#ffffff':'#d9d9d9';ctx.fillRect(j*pw+x,30+y,Math.min(12,pw-x),Math.min(12,ph-y));}
  const layer=createCanvas(w,h),lc=layer.getContext('2d'),data=lc.createImageData(w,h);data.data.set(pixels);lc.putImageData(data,0,0);ctx.drawImage(layer,j*pw,30,pw,ph);
 }
 await fs.writeFile(path.join(out,file),canvas.toBuffer('image/png'));
}
const sources=['src/core/vectorRebuild/structured/optimize.ts','src/core/vectorRebuild/structured/render.ts','src/core/vectorRebuild/structured/drawing.ts','scripts/test-vector-optimize-visual-scan.mjs'],sourceSha256={};for(const file of sources)sourceSha256[file]=createHash('sha256').update(await fs.readFile(file)).digest('hex');
const rows=[],failures=[],caseResults=[],selected=process.argv.find(a=>a.startsWith('--sample='))?.slice(9),metrics=r=>({objects:api.svgStructure(r.svg).paths,anchors:api.svgStructure(r.svg).anchors,mae:r.metrics.color.maeRGB});
const cases=samples.filter(s=>!selected||s.id===selected).flatMap(sample=>['cutout','stacked'].flatMap(layering=>['default','auto'].map(gradient=>({sample,layering,gradient,key:sample.id+'-'+layering+'-'+gradient}))));
assert.equal(cases.length,selected?4:32,'必须覆盖八图、两种分层与两种渐变设置');assert.equal(new Set(cases.map(c=>c.key)).size,cases.length,'用例标识必须唯一');
const assigned=shardCases(cases);
// 仅枚举标识，不运行其他片；用同一分片协议证明所有片合起来不重不漏。
if(process.env.MOMO_QA_SHARD_COUNT!==undefined){
 const originalIndex=process.env.MOMO_QA_SHARD_INDEX,union=[];
 try{for(let index=0;index<Number(process.env.MOMO_QA_SHARD_COUNT);index++){process.env.MOMO_QA_SHARD_INDEX=String(index);union.push(...shardCases(cases).map(c=>c.key));}
  assert.deepEqual(union.sort(),cases.map(c=>c.key).sort(),'所有分片的并集必须恰好覆盖原用例集合');
 }finally{process.env.MOMO_QA_SHARD_INDEX=originalIndex;}
}
// 源码指纹、准备和覆盖检查每片执行，成本低，且便于独立复现；逐用例等价检查随所属用例执行。
const writeCaseResults=()=>fs.writeFile(path.join(resultOut,'case-results.json'),JSON.stringify(caseResults,null,2));
await writeCaseResults();let input,decodedSample;
for(const {sample,layering,gradient,key}of assigned){
 const failureStart=failures.length;
 try{
  if(decodedSample!==sample){input=await backend.decode(await fs.readFile(sample.file));decodedSample=sample;}
  const w=input.width,h=input.height,options={tolerance:1,layering,...(gradient==='auto'?{gradient:'auto'}:{})};let renders=0;
  const counted={...backend,async renderToPixels(...args){renders++;return backend.renderToPixels(...args);}};
  // 一次真实前序管线保留原几何/标签，直接执行生产优化核，避免为开关对照重复量化、分件和拟合。
  let state;const before=await api.structuredRedraw({...input,options:{...options,structureOptimize:'off'}},counted,undefined,s=>state=s);
  const after=await api.optimizeStructure({...before,timings:{...before.timings}},state.sources.map(s=>({...s})),{...input,options:{...options,structureOptimize:'auto'}},counted,state.sourceLabels);api.assertResultSize(after);
  if(sample.id==='duck'&&layering==='cutout'&&gradient==='default'){
   const full=await api.structuredRedraw({...input,options:{...options,structureOptimize:'auto'}},backend);
   assert.equal(after.svg,full.svg,'留存前序后执行优化核须与完整产品入口逐字节一致');assert.deepEqual(after.metrics,full.metrics);assert.deepEqual(after.parts,full.parts);
  }
  const a=(await backend.renderToPixels(before.svg,w,h)).rgba,b=(await backend.renderToPixels(after.svg,w,h)).rgba,diff=referenceDifference(a,b,w,h),started=performance.now(),checked=api.visibleBlockDifference(a,b,w,h,1),guardMs=performance.now()-started;
  const effectiveTolerance=api.structureTolerance(1,w,h),effective=api.visibleBlockDifference(a,b,w,h,effectiveTolerance),row={sample:sample.id,name:sample.name,layering,gradient,width:w,height:h,transparent:!!before.plan.transparent,before:metrics(before),after:metrics(after),corePixels:diff.corePixels,limit:Math.max(16,w*h*.00002),changedPixels:diff.changedPixels,guardMs,effectiveRadius:effective.radius,effectiveCorePixels:effective.corePixels,renderCalls:renders,optimizationMs:after.optimization?.elapsedMs,revertedObjects:after.optimization?.revertedObjects,attempts:after.optimization?.attempts,...(after.optimization?.failure?{failure:after.optimization.failure}:{})};
  assert.equal(checked.corePixels,diff.corePixels,'产品滑窗与独立参考腐蚀必须一致');assert.equal(checked.limit,row.limit);
  row.optimized=row.after.objects<row.before.objects||row.after.anchors<row.before.anchors;row.passed=row.corePixels<=row.limit;
  if(row.optimized){row.comparison=key+'.png';await comparison(row.comparison,[input.rgba,a,b],diff,w,h);}
  if(!row.passed)failures.push(key+': '+row.corePixels+' > '+row.limit);
  // W18 的叠放质量/收益基线不能因修复挖空而退步。
  if(layering==='stacked'&&gradient==='auto'){
   // P16 叠放修复（上层不再盖住下层可见描边）后，保留真实内边界使秋日锚点 2018→2174、气球对象 459→465；
   // Claude 2026-11-08 看图接受（docs/qa/p16/claude-review.md），按新实测值收紧，不留余量。
   const budgets={qihang:[8,121],autumn:[37,2174],balloon:[465,13257]};
   if(budgets[sample.id]){const [objects,anchors]=budgets[sample.id];row.stackedBudget={objects,anchors};if(row.after.objects>objects||row.after.anchors>anchors)failures.push(key+': 叠放对象/锚点退步 '+JSON.stringify(row.after));}
  }
  rows.push(row);await fs.writeFile(path.join(out,'visual-scan.json'),JSON.stringify({sourceSha256,rows,failures},null,2));console.log(JSON.stringify(row));
  await fs.writeFile(path.join(cache,key+'-after.svg'),after.svg);
  const errors=failures.slice(failureStart);caseResults.push({case:key,status:errors.length?'failed':'passed',...(errors.length?{error:errors.join('；')}:{})});
 }catch(error){caseResults.push({case:key,status:'failed',error:error.stack??String(error)});throw error;}
 finally{await writeCaseResults();}
}
assert.equal(rows.length,assigned.length,'本片必须覆盖全部已分配用例');assert.deepEqual(caseResults.map(r=>r.case),assigned.map(c=>c.key),'报告必须逐项覆盖本片用例');assert.deepEqual(failures,[],'可见块门或叠放收益回归，详见 visual-scan.json');
console.log('PASS：'+rows.length+' 组真实图可见块检查及叠放收益基线');
