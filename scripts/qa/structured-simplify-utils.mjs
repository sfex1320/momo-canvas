/** V3b 独立证据工具：共享只读分割输入，不共享任何档位的拟合或质量结果。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import v8 from 'node:v8';
import {createHash,randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {build,backend} from '../vector-structured-test-utils.mjs';
export {backend};
export const dir=process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/structured-simplify',cache=process.env.MOMO_QA_CACHE??'work/build-cache/structured-simplify';
await fs.mkdir(dir,{recursive:true});await fs.mkdir(cache,{recursive:true});
export const names=['duck-192','duck-2880','board-1','board-2','board-3'];
const entry="export {distanceTransform} from './src/core/vectorRebuild/structured/raster';export {layeredSvg} from './src/core/vectorRebuild/structured/render';export {coreBlackMetrics} from './src/core/vectorRebuild/structured/core';export {svgStructure} from './src/core/vectorRebuild/structured/metrics';export * from './src/core/vectorRebuild/structured/refit';export * from './src/core/vectorRebuild/structured/drawing';export * from './src/core/vectorRebuild/structuredCandidate';";
const bundle=await build({stdin:{contents:entry,resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'}),file=path.resolve(cache,'evidence-api.mjs');
await fs.writeFile(file,bundle.outputFiles[0].text);export const codeHash=createHash('sha256').update(bundle.outputFiles[0].text).digest('hex'),api=await import(pathToFileURL(file).href+'?'+codeHash);
const sourceHash=createHash('sha256');
for(const name of ['drawing','raster','parts','fallback','pipeline']){let text=await fs.readFile(`src/core/vectorRebuild/structured/${name}.ts`,'utf8');if(name==='drawing')text=text.split('export function fitDrawing(')[0];sourceHash.update(text);}
const segmentationHash=sourceHash.digest('hex');
export const sampleFile=name=>name.startsWith('duck')?`work/build-cache/vector-samples/${name}.png`:`转矢量测试/画板 ${name.at(-1)}.png`;
export async function prepare(name,route='cpu'){
 const image=await backend.decode(await fs.readFile(sampleFile(name))),{width:w,height:h,rgba}=image;
 const input={...image,masks:route==='mask'?[{label:'body',score:1,bbox:[0,0,w,h],mask:Uint8Array.from({length:w*h},(_,i)=>rgba[i*4+3]>=128?1:0),source:'isolated-foreground'}]:[],options:{tolerance:1,computeDevice:'cpu'}};
 const filename=`${cache}/${name}-${route}-inputs.bin`;let checkpoint;
 try{const saved=v8.deserialize(await fs.readFile(filename));if(saved.segmentationHash!==segmentationHash)throw Error('分割代码已变更');checkpoint=saved.checkpoint;}
 catch{const sessions=new api.StructuredRefitSessions();console.log('准备只读轮廓',name,route);await sessions.run(name,input,backend,p=>{if(p.stage!=='几何'||p.completed===p.total)console.log(name,p.stage,p.completed,p.total);});checkpoint=sessions.checkpoint(name);await fs.writeFile(filename,v8.serialize({segmentationHash,checkpoint}));}
 const {state,result}=checkpoint,palette=result.plan.palette,black=result.plan.black,white=result.plan.white;
 const mask=Uint8Array.from({length:w*h},(_,i)=>rgba[i*4+3]>=128?1:0),edge=api.distanceTransform(mask,w,h),ink=api.distanceTransform(Uint8Array.from(state.sourceLabels,c=>c===black?0:1),w,h,false);
 const ring=[];for(let i=0;i<w*h;i++){const k=i*4;if(state.sourceLabels[i]===white&&edge[i]<=Math.max(3,w/192)&&rgba[k+3]>=200&&Math.min(rgba[k],rgba[k+1],rgba[k+2])>235&&ink[i]>1)ring.push(i);}
 return {name,route,image,input,state,plan:result.plan,palette,black,ring,checkpoint};
}
export async function measure(sample,tolerance,slider){
 const {image,state,plan,palette,black,ring}=sample,{width:w,height:h,rgba}=image;
 const runId=randomUUID(),startedAt=new Date().toISOString(),start=performance.now();
 const parts=api.fitDrawing(state.sources,tolerance,50),fitMs=performance.now()-start,svg=api.layeredSvg({...plan,parts});
 const rt=performance.now(),rendered=await backend.renderToPixels(svg,w,h),renderMs=performance.now()-rt,mt=performance.now();
 const core=api.coreBlackMetrics(state.sourceLabels,rendered.rgba,palette,black,w,h);delete core.diff;
 let maeWhite=0,maeBlack=0,maeAlpha=0,ringBlack=0;
 for(let i=0;i<rgba.length;i+=4){const a=rgba[i+3]/255,b=rendered.rgba[i+3]/255;maeAlpha+=Math.abs(rgba[i+3]-rendered.rgba[i+3]);for(let k=0;k<3;k++){maeWhite+=Math.abs(rgba[i+k]*a+255*(1-a)-rendered.rgba[i+k]*b-255*(1-b));maeBlack+=Math.abs(rgba[i+k]*a-rendered.rgba[i+k]*b);}}
 for(const i of ring){const k=i*4;if(rendered.rgba[k+3]>=128&&Math.max(rendered.rgba[k],rendered.rgba[k+1],rendered.rgba[k+2])<100)ringBlack++;}
 const metrics={coreMissing:core.coreMissingBlackPixels,coreExtra:core.coreExtraBlackPixels,coreBlackPixels:core.coreBlackPixels,coreColorPixels:core.coreColorPixels,blackPixels:core.blackPixels,maeWhite:maeWhite/(w*h*3),maeBlack:maeBlack/(w*h*3),maeAlpha:maeAlpha/(w*h),ringPixels:ring.length,ringBlack};
 const structure=api.svgStructure(svg),commands=[...svg.matchAll(/\bd="([^"]*)"/g)].reduce((n,m)=>n+(m[1].match(/[MLC]/g)||[]).length,0);
 const row={runId,startedAt,codeHash,name:sample.name,route:sample.route,slider,tolerance,anchors:commands,uniqueAnchors:structure.anchors,closedEndpointDuplicates:structure.closedEndpointDuplicates,paths:(svg.match(/<path\b/g)||[]).length,...metrics,fitMs,renderMs,measureMs:performance.now()-mt,elapsedMs:performance.now()-start};
 return {row,svg,rendered,parts};
}
const require=createRequire(import.meta.url),canvasDir=(await fs.readdir('node_modules/.pnpm')).find(n=>/^@napi-rs\+canvas@1\./.test(n));
export const {createCanvas,ImageData,loadImage}=require(path.resolve('node_modules/.pnpm',canvasDir,'node_modules/@napi-rs/canvas'));
export async function png(file,pixels){const canvas=createCanvas(pixels.width,pixels.height);canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.rgba),pixels.width,pixels.height),0,0);await fs.writeFile(file,canvas.toBuffer('image/png'));}
export async function comparison(name,image,entries){
 const tile=360,pad=12,label=64,canvas=createCanvas(tile*4+pad*5,(tile+label+pad)*2+pad),ctx=canvas.getContext('2d');ctx.fillStyle='#e5e5e5';ctx.fillRect(0,0,canvas.width,canvas.height);
 for(let background=0;background<2;background++)for(const [i,{title,pixels,row}] of [{title:'原图',pixels:image},...entries].entries()){
  const x=pad+i*(tile+pad),y=pad+background*(tile+label+pad);ctx.fillStyle=background?'#171717':'#ffffff';ctx.fillRect(x,y,tile,tile);const source=createCanvas(pixels.width,pixels.height);source.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.rgba),pixels.width,pixels.height),0,0);const scale=Math.min(tile/pixels.width,tile/pixels.height);ctx.drawImage(source,x+(tile-pixels.width*scale)/2,y+(tile-pixels.height*scale)/2,pixels.width*scale,pixels.height*scale);
  ctx.fillStyle='#111111';ctx.font='17px "Microsoft YaHei"';ctx.fillText(title+(row?` · ${row.anchors} 锚点`:''),x,y+tile+23);ctx.font='13px "Microsoft YaHei"';if(row)ctx.fillText(`白衬 MAE ${row.maeWhite.toFixed(4)} · 核心 ${row.coreMissing}/${row.coreExtra}`,x,y+tile+46);
 }
 await fs.writeFile(`${dir}/${name}-comparison.png`,canvas.toBuffer('image/png'));
}
