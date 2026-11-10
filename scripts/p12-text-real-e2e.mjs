#!/usr/bin/env node
/** P12x-W4：真实 PP-OCR / LaMa / 本机字体，隔离浏览器运行产品文字与导出链路。 */
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile,access} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createServer} from './qa/p13-integ-vite.mjs';
import {nativePdfRunner,pdfTextTool} from './p12-text-real-native.mjs';

const ROOT=resolve(fileURLToPath(new URL('..',import.meta.url))),BUILD_CACHE=resolve(process.env.MOMO_QA_CACHE??join(ROOT,'work/build-cache/p12x-final')),CACHE=join(BUILD_CACHE,'real-e2e');
const TARGETS=['秋日','限定美好'];
// P17：保留全部原门槛；按授权行的局部极性数墨迹，OCR 行框留白不进入墨迹目标。
const DARK_PIXEL_MAX_LUMINANCE=128,DARK_PIXEL_MIN_ALPHA=128;
const MAX_REMAINING_DARK_RATIO=.1,MIN_TEXT_INK_IOU=.70,MAX_TEXT_INK_CENTER_OFFSET_RATIO=.25;
// 框外逐通道不允许变化；文字授权框按产品文字修补规则外扩，另留 1px 像素边界。
const CHANNEL_TOLERANCE=0,BOX_PADDING_FRACTION=.12,BOX_PADDING_MINIMUM=2,BOX_RASTER_EDGE=1;
const argv=process.argv.slice(2),options={image:resolve(process.env.MOMO_QA_IMAGE??join(ROOT,'work/build-cache/parts-fixtures/autumn-poster-screenshot.png')),out:resolve(process.env.MOMO_QA_OUT??join(CACHE,'real')),scenarios:['single','merged','mixed','uncooperative'],dryRun:false};
for(let n=0;n<argv.length;n++){
 const a=argv[n];if(a==='--dry-run')options.dryRun=true;
 else if(['--image','--out','--scenario'].includes(a)){const value=argv[++n];if(!value||value.startsWith('--'))throw Error(a+' 缺少参数');if(a==='--scenario')options.scenarios=value.split(',');else options[a.slice(2)]=resolve(value);}
 else if(a==='--help'){console.log('node scripts/p12-text-real-e2e.mjs [--image 路径] [--out 目录] [--scenario single,merged,mixed,uncooperative] [--dry-run]');process.exit(0);}
 else throw Error('未知参数 '+a);
}
if(options.dryRun&&!argv.includes('--scenario'))options.scenarios.push('text-only');
if(options.scenarios.includes('text-only')&&!options.dryRun)throw Error('纯文字场景为本地隔离验收，请使用 --dry-run');
if(options.scenarios.some(s=>!['single','merged','mixed','uncooperative','text-only'].includes(s)))throw Error('--scenario 仅允许 single,merged,mixed,uncooperative,text-only');
if(options.dryRun&&!argv.includes('--out')&&!process.env.MOMO_QA_OUT)options.out=join(CACHE,'dry-run');
const within=(base,path)=>{const r=relative(base,resolve(path));return !r.startsWith('..')&&!isAbsolute(r);};
if(resolve(process.cwd())!==ROOT)throw Error('请在脚本所属工作区根目录运行');
if(!/^[gG]:/.test(ROOT)||!within(ROOT,options.out))throw Error('--out 必须在当前 G 盘工作区');
if(!within(ROOT,options.image))throw Error('--image 必须在当前工作区');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=BUILD_CACHE;
await mkdir(CACHE,{recursive:true});await mkdir(options.out,{recursive:true});
const env={...process.env,PYTHONUTF8:'1',PYTHONDONTWRITEBYTECODE:'1',MOMO_POSTER_MODELS:process.env.MOMO_POSTER_MODELS??join(CACHE,'models'),HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK:'True'};
for(const key of ['XDG_CACHE_HOME','HF_HOME','TORCH_HOME','PADDLE_HOME','PADDLEOCR_HOME','PADDLEX_HOME','PADDLE_PDX_CACHE_HOME','MPLCONFIGDIR','UV_CACHE_DIR'])env[key]=join(CACHE,'engine-cache',key);
// 仅本次子进程重定向 home；保留 WINDIR/LOCALAPPDATA 供字体操作只读枚举。
env.HOME=env.USERPROFILE=join(CACHE,'engine-home');await mkdir(env.HOME,{recursive:true});
const python=process.env.MOMO_QA_PYTHON??join(CACHE,'python.exe');
const worker=resolve(process.env.MOMO_QA_POSTER_WORKER??'tools/poster/worker.py');
const require=createRequire(import.meta.url),exec=promisify(execFile),port=Number(process.env.MOMO_QA_PORT??1444),origin=`http://127.0.0.1:${port}`;
const report={schemaVersion:1,dryRun:options.dryRun,acceptancePassed:false,unknownAfterOcr:[],startedAt:new Date().toISOString(),options,constants:{MAX_REMAINING_DARK_RATIO,MIN_TEXT_INK_IOU,MAX_TEXT_INK_CENTER_OFFSET_RATIO,DARK_PIXEL_MAX_LUMINANCE,DARK_PIXEL_MIN_ALPHA,TARGETS,CHANNEL_TOLERANCE,BOX_PADDING_FRACTION,BOX_PADDING_MINIMUM,BOX_RASTER_EDGE},environment:{node:process.version,port,python,worker,models:env.MOMO_POSTER_MODELS,temp:BUILD_CACHE,paidModels:false},sourceHashes:{},preflight:[],scenarios:[],workerCalls:[],browserErrors:[],blockedRequests:[]};
const errorInfo=e=>({message:e.message,code:e.code??null,exitCode:typeof e.code==='number'?e.code:null,stderr:e.stderr??'',stdout:e.stdout??''});
const saveReport=()=>writeFile(join(options.out,'report.json'),JSON.stringify(report,null,2));
const hash=b=>createHash('sha256').update(b).digest('hex');
for(const file of ['src/core/partsText.ts','src/core/partsTextRepair.ts','src/core/partsPrompt.ts','src/core/stores/usageStore.ts','src/modules/canvas/parts/PartTextRepairStatus.tsx','src/core/partsTextSheet.ts','src/core/types.ts','src/core/partsAssembly.ts','src/core/quickElements.ts','src/core/quickElementRules.ts','src/core/partsFontMatch.ts','src/core/layering.ts','src/core/partsVector.ts','src-tauri/src/export.rs','tools/poster/worker.py',...['e2e','browser','native'].map(s=>'scripts/p12-text-real-'+s+'.mjs')])report.sourceHashes[file]=hash(await readFile(join(ROOT,file)));
let fontsCache,callNumber=0,currentScenario='preflight',server,browser,page,pdf;
// Rust 保留原生工具链 home；Python 的隔离 home 仅用于 worker，不影响已安装的 rustup。
const nativePdf=nativePdfRunner(CACHE,{...process.env});
async function poster(args){
 if(!['fonts','ocr','inpaint_lama'].includes(args.operation))throw Error('未授权 worker 操作 '+args.operation);
 const dir=join(options.out,currentScenario,'worker',String(++callNumber).padStart(3,'0')+'-'+args.operation);await mkdir(dir,{recursive:true});
 const record={scenario:currentScenario,operation:args.operation,taskId:args.taskId,dir:relative(options.out,dir),startedAt:new Date().toISOString(),status:'running'};report.workerCalls.push(record);await saveReport();
 try{
  let value;
  if(options.dryRun)value=await page.evaluate(a=>window.p12real.dryPoster(a),args);
  else if(args.operation==='fonts'&&fontsCache){value=fontsCache;record.cachedFromRealWorker=true;}
  else{
   await writeFile(join(dir,'request.json'),JSON.stringify({operation:args.operation}));
   if(args.source?.length)await writeFile(join(dir,'source.png'),Buffer.from(args.source));
   if(args.mask?.length)await writeFile(join(dir,'mask.png'),Buffer.from(args.mask));
   const r=await exec(python,['-B',worker,dir],{cwd:CACHE,env,windowsHide:true,timeout:600000,maxBuffer:16*1024*1024});
   await writeFile(join(dir,'worker.log'),r.stdout+r.stderr);record.exitCode=0;
   value=JSON.parse(await readFile(join(dir,'result.json'),'utf8'));
   if(value.image)value.src='data:image/png;base64,'+(await readFile(join(dir,'result.png'))).toString('base64');
   if(args.operation==='fonts')fontsCache=value;
  }
  record.status=options.dryRun?'simulated':'completed';record.finishedAt=new Date().toISOString();
  if(value.texts)record.texts=value.texts;if(value.fonts)record.fontCount=value.fonts.length;if(value.method)record.method=value.method;
  await writeFile(join(dir,'bridge-result.json'),JSON.stringify({...value,src:value.src?'[result.png]':undefined},null,2));await saveReport();return value;
 }catch(e){record.status='blocked';record.error=errorInfo(e);await writeFile(join(dir,'worker.log'),JSON.stringify(record.error,null,2));await saveReport();throw Error('本地 '+args.operation+' 失败：'+e.message+' '+(e.stderr??''));}
}
const stubs={
 core:`export class Channel{};export class Resource{};export const convertFileSrc=p=>p;export async function invoke(cmd,args={}){if(cmd==='parts_vector_pdf')args={...args,svg:new TextDecoder().decode(window.p12real.files[args.svgPath])};return window.p12Invoke(cmd,args);}`,
 path:`export const appDataDir=async()=>'/qa/data';export const join=async(...p)=>p.join('/');export const basename=p=>p.split('/').pop();export const dirname=p=>p.slice(0,p.lastIndexOf('/'));export const extname=p=>p.slice(p.lastIndexOf('.'));`,
 fs:`export const exists=p=>window.p12Invoke('qa_exists',{path:p});export const mkdir=async()=>{};export const writeFile=async(p,b)=>{window.p12real.files[p]=new Uint8Array(b);};export const readFile=async p=>{if(!window.p12real.files[p])throw Error('隔离文件不存在 '+p);return window.p12real.files[p];};export const remove=async p=>{delete window.p12real.files[p];};export const readDir=async()=>[];export const stat=async()=>({});export const rename=async()=>{};export const copyFile=async()=>{};export const readTextFile=async p=>new TextDecoder().decode(await readFile(p));export const writeTextFile=async(p,s)=>writeFile(p,new TextEncoder().encode(s));`,
 dialog:`export const save=async o=>'/qa/'+window.p12real.scenario+'/'+o.defaultPath;export const open=async()=>null;`,
 image:`export async function generateImage(card,req){return window.p12real.modelReply(card,req);}`,
 llm:`export const chatStream=()=>{throw Error('验收禁止对话模型请求');};export const chatOnce=chatStream;export const chatPromptResult=chatStream;export const prepareVisionMessages=chatStream;export const OPTIMIZE_SYSTEM='隔离验收禁止模型请求';`,
};
function stubFor(id){if(id==='@tauri-apps/api/core')return 'core';if(id==='@tauri-apps/api/path')return 'path';if(id==='@tauri-apps/plugin-fs')return 'fs';if(id==='@tauri-apps/plugin-dialog')return 'dialog';if(/(?:^|\/)imageGeneration(?:\.ts)?$/.test(id))return 'image';if(/(?:^|\/)services\/llm(?:\.ts)?$/.test(id)||id==='./llm')return 'llm';}
const normal=s=>(s??'').normalize('NFKC').replace(/\s/g,'').toLowerCase();
// 原始引擎可能把一句拆成相邻行；同时检查原序拼接，不能因空格或切词而假称残字清零。
const copyFound=(rows,target)=>rows.some(t=>normal(t.text??t.confirmedText).includes(normal(target)))||normal(rows.map(t=>t.text??t.confirmedText??'').join('')).includes(normal(target));
const fontSummary=t=>({text:t.confirmedText,confidence:t.confidence,box:t.sourceBox,family:t.fontFamily,postScriptName:t.fontPostScriptName,weight:t.fontWeight,color:t.color,fallback:!t.partsFontCandidates?.length||!!t.partsFontNotice,notice:t.partsFontNotice});
const classify=(rows,known)=>({all:rows,known:rows.filter(r=>known.some(t=>{const a=normal(t.confirmedText??t.text),b=normal(r.text);return a&&b&&(a.includes(b)||b.includes(a));})),unknown:rows.filter(r=>!known.some(t=>{const a=normal(t.confirmedText??t.text),b=normal(r.text);return a&&b&&(a.includes(b)||b.includes(a));}))});
const addCheck=(r,name,pass,detail)=>r.checks.push({name,status:pass?'passed':'failed',detail});
const inkAligned=m=>!!m.ink&&!!m.sourceInk&&Number.isFinite(m.iou)&&m.iou>=MIN_TEXT_INK_IOU&&Number.isFinite(m.centerOffsetRatio)&&m.centerOffsetRatio<=MAX_TEXT_INK_CENTER_OFFSET_RATIO;
async function png(path,src){if(!src?.startsWith('data:image/png;base64,'))throw Error('预期 PNG data URL：'+path);await writeFile(path,Buffer.from(src.slice(src.indexOf(',')+1),'base64'));}
async function step(r,name,fn){console.log(`[${r.name}] ${name}`);try{const value=await fn();await saveReport();return value;}catch(e){r.errors.push({stage:name,...errorInfo(e)});console.error(`[${r.name}] ${name}：${e.message}`);await saveReport();return undefined;}}
try{
 await saveReport();
 if(options.scenarios.includes('text-only')){
  const result=await exec(process.execPath,['scripts/test-parts-text-only.mjs'],{cwd:ROOT,env:{...process.env,TEMP:BUILD_CACHE,TMP:BUILD_CACHE,TMPDIR:BUILD_CACHE},maxBuffer:2*1024*1024});
  report.textOnlyScenario={status:'simulated',exitCode:0,stdout:result.stdout,evidence:relative(ROOT,join(process.env.MOMO_QA_EVIDENCE??'docs/qa/p13/p13-text','text-only.json')).replaceAll('\\','/')};await saveReport();
 }
 if(!options.dryRun){
  // 即使环境不可用也落盘确切的启动错误；不更换解释器、不写 venv/AppData。
  for(const [name,fn] of [['python',()=>exec(python,['-B','--version'],{cwd:CACHE,env,windowsHide:true,timeout:30000})],['worker',async()=>({sha256:hash(await readFile(worker))})],['pdftotext',()=>pdfTextTool(env)]]){
   try{report.preflight.push({name,status:'ready',result:await fn()});}catch(e){report.preflight.push({name,status:'blocked',error:errorInfo(e)});}
  }
  const blocked=report.preflight.find(p=>p.status==='blocked');if(blocked)throw Error('真实环境预检阻塞：'+blocked.name+'；详见 preflight');
 }
 const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
 const html=join(CACHE,'harness.html');await writeFile(html,'<!doctype html><meta charset="utf-8"><script type="module" src="/scripts/p12-text-real-browser.mjs"></script>');
 server=await createServer({root:ROOT,configFile:false,cacheDir:join(CACHE,'vite-cache'),plugins:[{name:'p12-real-isolated-ipc',enforce:'pre',resolveId(id){const k=stubFor(id);if(k)return '\0p12-real:'+k;},load(id){if(id.startsWith('\0p12-real:'))return stubs[id.split(':')[1]];}}],optimizeDeps:{entries:['scripts/p12-text-real-browser.mjs']},server:{host:'127.0.0.1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
 await server.listen();browser=await chromium.launch({headless:true});
 for(const name of options.scenarios){
  if(name==='text-only'){report.scenarios.push({name,status:'simulated',errors:[],checks:[{name:'真实纯文字：零模型、空 Alpha 就绪与文字导出',status:report.textOnlyScenario?.exitCode===0?'passed':'failed'}],artifacts:{summary:report.textOnlyScenario?.evidence}});continue;}
  currentScenario=name;const dir=join(options.out,name);await mkdir(dir,{recursive:true});
  const r={name,status:'running',unknownAfterOcr:[],checks:[],errors:[],warnings:[],artifacts:{}};report.scenarios.push(r);pdf=undefined;
  page=await browser.newPage();page.setDefaultTimeout(120000);
  page.on('pageerror',e=>{report.browserErrors.push({scenario:name,message:e.message});console.error('[browser] '+e.message);});
  await page.route('**/*',route=>route.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(route.request().url())?route.continue():(report.blockedRequests.push(route.request().url()),route.abort()));
  await page.exposeBinding('p12Invoke',async(_,command,args)=>{
   if(command==='poster_local')return poster(args);
   if(command==='poster_cancel')throw Error('验收未授权取消其它任务');
   if(command==='qa_exists'){
    const marker='/poster/models/',index=args.path.indexOf(marker);if(index<0)return true;
    if(options.dryRun)return true;const p=resolve(env.MOMO_POSTER_MODELS,args.path.slice(index+marker.length));if(!within(env.MOMO_POSTER_MODELS,p))throw Error('模型路径越界');try{await access(p);return true;}catch{return false;}
   }
   if(command==='parts_vector_pdf'){
    r.pdfInput={wMm:args.wMm,hMm:args.hMm,allowLiveText:args.allowLiveText,allowEmbeddedImages:args.allowEmbeddedImages};
    await writeFile(join(dir,'pdf-input.svg'),args.svg);
    if(options.dryRun){pdf={status:'simulated',reason:'dry-run 未调用 Rust / pdftotext',text:null};return;}
    try{pdf=await nativePdf(join(dir,'pdf-input.svg'),join(dir,name+'.pdf'),args);r.artifacts.pdf=name+'.pdf';}catch(e){pdf={status:'blocked',reason:e.message,...errorInfo(e),text:null};throw e;}return;
   }
   if(command==='plugin:store|load')return 1;
   if(command==='plugin:store|get')return [null,false];
   if(command.startsWith('plugin:store|'))return command.endsWith('|entries')?[]:null;
   if(command.startsWith('plugin:event|'))return 1;
   throw Error('未预期 IPC，拒绝静默放行 '+command);
  });
  await page.addInitScript(()=>{window.__TAURI_INTERNALS__={invoke:(cmd,args)=>window.p12Invoke(cmd,args),transformCallback:()=>1,metadata:{currentWindow:{label:'qa'},currentWebview:{label:'qa'}}};});
  const ready=await step(r,'启动浏览器',async()=>{await page.goto(origin+'/'+relative(ROOT,html).replaceAll('\\','/'),{timeout:180000});await page.waitForFunction(()=>window.p12real?.ready,{},{timeout:30000});return true;});
  if(ready){
   const setup=await step(r,'载入夹具',async()=>page.evaluate(o=>window.p12real.setup(o),{src:options.dryRun?'':'data:image/png;base64,'+(await readFile(options.image)).toString('base64'),scenario:name,dryRun:options.dryRun}));
   if(setup){
    r.inputSize=setup.size;report.inputHash=options.dryRun?'synthetic':hash(await readFile(options.image));
    r.fonts=await step(r,'本机字体清单',()=>page.evaluate(()=>window.p12real.fonts()));
    if(!report.sourceOcr)report.sourceOcr=await step(r,'总稿独立 OCR',()=>page.evaluate(src=>window.p12real.scan(src),setup.src));
    r.sourceOcr=report.sourceOcr;
    for(const target of TARGETS)addCheck(r,'原图 OCR 检出 '+target,!!r.sourceOcr&&copyFound(r.sourceOcr,target));
    r.ocr=await step(r,'开启 OCR 并合并',()=>page.evaluate(()=>window.p12real.enable()));
    const converted=r.ocr?.afterMerge.flatMap(i=>i.texts)??[],original=r.ocr?.beforeMerge.flatMap(i=>i.texts)??[];
    r.authorizedTextRows=await page.evaluate(()=>window.p12real.authorizedTextRows());
    r.selectedFonts=converted.map(fontSummary);r.warnings.push(...(r.ocr?.beforeMerge??[]).flatMap(i=>i.ocrError?[i.ocrError]:[]));
    addCheck(r,'合并后文字范围有效',!!r.ocr&&r.ocr.afterMerge.every(i=>i.textMode!=='editable'||i.stateActive));
    // P17：重复行 = 同文且同位（框 IoU≥0.5）；不同位置的同名文字（如两处「风格」）是合法的两行，不算重复。
    const boxIou=(a,b)=>{const x=Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0])),y=Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1])),i=x*y;return i/Math.max(1,a[2]*a[3]+b[2]*b[3]-i);};
    // P18：两次 OCR 对同一行读法不同时，产品按校对/置信度/裁切仲裁并记录 partsOcrConflict（界面可见、可一键改用另一份）。
    // 同位置（框 IoU≥0.5）且仲裁记录里含原读法的行算保留，不算丢失；仲裁结果单列在 arbitrated 里，不放宽「丢行」判定。
    const arbitratedFor=t=>converted.find(c=>c.partsOcrConflict&&boxIou(c.sourceBox,t.sourceBox)>=.5&&[c.partsOcrConflict.previous?.confirmedText,c.partsOcrConflict.incoming?.confirmedText].some(x=>normal(x??'')===normal(t.confirmedText)));
    const missing=original.filter(t=>!converted.some(c=>normal(c.confirmedText).includes(normal(t.confirmedText)))&&!arbitratedFor(t));
    const arbitrated=original.filter(t=>!converted.some(c=>normal(c.confirmedText).includes(normal(t.confirmedText)))&&arbitratedFor(t)).map(t=>({before:t.confirmedText,after:arbitratedFor(t).confirmedText,reason:arbitratedFor(t).partsOcrConflict.reason}));
    const duplicateRows=converted.filter((t,n)=>converted.some((c,k)=>k<n&&normal(c.confirmedText)===normal(t.confirmedText)&&boxIou(c.sourceBox,t.sourceBox)>=.5));
    r.mergeTextIntegrity={before:original.map(t=>t.confirmedText),after:converted.map(t=>t.confirmedText),missing:missing.map(t=>({id:t.id,text:t.confirmedText,box:t.sourceBox})),arbitrated,duplicates:duplicateRows.map(t=>({id:t.id,text:t.confirmedText,box:t.sourceBox}))};
    addCheck(r,'合并不丢已识别文字（允许截断行接回）',!!r.ocr&&missing.length===0,r.mergeTextIntegrity);
    addCheck(r,'合并后无完全重复文字行',!!r.ocr&&duplicateRows.length===0,r.mergeTextIntegrity.duplicates);
    const redraw=await step(r,name==='uncooperative'?'不听话模型：带字原图与一次局部去字':'听话模型：按图2标注去字并自动采用',()=>page.evaluate(()=>window.p12real.redraw()));
    if(redraw){
     r.redraw={...redraw,before:undefined,after:undefined,modelInput:undefined,annotation:undefined,candidate:undefined};r.autoAdopted=redraw.autoAdopted;if(redraw.result.textCheckError)r.warnings.push(redraw.result.textCheckError);
     await png(join(dir,'before.png'),redraw.before);await png(join(dir,'after.png'),redraw.after);r.artifacts.before='before.png';r.artifacts.after='after.png';
     await png(join(dir,'model-input.png'),redraw.modelInput);r.artifacts.modelInput='model-input.png';
     if(redraw.annotation){await png(join(dir,'annotation.png'),redraw.annotation);r.artifacts.annotation='annotation.png';}
     const first=redraw.modelCalls[0],reference=first?.reference,prompt=first?.prompt??'';
     addCheck(r,'图1为未改动的原图裁片',redraw.sourceUnchanged,{changed:redraw.sourcePixelChanges});
     addCheck(r,'图2为同尺寸半透明红色文字标注',first?.referenceCount===2&&!first.hasMask&&reference?.markedPixels>0&&reference.redTintPixels===reference.markedPixels,reference);
     addCheck(r,'提示词遵循图1原图与图2标注去字契约',/图1.*原始裁片/.test(prompt)&&/图2.*半透明红色.*标注/.test(prompt)&&/区域以外.*图1/.test(prompt)&&/标记颜色.*不能画进/.test(prompt)&&/可编辑文字层回填/.test(prompt)&&converted.every(t=>prompt.includes(JSON.stringify(t.confirmedText.trim()))),{prompt});
     if(name==='uncooperative'){
      r.afterOcr=await step(r,'不听话结果独立 OCR',()=>page.evaluate(src=>window.p12real.scan(src),redraw.after));
      for(const target of TARGETS)addCheck(r,'不听话模型仍返回原文 '+target,!!r.afterOcr&&copyFound(r.afterOcr,target));
      addCheck(r,'大残字只追加一次模型局部去字',redraw.result.textRemoval?.coverage>.04&&redraw.result.textRemoval.extraCalls===1&&redraw.callsBeforeRecheck===2&&redraw.modelCalls.length===2&&redraw.automaticRechecks===2,{coverage:redraw.result.textRemoval?.coverage,extraCalls:redraw.result.textRemoval?.extraCalls,callsBeforeRecheck:redraw.callsBeforeRecheck,callsAfterRecheck:redraw.modelCalls.length,automaticRechecks:redraw.automaticRechecks});
      const totals=redraw.usage.reduce((a,row)=>({calls:a.calls+row.calls,images:a.images+row.images,fails:a.fails+row.fails}),{calls:0,images:0,fails:0});
      addCheck(r,'绘画桩次数与用量记录均为2',redraw.modelCalls.length===2&&redraw.usage.length===1&&totals.calls===2&&totals.images===2&&totals.fails===0,{totals,rows:redraw.usage});
      const extra=redraw.modelCalls[1];
      addCheck(r,'额外局部去字沿用同模型与原生蒙版',extra?.cardId===first?.cardId&&extra?.model===first?.model&&extra?.hasMask&&extra.referenceCount===1,{first,extra});
      addCheck(r,'候选保留待审阅且不自动采用',redraw.candidatePresent&&!redraw.candidateAdopted&&!redraw.autoAdopted,{candidatePresent:redraw.candidatePresent,candidateAdopted:redraw.candidateAdopted,residuals:redraw.candidateResiduals,report:redraw.result.textRemoval});
      if(redraw.candidate){await png(join(dir,'candidate.png'),redraw.candidate);r.artifacts.candidate='candidate.png';}
      const preserved=await step(r,'待审阅期间保留高清底板',()=>page.evaluate(a=>window.p12real.pixels(a),{before:redraw.before,after:redraw.after,boxes:[],channelTolerance:CHANNEL_TOLERANCE}));
      if(preserved)addCheck(r,'未采用候选时底板像素不变',preserved.changed===0,{changed:preserved.changed,maxDelta:preserved.maxOutsideDelta});
      const visible=await step(r,'实际去字浮层显示失败原因或模糊提示',async()=>{
       await page.addStyleTag({content:(await Promise.all(['src/styles/theme.css','src/styles/base.css','src/modules/canvas/quickElements.css'].map(p=>readFile(join(ROOT,p),'utf8')))).join('\n')});
       await page.evaluate(async()=>{document.documentElement.dataset.theme='light';await window.p12real.showRepairStatus();});await page.getByRole('button',{name:'去字方式与质量',exact:true}).click();
       // P18-W7：该说明含「残字补救」下拉，已从悬停提示改为点击浮层（PopLayer），按浮层定位。
       const tip=page.locator('.pop-layer').last();await tip.waitFor({state:'visible'});const content=await tip.innerText();
       await page.locator('.pop-layer').last().evaluate(async element=>{await Promise.all(element.getAnimations().map(animation=>animation.finished));});
       await tip.screenshot({path:join(dir,'review-status.png')});r.artifacts.reviewStatus='review-status.png';
       return {content,visible:await tip.isVisible(),messageVisible:!!redraw.result.textRemoval?.message&&await tip.getByText(redraw.result.textRemoval.message,{exact:true}).isVisible()};
      });
      r.reviewStatus=visible;addCheck(r,'失败原因或模糊提示可见',!!visible?.visible&&!!visible.messageVisible&&/仍有文字|未完成|可能模糊/.test(visible.content),visible);
     }else{
     r.beforeOcr=await step(r,'去字前独立 OCR',()=>page.evaluate(src=>window.p12real.scan(src),redraw.before));
     r.afterOcr=await step(r,'去字后独立 OCR',()=>page.evaluate(src=>window.p12real.scan(src),redraw.after));
     r.residuals={before:r.beforeOcr?classify(r.beforeOcr,converted):null,after:r.afterOcr?classify(r.afterOcr,converted):null};
     r.unknownAfterOcr=r.residuals.after?.unknown??[];if(r.unknownAfterOcr.length){report.unknownAfterOcr.push({scenario:name,hits:r.unknownAfterOcr});console.error('【去字后未知 OCR】'+name+' '+JSON.stringify(r.unknownAfterOcr));}
     // P17 诊断：总稿 OCR 不是去字授权；ignored/dismissed 及部件外行不应要求被清除，浅字深底也按局部对比数墨迹。
     r.cleanPixels=await step(r,'授权行框内对比墨迹比例',()=>page.evaluate(a=>window.p12real.cleanMetrics(a),{before:setup.src,after:redraw.after,rows:r.authorizedTextRows,darkMaximum:DARK_PIXEL_MAX_LUMINANCE,alphaMinimum:DARK_PIXEL_MIN_ALPHA}));
     addCheck(r,'原文字区域对比墨迹相对原图低于门槛',!!r.cleanPixels?.length&&r.cleanPixels.every(m=>m.remainingRatio!==null&&m.remainingRatio<MAX_REMAINING_DARK_RATIO),{maximum:MAX_REMAINING_DARK_RATIO,rows:r.cleanPixels});
     for(const target of TARGETS)addCheck(r,'去字后残字清零 '+target,!!r.afterOcr&&!copyFound(r.afterOcr,target));
     addCheck(r,'自动采用清底候选',redraw.autoAdopted);addCheck(r,'仅一次绘画桩且原始返回保留',redraw.modelCalls.length===1&&redraw.result.rawPreserved);
     // P17：合并补行会改变授权框（旧框漏掉「填充：100%」下沿及补回的完整行）；用本次重绘实际收到的 texts，外扩与零容差均不变。
     const boxes=r.authorizedTextRows.map(t=>t.box);
     const pixels=await step(r,'像素差异与框外保护',()=>page.evaluate(a=>window.p12real.pixels(a),{before:redraw.before,after:redraw.after,boxes,channelTolerance:CHANNEL_TOLERANCE,boxPaddingFraction:BOX_PADDING_FRACTION,boxPaddingMinimum:BOX_PADDING_MINIMUM,boxRasterEdge:BOX_RASTER_EDGE}));
     if(pixels){await png(join(dir,'diff.png'),pixels.diff);r.pixels={...pixels,diff:undefined};r.artifacts.diff='diff.png';addCheck(r,'底板像素确实改变',pixels.changed>0);addCheck(r,'授权文字框外像素不变',pixels.outsidePixels>0&&pixels.outsideChanged===0,r.pixels);}
     const preview=await step(r,'④预览',()=>page.evaluate(()=>window.p12real.preview()));
     if(preview){
      await png(join(dir,'layers.png'),preview.preview);r.artifacts.layers='layers.png';r.warnings.push(...Object.values(preview.warnings??{}));r.prepared=preview.snapshot;r.selectedFontsAfterPreparation=preview.snapshot.flatMap(i=>i.texts).map(fontSummary);
      r.textInk=await step(r,'最终与原稿实际墨迹框 IoU / 中心偏移',()=>page.evaluate(a=>window.p12real.inkMetrics(a),{rows:r.sourceOcr??[],darkMaximum:DARK_PIXEL_MAX_LUMINANCE,alphaMinimum:DARK_PIXEL_MIN_ALPHA}));
      // P17：只评估④实际输出的原生文字；位图兜底、隐藏行及派生去重后未渲染的行不充当失败墨迹。
      addCheck(r,'每条最终文字墨迹占满原位置',!!r.textInk?.length&&r.textInk.length===preview.nativeTextCount&&r.textInk.every(m=>m.iou>=MIN_TEXT_INK_IOU),{minimum:MIN_TEXT_INK_IOU,nativeTextCount:preview.nativeTextCount,rows:r.textInk});
      addCheck(r,'每条最终文字墨迹中心偏移不超过原稿墨迹短边比例',!!r.textInk?.length&&r.textInk.length===preview.nativeTextCount&&r.textInk.every(m=>Number.isFinite(m.centerOffsetRatio)&&m.centerOffsetRatio<=MAX_TEXT_INK_CENTER_OFFSET_RATIO),{maximum:MAX_TEXT_INK_CENTER_OFFSET_RATIO,nativeTextCount:preview.nativeTextCount,rows:r.textInk});
      if(options.dryRun){
       const paddedRows=(r.sourceOcr??[]).map(row=>({...row,box:[row.box[0],row.box[1]-8,row.box[2],row.box[3]+16]}));
       const padded=await step(r,'OCR 行框留白对照',()=>page.evaluate(a=>window.p12real.inkMetrics(a),{rows:paddedRows,darkMaximum:DARK_PIXEL_MAX_LUMINANCE,alphaMinimum:DARK_PIXEL_MIN_ALPHA}));
       addCheck(r,'OCR 行框留白不改变原稿墨迹目标',!!padded?.length&&padded.length===r.textInk?.length&&padded.every((m,n)=>JSON.stringify(m.target)===JSON.stringify(r.textInk[n].target)),{rows:padded});
       if(name!=='single'){
        const target='限定美好',before=original.filter(t=>normal(t.confirmedText)===normal(target)),after=r.textInk?.filter(m=>normal(m.text)===normal(target))??[],texts=converted.filter(t=>normal(t.confirmedText)===normal(target));
        const metrics={rows:r.sourceOcr??[],darkMaximum:DARK_PIXEL_MAX_LUMINANCE,alphaMinimum:DARK_PIXEL_MIN_ALPHA,fonts:r.fonts};
        const old=await step(r,'截短旧几何墨迹对照',()=>page.evaluate(a=>window.p12real.dryGeometryInkMetrics(a),{...metrics,texts:before}));
        const shifted=await step(r,'中心偏移单独拒绝对照',()=>page.evaluate(a=>window.p12real.dryGeometryInkMetrics(a),{...metrics,texts,shiftX:Math.min(...(after[0]?.sourceInk?.slice(2)??[0]))*.30}));
        r.inkGeometryRegression={sourceBoxes:before.map(t=>t.sourceBox),before:old,after,shifted};
        addCheck(r,'截短旧几何不能通过墨迹双门槛',!!old?.length&&old.length===after.length&&old.every(m=>!inkAligned(m)),r.inkGeometryRegression);
        addCheck(r,'完整新几何通过墨迹双门槛',after.length>0&&after.every(inkAligned),{rows:after});
        addCheck(r,'IoU 达标但中心偏移超限仍拒绝',!!shifted?.length&&shifted.every(m=>m.iou>=MIN_TEXT_INK_IOU&&Number.isFinite(m.centerOffsetRatio)&&m.centerOffsetRatio>MAX_TEXT_INK_CENTER_OFFSET_RATIO&&!inkAligned(m)),{rows:shifted});
       }
      }
      if(preview.bitmap){const exportedPixels=await step(r,'实际导出底板使用清底像素',()=>page.evaluate(a=>window.p12real.pixels(a),{before:redraw.after,after:preview.bitmap,boxes:[],channelTolerance:CHANNEL_TOLERANCE,boxPaddingFraction:BOX_PADDING_FRACTION,boxPaddingMinimum:BOX_PADDING_MINIMUM,boxRasterEdge:BOX_RASTER_EDGE}));if(exportedPixels)addCheck(r,'实际导出底板等于去字后的像素',exportedPixels.changed===0);}
     }
     for(const format of ['psd','svg','pdf']){
      const exported=await step(r,'导出 '+format,()=>page.evaluate(f=>window.p12real.export(f),format));
      if(format==='pdf')continue;
      if(!exported){addCheck(r,format+' 已输出',false);continue;}
      const bytes=Buffer.from(exported.base64,'base64');await writeFile(join(dir,name+'.'+format),bytes);r.artifacts[format]=name+'.'+format;
      if(format==='psd'){
       const psd=require('ag-psd').readPsd(bytes,{skipCompositeImageData:true,skipLayerImageData:true});
       const tree=layers=>(layers??[]).map((l,order)=>({name:l.name,order,hidden:!!l.hidden,nativeText:!!l.text,text:l.text?.text,font:l.text?.style?.font,fontRuns:l.text?.styleRuns?.map(run=>({text:run.length,font:run.style?.font})),children:l.children?tree(l.children):undefined}));r.psd={width:psd.width,height:psd.height,order:'底→顶',layers:tree(psd.children)};
       const groups=r.psd.layers.filter(l=>l.children),texts=groups.flatMap(g=>g.children.filter(c=>c.nativeText));
       addCheck(r,'PSD 构件组含底板和原生文字',groups.some(g=>g.children.some(c=>!c.nativeText&&!c.children)&&g.children.some(c=>c.nativeText)));
       for(const target of TARGETS)addCheck(r,'PSD 原生文字含 '+target,copyFound(texts,target));
      }else{r.svgTexts=await page.evaluate(s=>window.p12real.svgTexts(s),bytes.toString('utf8'));for(const target of TARGETS)addCheck(r,'SVG 原生文字含 '+target,copyFound(r.svgTexts,target));}
     }
     r.pdf=pdf??{status:'blocked',reason:'产品未提交 PDF 转换'};
     if(options.dryRun)r.checks.push({name:'PDF 可检索文字',status:'simulated',detail:r.pdf});
     else addCheck(r,'PDF 可检索至少一条原生文字',r.pdf.status==='completed'&&original.some(t=>normal(r.pdf.text).includes(normal(t.confirmedText))),r.pdf);
     if(r.afterOcr&&r.residuals.after.unknown.length)r.warnings.push('去字后仍有未知 OCR 文案，参见 residuals.after.unknown');
     }
    }
   }
  }
  r.status=r.errors.length||r.checks.some(c=>c.status==='failed')?'failed':options.dryRun?'simulated':'passed';
  await writeFile(join(dir,'report.json'),JSON.stringify(r,null,2));await saveReport();await page.close();
 }
 // 主场景共用原有阈值；不听话模型单独验证计费上限、待审阅候选及可见提示。dry-run 仅替换引擎与 PDF 边界。
 report.dryRunHarnessPassed=options.dryRun&&report.scenarios.length===options.scenarios.length&&report.scenarios.every(s=>s.errors.length===0&&(s.name==='text-only'?report.textOnlyScenario?.exitCode===0:(s.name==='uncooperative'?['before','after','candidate','modelInput','annotation','reviewStatus']:['before','after','diff','layers','psd','svg','modelInput','annotation']).every(a=>s.artifacts[a]))&&s.checks.every(c=>c.status!=='failed'))&&report.browserErrors.length===0&&report.blockedRequests.length===0;
 report.acceptancePassed=!options.dryRun&&report.scenarios.length===options.scenarios.length&&report.scenarios.every(s=>s.status==='passed')&&report.browserErrors.length===0&&report.blockedRequests.length===0;
 process.exitCode=(options.dryRun?report.dryRunHarnessPassed:report.acceptancePassed)?0:1;
}catch(e){report.fatal=errorInfo(e);process.exitCode=1;console.error(e.message);}
finally{
 await browser?.close();await server?.close();report.finishedAt=new Date().toISOString();report.exitCode=process.exitCode??0;await saveReport();
 console.log(JSON.stringify({report:join(options.out,'report.json'),dryRun:options.dryRun,dryRunHarnessPassed:report.dryRunHarnessPassed,acceptancePassed:report.acceptancePassed,unknownAfterOcr:report.unknownAfterOcr,scenarios:report.scenarios.map(s=>({name:s.name,status:s.status,failed:s.checks.filter(c=>c.status==='failed').map(c=>c.name),errors:s.errors.map(e=>e.stage+': '+e.message)})),fatal:report.fatal,exitCode:report.exitCode},null,2));
}
