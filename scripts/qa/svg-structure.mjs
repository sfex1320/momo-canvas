/** V2：真实像素双路线复现、独立 SVG 栅格化与 XML 断言；不启动桌面软件。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {backend,loadCore,build} from '../vector-structured-test-utils.mjs';
const baseline=process.argv.includes('--baseline'),quick=process.argv.includes('--quick');
const v3=process.argv.includes('--v3');
const phase=baseline?'before':'after',dir=path.resolve(v3?'docs/qa/structured-speed-20261103':'docs/qa/svg-structure-20261103'),tmp=path.resolve(v3?'work/build-cache/structured-speed':'work/build-cache/svg-structure');
await fs.mkdir(dir,{recursive:true});await fs.mkdir(tmp,{recursive:true});
const require=createRequire(import.meta.url),canvasDir=(await fs.readdir('node_modules/.pnpm')).find(n=>/^@napi-rs\+canvas@1\./.test(n));
const {createCanvas,ImageData}=require(path.resolve('node_modules/.pnpm',canvasDir,'node_modules/@napi-rs/canvas'));
const plugins=baseline?[{name:'修复前只读快照',setup(b){b.onLoad({filter:/vectorRebuild[\\/](?:structured[\\/](?:drawing|render)\.ts|structuredCandidate\.ts)$/},async a=>({contents:await fs.readFile(path.join(tmp,'before-src',path.basename(a.path)),'utf8'),loader:'ts'}));}}]:[];
const bundle=await build({stdin:{contents:"export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';export {purify,distanceTransform} from './src/core/vectorRebuild/structured/raster';export {coreBlackMetrics} from './src/core/vectorRebuild/structured/core';export * from './src/core/vectorRebuild/structuredCandidate';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins});
await fs.writeFile(path.join(tmp,`api-${phase}.mjs`),bundle.outputFiles[0].text);
const api=await import(pathToFileURL(path.join(tmp,`api-${phase}.mjs`)).href+'?'+Date.now());
const {compactStructuredResult,structuredSvg,validateStructured}=api;
async function png(file,pixels){const c=createCanvas(pixels.width,pixels.height);c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.rgba),pixels.width,pixels.height),0,0);await fs.writeFile(file,c.toBuffer('image/png'));}
let inputs=quick?[['duck-192','work/build-cache/vector-samples/duck-192.png']]:[
 ['duck-192','work/build-cache/vector-samples/duck-192.png'],['duck-2880','work/build-cache/vector-samples/duck-2880.png'],
 ...[1,2,3].map(i=>['board-'+i,`转矢量测试/画板 ${i}.png`]),
];
const only=process.argv.find(s=>s.startsWith('--only='))?.slice(7);if(only)inputs=inputs.filter(([name])=>only.split(',').includes(name));
const rows=[];
for(const [name,file] of inputs){
 const image=await backend.decode(await fs.readFile(file)),{width:w,height:h,rgba}=image;
 // 构造隔离的单部件掩码，完整覆盖前景；不冒充模型语义识别。
 const mask=Uint8Array.from({length:w*h},(_,i)=>rgba[i*4+3]>=128?1:0);
 for(const route of process.argv.includes('--cpu')?['cpu']:process.argv.includes('--mask')?['mask']:['cpu','mask']){
  const id=`${name}-${route}`,start=performance.now();console.log(`${phase} ${id} ${w}x${h} 开始`);
  const result=await api.structuredRedraw({...image,...(route==='mask'?{masks:[{label:'body',score:1,bbox:[0,0,w,h],mask,source:'isolated-foreground'}]}:{}),options:{tolerance:1}},backend,p=>{if(p.stage!=='几何'||p.completed%25===0)console.log(id,p.stage,p.completed,p.total);});
  const candidate=compactStructuredResult(result,1),svg=structuredSvg(candidate,w,h);
  assert.deepEqual(validateStructured(JSON.parse(JSON.stringify(candidate))),candidate,'持久化回读');
  const rendered=await backend.renderToPixels(svg,w,h);
  assert.deepEqual(rendered.rgba,(await backend.renderToPixels(result.svg,w,h)).rgba,'候选/引擎导出逐像素一致');
  await fs.writeFile(path.join(dir,`${id}-${phase}.svg`),svg);await fs.writeFile(path.join(tmp,`${id}-${phase}-candidate.json`),JSON.stringify(candidate));
  await png(path.join(dir,`${id}-${phase}.png`),rendered);
  const purified=api.purify(rgba,w,h),black=result.plan.black,core=api.coreBlackMetrics(purified.labels,rendered.rgba,result.plan.palette,black,w,h);
  await png(path.join(dir,`${id}-${phase}-core-diff.png`),{...image,rgba:core.diff});delete core.diff;
  // 白色形状内部且距墨迹>3px的环带，包括白贴纸边缘/眼高光；防止黑底漏出。
  const white=result.plan.white,whiteMask=Uint8Array.from(purified.labels,c=>c===white?1:0),edgeDistance=api.distanceTransform(mask,w,h),inkDistance=api.distanceTransform(Uint8Array.from(purified.labels,c=>c===black?0:1),w,h,false);
  let ring=0,ringBlack=0,alphaLeak=0,mae=0;
  const diff=new Uint8ClampedArray(rgba.length);
  for(let i=0;i<w*h;i++){
   const k=i*4,sourceAlpha=rgba[k+3]/255,outAlpha=rendered.rgba[k+3]/255;
   const dark=rendered.rgba[k+3]>=128&&Math.max(...rendered.rgba.subarray(k,k+3))<100;
   if(whiteMask[i]&&edgeDistance[i]<=Math.max(3,w/192)&&rgba[k+3]>=200&&Math.min(...rgba.subarray(k,k+3))>235&&inkDistance[i]>1){ring++;if(dark)ringBlack++;}
   if(rgba[k+3]===0&&rendered.rgba[k+3]>=128)alphaLeak++;
   for(let c=0;c<3;c++){const delta=Math.abs((rgba[k+c]*sourceAlpha+255*(1-sourceAlpha))-(rendered.rgba[k+c]*outAlpha+255*(1-outAlpha)));mae+=delta;diff[k+c]=Math.min(255,delta*4);}diff[k+3]=255;
  }
  await png(path.join(dir,`${id}-${phase}-rgba-diff.png`),{...image,rgba:diff});
  const row={id,width:w,height:h,semantic:result.parts.some(p=>p.semantic),parts:result.parts.length,paths:candidate.parts.reduce((n,p)=>n+p.paints.length,0),core,mae:mae/(w*h*3),ringPixels:ring,ringBlack,ringBlackRatio:ringBlack/(ring||1),alphaLeak,ms:performance.now()-start};
  rows.push(row);await fs.writeFile(path.join(dir,`${id}-${phase}-metrics.json`),JSON.stringify(row,null,2));await fs.writeFile(path.join(dir,`${phase}${only?'-'+only.replaceAll(',','-'):''}-metrics.json`),JSON.stringify(rows,null,2));console.log(JSON.stringify(row));
  if(!baseline){
   const xml=spawnSync('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe',['scripts/qa/svg-structure-xml.py',path.join(dir,`${id}-${phase}.svg`)],{encoding:'utf8',env:process.env});
   assert.equal(xml.status,0,xml.stdout+xml.stderr);
   const before=v3?JSON.parse(await fs.readFile(path.join('docs/qa/svg-structure-20261103',`${id}-after-metrics.json`),'utf8')):await fs.readFile(path.join(dir,`${id}-before-metrics.json`),'utf8').then(JSON.parse).catch(async()=>JSON.parse(await fs.readFile(path.join(dir,'before-metrics.json'),'utf8')).find(r=>r.id===id));
   assert.ok(row.core.coreMissingBlackPixels<=before.core.coreMissingBlackPixels,`${id} 核心漏黑不得增加`);
   assert.ok(row.core.coreExtraBlackPixels<=before.core.coreExtraBlackPixels,`${id} 核心多黑不得增加`);
   assert.ok(row.mae<=before.mae+1e-9,`${id} MAE不得增加`);
   if(name.startsWith('duck'))assert.equal(row.ringBlack,0,`${id} 白贴纸环带不得出现黑线`);
  }
 }
}
console.log(`PASS ${phase} ${rows.length} 个原尺寸双路线样本`);
