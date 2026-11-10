/** P13-W14：只读本工作区夹具；固定基线、真实 SVG 回评和假边统计共用。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {narrowBands} from './vector-gradient-band-utils.mjs';
export const cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-vgrad2'),out=path.resolve(process.env.MOMO_QA_EVIDENCE??process.env.MOMO_QA_OUT??"work/build-cache/qa/vector-continuous-gradient-utils");
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
process.env.MOMO_QA_CACHE=cache;process.env.MOMO_QA_PORT??='1472';
await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});
const {build,backend}=await import('./vector-structured-test-utils.mjs');
export {backend,build};
const require=createRequire(path.resolve('package.json')),entry=(await fs.readdir('node_modules/.pnpm')).find(n=>/^@napi-rs\+canvas@1\./.test(n));
export const {createCanvas}=require(path.resolve('node_modules/.pnpm',entry,'node_modules/@napi-rs/canvas'));
export const BASELINE=process.env.P13_CONTINUOUS_REF??'61b8c5e3facc76ce11201beb2f62394f6a57d105';
export const FALSE_EDGE_LIMITS={resultJump:12,sourceJump:6,interiorRadius:4,scanLines:49,minSourceAlpha:128,maxAlphaSpread:2,minScanned:100,maxFalseEdges:2} ;
export async function loadApi(baseline=false,probe=false,reference=BASELINE){
 const r=await build({stdin:{contents:`export * from './src/core/vectorRebuild/structured/types';export * from './src/core/vectorRebuild/structured/pipeline';export * from './src/core/vectorRebuild/structured/client';export * from './src/core/vectorRebuild/structured/backend';export * from './src/core/vectorRebuild/structured/geometry';export * from './src/core/vectorRebuild/structured/baseGeometry';export * from './src/core/vectorRebuild/structured/raster';export * from './src/core/vectorRebuild/structured/parts';export * from './src/core/vectorRebuild/structured/strokes';export * from './src/core/vectorRebuild/structured/laces';export * from './src/core/vectorRebuild/structured/drawing';export * from './src/core/vectorRebuild/structured/render';export * from './src/core/vectorRebuild/structured/core';export * from './src/core/vectorRebuild/structured/metrics';export * from './src/core/vectorRebuild/structured/corrections';export * from './src/core/vectorRebuild/structured/gradientRegions';export * from './src/core/vectorRebuild/structured/gradientPaint';export * from './src/core/vectorRebuild/structured/colorMerge';export * from './src/core/vectorRebuild/structuredCandidate';export * from './src/core/vectorRebuild/structured/optimize';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,format:'esm',platform:'node',plugins:baseline||probe?[{name:'固定基线或只读诊断',setup(b){b.onLoad({filter:/\.ts$/},a=>{const file=path.relative(process.cwd(),a.path).replaceAll('\\','/');if(!file.startsWith('src/'))return;
  if(baseline)return {loader:'ts',contents:execFileSync('git',['show',reference+':'+file],{encoding:'utf8',maxBuffer:12*1024*1024})};
  if(file.endsWith('/gradientRegions.ts'))return fs.readFile(a.path,'utf8').then(contents=>({loader:'ts',contents:contents.replace('maxResidual:3.2','maxResidual:12').replace('matchDelta:4.5','matchDelta:14')+'\nexport {fitCurve as probeFitCurve,fit as probeFit};'}));
 });}}]:[]});
 const file=path.join(cache,(baseline?'baseline-api':probe?'probe-api':'continuous-api')+'-'+process.pid+'.mjs');await fs.writeFile(file,r.outputFiles[0].text);return import(pathToFileURL(file).href+'?'+Date.now());
}
export function falseEdges(source,result,w,h){
 const T=FALSE_EDGE_LIMITS,edges=[],jump=(pixels,i,j)=>Math.max(...[0,1,2].map(c=>Math.abs(pixels[i*4+c]-pixels[j*4+c])));
 let scanned=0;
 for(let line=1;line<=T.scanLines;line++){
  const x=Math.floor(w*line/(T.scanLines+1));
  for(let y=T.interiorRadius+1;y<h-T.interiorRadius;y++){
   const i=y*w+x,j=i-w;
   if(source[i*4+3]<T.minSourceAlpha||source[j*4+3]<T.minSourceAlpha||Math.abs(source[i*4+3]-source[j*4+3])>T.maxAlphaSpread||Math.max(...source.slice(i*4,i*4+3))-Math.min(...source.slice(i*4,i*4+3))<20)continue;
   let interior=true;
   for(const d of [-T.interiorRadius,T.interiorRadius,-T.interiorRadius*w,T.interiorRadius*w])if(jump(source,i,i+d)>T.sourceJump+T.interiorRadius*2||source[(i+d)*4+3]<T.minSourceAlpha||Math.abs(source[(i+d)*4+3]-source[i*4+3])>T.maxAlphaSpread){interior=false;break;}
   if(!interior)continue;scanned++;
   const actual=jump(result,i,j),original=jump(source,i,j);if(actual>T.resultJump&&original<=T.sourceJump)edges.push({x,y,sourceJump:original,resultJump:actual});
  }
 }
 return {count:edges.length,scanned,examples:edges.slice(0,16)};
}
export function metrics(r,input,pixels){return {objects:(r.svg.match(/data-element=/g)??[]).length,anchors:r.metrics.anchors.total,mae:r.metrics.color.maeRGB,elapsedMs:r.timings.total,gradientObjects:[...r.svg.matchAll(/<path\b[^>]*fill="url\(#/g)].length,gradients:r.plan.palette.filter(c=>c.gradient).map(c=>({share:c.share,type:c.gradient.type,stops:c.gradient.stops.length})),falseEdges:falseEdges(input.rgba,pixels,input.width,input.height),narrowBands:narrowBands(input.rgba,pixels,input.width,input.height,r.plan.palette.filter(c=>c.gradient).sort((a,b)=>b.share-a.share).slice(0,3).map(c=>c.gradient))};}
export async function comparison(file,input,images,labels){
 const sw=Math.min(1000,input.width),sh=Math.round(input.height*sw/input.width),cols=2,rows=Math.ceil(images.length/cols),canvas=createCanvas(sw*cols,(sh+28)*rows),ctx=canvas.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);
 for(let j=0;j<images.length;j++){const layer=createCanvas(input.width,input.height),lc=layer.getContext('2d'),im=lc.createImageData(input.width,input.height);im.data.set(images[j]);lc.putImageData(im,0,0);const x=j%cols*sw,y=Math.floor(j/cols)*(sh+28);ctx.fillStyle='#333333';ctx.font='18px sans-serif';ctx.fillText(labels[j],x+8,y+21);ctx.drawImage(layer,x,y+28,sw,sh);}
 await fs.writeFile(file,canvas.toBuffer('image/png'));
}
