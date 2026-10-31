// 对真实MING产物调用产品入口的Alpha校验；候选PSD能保存不代表拆层验收通过。
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {inspectPosterLayer} from '../../src/core/poster/textLayout.ts';
const require=createRequire(import.meta.url),runtime=process.env.MOMO_QA_NODE_MODULES;
const {Image,createCanvas}=require(join(runtime,'@napi-rs/canvas'));
globalThis.Image=Image;globalThis.document={createElement:()=>createCanvas(1,1)};
const out=resolve('.codex/poster-tripartite-20260926'),cases=JSON.parse(await readFile(join(out,'cases.json'),'utf8')),reports=[];
for(const c of cases){
 const dir=join(out,String(c.id).padStart(2,'0')),variant=process.env.POSTER_QA_MING_VARIANT,layerDir=variant?join(dir,variant):dir;let receipt;try{receipt=JSON.parse(await readFile(join(layerDir,variant?'ming-fixed-receipt.json':'ming-receipt.json'),'utf8'));}catch{continue;}
 if(!receipt.files)continue;
 const layers=[];
 for(const [i,f] of receipt.files.entries())try{await inspectPosterLayer(join(layerDir,f.file),i!==receipt.files.length-1);layers.push({file:f.file,ok:true});}catch(e){layers.push({file:f.file,ok:false,error:String(e)});}
 const report={id:c.id,ok:layers.every(l=>l.ok),layers};reports.push(report);await writeFile(join(dir,'layer-validation.json'),JSON.stringify(report,null,2));
}
await writeFile(join(out,'layer-validation-batch.json'),JSON.stringify(reports,null,2));console.log('真实层Alpha验收',reports.filter(r=>r.ok).length,'/',reports.length);
