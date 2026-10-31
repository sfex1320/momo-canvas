import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {measuredCanvasFactory} from './poster-tripartite-canvas.mjs';
const require=createRequire(import.meta.url),{createCanvas,loadImage}=require(join(process.env.MOMO_QA_NODE_MODULES,'@napi-rs/canvas'));
const {initializeCanvas}=require('ag-psd');initializeCanvas(createCanvas,undefined,(w,h)=>createCanvas(w,h).getContext('2d').createImageData(w,h));
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const moduleFile=resolve('node_modules/.cache/poster-qa/repair-all.cjs');
const bundled=await build({stdin:{contents:`export * from './src/core/poster/originalSplit';export * from './src/core/poster/export';export * from './src/core/poster/pdf';export * from './src/core/poster/ocr';export * from './src/core/poster/textLayout';export * from './src/core/poster/baseLayers';export * from './src/core/poster/quality';`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',packages:'external',write:false});
await writeFile(moduleFile,bundled.outputFiles[0].contents);
const api=require(moduleFile),base=resolve('.codex/poster-repair-20260926');
const renderer={createCanvas:measuredCanvasFactory(createCanvas),loadImage,hasFont:()=>true};
globalThis.document={createElement:()=>renderer.createCanvas(1,1),fonts:{load:async()=>[]}};
for(const id of process.argv.slice(2).map(Number)){
 const dir=join(base,String(id).padStart(2,'0')),job=JSON.parse(await readFile(join(dir,'job.json'),'utf8'));
 if(id===7){job.texts=job.texts.map(t=>({...t,color:'#ffffff'}));await writeFile(join(dir,'job.json'),JSON.stringify(job,null,2));}
 for(let i=0;i<job.texts.length;i++)if(job.texts[i].mode==='editable')job.texts[i]=await api.fitPosterText(job.texts[i],job);
 await writeFile(join(dir,'job.json'),JSON.stringify(job,null,2));
 await writeFile(join(dir,'candidate.png'),Buffer.from((await api.renderPosterComposite(job,renderer)).toDataURL('image/png').split(',')[1],'base64'));
 await writeFile(join(dir,'input.psd'),await api.buildPosterPsd(job,'',300,renderer));
 await writeFile(join(dir,'poster.pdf'),await api.buildPosterPdf(job,300,renderer));console.log(id,'重新输出审阅候选');
}
