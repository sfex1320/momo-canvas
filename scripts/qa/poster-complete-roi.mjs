// 五张以正式聚焦补齐路线复测，保留先前候选和原位几何。
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {createCanvas,loadImage}=require(join(process.env.MOMO_QA_NODE_MODULES,'@napi-rs/canvas'));
const file=resolve('node_modules/.cache/poster-complete/region.cjs');await build({entryPoints:['src/core/poster/qwenRegion.ts'],bundle:true,platform:'node',format:'cjs',outfile:file});
const {qwenForegroundRegion}=require(file),{qwenPosterTemplate}=require(resolve('node_modules/.cache/poster-complete/deliver-qwen21.cjs'));
const out=resolve('.codex/poster-complete-five-20260926');
for(const sample of JSON.parse(await readFile(join(out,'cases.json'),'utf8'))){
const dir=join(out,sample.id),job=JSON.parse(await readFile(join(dir,'review-job.json'),'utf8'));
for(const layer of job.layers.filter(l=>l.role==='subject')){
 const folder=join(dir,'complete-region-v2-'+layer.id);await mkdir(folder,{recursive:true});
 const prompt=sample.id==='39'?'右下方凹陷是遮挡造成的缺口，需要补成连续圆润的完整罐壁，不能保留凹口。罐体左右外轮廓恢复对称。保留原来的金属盖和白色罐体，其余外观不变。':sample.id==='37'?'玻璃内部应保留真实透光与折射，透过玻璃看到透明底。完整保留银色瓶盖、方形轮廓、内部管路、淡金色液体，其余外观不变。':'补齐轮廓缺损，完整保留参考物体的形状、比例、所有固定附属品和细节，物体外真实透明。';
 const result=await qwenForegroundRegion(layer.src,layer,prompt, {createCanvas,loadImage},async r=>{
  const ref=join(folder,'reference.png');await writeFile(ref,Buffer.from(r.references[0].split(',')[1],'base64'));const c={...sample,width:r.width,height:r.height};const request=join(folder,'request.json');await writeFile(request,JSON.stringify({...r,case:c,folder,references:[ref],label:'qwen-region',workflow:qwenPosterTemplate(r.width,r.height,r.prompt,1,true,sample.seed+3000).workflow}));
  await new Promise((ok,fail)=>{const p=spawn(process.env.MOMO_QA_PYTHON,['scripts/qa/poster-complete-five.py','qwen','--request',request],{windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});let error='';p.stdout.on('data',v=>process.stdout.write(v));p.stderr.on('data',v=>error+=v);p.on('error',fail);p.on('exit',code=>code?fail(Error(error)):ok());});return join(folder,'source.png');
 });
 await writeFile(join(folder,'completion.png'),Buffer.from(result.src.split(',')[1],'base64'));await writeFile(join(folder,'result.json'),JSON.stringify({diagnostic:result.diagnostic,rect:result.rect,raw:result.raw,autoAdopted:false},null,2));
 const old=join(dir,'complete-'+layer.id);await copyFile(join(old,'completion.png'),join(old,'completion-before-region-v2.png'));await copyFile(join(folder,'completion.png'),join(old,'completion.png'));console.log(sample.id,layer.name,'聚焦补齐完成',result.diagnostic.notice);
}
}
