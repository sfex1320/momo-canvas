/** P13-W9：热点优化对照 2f6083e，验证遍历、轮廓、层序及绘制源的完整数据。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {build,cache,evidence} from './vector-vspeed-utils.mjs';
const root=process.cwd(),entry=`export * from './src/core/vectorRebuild/structured/raster';export * from './src/core/vectorRebuild/structured/fallback';export * from './src/core/vectorRebuild/structured/parts';export {partMasks,buildDrawingSources} from './src/core/vectorRebuild/structured/drawing';`;
async function load(ref){
 const bundle=await build({stdin:{contents:entry,resolveDir:root,loader:'ts'},bundle:true,write:false,format:'esm',platform:'node',plugins:ref?[{name:'只读基线',setup(b){b.onLoad({filter:/\.ts$/},args=>({contents:execFileSync('git',['show',ref+':'+path.relative(root,args.path).replaceAll('\\','/')],{encoding:'utf8',maxBuffer:20*1024*1024}),loader:'ts'}));}}]:[]});
 const file=path.join(cache,`hotspots-${ref??'current'}.mjs`);await fs.writeFile(file,bundle.outputFiles[0].text);return import(pathToFileURL(file).href+'?'+Date.now());
}
const [before,after]=await Promise.all([load('2f6083e'),load()]);let seed=9237,checks=0;
const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
function same(a,b,message){assert.deepEqual(a,b,message);checks++;}
for(let n=0;n<60;n++){
 const w=2+n%17,h=2+n%19,N=w*h,labels=Int16Array.from({length:N},()=>Math.floor(random()*4)-1),coverage=Array.from({length:3},()=>Float32Array.from({length:N},()=>random()));
 for(const ignore of [undefined,0,1]){
  const a=before.components(labels,w,h,ignore),b=after.components(labels,w,h,ignore);same(b,a,'连通区及 BFS 像素顺序');
  for(const r of a.regions)same(after.extractContours(r,b.ids,labels,coverage,w,h),before.extractContours(r,a.ids,labels,coverage,w,h),'亚像素轮廓点、方向与顺序');
 }
 const mask=Uint8Array.from(labels,v=>v===1?1:0);same(after.skeletonize(mask,w,h),before.skeletonize(mask,w,h),'两阶段同时删除的骨架像素');
 for(const pad of [false,true])same(after.distanceTransform(mask,w,h,pad),before.distanceTransform(mask,w,h,pad),'精确欧氏距离 Float32 字节');
}
const colors=[[255,255,255],[30,110,200],[0,0,0]],palette=colors.map((rgb,i)=>({id:'主色-'+(i+1),rgb,lab:before.rgbToLab(rgb),hex:'#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join(''),pixels:0,share:0}));
for(let n=0;n<24;n++){
 const w=13+n%6,h=15+n%5,labels=Int16Array.from({length:w*h},(_,i)=>n%4===0?(i%w>2&&i%w<w-2&&Math.floor(i/w)>2?2:-1):Math.floor(random()*3));
 const purified={transparent:n%4===0,labels,palette:structuredClone(palette),coverages:palette.map((_,c)=>Float32Array.from(labels,v=>v===c?1:0)),diagnostics:{}};
 for(const includeBackground of [false,true]){
  const a=before.geometricParts(purified,w,h,includeBackground),b=after.geometricParts(purified,w,h,includeBackground);same(b,a,'几何部件与全部诊断');
  const la=before.geometricLayers(a,labels,w,h),lb=after.geometricLayers(b,labels,w,h);same(lb,la,'几何层序、父子、证据与拒绝项');same(b.owners,a.owners,'层序等距归属');
  same(after.partMasks(b),before.partMasks(a),'部件掩码');
  // P16 叠放修复新增 DrawingSource.layering，Claude 2026-11-08 接受。
  // 只按调用输入补齐旧参照的叠放元数据，完整对象比较仍覆盖 layering 及其余所有字段。
  for(const layering of ['cutout','stacked']){
   const expected=before.buildDrawingSources(purified,a,la,w,h,before.partMasks(a),layering).map(source=>layering==='stacked'?{...source,layering}:source);
   same(after.buildDrawingSources(purified,b,lb,w,h,after.partMasks(b),layering),expected,'完整绘制源及几何顺序（含 layering）');
  }
 }
}
// 同一所有者的厚黑块，以及有包含关系的多个视觉部件；不能丢父子关系或 T 接点。
for(const kind of ['single','nested','touching']){
 const w=52,h=44,labels=Int16Array.from({length:w*h},(_,i)=>i%w<4||i%w>w-5||i<w*4||i>=w*(h-4)?0:i%w<24?2:1),purified={transparent:false,labels,palette:structuredClone(palette),coverages:palette.map((_,c)=>Float32Array.from(labels,v=>v===c?1:0)),diagnostics:{}};
 const boxes=kind==='single'?[[0,0,w,h]]:kind==='nested'?[[0,0,w,h],[16,12,36,31]]:[[2,2,26,h-2],[26,2,w-2,h-2]];
 const detections=boxes.map((box,i)=>({label:'部件 '+i,part:'其他',score:1,source:'vision-'+i,box_xyxy:box,mask_pixels:(box[2]-box[0])*(box[3]-box[1]),mask:Uint8Array.from(labels,(_,p)=>p%w>=box[0]&&p%w<box[2]&&Math.floor(p/w)>=box[1]&&Math.floor(p/w)<box[3]?1:0)}));
 const a=before.voteParts(purified,detections,w,h,true),b=after.voteParts(purified,detections,w,h,true);same(b,a,'视觉框投票');same(after.geometricLayers(b,labels,w,h),before.geometricLayers(a,labels,w,h),'单件、包含和接触的几何层序');same(b.owners,a.owners,'视觉框层序归属');
}
await fs.writeFile(path.join(evidence,'hotspots.json'),JSON.stringify({baselineCommit:'2f6083e',checks,exact:true,measuredAt:new Date().toISOString()},null,2));console.log(`PASS 热点差分：${checks} 项（连通 BFS、轮廓、骨架、距离、部件、层序、绘制源）`);
