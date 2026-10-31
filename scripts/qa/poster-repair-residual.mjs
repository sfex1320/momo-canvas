import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
const require=createRequire(import.meta.url),{createCanvas,loadImage}=require(join(process.env.MOMO_QA_NODE_MODULES,'@napi-rs/canvas'));
const api=require(resolve('node_modules/.cache/poster-qa/repair-all.cjs')),base=resolve('.codex/poster-repair-20260926');
const python=join(process.env.APPDATA,'site.jinpengi.momo/poster/runtime/Scripts/python.exe'),models=join(process.env.APPDATA,'site.jinpengi.momo/poster/models');
const renderer={createCanvas,loadImage,hasFont:()=>false};let next=1;
async function run(){while(next<=20){const id=next++;if(process.argv.length>2&&!process.argv.slice(2).map(Number).includes(id))continue;const dir=join(base,String(id).padStart(2,'0')),task=join(dir,'residual-ocr');
 try{
  const job=JSON.parse(await readFile(join(dir,'job.json'),'utf8'));await mkdir(task,{recursive:true});
  const canvas=await api.renderPosterComposite({...job,originalTextCleared:true,layers:api.posterBaseLayers({...job,originalTextCleared:true})},renderer);
  await writeFile(join(task,'source.png'),canvas.toBuffer('image/png'));await writeFile(join(dir,'background.png'),canvas.toBuffer('image/png'));
  await writeFile(join(task,'request.json'),JSON.stringify({operation:'ocr'}));let log='';
  await new Promise((ok,fail)=>{const p=spawn(python,[resolve('tools/poster/worker.py'),task],{windowsHide:true,env:{...process.env,MOMO_POSTER_MODELS:models,PYTHONIOENCODING:'utf-8'}});p.stdout.on('data',d=>log+=d);p.stderr.on('data',d=>log+=d);p.on('error',fail);p.on('exit',code=>code===0?ok():fail(Error(log.slice(-1000))));});
  await writeFile(join(task,'worker.log'),log);const found=JSON.parse(await readFile(join(task,'result.json'),'utf8')).texts,issues=api.residualTextIssues(job,found);
  await writeFile(join(dir,'residual-check.json'),JSON.stringify({id,ok:!issues.length,recognized:found.length,issues,note:'仅证明 OCR 未命中待替换区域，视觉修补质量另审'},null,2));console.log(id,issues.length?'RESIDUAL FAIL':'RESIDUAL CLEAR');
 }catch(e){await writeFile(join(dir,'residual-check.json'),JSON.stringify({id,ok:false,error:String(e)}));console.log(id,'ERROR',String(e));}
}}
await Promise.all([run(),run()]);
