/** I1 离线测试后端；只使用仓库已有依赖，所有中间文件位于 G 盘。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
export const root=process.cwd();
export const out=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/vector-structured');
const tmp=path.resolve(process.env.TEMP??'work/build-cache/tmp');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=tmp;
await fs.mkdir(tmp,{recursive:true});await fs.mkdir(out,{recursive:true});
const require=createRequire(path.resolve('package.json'));
export const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const canvasPath=(await fs.readdir(path.resolve('node_modules/.pnpm'))).find(n=>/^@napi-rs\+canvas@1\./.test(n));
if(!canvasPath)throw Error('缺少主仓库已有 @napi-rs/canvas；不自动安装');
const {createCanvas,loadImage}=require(path.resolve('node_modules/.pnpm',canvasPath,'node_modules/@napi-rs/canvas'));
export const backend={
  async decode(bytes){
    const image=await loadImage(Buffer.from(bytes)),canvas=createCanvas(image.width,image.height),ctx=canvas.getContext('2d');
    ctx.drawImage(image,0,0);
    return {width:image.width,height:image.height,rgba:ctx.getImageData(0,0,image.width,image.height).data};
  },
  async renderToPixels(svg,width,height){return this.decode(Buffer.from(svg.replace(/<svg\b([^>]*)>/i,(_,attrs)=>`<svg${attrs.replace(/\s(?:width|height)\s*=\s*("[^"]*"|'[^']*')/gi,'')} width="${width}" height="${height}">`)));},
};
export async function loadCore(){
  const result=await build({stdin:{contents:"export {STRUCTURED_STAGES} from './src/core/vectorRebuild/structured/types';export {structuredRedraw,prepareDetections,assertResultSize,STRUCTURED_RESULT_LIMIT} from './src/core/vectorRebuild/structured/pipeline';export {startStructuredRedraw} from './src/core/vectorRebuild/structured/client';export {createOffscreenRasterBackend} from './src/core/vectorRebuild/structured/backend';export * from './src/core/vectorRebuild/structured/geometry';export * from './src/core/vectorRebuild/structured/baseGeometry';export * from './src/core/vectorRebuild/structured/raster';export * from './src/core/vectorRebuild/structured/parts';export * from './src/core/vectorRebuild/structured/strokes';export * from './src/core/vectorRebuild/structured/laces';export * from './src/core/vectorRebuild/structured/drawing';export * from './src/core/vectorRebuild/structured/render';export * from './src/core/vectorRebuild/structured/core';export * from './src/core/vectorRebuild/structured/metrics';export * from './src/core/vectorRebuild/structured/corrections';export * from './src/core/vectorRebuild/structured/gradientRegions';export * from './src/core/vectorRebuild/structured/gradientPaint';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
  const file=path.join(out,'core.mjs');await fs.writeFile(file,result.outputFiles[0].text);
  return import(pathToFileURL(file).href+'?'+Date.now());
}
