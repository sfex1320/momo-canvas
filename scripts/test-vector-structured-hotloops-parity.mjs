/** P18-W5：热循环与任务基线逐项对照，覆盖透明、边界、同距、非二值骨架输入。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {build,out,backend} from './vector-structured-test-utils.mjs';
async function load(baseline){
 const result=await build({stdin:{contents:"export * from './src/core/vectorRebuild/structured/raster';export * from './src/core/vectorRebuild/structured/pipeline';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:baseline?[{name:'w5-git-baseline',setup(b){b.onLoad({filter:/\.ts$/},args=>{const file=path.relative(process.cwd(),args.path).replaceAll('\\','/');return file.startsWith('src/')?{contents:execFileSync('git',['-c','core.excludesFile=','show','9410a9e:'+file],{encoding:'utf8',maxBuffer:32*1024*1024}),loader:'ts'}:undefined;});}}]:[]});
 const file=path.join(out,'hotloops-'+baseline+'.mjs');await fs.writeFile(file,result.outputFiles[0].text);return import(pathToFileURL(file).href);
}
const before=await load(true),after=await load(false);let seed=19317;
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
for(const [w,h] of [[2,2],[3,7],[9,4],[31,23],[64,47]]){
 for(let n=0;n<7;n++){
  const mask=Uint8Array.from({length:w*h},()=>random()<.75?(n===6?255:1):0);
  assert.deepEqual(after.skeletonize(mask,w,h),before.skeletonize(mask,w,h),`骨架 ${w}×${h}/${n}`);
 }
 for(const colorCount of [undefined,2,6,16,32]){
  const colors=Array.from({length:33},()=>[0,1,2].map(()=>Math.floor(random()*256))),rgba=new Uint8ClampedArray(w*h*4);
  for(let i=0;i<w*h;i++)rgba.set([...colors[Math.floor(random()*colors.length)],i%5?255:Math.floor(random()*256)],i*4);
  assert.deepEqual(after.purify(rgba,w,h,{colorCount}),before.purify(rgba,w,h,{colorCount}),`主色/覆盖率 ${w}×${h}/${colorCount}`);
 }
}
const width=80,height=64,rgba=new Uint8ClampedArray(width*height*4).fill(255);
for(const make of [values=>values,values=>new Uint8Array(values),values=>new Float64Array(values)]){
 const values=Array.from({length:31*23*4},(_,i)=>i%4===3?127.5+i%129:(i*17.37)%256),input=make(values);
 assert.deepEqual(after.purify(input,31,23,{colorCount:6}),before.purify(input,31,23,{colorCount:6}),'普通数组/Uint8/浮点输入均保留原公式');
}
for(let y=10;y<54;y++)for(let x=12;x<68;x++)rgba.set([30,30,30,255],(y*width+x)*4);
const renders=new Map(),counted={...backend,async renderToPixels(svg,w,h){renders.set(svg,(renders.get(svg)??0)+1);return backend.renderToPixels(svg,w,h);}};
const original=await before.structuredRedraw({rgba,width,height,options:{structureOptimize:'off',layering:'stacked'}},backend);
const result=await after.structuredRedraw({rgba,width,height,options:{layering:'stacked'}},counted),baseline=await before.structuredRedraw({rgba,width,height,options:{layering:'stacked'}},backend);
for(const key of ['svg','plan','parts','metrics'])assert.deepEqual(result[key],baseline[key],key+'不可改变');
assert.equal(renders.get(original.svg),1,'优化与回源检查应复用本次运行已有栅格');
console.log('PASS：35组骨架、25组主色/覆盖率、实际管线逐字节及单次回渲');
