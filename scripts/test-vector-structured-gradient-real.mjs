/** 真实海报：在复杂度之前检查标题、枝干的实际渲染像素；仅本地字节，无模型。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {backend,build} from './vector-structured-test-utils.mjs';
import {ensureBaseline} from './vector-structured-gradient-utils.mjs';
const cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p12x-final'),out=process.env.MOMO_QA_EVIDENCE??process.env.MOMO_QA_OUT??'work/build-cache/vector-structured-p12/gradient-real';
await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
const DARK_CHANNEL_MAX=100,DARK_INK_RETENTION_MIN=.9,LOCAL_MAE_BASELINE_MAX=1.2;
// 锚点预算 4476→5207：P16 叠放修复保留真实内边界（优化关闭时 4406→5207，对象 125 不变）；
// Claude 2026-11-08 看秋日日字/枝干/花四倍裁片无可见差异后接受，按实测值收紧不留余量。证据 docs/qa/p16/i/。
const BASELINE_MAE_MAX=10.52,OBJECTS_MAX=145,ANCHORS_MAX=5207,STACKED_TIME_MAX_MS=10510.6608*3;
const regions=[{name:'秋日',box:[44,210,142,86]},{name:'限定美好',box:[49,291,297,96]},{name:'深色枝干',box:[25,400,230,280]}];
const raw=await backend.decode(await fs.readFile(path.resolve(process.env.MOMO_QA_IMAGE??'work/build-cache/parts-fixtures/autumn-poster-screenshot.png'))),w=407,h=709,rgba=new Uint8ClampedArray(w*h*4);
for(let y=0;y<h;y++)rgba.set(raw.rgba.subarray(y*raw.width*4,y*raw.width*4+w*4),y*w*4);
const input={rgba,width:w,height:h};
const measure=(pixels,box)=>{const [x0,y0,rw,rh]=box;let dark=0,originalDark=0,error=0;
 for(let y=y0;y<y0+rh;y++)for(let x=x0;x<x0+rw;x++){const i=(y*w+x)*4;if(Math.max(rgba[i],rgba[i+1],rgba[i+2])<DARK_CHANNEL_MAX)originalDark++;if(Math.max(pixels[i],pixels[i+1],pixels[i+2])<DARK_CHANNEL_MAX)dark++;for(let c=0;c<3;c++)error+=Math.abs(pixels[i+c]-rgba[i+c]);}
 return {darkPixels:dark,originalDarkPixels:originalDark,darkRetention:dark/Math.max(1,originalDark),mae:error/(rw*rh*3)};
};
// 固定旧树现场生成回评基准；新证据目录不依赖或覆盖 vgrad 的历史文件。
const baseline=await import(pathToFileURL(await ensureBaseline()).href),rows=[];let baselinePixels,checkpointPixels;
const checkpointBundle=await build({stdin:{contents:"export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';export {GRADIENT_THRESHOLDS} from './src/core/vectorRebuild/structured/gradientRegions';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'第12轮检查点',setup(b){b.onLoad({filter:/\.ts$/},a=>{const file=path.relative(process.cwd(),a.path).replaceAll('\\','/');if(file.startsWith('src/'))return {loader:'ts',contents:execFileSync('git',['show','2f6083e:'+file],{encoding:'utf8',maxBuffer:10*1024*1024})};});}}]});
await fs.writeFile(cache+'/checkpoint-core.mjs',checkpointBundle.outputFiles[0].text);const checkpoint=await import(pathToFileURL(cache+'/checkpoint-core.mjs'));
for(const [label,options,api] of [['旧基线缺省',{},baseline],['旧基线叠放',{gradient:'off',layering:'stacked'},baseline],['第12轮自动渐变',{gradient:'auto',layering:'stacked'},checkpoint]]){
 const r=await api.structuredRedraw({...input,options},backend),pixels=(await backend.renderToPixels(r.svg,w,h)).rgba;
 if(!baselinePixels)baselinePixels=pixels;
 if(api===checkpoint)checkpointPixels=pixels;
 rows.push({label,objects:(r.svg.match(/data-element=/g)??[]).length,anchors:r.metrics.anchors.total,mae:r.metrics.color.maeRGB,gradientCount:r.plan.palette.filter(c=>c.gradient).length,gradientShare:r.plan.palette.filter(c=>c.gradient).reduce((n,c)=>n+c.share,0),regions:regions.map(region=>({...region,actual:measure(pixels,region.box)}))});
 await fs.writeFile(out+'/poster-'+(rows.length-1)+'.svg',r.svg);
}
const bundle=await build({stdin:{contents:"export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';export {GRADIENT_THRESHOLDS} from './src/core/vectorRebuild/structured/gradientRegions';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
await fs.writeFile(cache+'/real-core.mjs',bundle.outputFiles[0].text);const api=await import(pathToFileURL(cache+'/real-core.mjs'));
// P13 优化另有真实图硬门，本脚本保留原渐变算法的全部质量/耗时阈值。
const started=performance.now(),result=await api.structuredRedraw({...input,options:{gradient:'auto',layering:'stacked',structureOptimize:'off'}},backend),elapsedMs=performance.now()-started;
const gradients=result.plan.palette.filter(c=>c.gradient),pixels=(await backend.renderToPixels(result.svg,w,h)).rgba;
const row={label:'改后自动渐变叠放',objects:(result.svg.match(/data-element=/g)??[]).length,anchors:result.metrics.anchors.total,gradientCount:gradients.length,gradientPixels:gradients.reduce((n,c)=>n+c.pixels,0),gradientShare:gradients.reduce((n,c)=>n+c.share,0),mae:result.metrics.color.maeRGB,rmse:result.metrics.color.rmseRGB,elapsedMs,timings:result.timings,regions:regions.map(r=>({...r,baseline:measure(baselinePixels,r.box),actual:measure(pixels,r.box)}))};
const objects=[...result.svg.matchAll(/<path\b[^>]*>/g)].map(([tag])=>{const d=tag.match(/ d="([^"]+)"/)?.[1]??'',nums=(d.match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi)??[]).map(Number),x=nums.filter((_,i)=>i%2===0),y=nums.filter((_,i)=>i%2);return {fill:tag.match(/ fill="([^"]+)"/)?.[1],box:[Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)]};});
row.dayInteriorObjects=objects.filter(p=>p.fill?.startsWith('#')&&[1,3,5].reduce((n,i)=>n+parseInt(p.fill.slice(i,i+2),16),0)>400&&p.box[0]>=130&&p.box[2]<=181&&p.box[1]>=216&&p.box[3]<=288).length;
// 自动色相恢复后标题应为深棕色；继续严格核对单一墨迹对象与零内腔对象。
row.dayInkObjects=objects.filter(p=>{if(!/^#[\da-f]{6}$/i.test(p.fill??''))return false;const [r,g,b]=[1,3,5].map(i=>parseInt(p.fill.slice(i,i+2),16));return r<100&&r>g*1.2&&g>b&&p.box[0]>=130&&p.box[2]<=181&&p.box[1]>=216&&p.box[3]<=288;}).length;
await fs.writeFile(out+'/poster-after.svg',result.svg);
const require=createRequire(path.resolve('package.json')),entry=(await fs.readdir('node_modules/.pnpm')).find(n=>/^@napi-rs\+canvas@1\./.test(n)),{createCanvas}=require(path.resolve('node_modules/.pnpm',entry,'node_modules/@napi-rs/canvas'));
for(const [file,images] of [['rebuild.png',[pixels]],['comparison.png',[rgba,pixels]],['before-after.png',[checkpointPixels,pixels]]]){const canvas=createCanvas(w*images.length,h),ctx=canvas.getContext('2d');for(let j=0;j<images.length;j++){const image=ctx.createImageData(w,h);image.data.set(images[j]);ctx.putImageData(image,j*w,0);}await fs.writeFile(out+'/'+file,canvas.toBuffer('image/png'));}
const gates={content:row.regions.every(r=>r.actual.darkRetention>=DARK_INK_RETENTION_MIN&&r.actual.mae<=r.baseline.mae*LOCAL_MAE_BASELINE_MAX),mae:row.mae<=BASELINE_MAE_MAX,time:row.elapsedMs<=STACKED_TIME_MAX_MS,gradient:row.gradientShare>.25,objects:row.objects<=OBJECTS_MAX,anchors:row.anchors<=ANCHORS_MAX,day:row.dayInteriorObjects===0&&row.dayInkObjects===1};
rows.push(row);await fs.writeFile(out+'/results.json',JSON.stringify({crop:[0,0,w,h],rows,thresholds:api.GRADIENT_THRESHOLDS,acceptance:{DARK_CHANNEL_MAX,DARK_INK_RETENTION_MIN,LOCAL_MAE_BASELINE_MAX,BASELINE_MAE_MAX,OBJECTS_MAX,ANCHORS_MAX,STACKED_TIME_MAX_MS},gates},null,2));console.log(JSON.stringify({row,gates},null,2));
assert.ok(gates.content,'标题/枝干的深色保留率或局部 MAE 未达标');assert.ok(gates.mae,'MAE须不高于10.52');assert.ok(gates.time,'耗时须不高于改前叠放3倍');assert.ok(gates.gradient,'渐变须覆盖大片背景');assert.ok(gates.objects,'对象须不高于145');assert.ok(gates.anchors,'锚点须不高于5207');assert.ok(gates.day,'日字棕色墨迹独立、内腔不单独成对象');
