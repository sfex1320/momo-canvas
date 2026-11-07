/** 沙箱外真实本地桥：任务/日志仅落本工作区，按 OCR/LaMa 复用 --serve。 */
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createInterface} from 'node:readline';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {availableParallelism} from 'node:os';
const exec=promisify(execFile);
export function cliOptions(){const args=process.argv.slice(2),value=key=>{const i=args.indexOf(key);return i<0?undefined:args[i+1];};return {dryRun:args.includes('--dry-run'),python:value('--python')??process.env.MOMO_POSTER_PYTHON,gpuPython:value('--gpu-python')??process.env.MOMO_POSTER_GPU_PYTHON,models:value('--models')??process.env.MOMO_POSTER_MODELS,single:args.includes('--single'),out:value('--out')};}
export async function localRunner(options,label){
 const root=resolve(options.cache??'work/build-cache/p13-speed',label+'-'+Date.now());await mkdir(root,{recursive:true});
 const worker=resolve('tools/poster/worker.py'),env={...process.env,TEMP:root,TMP:root,TMPDIR:root,PYTHONDONTWRITEBYTECODE:'1',PYTHONUTF8:'1',PYTHONUNBUFFERED:'1',MOMO_POSTER_TASKS:root,MOMO_POSTER_THREADS:String(Math.min(12,Math.max(1,Math.floor(availableParallelism()/2)))),...(options.models?{MOMO_POSTER_MODELS:resolve(options.models)}:{})};
 const records=[],workers=new Map(),tails=new Map();let serial=0,starts=0;
 function executable(op){const p=op==='inpaint_lama'&&options.gpuPython?options.gpuPython:options.python;if(!p)throw Error('真实运行需显式提供 --python 和 --models，禁止读取用户 AppData');return resolve(p);}
 function failPending(w,error){for(const pending of w.pending.splice(0)){clearTimeout(pending.timer);pending.reject(error);}}
 async function resident(op){let w=workers.get(op);if(w&&!w.dead)return w;
  const child=spawn(executable(op),['-B',worker,'--serve'],{cwd:root,env,windowsHide:true,stdio:['pipe','pipe','pipe']});starts++;
  w={child,pending:[],dead:false,stderr:''};workers.set(op,w);child.stderr.on('data',b=>{w.stderr=(w.stderr+b.toString()).slice(-16000);});
  const reader=createInterface({input:child.stdout});reader.on('line',line=>{let value;try{value=JSON.parse(line);}catch(e){w.stderr=(w.stderr+'\n[stdout] '+line).slice(-16000);return;}if(!Object.hasOwn(value,'ready')&&!Object.hasOwn(value,'task'))return;const pending=w.pending.shift();if(pending){clearTimeout(pending.timer);pending.resolve(value);}});
  child.on('error',e=>{w.dead=true;failPending(w,e);});child.on('exit',(code,signal)=>{w.dead=true;failPending(w,Error('worker 退出 '+code+'/'+signal+' '+w.stderr.slice(-800)));});
  const ready=await message(w,15000);if(!ready.ready){child.kill();throw Error('worker 未返回 ready');}return w;
 }
 function message(w,timeout=600000){return new Promise((resolve,reject)=>{if(w.dead){reject(Error('worker 已退出'));return;}const pending={resolve,reject};pending.timer=setTimeout(()=>{w.child.kill();reject(Error('本地任务超时'));},timeout);w.pending.push(pending);});}
 async function perform(op,args){
  const dir=join(root,String(++serial).padStart(3,'0')+'-'+op);await mkdir(dir);await writeFile(join(dir,'request.json'),JSON.stringify({operation:op,ocr:args.options}));
  const decode=src=>{if(!src?.startsWith('data:image/png;base64,'))throw Error('本地桥只接收 PNG 副本');return Buffer.from(src.slice(src.indexOf(',')+1),'base64');};
  if(args.src)await writeFile(join(dir,'source.png'),decode(args.src));if(args.mask)await writeFile(join(dir,'mask.png'),decode(args.mask));
  const record={operation:op,task:dir,options:args.options,startedAt:Date.now()};records.push(record);
  try{
   if(options.dryRun){
    const rows=(args.dryRows??[]).map(r=>({...r,polygon:r.polygon.map(([x,y])=>[x,y])}));record.simulated=true;record.ms=1;record.device='stub';return op==='ocr'?{texts:rows,device:'stub'}:op==='fonts'?{fonts:args.fonts??[]}:{src:args.src,image:true,device:'stub',method:'lama'};
   }
   if(!options.models)throw Error('真实运行需显式提供 --models（只读模型目录）');
   let w;
   if(!options.single){try{w=await resident(op);}catch(error){record.startupFallback=error.message;const old=workers.get(op);if(old&&!old.dead){old.child.kill();await new Promise(r=>old.child.once('exit',r));}workers.delete(op);}}
   if(w){const pending=message(w);w.child.stdin.write(JSON.stringify(dir)+'\n');const reply=await pending;if(!reply.ok)throw Error(reply.error??'本地任务失败');if(resolve(reply.task)!==resolve(dir))throw Error('本地任务回执不匹配');record.pid=w.child.pid;}
   else{starts++;await exec(executable(op),['-B',worker,dir],{cwd:root,env,windowsHide:true,timeout:600000,maxBuffer:16*1024*1024});}
   const value=JSON.parse(await readFile(join(dir,'result.json'),'utf8'));if(value.image)value.src='data:image/png;base64,'+(await readFile(join(dir,'result.png'))).toString('base64');
   Object.assign(record,{ms:Date.now()-record.startedAt,device:value.device,fallbackReason:value.fallbackReason,ocr:value.ocr,textCount:value.texts?.length});return value;
  }catch(error){record.ms=Date.now()-record.startedAt;record.error=error.message;throw error;}
  finally{await writeFile(join(dir,'timing.json'),JSON.stringify(record,null,2));}
 }
 return {root,records,get starts(){return starts;},async run(op,args){if(options.dryRun||options.single)return perform(op,args);const previous=tails.get(op)??Promise.resolve();const next=previous.catch(()=>{}).then(()=>perform(op,args));tails.set(op,next);return next;},async close(){for(const w of workers.values())if(!w.dead){const closed=new Promise(r=>w.child.once('close',r));w.child.stdin.end();await closed;}for(const [op,w]of workers)await writeFile(join(root,op+'-stderr.log'),w.stderr);}};
}
export const posterBridge=`
export async function posterFonts(){return window.qa.fonts??[{postScriptName:'Arial',family:'Arial',label:'Arial'}];}
export async function recognizePoster(src,signal,options){signal.throwIfAborted();return (await window.p13Local('ocr',{src,options,dryRows:window.qa.dryRows})).texts;}
export async function repairPoster(src,mask,signal,method){signal.throwIfAborted();return window.p13Local('inpaint_lama',{src,mask});}
export const refineScenePixels=()=>{throw Error('未授权')};export const refineScenePixelBatch=refineScenePixels;export const calibrateScenePlanes=refineScenePixels;
`;
