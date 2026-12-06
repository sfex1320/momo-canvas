#!/usr/bin/env node
/** P18-W13：真实 SAM 需沙箱外执行；--historical 只分析留存蒙版，不运行 Python。 */
import {readFile,writeFile,mkdir,access} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
const ROOT=resolve(fileURLToPath(new URL('..',import.meta.url))),CACHE=join(ROOT,'work/build-cache/p18-w13');
const argv=process.argv.slice(2),options={historical:false,pipeline:'both',out:resolve(process.env.MOMO_QA_EVIDENCE??join(CACHE,'sam-real')),image:join(ROOT,'测试素材/智能合成-20260927/01-室内场景.png'),port:Number(process.env.MOMO_QA_PORT??1750)};
for(let i=0;i<argv.length;i++){
  const a=argv[i];if(a==='--historical')options.historical=true;
  else if(['--out','--image','--pipeline'].includes(a)){const v=argv[++i];if(!v||v.startsWith('--'))throw Error(a+' 缺少参数');options[a.slice(2)]=a==='--pipeline'?v:resolve(v);}
  else if(a==='--help'){console.log('node scripts/p18-scene-sam-real.mjs [--historical] [--pipeline both|scene|poster] [--out 工作区目录] [--image 工作区图片]\n真实运行须设 MOMO_POSTER_PYTHON、MOMO_POSTER_MODELS；只读本机权重，不下载、不调用付费模型。');process.exit(0);}
  else throw Error('未知参数 '+a);
}
const within=p=>{const r=relative(ROOT,p);return !r.startsWith('..')&&!isAbsolute(r);};
if(resolve(process.cwd())!==ROOT||!/^g:/i.test(ROOT)||!within(options.out)||!within(options.image))throw Error('输入/输出须位于当前 G 盘工作区，并从工作区根目录运行');
if(!['both','scene','poster'].includes(options.pipeline)||options.port<1750||options.port>1759)throw Error('管线须为 both/scene/poster；QA 端口仅 1750–1759');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=CACHE;
await mkdir(CACHE,{recursive:true});await mkdir(options.out,{recursive:true});
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild'),exec=promisify(execFile);
const report={schemaVersion:1,mode:options.historical?'historical-mask-only':'real-sam',options,paidRequests:false,pythonExecuted:false,visualAcceptance:false,coverageMeaning:'框内蒙版占比，不是对象召回率；没有人工真值，最终须看图',sourceHashes:{},pipelines:{},startedAt:new Date().toISOString()};
const hash=b=>createHash('sha256').update(b).digest('hex');
for(const f of ['src/core/semanticMask.ts','src/core/semanticCutoutRepair.ts','tools/poster/scene_worker.py','src-tauri/src/poster_masks.py','src-tauri/src/production_tools.py','scripts/qa/p18-scene-sam-worker.py'])report.sourceHashes[f]=hash(await readFile(join(ROOT,f)));
const raw=JSON.parse(await readFile(join(ROOT,'docs/qa/scene-composite/auto-20260927/new-cutout.json'),'utf8'));
const parsed=await build({entryPoints:[join(ROOT,'src/core/semanticCutoutPlan.ts')],bundle:true,format:'cjs',platform:'node',write:false});
const mod={exports:{}};new Function('module','exports','require',parsed.outputFiles[0].text)(mod,mod.exports,require);
const plan=mod.exports.parseCutoutPlan(raw.text);await writeFile(join(options.out,'plan.json'),JSON.stringify(plan,null,2));
const source=await readFile(options.image),sourceUrl='data:image/png;base64,'+source.toString('base64');report.sourceHashes.image=hash(source);report.sourceHashes.visionResponse=hash(JSON.stringify(raw));
const env={...process.env,PYTHONUTF8:'1',PYTHONDONTWRITEBYTECODE:'1',HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1'};
for(const key of ['XDG_CACHE_HOME','HF_HOME','TORCH_HOME','TORCH_EXTENSIONS_DIR','CUDA_CACHE_PATH','TRITON_CACHE_DIR','NUMBA_CACHE_DIR','MPLCONFIGDIR','UV_CACHE_DIR'])env[key]=join(CACHE,'python-cache',key);
// HOME/USERPROFILE 只为该 Python 子进程指定隔离位置，不改变系统或用户配置。
env.HOME=env.USERPROFILE=join(CACHE,'python-home');await mkdir(env.HOME,{recursive:true});
async function worker(p,pipeline,dir){
  if(!env.MOMO_POSTER_PYTHON||!env.MOMO_POSTER_MODELS)throw Error('真实运行须显式设置 MOMO_POSTER_PYTHON 与 MOMO_POSTER_MODELS；本轮沙箱只用 --historical');
  await access(env.MOMO_POSTER_PYTHON);await access(join(env.MOMO_POSTER_MODELS,'sam2.1_hiera_small.pt'));await mkdir(dir,{recursive:true});
  const planFile=join(dir,'plan.json');await writeFile(planFile,JSON.stringify(p));report.pythonExecuted=true;
  try{const r=await exec(env.MOMO_POSTER_PYTHON,['-B',join(ROOT,'scripts/qa/p18-scene-sam-worker.py'),'--root',ROOT,'--out',dir,'--image',options.image,'--plan',planFile,'--pipeline',pipeline],{cwd:ROOT,env,windowsHide:true,timeout:600000,maxBuffer:4*1024*1024});await writeFile(join(dir,'worker.log'),r.stdout+r.stderr);}
  catch(e){await writeFile(join(dir,'worker.log'),(e.stdout??'')+(e.stderr??'')+'\n'+e.message);throw e;}
  return JSON.parse(await readFile(join(dir,'python-report.json'),'utf8'));
}
let server,browser;
try{
  const initial=options.historical?{pipelines:{historical:{result:JSON.parse(await readFile(join(ROOT,'docs/qa/scene-composite/auto-20260927/sam/result.json'),'utf8')).regions[0]}}}:await worker(plan,options.pipeline,join(options.out,'python'));
  const bundle=await build({entryPoints:[join(ROOT,'scripts/qa/p18-scene-sam-browser.ts')],bundle:true,format:'iife',platform:'browser',write:false,plugins:[{name:'isolated-png-loader',setup(b){b.onResolve({filter:/maskCanvas$/},()=>({path:'loader',namespace:'p18'}));b.onLoad({filter:/.*/,namespace:'p18'},()=>({contents:`export const loadImg=src=>new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(Error('图片读取失败'));im.src=src;});`,loader:'js'}));}}]});
  server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/bundle.js'?'text/javascript':'text/html');res.end(req.url==='/bundle.js'?bundle.outputFiles[0].contents:'<!doctype html><meta charset="utf-8"><script src="/bundle.js"></script>');});
  await new Promise((res,rej)=>{server.once('error',rej);server.listen(options.port,'127.0.0.1',res);});
  const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
  browser=await chromium.launch({headless:true});const page=await browser.newPage();await page.goto(`http://127.0.0.1:${options.port}`, { timeout: 120000 });await page.waitForFunction(()=>window.p18sam);
  const png=async(file,url)=>writeFile(join(options.out,file),Buffer.from(url.split(',')[1],'base64'));
  for(const [name,record] of Object.entries(initial.pipelines)){
    const result=record.result,entry={variants:{}};report.pipelines[name]=entry;
    const before=await page.evaluate(({src,mask,region})=>window.p18sam.inspectSemanticMask(src,mask,region),{src:sourceUrl,mask:result.src,region:plan.regions[0]});
    entry.before=before.metrics;await png(name+'-before-mask.png',before.maskPng);await png(name+'-before-overlay.png',before.overlayPng);
    await page.exposeFunction('p18Retry'+name,async regions=>{
      const r=await worker({...plan,regions},name,join(options.out,'retry-'+name));return {regions:[r.pipelines[name].result]};
    });
    for(const [variant,settings] of Object.entries({clipped:{fillHoles:false,retryMissing:false},holes:{fillHoles:true,retryMissing:false},improved:{fillHoles:true,retryMissing:true}})){
      const after=await page.evaluate(async({src,result,regions,settings,name,historical,variant})=>{
        const output=await window.p18sam.composeSemanticMask(src,[result],new AbortController().signal,{regions,options:settings,retry:!historical&&variant==='improved'?r=>window['p18Retry'+name](r):undefined});
        return {...await window.p18sam.inspectSemanticMask(src,output.src,regions[0],'alpha'),repairs:output.repairReport,status:output.repairSummary};
      },{src:sourceUrl,result,regions:plan.regions,settings,name,historical:options.historical,variant});
      entry.variants[variant]={metrics:after.metrics,repairs:after.repairs,status:after.status};
      await png(name+'-'+variant+'-mask.png',after.maskPng);await png(name+'-'+variant+'-overlay.png',after.overlayPng);
    }
    entry.after=entry.variants.improved.metrics;
    const proposals=await page.evaluate(({src,mask,region,points})=>window.p18sam.inspectSemanticMask(src,mask,region,'red',points),{src:sourceUrl,mask:result.src,region:plan.regions[0],points:entry.variants.improved.repairs.regions[0].suggestedPoints});
    await png(name+'-proposals-overlay.png',proposals.overlayPng);
  }
  report.exitCode=0;
}catch(e){report.exitCode=1;report.error={message:e.message,code:e.code??null};process.exitCode=1;}
finally{await browser?.close();if(server)await new Promise(r=>server.close(r));report.finishedAt=new Date().toISOString();await writeFile(join(options.out,'summary.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));}
