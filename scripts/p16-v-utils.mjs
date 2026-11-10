/** P16-V 本机 Node 验收；基线只经 git show 读取，所有产物均在本工作区。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {build,backend} from './vector-structured-test-utils.mjs';
export {backend};
export const cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p16-v');
export const evidence=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/p16-v-utils");
await fs.mkdir(cache,{recursive:true});await fs.mkdir(evidence,{recursive:true});
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
const require=createRequire(path.resolve('package.json'));
const canvasDir=(await fs.readdir('node_modules/.pnpm')).find(n=>/^@napi-rs\+canvas@1\./.test(n));
export const {createCanvas,loadImage}=require(path.resolve('node_modules/.pnpm',canvasDir,'node_modules/@napi-rs/canvas'));
export async function loadApi(tree){
  const contents=["export * from './src/core/vectorRebuild/structured/pipeline';","export * from './src/core/vectorRebuild/structured/optimize';","export * from './src/core/vectorRebuild/structured/metrics';","export * from './src/core/vectorRebuild/structured/drawing';","export * from './src/core/vectorRebuild/structured/render';","export * from './src/core/vectorRebuild/structured/svgObjects';","export * from './src/core/vectorRebuild/structured/colorMerge';","export * from './src/core/vectorRebuild/structured/fallback';","export * from './src/core/vectorRebuild/structuredCandidate';"].join('\n');
  const bundled=await build({stdin:{contents:contents+(tree?'':"\nexport * from './src/core/vectorRebuild/structured/sourceComparison';export * from './src/core/vectorRebuild/structured/stageCache';"),resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:tree?[{name:'p16-readonly-baseline',setup(b){b.onLoad({filter:/[\\/]src[\\/].*\.tsx?$/},({path:file})=>({loader:file.endsWith('.tsx')?'tsx':'ts',contents:execFileSync('git',['show',tree+':'+path.relative(process.cwd(),file).replaceAll('\\','/')],{cwd:process.cwd(),encoding:'utf8',maxBuffer:16*1024*1024})}));}}]:[]});
  const file=path.join(cache,tree?'baseline-'+tree+'.mjs':'current.mjs');await fs.writeFile(file,bundled.outputFiles[0].text);
  return import(pathToFileURL(file).href+'?'+Date.now());
}
export const fixtures=[
  ['palette','work/build-cache/p16-fixtures/palette-src.png'],
  ['sofa','work/build-cache/p16-fixtures/sofa-src.png'],
  ...[1,2,3].map(i=>['board-'+i,'转矢量测试/画板 '+i+'.png']),
  ['autumn','work/build-cache/parts-fixtures/autumn-poster-crop.png'],
  ['flat','work/build-cache/vector-samples/opaque-seams.png'],
];
export function visible(rgba){const out=rgba.slice();for(let i=0;i<out.length;i+=4){const a=rgba[i+3]/255;for(let c=0;c<3;c++)out[i+c]=Math.round(rgba[i+c]*a+255*(1-a));}return out;}
export function measure(api,input,pixels){
  const a=visible(input.rgba),b=visible(pixels.rgba),blocks=api.visibleBlockDifference(a,b,input.width,input.height,1);
  let sum=0;for(let i=0;i<a.length;i++)if(i%4!==3)sum+=Math.abs(a[i]-b[i]);
  return {maeRGB:sum/(input.width*input.height*3),corePixels:blocks.corePixels,coreRatio:blocks.corePixels/(input.width*input.height),radius:blocks.radius,limit:blocks.limit};
}
export async function png(pixels,file){const canvas=createCanvas(pixels.width,pixels.height),ctx=canvas.getContext('2d'),im=ctx.createImageData(pixels.width,pixels.height);im.data.set(pixels.rgba);ctx.putImageData(im,0,0);await fs.writeFile(file,canvas.toBuffer('image/png'));}
