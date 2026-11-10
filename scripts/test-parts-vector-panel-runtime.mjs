/** P11-W4：真实拆件/矢量面板、store、apply、组装与导出；仅隔离桌面 IPC 和矢量计算。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {createServer} from './qa/p13-integ-vite.mjs';

const cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p11-w4');
const dir=join(cache,'panel-runtime');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-vector-panel-runtime");
for(const key of ['TEMP','TMP','TMPDIR'])assert.equal(resolve(process.env[key]??''),cache,`${key} 必须显式指向本轮 G 盘缓存`);
assert.match(cache,/^G:/i);
await mkdir(dir,{recursive:true});await mkdir(evidence,{recursive:true});
const require=createRequire(import.meta.url);
assert.ok(process.env.MOMO_QA_NODE_MODULES,'必须显式指定已有 QA 依赖，不安装依赖');
const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const result={scope:'真实 UI / store / open / apply / partsAssembly，矢量计算与桌面 IPC 隔离；非真实模型、原生 MOMO 或原生 PDF 文件验收',checks:[],screenshots:[],errors:[],blocked:[],consoleErrors:[]};

// 此双只替代计算及其等待通道；每次提交仍使用产品的探测、CAS、保存与源守卫。
const runner=`
import {saveVectorDraft,requireActiveDraft,probeVectorSource,assertHostProbe,readVectorDraft,sha256Hex} from '/src/core/vectorRebuild/store';
const pending=new Map();
export const isVectorRebuildRunning=id=>pending.has(id);
export const cancelVectorRebuild=d=>pending.get(d.id)?.abort();
export async function runVectorRebuild(draft,progress,signal){
 const q=window.panelQA,ctrl=new AbortController();pending.get(draft.id)?.abort();pending.set(draft.id,ctrl);
 const abort=()=>ctrl.abort();signal?.addEventListener('abort',abort,{once:true});
 const active=()=>{signal?.throwIfAborted();ctrl.signal.throwIfAborted();requireActiveDraft(current);};
 let current=draft;
 const record={draftId:draft.id,nodeId:draft.nodeId,startedAt:Date.now(),released:!q.hold,done:false};q.runs.push(record);
 progress('离线隔离计算，等待放行');
 try {
  current=saveVectorDraft({...draft,execution:'running',error:undefined});
  if(q.hold)await new Promise((resolve,reject)=>{record.release=resolve;const cancel=()=>reject(Error('已取消隔离计算'));ctrl.signal.addEventListener('abort',cancel,{once:true});if(ctrl.signal.aborted)cancel();});
  active();const node=requireActiveDraft(current),probe=await probeVectorSource(node,ctrl.signal);active();assertHostProbe(current,probe);
  const png=q.preview,bytes=new Uint8Array(await(await fetch(png)).arrayBuffer()),hash=await sha256Hex(bytes);active();
  const candidate={id:'panel-candidate-'+q.runs.length,engine:'smart-vector',engineVersion:'offline-panel-fixture',svg:q.svg,preview:png,previewHash:hash,width:200,height:100,elapsedMs:1,objects:[{id:'shape',name:'隔离图形',type:'path',path:'M20 15H180V85H20Z',fill:'#20815b'}],objectsTruncated:false,quality:{status:'NEEDS_REVIEW',profile:'offline-panel-fixture',issues:[]}};
  current=saveVectorDraft({...current,execution:'done',selectedCandidateId:candidate.id,candidates:[...current.candidates,candidate]});record.done=true;return current;
 }catch(error){record.error=String(error.message??error);try{const n=requireActiveDraft(current),authority=readVectorDraft(n);current=saveVectorDraft({...authority,execution:ctrl.signal.aborted||signal?.aborted?'canceled':'failed',error:record.error});}catch{ /* 失效草稿禁止回写。 */ }throw error;
 }finally{record.finishedAt=Date.now();delete record.release;if(pending.get(draft.id)===ctrl)pending.delete(draft.id);signal?.removeEventListener('abort',abort);}
}
const unavailable=()=>Promise.reject(Error('本测试禁止模型、原生计算或 OCR'));
export const runVectorRebuildLocal=unavailable,prepareVectorReference=unavailable,analyzeVectorStructure=unavailable,analyzeVectorText=unavailable,runVectorReferenceRedraw=unavailable;
export const vectorTextFonts=async()=>[];
`;

const source=`
import React from 'react';import {createRoot} from 'react-dom/client';
import {useBoard} from '/src/core/stores/boardStore';import {useUi} from '/src/core/stores/uiStore';
import * as core from '/src/core/vectorRebuild';import * as store from '/src/core/vectorRebuild/store';import * as vector from '/src/core/partsVector';import * as assembly from '/src/core/partsAssembly';
import {editQuickElements} from '/src/core/quickElements';import {quickElementFingerprint,quickElementReady} from '/src/core/quickElementRules';
import {AssembleStep} from '/src/modules/canvas/parts/AssembleStep';import {VectorRebuildPanel} from '/src/modules/canvas/VectorRebuildPanel';
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';import '/src/modules/canvas/quickElements.css';
const q=window.panelQA={core,store,vector,assembly,useBoard,useUi,runs:[],hold:false,uiErrors:[],serial:0};
function image(w,h,color,inset=0){const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(inset,inset,w-inset*2,h-inset*2);return c.toDataURL();}
q.bitmap=image(200,100,'#3578a6',10);q.preview=(()=>{const c=document.createElement('canvas');c.width=200;c.height=100;const x=c.getContext('2d');x.fillStyle='#20815b';x.fillRect(20,15,160,70);return c.toDataURL();})();q.alternate=image(200,100,'#bd6a32',5);q.sheet=image(600,400,'#f4eadc');
q.svg='<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><path id="panel-fixture-vector" fill="#20815b" d="M20 15H180V85H20Z"/></svg>';
q.job=()=>useBoard.getState().nodes.find(n=>n.id==='source')?.data.quickElementJob;
q.item=()=>q.job().items[0];q.patch=p=>editQuickElements(q.job(),p);
q.snapshot=()=>{const j=q.job(),i=q.item();return{src:i.result.src,inputFingerprint:i.result.inputFingerprint,calculatedFingerprint:quickElementFingerprint(j,i),ready:quickElementReady(j,i),revision:j.revision,assemblyCurrent:assembly.partsAssemblyCurrent(j),nodes:useBoard.getState().nodes.length,draft:i.vectorRebuild,uiTarget:useUi.getState().vectorRebuildNodeId};};
q.release=()=>{for(const r of q.runs)if(r.release){r.released=true;r.release();}};
q.reset=()=>{useUi.getState().setVectorRebuildNodeId(null);q.runs=[];q.hold=false;q.uiErrors=[];q.prepared=null;
const j={version:1,id:'panel-job-'+(++q.serial),boardId:'panel-board',sourceNodeId:'source',sourceSrc:q.sheet,sourceSize:{width:600,height:400},requirements:'',revision:0,config:{resolution:'original',quality:'auto',view:'original'},assembly:{outputScale:1,background:'transparent',fingerprint:''},items:[]};
const item={id:'A',name:'标牌部件',role:'decoration',description:'保留原形',selected:true,status:'done',box:[.2,.25,1/3,.25],placement:{box:[.2,.25,1/3,.25],fit:'contain',deviation:0,manual:true}};
item.result={src:q.bitmap,rawSrc:q.bitmap,width:200,height:100,alpha:{kind:'transparent',message:'透明',transparentFraction:.28,visibleFraction:.72},method:'redraw',meetsTarget:true,inputFingerprint:quickElementFingerprint(j,item)};j.items=[item];
const nodes=[{id:'source',type:'image',position:{x:0,y:0},data:{src:q.sheet,name:'隔离总稿',status:'done',quickElementJob:j}}],meta={id:j.boardId,name:'隔离画布',createdAt:1,updatedAt:1};
useBoard.setState({activeId:j.boardId,loaded:false,nodes,edges:[],boards:{[j.boardId]:{meta,nodes,edges:[]},other:{meta:{...meta,id:'other'},nodes:[],edges:[]}},archived:{}});return q.snapshot();};
q.addLegacy=async()=>{const j=await assembly.assembleParts(q.job()),member=vector.partMember(q.job(),'A');if(!member)throw Error('组装成员缺失');const d=await core.openVectorRebuild(member.id);
const candidate={id:'legacy-candidate',engine:'smart-vector',engineVersion:'legacy-fixture',svg:q.svg,preview:q.preview,previewHash:await store.sha256Hex(new Uint8Array(await(await fetch(q.preview)).arrayBuffer())),width:200,height:100,elapsedMs:1,objects:[],objectsTruncated:false,quality:{status:'NEEDS_REVIEW',profile:'offline-legacy',issues:[]}};
const legacy={...d,partsTarget:undefined,nodeId:member.id,source:{...d.source,src:q.bitmap},host:{...d.source,src:q.preview,hash:candidate.previewHash},attachment:'applied',execution:'done',selectedCandidateId:candidate.id,candidates:[candidate]};
// 还原旧版本的数据形态：只有 canvas member 持有草稿，job 无草稿。
useBoard.setState(s=>({nodes:s.nodes.map(n=>n.id===member.id?{...n,data:{...n.data,src:q.preview,vectorRebuild:legacy}}:n.id==='source'?{...n,data:{...n.data,quickElementJob:{...n.data.quickElementJob,items:n.data.quickElementJob.items.map(i=>({...i,vectorRebuild:undefined}))}}}:n)}));q.legacyMemberId=member.id;return{memberId:member.id,legacyDraftId:legacy.id};};
function View(){useBoard(s=>s.nodes);const j=q.job();const [busy,setBusy]=React.useState(false);return <><div className="qe-dialog" data-parts-step="4" style={{width:'100%',height:'100vh'}}>{j?<AssembleStep job={j} current={assembly.partsAssemblyCurrent(j)} busy={busy} onPatch={q.patch} onAction={async fn=>{setBusy(true);try{await fn();}catch(e){q.uiErrors.push(e.message);}finally{setBusy(false);}}} onPrepared={p=>q.prepared=p} onRedraw={()=>{}} onError={e=>q.uiErrors.push(e)}/>:null}</div><VectorRebuildPanel/></>;}
q.reset();createRoot(document.getElementById('root')).render(<View/>);q.ready=true;
`;
await writeFile(join(dir,'fixture.tsx'),source);
await writeFile(join(dir,'index.html'),'<!doctype html><html data-theme="light"><head><meta charset="utf-8"></head><body style="margin:0"><div id="root"></div><script type="module" src="./fixture.tsx"></script></body></html>');
const plugin={name:'panel-offline-runner',enforce:'pre',load(id){if(id.replaceAll('\\','/').split('?')[0].endsWith('/src/core/vectorRebuild/runner.ts'))return runner;}};
const include=['react','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','nanoid','ag-psd','jszip','@xyflow/react','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/api/event','@tauri-apps/plugin-dialog','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http'];
let server,context,page;
const check=async(name,fn)=>{try{const detail=await fn();result.checks.push({name,passed:true,detail});console.log('通过：'+name);}catch(e){result.checks.push({name,passed:false,error:e.stack??String(e)});throw e;}};
const snapshot=()=>page.evaluate(()=>window.panelQA.snapshot());
const ready=()=>page.waitForFunction(()=>window.panelQA.prepared?.revision===window.panelQA.job()?.revision&&!/正在更新预览/.test(document.querySelector('.qe-assemble')?.textContent??''));
const open=async({running=false}={})=>{await ready();await page.getByRole('button',{name:'矢量化：标牌部件',exact:true}).click();await page.getByRole('dialog',{name:'矢量重建',exact:true}).waitFor();if(running)await page.getByRole('button',{name:'取消重建',exact:true}).waitFor();else await page.waitForFunction(()=>!!document.querySelector('[data-vr-run]'));};
const close=async()=>{await page.getByRole('button',{name:'关闭矢量重建',exact:true}).click();await page.getByRole('dialog',{name:'矢量重建',exact:true}).waitFor({state:'detached'});};
const run=async({hold=false}={})=>{await page.evaluate(hold=>window.panelQA.hold=hold,hold);await page.evaluate(()=>{const e=document.querySelector('[data-vr-step="3"]');if(e)e.open=true;});await page.locator('[data-vr-run]').click();await page.waitForFunction(()=>window.panelQA.runs.length>0);if(!hold){await page.waitForFunction(()=>window.panelQA.runs[0]?.finishedAt);const state=await page.evaluate(()=>({draft:window.panelQA.item().vectorRebuild?.execution,run:window.panelQA.runs[0],message:document.querySelector('[data-vr-footer-status]')?.textContent}));assert.equal(state.draft,'done',JSON.stringify(state));}};
try{
 server=await createServer({configFile:false,root:process.cwd(),cacheDir:join(dir,'vite-cache'),plugins:[plugin],esbuild:{jsx:'automatic'},optimizeDeps:{entries:[],noDiscovery:true,include},server:{host:'127.0.0.1',port:Number(process.env.MOMO_QA_PORT??1431),strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});await server.listen();
 context=await chromium.launchPersistentContext(join(dir,'chromium-profile'),{headless:true,viewport:{width:1440,height:1000}});page=context.pages()[0]??await context.newPage();page.setDefaultTimeout(45000);
 page.on('pageerror',e=>result.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')result.consoleErrors.push(m.text());});
 await page.addInitScript(()=>{const ipc=window.panelIPC={calls:[],files:{},saved:[],stores:{},nextRid:1};window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'panel-qa'},currentWebview:{label:'panel-qa'}},convertFileSrc:p=>p,transformCallback:()=>1,invoke:async(cmd,args={},options={})=>{
  if(cmd==='plugin:dialog|save'){const path='G:/qa/'+args.options.defaultPath;ipc.saved.push(path);return path;}
  if(cmd==='plugin:fs|write_file'){const path=decodeURIComponent(options.headers.path);ipc.files[path]=Array.from(new Uint8Array(args));return;}
  if(cmd==='plugin:fs|remove')return;if(cmd==='plugin:fs|exists')return true;
  if(cmd==='plugin:path|join')return args.paths.join('/');if(cmd==='plugin:path|resolve_directory')return 'G:/qa/data';
  if(cmd==='parts_vector_pdf'){ipc.calls.push({cmd,args,svg:new TextDecoder().decode(new Uint8Array(ipc.files[args.svgPath]))});return;}
  if(cmd==='plugin:store|load'){const rid=ipc.nextRid++;ipc.stores[rid]=args.path;return rid;}
  if(cmd==='plugin:store|get')return [null,false];if(cmd.startsWith('plugin:store|'))return cmd.endsWith('|entries')?[]:null;
  if(cmd==='app_data_dir')return 'G:/qa/data';if(cmd==='plugin:fs|mkdir'||cmd.startsWith('plugin:event|'))return 1;
  if(cmd==='poster_local'&&args.operation==='fonts')return {fonts:[]};
  throw Error('本测试禁止未声明 IPC：'+cmd);
 }};});
 await page.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:'+Number(process.env.MOMO_QA_PORT??1431)+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():(result.blocked.push(r.request().url()),r.abort()));
 await page.goto('http://127.0.0.1:'+Number(process.env.MOMO_QA_PORT??1431)+'/'+relative(process.cwd(),join(dir,'index.html')).replaceAll('\\','/'),{timeout:180000});await page.waitForFunction(()=>window.panelQA?.ready);

 await check('未组装④真实按钮可打开矢量面板并使用虚拟目标',async()=>{await ready();const before=await snapshot();assert.equal(before.nodes,1);assert.equal(before.assemblyCurrent,false);await open();const after=await snapshot();const target=await page.evaluate(()=>window.panelQA.store.partVectorTargetId('source','A'));assert.equal(after.uiTarget,target);assert.equal(after.nodes,1);assert.ok(after.draft);return{target,nodes:after.nodes};});
 const baseline=await snapshot();
 await check('真实面板生成候选写 job，位图及重绘指纹保持',async()=>{await run();const after=await snapshot();assert.equal(after.draft.execution,'done');assert.equal(after.draft.candidates.length,1);assert.equal(after.src,baseline.src);assert.equal(after.inputFingerprint,baseline.inputFingerprint);assert.equal(after.calculatedFingerprint,baseline.calculatedFingerprint);assert.equal(after.ready,true);assert.equal(after.nodes,1);return{execution:after.draft.execution,candidates:1,ready:after.ready};});
 await check('真实采用动作写 job applied，未新增画布成员',async()=>{const button=page.getByRole('button',{name:/应用到拆件|采用.*矢量|替换原图/}).first();await button.click();await page.waitForFunction(()=>window.panelQA.item().vectorRebuild?.attachment==='applied');const after=await snapshot();assert.equal(after.src,baseline.src);assert.equal(after.inputFingerprint,baseline.inputFingerprint);assert.equal(after.calculatedFingerprint,baseline.calculatedFingerprint);assert.equal(after.ready,true);assert.equal(after.nodes,1);return{attachment:after.draft.attachment,ready:after.ready,nodes:after.nodes};});
 await check('拆件无结构化移动历史时禁用撤销，不撤销无关画布操作',async()=>{
  const setup=await page.evaluate(()=>{const q=window.panelQA,s=q.useBoard.getState();s.snapshot(true);q.useBoard.setState({nodes:s.nodes.map(n=>n.id==='source'?{...n,data:{...n.data,name:'需要保留的无关画布改名'}}:n)});q.undoCalls=0;q.originalUndo=s.undo;q.undoBefore=JSON.stringify(q.useBoard.getState().nodes);q.useBoard.setState({undo:()=>{q.undoCalls++;return q.originalUndo();}});return{canUndo:q.useBoard.getState().canUndo,structured:!!q.item().vectorRebuild.candidates[0].structured};});
  try{assert.equal(setup.canUndo,true);assert.equal(setup.structured,false);const undo=page.getByRole('button',{name:'撤销',exact:true});assert.equal(await undo.isDisabled(),true);await undo.evaluate(button=>button.click());const after=await page.evaluate(()=>{const q=window.panelQA;return{calls:q.undoCalls,unchanged:JSON.stringify(q.useBoard.getState().nodes)===q.undoBefore,name:q.useBoard.getState().nodes.find(n=>n.id==='source').data.name};});assert.equal(after.calls,0);assert.equal(after.unchanged,true);assert.equal(after.name,'需要保留的无关画布改名');return{disabled:true,canvasUndoAvailable:true,undoCalls:0,unrelatedChangePreserved:true};}
  finally{await page.evaluate(()=>{const q=window.panelQA;q.useBoard.setState({undo:q.originalUndo});delete q.originalUndo;delete q.undoBefore;});}
 });
 for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.setAttribute('data-theme',t),theme);await page.screenshot({path:join(evidence,'panel-'+theme+'.png'),fullPage:true});result.screenshots.push('panel-'+theme+'.png');}
 await close();
 await check('未组装矢量进入④预览与真实SVG/PDF导出源',async()=>{await ready();const data=await page.evaluate(async()=>{const q=window.panelQA;const preview=await q.assembly.partsAssemblyPreview(q.job());await q.assembly.exportParts(q.job(),'svg');await q.assembly.exportParts(q.job(),'pdf');const ipc=window.panelIPC;const svgPath=ipc.saved.find(p=>p.endsWith('.svg'));const svg=new TextDecoder().decode(new Uint8Array(ipc.files[svgPath]));const pdf=ipc.calls.find(c=>c.cmd==='parts_vector_pdf');const im=new Image();im.src=preview.preview;await im.decode();const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;const x=c.getContext('2d');x.drawImage(im,0,0);return{svg,pdf,pixel:Array.from(x.getImageData(220,150,1,1).data),nodes:q.useBoard.getState().nodes.length};});assert.match(data.svg,/panel-fixture-vector/);assert.match(data.pdf.svg,/panel-fixture-vector/);assert.equal(/<image\b/.test(data.svg),false);assert.deepEqual(data.pixel,[32,129,91,255]);assert.equal(data.nodes,1);return{previewPixel:data.pixel,svgHasVector:true,pdfHasVector:true,nodes:data.nodes};});

 await check('文字渲染失败警告优先保原含字位图，预览及SVG导出不被旧矢量覆盖',async()=>{
  const data=await page.evaluate(async()=>{const q=window.panelQA,message='本机字体不可用，已保留原位图';
   const hasSelectedVector=!!q.vector.readPartVector(q.job(),'A');
   const next={...q.job(),assembly:{...q.job().assembly,warnings:{A:message}}};next.assembly.fingerprint=q.assembly.partsAssemblyFingerprint(next);q.patch({assembly:next.assembly});
   try{
    const persistedFingerprintMatches=q.job().assembly.fingerprint===q.assembly.partsAssemblyFingerprint(q.job()),prepared=await q.assembly.preparePartsAssembly(q.job());
    const layer=q.assembly.partsPreviewLayers(prepared).find(l=>l.name===q.item().name);
    await q.assembly.exportParts(q.job(),'svg',300,{includeBitmaps:true});const ipc=window.panelIPC,svgPath=ipc.saved.at(-1),svg=new TextDecoder().decode(new Uint8Array(ipc.files[svgPath]));
    return{hasSelectedVector,persistedFingerprintMatches,warning:prepared.assembly.warnings?.A,previewUsesOriginalBitmap:layer?.src===q.item().result.src,svgHasImage:/<image\b/.test(svg),svgHasCandidateId:svg.includes('panel-fixture-vector')};
   }finally{const clean={...q.job(),assembly:{...q.job().assembly,warnings:undefined}};clean.assembly.fingerprint=q.assembly.partsAssemblyFingerprint(clean);q.patch({assembly:clean.assembly});}
  });
  assert.equal(data.hasSelectedVector,true);assert.equal(data.persistedFingerprintMatches,true);assert.equal(data.warning,'本机字体不可用，已保留原位图');assert.equal(data.previewUsesOriginalBitmap,true);assert.equal(data.svgHasImage,true);assert.equal(data.svgHasCandidateId,false);return data;
 });

 await check('采用后调整order/hidden重开保留候选及原位图',async()=>{const before=await snapshot();await page.evaluate(()=>{const q=window.panelQA;q.patch({assembly:{...q.job().assembly,order:['A'],hidden:['A']}});});await open();const after=await snapshot();assert.equal(after.draft.candidates[0].id,before.draft.candidates[0].id);assert.equal(after.draft.source.src,before.draft.source.src);assert.equal(after.draft.attachment,'applied');assert.equal(after.src,before.src);assert.equal(after.ready,true);await close();return{candidate:after.draft.candidates[0].id,attachment:after.draft.attachment,ready:true};});
 await check('采用后组装到画布再重开保留候选',async()=>{await page.evaluate(async()=>{const q=window.panelQA;q.patch({assembly:{...q.job().assembly,hidden:[]}});await q.assembly.assembleParts(q.job());});await open();const after=await snapshot();assert.equal(after.draft.candidates[0].id,'panel-candidate-1');assert.equal(after.src,baseline.src);assert.equal(after.ready,true);assert.equal(after.assemblyCurrent,true);assert.equal(after.nodes,3);await close();return{candidate:after.draft.candidates[0].id,assemblyCurrent:true,nodes:3};});

 await check('旧画布草稿只读fallback，打开成员迁入job，后续保存仍写job',async()=>{await page.evaluate(()=>window.panelQA.reset());await ready();const legacy=await page.evaluate(()=>window.panelQA.addLegacy());const before=await page.evaluate(()=>{const q=window.panelQA;return{jobDraft:!!q.item().vectorRebuild,fallback:!!q.vector.readPartVector(q.job(),'A')};});assert.equal(before.jobDraft,false);assert.equal(before.fallback,true);await page.evaluate(()=>{const q=window.panelQA;q.useUi.getState().setVectorRebuildNodeId(q.legacyMemberId);});await page.getByRole('dialog',{name:'矢量重建'}).waitFor();await page.waitForFunction(()=>!!window.panelQA.item().vectorRebuild);const migrated=await snapshot();assert.equal(migrated.draft.nodeId,await page.evaluate(()=>window.panelQA.store.partVectorTargetId('source','A')));assert.equal(migrated.draft.candidates[0].id,'legacy-candidate');const saved=await page.evaluate(()=>{const q=window.panelQA,d=q.item().vectorRebuild;return q.core.saveVectorRebuild({...d,config:{...d.config,protectDetails:true}});});assert.equal(saved.config.protectDetails,true);assert.equal((await snapshot()).src,baseline.src);await close();return{member:legacy.memberId,migrated:true,savedToJob:true};});

 await check('迁移及未迁移旧草稿换高清结果后拒绝旧SVG，预览采用新位图',async()=>{
  const cases=await page.evaluate(async()=>{const q=window.panelQA,rows=[];for(const mode of ['migrated','legacy-only']){
   q.reset();await q.addLegacy();if(mode==='migrated')await q.core.openVectorRebuild(q.legacyMemberId);
   const before={hasJobDraft:!!q.item().vectorRebuild,hasVector:!!q.vector.readPartVector(q.job(),'A')};
   // 模拟同件重绘成功：保留旧附加草稿/画布成员，新的结果必须使旧矢量失效。
   q.patch({items:q.job().items.map(i=>({...i,result:{...i.result,src:q.alternate,rawSrc:q.alternate}}))});
   const layers=q.assembly.partsPreviewLayers(q.job()),afterVector=q.vector.readPartVector(q.job(),'A'),canonicalVector=q.vector.readPartVector(q.vector.partMember(q.job(),'A',true));
   rows.push({mode,before,hasOldVector:!!afterVector,hasCanonicalOldVector:!!canonicalVector,layerCount:layers.length,newBitmap:layers[0]?.src===q.alternate,ready:q.snapshot().ready});
  }return rows;});
  for(const row of cases){assert.equal(row.before.hasJobDraft,row.mode==='migrated');assert.equal(row.before.hasVector,true);assert.equal(row.hasOldVector,false);assert.equal(row.hasCanonicalOldVector,false);assert.equal(row.layerCount,1);assert.equal(row.newBitmap,true);assert.equal(row.ready,true);}return cases;
 });

 await check('取消按钮阻止迟到候选，保留原结果',async()=>{await page.evaluate(()=>window.panelQA.reset());await open();await run({hold:true});await page.getByRole('button',{name:'取消重建',exact:true}).click();await page.waitForFunction(()=>window.panelQA.runs[0]?.finishedAt);const s=await snapshot();assert.equal(s.draft.execution,'canceled');assert.equal(s.draft.candidates.length,0);assert.equal(s.src,baseline.src);assert.equal(s.ready,true);await close();return{execution:s.draft.execution,candidates:0};});

 for(const mutation of ['source','result','switch'])await check(({source:'换总图',result:'换高清结果',switch:'切换画布'})[mutation]+'后迟到结果不得写回旧job',async()=>{await page.evaluate(()=>window.panelQA.reset());await open();await run({hold:true});const before=await snapshot();const state=await page.evaluate(m=>{const q=window.panelQA,s=q.useBoard.getState();if(m==='source')s.updateData('source',{src:q.alternate});if(m==='result')q.patch({items:q.job().items.map(i=>({...i,result:{...i.result,src:q.alternate,rawSrc:q.alternate}}))});if(m==='switch')q.useBoard.setState({activeId:'other',nodes:[],edges:[],boards:{...s.boards,'panel-board':{...s.boards['panel-board'],nodes:s.nodes,edges:s.edges}}});q.release();return{active:q.useBoard.getState().activeId};},mutation);await page.waitForFunction(()=>window.panelQA.runs[0]?.finishedAt);const after=await page.evaluate(()=>{const q=window.panelQA,s=q.useBoard.getState(),n=(s.activeId==='panel-board'?s.nodes:s.boards['panel-board'].nodes).find(n=>n.id==='source');const j=n.data.quickElementJob;return{candidates:j.items[0].vectorRebuild?.candidates.length??0,src:j.items[0].result.src,execution:j.items[0].vectorRebuild?.execution,run:q.runs[0]};});assert.equal(after.candidates,0);assert.equal(after.run.done,false);assert.ok(after.run.error);assert.equal(after.src,mutation==='result'?await page.evaluate(()=>window.panelQA.alternate):before.src);await close();return{active:state.active,execution:after.execution,error:after.run.error,candidates:0};});

 await check('关闭保留后台任务，在途重开接回终态且只生成一次',async()=>{await page.evaluate(()=>window.panelQA.reset());await open();await run({hold:true});await close();assert.equal(await page.evaluate(()=>window.panelQA.runs[0].finishedAt??null),null);await open({running:true});await page.evaluate(()=>window.panelQA.release());await page.waitForFunction(()=>window.panelQA.item().vectorRebuild?.execution==='done');await page.waitForFunction(()=>/候选/.test(document.querySelector('[data-vr-footer-status]')?.textContent??''));const s=await snapshot();assert.equal(s.draft.candidates.length,1);assert.equal(await page.evaluate(()=>window.panelQA.runs.length),1);assert.equal(s.src,baseline.src);await close();return{execution:s.draft.execution,candidates:1,runs:1};});
 assert.deepEqual(result.errors,[]);assert.deepEqual(result.blocked,[]);assert.deepEqual(result.consoleErrors,[]);
 result.passed=true;
}catch(e){result.passed=false;result.failure=e.stack??String(e);process.exitCode=1;console.error(result.failure);if(page)result.failureState=await page.evaluate(()=>{const q=window.panelQA;if(!q)return null;const d=q.job()?.items[0]?.vectorRebuild;return{draft:d?{nodeId:d.nodeId,id:d.id,operationRevision:d.operationRevision,execution:d.execution,attachment:d.attachment,error:d.error,candidates:d.candidates.length}:null,runs:q.runs,uiErrors:q.uiErrors,body:document.body.innerText};}).catch(()=>null);}
finally{if(context)await context.close();if(server)await server.close();
 result.finishedAt=new Date().toISOString();result.environment={node:process.version,port:Number(process.env.MOMO_QA_PORT??1431),TEMP:process.env.TEMP,TMP:process.env.TMP,TMPDIR:process.env.TMPDIR,browserProfile:join(dir,'chromium-profile'),offline:true};result.sourceHashes={};
 for(const file of ['scripts/test-parts-vector-panel-runtime.mjs','src/core/partsVector.ts','src/core/partsAssembly.ts','src/core/vectorRebuild.ts','src/core/vectorRebuild/store.ts','src/core/vectorRebuild/apply.ts','src/modules/canvas/parts/AssembleStep.tsx','src/modules/canvas/parts/AssemblyLayers.tsx','src/modules/canvas/VectorRebuildPanel.tsx'])result.sourceHashes[file]=createHash('sha256').update(await readFile(file)).digest('hex');
 await writeFile(join(evidence,'panel-runtime.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));}
