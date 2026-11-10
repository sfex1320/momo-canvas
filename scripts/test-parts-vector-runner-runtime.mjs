/** P11-W4：真实智能矢量 runner 的拆件冻结版本、PNG校验、CAS、采用与迟到拒绝。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {createServer} from './qa/p13-integ-vite.mjs';

const cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p11-w4'),dir=join(cache,'runner-runtime'),evidence=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-vector-runner-runtime");
for(const key of ['TEMP','TMP','TMPDIR'])assert.equal(resolve(process.env[key]??''),cache,`${key} 必须显式指向本轮 G 盘缓存`);
assert.match(cache,/^G:/i);assert.ok(process.env.MOMO_QA_NODE_MODULES,'必须使用既有 QA 依赖，不安装依赖');
await mkdir(dir,{recursive:true});await mkdir(evidence,{recursive:true});
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const result={scope:'真实 vectorRebuild/runner.ts、store、PNG渲染/校验、normalize candidate、apply；仅 smartNative 计算与桌面IPC/磁盘隔离。无模型、原生MOMO或真实磁盘导出，无截图',checks:[],errors:[],blocked:[],consoleErrors:[]};
const nativeStub=`
import {fetchBytes} from '/src/core/services/assetFiles';import {sha256Hex} from '/src/core/vectorRebuild/hash';
export {smartVectorReport} from '/src/core/vectorRebuild/smartNative.ts?runner-native-report';
export async function prepareSmartVectorInput(src,config){
 const q=window.runnerQA,{bytes}=await fetchBytes(src),hash=await sha256Hex(bytes);
 if(!bytes.length||hash!==q.expectedHash)throw Error('隔离计算准备时真实源字节SHA不符');
 q.prepares.push({srcMatches:src===q.bitmap,bytes:bytes.length,hash,expected:q.expectedHash,jobRevision:q.job().revision,logicalRevision:q.store.nodeRevision(q.store.currentMainImage(q.target).node)});
 return{bytes:bytes.slice(),sourceBytes:bytes.slice(),usedGuide:false,preset:config.preset==='auto'?'poster':config.preset,autoNote:'离线计算夹具'};
}
export async function invokeSmartVector(taskId,outPath,config,input){
 const q=window.runnerQA,hash=await sha256Hex(input.sourceBytes);
 if(hash!==q.expectedHash||await sha256Hex(input.bytes)!==hash)throw Error('隔离计算接收的真实字节与冻结SHA不符');
 const row={taskId,outPath,bytes:input.bytes.length,hash,released:!q.hold};q.nativeCalls.push(row);
 if(q.hold)await new Promise(resolve=>row.release=()=>{row.released=true;delete row.release;resolve();});
 window.runnerIPC.files[outPath]=Array.from(new TextEncoder().encode(q.svg));
 return{svgPath:outPath,svg:q.svg,width:200,height:100,pathCount:1,shapeCount:1,elapsedMs:1,candidates:1,anchors:4,anchorBudget:32,score:1,selected:'fixture',hint:null,qualityPassed:true,rmse:0,edgeIou:1,alphaIou:1};
}
`;
const source=`
import * as core from '/src/core/vectorRebuild';import * as store from '/src/core/vectorRebuild/store';
import {useBoard} from '/src/core/stores/boardStore';import {useRunTasks} from '/src/core/runControl';import {editQuickElements} from '/src/core/quickElements';
import {quickElementFingerprint,quickElementReady} from '/src/core/quickElementRules';
const q=window.runnerQA={core,store,useBoard,useRunTasks,prepares:[],nativeCalls:[],progress:[],serial:0,hold:false};
function image(color){const c=document.createElement('canvas');c.width=200;c.height=100;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(20,15,160,70);return c.toDataURL();}
q.bitmap=image('#3578a6');q.alternate=image('#bd6a32');q.sheet=image('#f4eadc');
q.svg='<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><path fill="#20815b" d="M20 15H180V85H20Z"/></svg>';
q.target=store.partVectorTargetId('source','A');q.job=()=>useBoard.getState().nodes.find(n=>n.id==='source').data.quickElementJob;q.item=()=>q.job().items[0];
q.snapshot=()=>{const j=q.job(),i=q.item(),d=i.vectorRebuild;return{src:i.result.src,fingerprint:i.result.inputFingerprint,calculatedFingerprint:quickElementFingerprint(j,i),ready:quickElementReady(j,i),jobRevision:j.revision,logicalRevision:store.nodeRevision(store.currentMainImage(q.target).node),draft:d?{id:d.id,execution:d.execution,attachment:d.attachment,operationRevision:d.operationRevision,candidates:d.candidates.length,sourceRevision:d.source.revision,hostRevision:d.host?.revision,partsTarget:d.partsTarget}:null};};
q.reset=()=>{q.prepares=[];q.nativeCalls=[];q.progress=[];q.hold=false;q.outcome=null;
const j={version:1,id:'runner-job-'+(++q.serial),boardId:'runner-board',sourceNodeId:'source',sourceSrc:q.sheet,sourceSize:{width:200,height:100},requirements:'',revision:0,config:{resolution:'original',quality:'auto',view:'original'},items:[]};
const item={id:'A',name:'矢量冻结验收件',role:'decoration',description:'保持原形',selected:true,status:'done',box:[0,0,1,1]};item.result={src:q.bitmap,rawSrc:q.bitmap,width:200,height:100,alpha:{kind:'transparent',message:'透明',transparentFraction:.44,visibleFraction:.56},method:'redraw',meetsTarget:true,inputFingerprint:quickElementFingerprint(j,item)};j.items=[item];
const nodes=[{id:'source',type:'image',position:{x:0,y:0},data:{src:q.sheet,name:'真实runner隔离总稿',status:'done',quickElementJob:j}}];
useBoard.setState({activeId:j.boardId,loaded:false,nodes,edges:[],boards:{[j.boardId]:{meta:{id:j.boardId,name:'真实runner隔离',createdAt:1,updatedAt:1},nodes,edges:[]}},archived:{}});return q.snapshot();};
q.open=async()=>{const opened=await core.openVectorRebuild(q.target);const saved=core.saveVectorRebuild({...opened,config:{...opened.config,engine:'smart-vector',protectDetails:false,lockedPalette:[],outputBackground:'preserve'}});q.expectedHash=saved.source.hash;return saved;};
q.start=(draft,hold=false)=>{q.hold=hold;q.outcome=null;q.beforeRun=q.snapshot();q.pending=core.runVectorRebuild(draft,m=>q.progress.push(m)).then(d=>({resolved:true,execution:d.execution,candidates:d.candidates.length,error:d.error}),e=>({resolved:false,error:String(e.message??e)})).then(value=>(q.outcome=value,value));};
q.release=()=>{for(const call of q.nativeCalls)call.release?.();};
q.replaceResult=()=>editQuickElements(q.job(),{items:q.job().items.map(i=>({...i,result:{...i.result,src:q.alternate,rawSrc:q.alternate}}))});
q.inspectCandidate=async()=>{const d=q.item().vectorRebuild,c=d.candidates.find(c=>c.id===d.selectedCandidateId);if(!c)throw Error('真实runner没有保存候选');const probe=await store.probeVectorAsset(c.preview,0),im=new Image();im.src=c.preview;await im.decode();const cv=document.createElement('canvas');cv.width=im.naturalWidth;cv.height=im.naturalHeight;const x=cv.getContext('2d');x.drawImage(im,0,0);return{engine:c.engine,svg:c.svg,previewHash:c.previewHash,actualHash:probe.hash,png:[137,80,78,71,13,10,26,10].every((v,i)=>probe.bytes[i]===v),width:probe.width,height:probe.height,pixel:Array.from(x.getImageData(100,50,1,1).data),smartReport:!!c.smartReport,parametersEngine:c.parameters?.engine};};
q.reset();q.ready=true;
`;
await writeFile(join(dir,'fixture.ts'),source);await writeFile(join(dir,'index.html'),'<!doctype html><html><head><meta charset="utf-8"></head><body><script type="module" src="./fixture.ts"></script></body></html>');
const plugin={name:'runner-smart-native-only',enforce:'pre',load(id){if(!id.includes('runner-native-report')&&id.replaceAll('\\','/').split('?')[0].endsWith('/src/core/vectorRebuild/smartNative.ts'))return nativeStub;}};
const include=['react','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','nanoid','ag-psd','jszip','@xyflow/react','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/api/event','@tauri-apps/plugin-dialog','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http'];
let server,context,page;
const check=async(name,fn)=>{try{result.checks.push({name,passed:true,detail:await fn()});console.log('通过：'+name);}catch(e){result.checks.push({name,passed:false,error:e.stack??String(e)});throw e;}};
try{
 server=await createServer({configFile:false,root:process.cwd(),cacheDir:join(dir,'vite-cache'),plugins:[plugin],esbuild:{jsx:'automatic'},optimizeDeps:{entries:[],noDiscovery:true,include},server:{host:'127.0.0.1',port:Number(process.env.MOMO_QA_PORT??1431),strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});await server.listen();
 context=await chromium.launchPersistentContext(join(dir,'chromium-profile'),{headless:true,viewport:{width:1000,height:700}});page=context.pages()[0]??await context.newPage();page.setDefaultTimeout(45000);
 page.on('pageerror',e=>result.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')result.consoleErrors.push(m.text());});
 await page.addInitScript(()=>{const ipc=window.runnerIPC={calls:[],files:{},removed:[],dirs:[],stores:{},nextRid:1};let callbackId=0;
 const dataUrl=path=>{const bytes=ipc.files[path];if(!bytes)throw Error('内存文件不存在：'+path);let binary='';for(let n=0;n<bytes.length;n+=32768)binary+=String.fromCharCode(...bytes.slice(n,n+32768));return 'data:'+(/\.svg$/i.test(path)?'image/svg+xml':/\.webp$/i.test(path)?'image/webp':'image/png')+';base64,'+btoa(binary);};
 window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'runner-qa'},currentWebview:{label:'runner-qa'}},convertFileSrc:dataUrl,transformCallback:()=>++callbackId,unregisterCallback:()=>{},invoke:async(cmd,args={},options={})=>{
  if(cmd==='plugin:fs|write_file'){const path=decodeURIComponent(options.headers.path);ipc.files[path]=Array.from(new Uint8Array(args));ipc.calls.push({cmd,path,size:ipc.files[path].length});return;}
  if(cmd==='plugin:fs|read_file'){if(!ipc.files[args.path])throw Error('内存文件不存在：'+args.path);return ipc.files[args.path];}
  if(cmd==='plugin:fs|remove'){ipc.removed.push(args.path);delete ipc.files[args.path];return;}
  if(cmd==='plugin:fs|exists')return !!ipc.files[args.path]||ipc.dirs.includes(args.path);
  if(cmd==='plugin:fs|mkdir'){ipc.dirs.push(args.path);return;}
  if(cmd==='plugin:path|join')return args.paths.join('/');if(cmd==='plugin:path|resolve_directory'||cmd==='app_data_dir')return 'G:/runner-qa/data';
  if(cmd==='vectorize_cancel'){ipc.calls.push({cmd,taskId:args.taskId});return;}
  if(cmd==='plugin:store|load'){const rid=ipc.nextRid++;ipc.stores[rid]=args.path;return rid;}
  if(cmd==='plugin:store|get')return [null,false];if(cmd.startsWith('plugin:store|'))return cmd.endsWith('|entries')?[]:null;
  if(cmd.startsWith('plugin:event|'))return 1;throw Error('真实runner测试禁止未声明IPC：'+cmd);
 }};});
 await page.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:'+Number(process.env.MOMO_QA_PORT??1431)+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():(result.blocked.push(r.request().url()),r.abort()));
 await page.goto('http://127.0.0.1:'+Number(process.env.MOMO_QA_PORT??1431)+'/'+relative(process.cwd(),join(dir,'index.html')).replaceAll('\\','/'),{timeout:180000});await page.waitForFunction(()=>window.runnerQA?.ready);

 await check('真实runner保存running使job版本增加后，冻结逻辑版本仍稳定并产出真实PNG',async()=>{const data=await page.evaluate(async()=>{const q=window.runnerQA;q.reset();const draft=await q.open();q.start(draft);const outcome=await q.pending;return{before:q.beforeRun,after:q.snapshot(),outcome,prepares:q.prepares,native:q.nativeCalls.map(({release,...v})=>v),candidate:outcome.execution==='done'?await q.inspectCandidate():null,progress:q.progress};});
  assert.equal(data.outcome.execution,'done',JSON.stringify(data));assert.equal(data.after.draft.execution,'done');assert.equal(data.after.draft.candidates,1);assert.ok(data.after.jobRevision>data.before.jobRevision);assert.equal(data.after.logicalRevision,data.before.logicalRevision);assert.equal(data.prepares.length,1);assert.ok(data.prepares[0].jobRevision>data.before.jobRevision);assert.equal(data.prepares[0].logicalRevision,data.before.logicalRevision);assert.equal(data.prepares[0].hash,data.prepares[0].expected);assert.equal(data.native[0].hash,data.prepares[0].hash);assert.equal(data.candidate.engine,'smart-vector');assert.equal(data.candidate.parametersEngine,'smart-vector');assert.equal(data.candidate.previewHash,data.candidate.actualHash);assert.equal(data.candidate.png,true);assert.deepEqual([data.candidate.width,data.candidate.height],[200,100]);assert.deepEqual(data.candidate.pixel,[32,129,91,255]);assert.equal(data.candidate.smartReport,true);assert.match(data.candidate.svg,/<path/);return{beforeJobRevision:data.before.jobRevision,afterJobRevision:data.after.jobRevision,frozenRevision:data.before.logicalRevision,afterLogicalRevision:data.after.logicalRevision,prepareByteCount:data.prepares[0].bytes,sourceHash:data.prepares[0].hash,previewHash:data.candidate.actualHash,pixel:data.candidate.pixel};});

 await check('真实runner候选经真实apply采用，原bitmap与就绪指纹不变',async()=>{const data=await page.evaluate(async()=>{const q=window.runnerQA,before=q.snapshot();await q.core.applyVectorRebuild(q.item().vectorRebuild);const after=q.snapshot();return{sameBitmap:before.src===after.src,sameFingerprint:before.fingerprint===after.fingerprint,sameCalculatedFingerprint:before.calculatedFingerprint===after.calculatedFingerprint,after,nodes:q.useBoard.getState().nodes.length};});assert.equal(data.sameBitmap,true);assert.equal(data.sameFingerprint,true);assert.equal(data.sameCalculatedFingerprint,true);assert.equal(data.after.ready,true);assert.equal(data.after.draft.attachment,'applied');assert.equal(data.nodes,1);return{sameBitmap:true,sameFingerprint:true,ready:true,attachment:'applied',nodes:1};});

 await check('真实runner取消后原生计算双即使迟到也不得挂接候选',async()=>{await page.evaluate(async()=>{const q=window.runnerQA;q.reset();q.start(await q.open(),true);});await page.waitForFunction(()=>window.runnerQA.nativeCalls.length===1);const data=await page.evaluate(async()=>{const q=window.runnerQA;q.core.cancelVectorRebuild(q.item().vectorRebuild);q.release();const outcome=await q.pending;return{outcome,after:q.snapshot(),sameBitmap:q.item().result.src===q.bitmap,cancelCommands:window.runnerIPC.calls.filter(c=>c.cmd==='vectorize_cancel').length,nativeReturned:q.nativeCalls[0].released};});assert.notEqual(data.outcome.execution,'done');assert.equal(data.after.draft.candidates,0);assert.equal(data.after.draft.execution,'canceled');assert.equal(data.sameBitmap,true);assert.equal(data.after.ready,true);assert.ok(data.cancelCommands>=1);assert.equal(data.nativeReturned,true);return{outcome:data.outcome,execution:data.after.draft.execution,candidates:0,cancelCommands:data.cancelCommands,lateNativeReturned:true};});

 await check('真实runner运行中换result，迟到原生结果被拒绝且新bitmap保持',async()=>{await page.evaluate(async()=>{const q=window.runnerQA;q.reset();q.start(await q.open(),true);});await page.waitForFunction(()=>window.runnerQA.nativeCalls.length===1);const data=await page.evaluate(async()=>{const q=window.runnerQA;q.replaceResult();q.release();const outcome=await q.pending;return{outcome,candidates:q.item().vectorRebuild?.candidates.length??0,newBitmap:q.item().result.src===q.alternate,newRaw:q.item().result.rawSrc===q.alternate,nativeReturned:q.nativeCalls[0].released,taskCount:Object.keys(q.useRunTasks.getState().tasks).length};});assert.notEqual(data.outcome.execution,'done');assert.equal(data.candidates,0);assert.equal(data.newBitmap,true);assert.equal(data.newRaw,true);assert.equal(data.nativeReturned,true);assert.equal(data.taskCount,0);return data;});
 assert.deepEqual(result.errors,[]);assert.deepEqual(result.blocked,[]);assert.deepEqual(result.consoleErrors,[]);result.passed=true;
}catch(e){result.passed=false;result.failure=e.stack??String(e);process.exitCode=1;console.error(result.failure);if(page)result.failureState=await page.evaluate(()=>{const q=window.runnerQA;if(!q)return null;const d=q.item()?.vectorRebuild;return{outcome:q.outcome,progress:q.progress,prepares:q.prepares,native:q.nativeCalls.map(({release,...v})=>v),draft:d?{execution:d.execution,error:d.error,operationRevision:d.operationRevision,candidates:d.candidates.length,partsTarget:d.partsTarget}:null,ipcCalls:window.runnerIPC?.calls};}).catch(()=>null);}
finally{if(context)await context.close();if(server)await server.close();result.finishedAt=new Date().toISOString();result.environment={node:process.version,port:Number(process.env.MOMO_QA_PORT??1431),TEMP:process.env.TEMP,TMP:process.env.TMP,TMPDIR:process.env.TMPDIR,browserProfile:join(dir,'chromium-profile'),offline:true};result.sourceHashes={};
 for(const file of ['scripts/test-parts-vector-runner-runtime.mjs','src/core/vectorRebuild/runner.ts','src/core/vectorRebuild/smartNative.ts','src/core/vectorRebuild/store.ts','src/core/vectorRebuild/apply.ts','src/core/vectorRebuild/draft.ts','src/core/services/assetFiles.ts','src/core/quickElementRules.ts'])result.sourceHashes[file]=createHash('sha256').update(await readFile(file)).digest('hex');
 await writeFile(join(evidence,'runner-runtime.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));}
