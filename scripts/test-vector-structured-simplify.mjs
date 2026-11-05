/** V3b：白底形和可见外缘必须输出可编辑曲线，最简端解除像素阶梯锁定。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,out,backend} from './vector-structured-test-utils.mjs';
const r=await build({stdin:{contents:"export * from './src/core/vectorRebuild/structured/interiorPaint';export {signedPolylineDistance,fitPath} from './src/core/vectorRebuild/structured/geometry';export {StructuredRefitSessions,pointSliderTolerance} from './src/core/vectorRebuild/structured/refit';export {fitDrawing} from './src/core/vectorRebuild/structured/drawing';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
const file=path.join(out,'simplify-contract.mjs');await fs.writeFile(file,r.outputFiles[0].text);const api=await import(pathToFileURL(file).href+'?'+Date.now());
const points=Array.from({length:1200},(_,i)=>{const t=i*Math.PI*2/1200;return [Math.round(96+72*Math.cos(t)),Math.round(96+65*Math.sin(t))];}).filter((p,i,a)=>!i||p[0]!==a[i-1][0]||p[1]!==a[i-1][1]);
const base=api.fitInteriorPaint(points,1,{tolerance:1,smoothing:50}),simple=api.fitInteriorPaint(points,1,{tolerance:3,smoothing:50});
assert.ok(base.segments.some(s=>s.type==='curve'),'白底形不得仍是RDP折线');
assert.ok(base.anchors.some(a=>a.type==='smooth'&&a.handleIn&&a.handleOut),'白底形必须有可编辑平滑锚点');
assert.ok(simple.anchors.length<=base.anchors.length*.35,`最简底形须显著减少锚点：${simple.anchors.length}/${base.anchors.length}`);
assert.ok(base.sidedDeviation.outward<=.27+1e-9,'默认单侧上限保留');
assert.ok(simple.sidedDeviation.outward<=1.5+1e-9,'最简外扩仍有上限');
console.log('PASS：阶梯底形改为曲线、平滑锚点、默认及最简单侧门',base.anchors.length,simple.anchors.length);
const before=await build({stdin:{contents:"export {signedPolylineDistance,fitPath} from './src/core/vectorRebuild/structured/geometry';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'只读V3距离查询基线',setup(b){b.onLoad({filter:/[/\\]geometry\.ts$/},async()=>({loader:'ts',contents:await fs.readFile('scripts/fixtures/structured-simplify/geometry-v3.ts','utf8')}));}}]});
const legacyFile=path.join(out,'simplify-distance-before.mjs');await fs.writeFile(legacyFile,before.outputFiles[0].text);const legacy=await import(pathToFileURL(legacyFile).href+'?'+Date.now());
let random=96311;const rand=()=>{random=(Math.imul(random,1664525)+1013904223)>>>0;return random/2**32;};let checks=0;
for(const [source,closed,side] of [[points,true,1],[[...points].reverse(),true,-1],[points.slice(0,80),false,1]]){
 const a=api.signedPolylineDistance(source,closed,side),b=legacy.signedPolylineDistance(source,closed,side),queries=[...source.slice(0,20),...Array.from({length:1500},()=>{const p=source[Math.floor(rand()*source.length)];return [p[0]+rand()*12-6,p[1]+rand()*12-6];}),[-100,-100],[300,300]];
 for(let repeat=0;repeat<2;repeat++)for(const q of queries){assert.equal(a(q),b(q),'候选单元缓存不得改变最近线段、平局符号或查询值');checks++;}
}
for(const role of ['face','silhouette']){const source=points.filter((_,i)=>i%2===0),options={tolerance:1,sidePolicy:role,materialSide:1,strategy:'adaptive'};assert.deepEqual(api.fitPath(source,true,options),legacy.fitPath(source,true,options),'采样去重/端点缓存不得改变既有DP结果');}
console.log('PASS：缓存/未缓存距离逐值一致及既有DP逐字段一致',checks);
const image=await backend.decode(await fs.readFile('work/build-cache/vector-samples/duck-192.png')),sessions=new api.StructuredRefitSessions();await sessions.run('boundary',{...image,options:{tolerance:1,computeDevice:'cpu'}},backend);
const state=sessions.checkpoint('boundary').state,counts=[73,74,75,76].map(slider=>({slider,anchors:api.fitDrawing(state.sources,api.pointSliderTolerance(slider),50).reduce((n,p)=>n+p.paths.reduce((n,q)=>n+q.anchors.length,0),0)}));
assert.ok(counts.every((r,i)=>!i||r.anchors>=counts[i-1].anchors),'默认档附近不得因平滑开关造成锚点回跳：'+JSON.stringify(counts));
console.log('PASS：真实小黄鸭73–76档单调与默认平滑连续衔接',counts);
