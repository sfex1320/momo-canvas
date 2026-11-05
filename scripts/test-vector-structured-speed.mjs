/** V3：先复现长距离空格扫描与底形不响应简化，再锁定数值/结构合同。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,out} from './vector-structured-test-utils.mjs';
const bundle=await build({stdin:{contents:"export * from './src/core/vectorRebuild/structured/geometry';export * from './src/core/vectorRebuild/structured/interiorPaint';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
const file=path.join(out,'v3-speed.mjs');await fs.writeFile(file,bundle.outputFiles[0].text);const api=await import(pathToFileURL(file).href+'?'+Date.now());
const points=Array.from({length:3000},(_,i)=>{const t=i*2*Math.PI/3000,r=200+3*Math.sin(t*7);return [250+r*Math.cos(t),250+r*Math.sin(t)];});
const base=api.fitInteriorPaint(points,1),simple=api.fitInteriorPaint(points,1,{tolerance:3,smoothing:50});
assert.ok(simple.anchors.length<base.anchors.length*.7,`最少点数必须简化内区底形：${simple.anchors.length}/${base.anchors.length}`);
assert.ok(base.deviation.max<=.27&&Math.max(base.sidedDeviation.inward,base.sidedDeviation.outward)<=.27,'默认底形仍守双侧0.27px');
assert.ok(simple.sidedDeviation.outward<=1.25+1e-6&&simple.sidedDeviation.inward<=1.5+1e-6,'最简端遵守本档单侧与拟合预算');
assert.ok(simple.segments.every(s=>s.type==='curve')&&simple.anchors.some(a=>a.type==='smooth'&&a.handleIn&&a.handleOut),'底形为共享切线曲线');
const counts=[];for(let i=0;i<=100;i+=10){const p=api.fitInteriorPaint(points,1,{tolerance:3-2.7*i/100,smoothing:50});counts.push(p.anchors.length);}
assert.ok(counts.every((n,i)=>!i||n>=counts[i-1]),'滑杆锚点单调');
console.log('PASS：内区底形最少点数显著减少；全范围单调，默认与最简误差分档',counts);
const hidden=api.fitInteriorPaint(points,1,{tolerance:3,smoothing:50,maxTolerance:1});
assert.ok(hidden.anchors.length<simple.anchors.length*.7);
assert.ok(hidden.sidedDeviation.outward<=1.25+1e-6&&hidden.sidedDeviation.inward<=3+1e-6,'隐藏承托遵守本档外扩与内收预算');
console.log('PASS：隐藏承托曲线简化，分档单侧门',hidden.anchors.length);
