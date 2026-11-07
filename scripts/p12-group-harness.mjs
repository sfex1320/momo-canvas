/** P11-W1 共用离线真实浏览器夹具。只桩桌面 IPC；像素、Worker、组装、编码均调用产品实现。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve,relative,isAbsolute} from 'node:path';
import {createServer} from './qa/p13-integ-vite.mjs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
export const evidence=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/p12-group');
export const cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p12-group');
const buildCache=resolve('work/build-cache'),port=Number(process.env.MOMO_QA_PORT??1433),origin=`http://127.0.0.1:${port}`;
export async function harness(name,{baseline=false,baselineRef=process.env.MOMO_QA_GROUP_BASELINE_REF??'0e45d1d'}={}) {
 for(const key of ['TEMP','TMP','TMPDIR']){const value=process.env[key],sub=relative(buildCache,resolve(value??''));assert.ok(value&&!sub.startsWith('..')&&!isAbsolute(sub),key+' 必须显式设为本 worktree 的 work/build-cache 内目录');}
 await mkdir(cache,{recursive:true});await mkdir(evidence,{recursive:true});
 const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
 const dir=join(cache,name);await mkdir(dir,{recursive:true});
 const source=`import * as baselineAssembly from '/src/core/partsAssembly.ts?p12-baseline';import * as baselineLayering from '/src/core/layering.ts?p12-baseline';import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import * as assembly from '/src/core/partsAssembly';import * as layering from '/src/core/layering';
import {layerGroupForExport} from '/src/core/elementSplit';import {useBoard} from '/src/core/stores/boardStore';import {useUi} from '/src/core/stores/uiStore';
import {editQuickElements} from '/src/core/quickElements';import {quickElementFingerprint,quickElementReady} from '/src/core/quickElementRules';
import {AssembleStep} from '/src/modules/canvas/parts/AssembleStep';import {QuickElementsPanel} from '/src/modules/canvas/QuickElementsPanel';
import {readPsd} from 'ag-psd';import JSZip from 'jszip';import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';import '/src/modules/canvas/quickElements.css';
const q=window.p12={assembly,layering,layerGroupForExport,useBoard,useUi,readPsd,JSZip,errors:[],stats:{tasks:[],composes:[],events:[]},step:'assembly',active:false};
q.baselineAssembly=baselineAssembly;q.baselineLayering=baselineLayering;
q.job=()=>useBoard.getState().nodes.find(n=>n.id==='source').data.quickElementJob;
q.setupGroups=async(withText=true)=>{
 const c=document.createElement('canvas');c.width=400;c.height=240;const x=c.getContext('2d');x.fillStyle='#eee';x.fillRect(0,0,400,240);const source=c.toDataURL();
 c.width=200;c.height=100;x.fillStyle='#bd702e';x.fillRect(0,0,200,100);const bitmap=c.toDataURL();
 const texts=['秋日主题海报','AUTUMN'].map((value,n)=>({id:'t'+(n+1),rawText:value,confirmedText:value,confirmed:true,fontConfirmed:true,fontPostScriptName:'MicrosoftYaHei',fontFamily:'Microsoft YaHei',fontWeight:400,fontStyle:'normal',fontSizePx:16,lineHeightPx:20,letterSpacingPx:0,color:'#123456',align:'left',orientation:'horizontal',rotationDeg:0,baselinePx:16,transform:[1,0,0,1,10,10+n*30],sourceBox:[10,10+n*30,170,20],mode:'editable'}));
 const items=['A','B'].map((id,n)=>({id,name:n?'装饰':'秋日主题海报',role:'decoration',description:'保持原形',box:[.1+n*.5,.15,.4,.5],selected:true,status:'done',placement:{box:[.1+n*.5,.15,.4,.5],fit:'contain',deviation:0,manual:true},result:{src:bitmap,rawSrc:bitmap,width:200,height:100,alpha:{kind:'opaque',message:'不透明',transparentFraction:0,visibleFraction:1},method:'redraw',meetsTarget:true},...(withText&&!n?{textConversion:{baseSrc:bitmap,mode:'editable',texts,candidate:{src:bitmap,adopted:true}}}:{})}));
 const j={version:1,id:'p12-'+Date.now(),boardId:'p12-board',sourceNodeId:'source',sourceSrc:source,sourceSize:{width:400,height:240},requirements:'',revision:0,config:{resolution:'original',quality:'auto',view:'original'},assembly:{outputScale:1,background:'sampled',fingerprint:''},items};for(const i of items)i.result.inputFingerprint=quickElementFingerprint(j,i);
 const nodes=[{id:'source',type:'image',position:{x:0,y:0},data:{src:source,name:'P12总稿',status:'done',quickElementJob:j}}];useBoard.setState({activeId:j.boardId,loaded:false,nodes,edges:[],boards:{[j.boardId]:{meta:{id:j.boardId,name:'隔离',createdAt:1,updatedAt:1},nodes,edges:[]}},archived:{}});
 const prepared=await assembly.preparePartsAssembly(j);q.put(prepared);return prepared;
};q.hide=hidden=>q.patch({assembly:{...q.job().assembly,hidden}});
q.put=next=>{useBoard.setState({nodes:useBoard.getState().nodes.map(n=>n.id==='source'?{...n,data:{...n.data,quickElementJob:next}}:n)});return next;};
q.patch=p=>editQuickElements(q.job(),p);q.resetStats=()=>{q.stats.tasks=[];q.stats.composes=[];q.stats.events=[];};
q.changeBox=n=>{let j=q.job();q.patch({items:j.items.map((i,k)=>k===n?{...i,boxUnlocked:true}:i)});j=q.job();return q.patch({items:j.items.map((i,k)=>{if(k!==n)return i;const a={...i,box:[i.box[0]+.001,...i.box.slice(1)]};a.result={...i.result,inputFingerprint:quickElementFingerprint(j,a)};return a;})});};
q.hash=async src=>{const im=new Image();im.src=src;await im.decode();const cv=document.createElement('canvas');cv.width=im.naturalWidth;cv.height=im.naturalHeight;const ctx=cv.getContext('2d');ctx.drawImage(im,0,0);const d=ctx.getImageData(0,0,cv.width,cv.height).data;const h=await crypto.subtle.digest('SHA-256',d);return {width:cv.width,height:cv.height,sha256:Array.from(new Uint8Array(h),v=>v.toString(16).padStart(2,'0')).join('')};};
q.summary=async data=>({width:data.width,height:data.height,layers:await Promise.all(data.layers.map(async l=>({name:l.name,box:l.box,hidden:!!l.hidden,pixels:await q.hash(l.src)}))),composite:await q.hash(data.composite)});
const root=createRoot(document.getElementById('root'));function View(){useBoard(s=>s.nodes);const j=q.job();const [busy,setBusy]=React.useState(false);const action=async fn=>{setBusy(true);try{await fn();}catch(e){q.errors.push(e.message);}finally{setBusy(false);}};
return q.step==='third'?<button onClick={()=>q.render('assembly')}>回到④</button>:q.step==='panel'?<QuickElementsPanel nodeId='source' onClose={()=>{}} onPoster={()=>{}}/>:<div className='qe-dialog' data-parts-step='4' style={{width:'100%',height:900}}><AssembleStep job={j} current={assembly.partsAssemblyCurrent(j)} busy={busy} onPatch={q.patch} onAction={action} onPrepared={v=>{q.prepared=v;}} onRedraw={()=>{}} onError={m=>q.errors.push(m)}/></div>;}
q.render=(step='assembly')=>{q.step=step;root.render(<View key={step}/>);};
let raf=0;const frames=()=>{raf++;requestAnimationFrame(frames);};requestAnimationFrame(frames);const starts=new WeakMap(),seen=new WeakSet();
for(const type of ['pointerdown','pointermove','pointerup','click','keydown']){window.addEventListener(type,e=>{if(q.active)starts.set(e,{t:performance.now(),raf});},true);document.body.addEventListener(type,e=>{const s=starts.get(e);if(!s||seen.has(e))return;seen.add(e);queueMicrotask(()=>{if(!q.active)return;flushSync(()=>{});document.querySelector('.qe-dialog')?.getBoundingClientRect();let f=q.stats.events.at(-1);if(!f||f.raf!==s.raf){f={raf:s.raf,ms:0};q.stats.events.push(f);}f.ms+=performance.now()-s.t;});});}
await q.setupGroups();q.ready=true;`;
 await writeFile(join(dir,'harness.tsx'),source);await writeFile(join(dir,'index.html'),'<!doctype html><html data-theme="light"><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module" src="./harness.tsx"></script></body></html>');
 const plugin={name:'p12-transparent-counters',enforce:'pre',async load(id){const path=id.replaceAll('\\','/').split('?')[0];
  if(id.includes('?p12-baseline')){const rel=path.slice(path.indexOf('/src/')+1);return execFileSync('git',['show',baselineRef+':'+rel],{encoding:'utf8',cwd:process.cwd()}).replace("'./layering'","'./layering.ts?p12-baseline'").replace("'./partsVector'","'./partsVector.ts?p12-baseline'");}
  if(baseline&&id.includes('?p12-head-core'))return execFileSync('git',['show','HEAD:src/core/partsAssembly.ts'],{encoding:'utf8',cwd:process.cwd()});
  if(baseline&&/\/src\/modules\/canvas\/parts\/(AssembleStep|AssemblyPreview)\.tsx$/.test(path)){const rel=path.slice(path.indexOf('/src/')+1);return execFileSync('git',['show','HEAD:'+rel],{encoding:'utf8',cwd:process.cwd()}).replace("'../../../core/partsAssembly'","'/src/core/partsAssembly.ts?p12-head-core'");}
  if(path.endsWith('/src/core/partsPixelClient.ts')){const t=await readFile(path,'utf8');return t.replace('options.signal?.throwIfAborted();const task={...input}',"window.p12?.stats.tasks.push({type:input.type,count:input.items?.length??1});options.signal?.throwIfAborted();const task={...input}");}
  if(path.endsWith('/src/core/layering.ts')){const t=await readFile(path,'utf8');return t.replace('export async function composePositionedLayers(layers: ExportLayer[], width: number, height: number) {',"export async function composePositionedLayers(layers: ExportLayer[], width: number, height: number) { window.p12?.stats.composes.push({width,height,layers:layers.length});");}
 }};
 const include=['react','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','nanoid','ag-psd','jszip','@xyflow/react','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/api/event','@tauri-apps/plugin-dialog','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http'];
 const server=await createServer({configFile:false,root:process.cwd(),cacheDir:join(dir,'vite-cache'),esbuild:{jsx:'automatic'},plugins:[plugin],optimizeDeps:{entries:[],noDiscovery:true,include},server:{host:'127.0.0.1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
 try{await server.listen();}catch(e){await server.close();throw e;}const browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(45000);
 const errors=[],blocked=[],consoleErrors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});page.on('requestfailed',r=>consoleErrors.push(r.url()+': '+r.failure()?.errorText));
 await page.addInitScript(()=>{const ipc=window.p12ipc={calls:[],files:{},saved:[],stores:{},nextRid:1};window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'qa'},currentWebview:{label:'qa'}},convertFileSrc:p=>p,transformCallback:()=>1,invoke:async(cmd,args={},options={})=>{
  if(cmd==='plugin:dialog|save'){const path='/qa/'+args.options.defaultPath;ipc.saved.push(path);return path;}
  if(cmd==='plugin:fs|write_file'){const path=decodeURIComponent(options.headers.path);ipc.files[path]=new Uint8Array(args);return;}
  if(cmd==='plugin:fs|remove')return;
  if(cmd==='plugin:fs|exists')return true;
  if(cmd==='plugin:path|join')return args.paths.join('/');
  if(cmd==='plugin:path|dirname')return args.path.slice(0,args.path.lastIndexOf('/'));
  if(cmd==='plugin:path|resolve_directory')return '/qa/data';
  if(cmd==='poster_local'){if(args.operation==='fonts')return {fonts:[{postScriptName:'MicrosoftYaHei',family:'Microsoft YaHei',label:'微软雅黑'}]};if(args.operation==='ocr')return {texts:[]};throw Error('未授权像素模型调用 '+args.operation);}
  if(['layer_export_photoshop_tiff','parts_vector_pdf','layer_export_rgb_tiff','production_run'].includes(cmd)){ipc.calls.push({cmd,args});return;}
  if(cmd==='plugin:store|load'){const rid=ipc.nextRid++;ipc.stores[rid]=args.path;return rid;}
  if(cmd==='plugin:store|get')return ipc.stores[args.rid]==='production-tools.json'?[{pythonPath:'/qa/python.exe',iccPath:'/qa/fixture.icc',ffmpegPath:''},true]:[null,false];
  if(cmd.startsWith('plugin:store|'))return cmd.endsWith('|entries')?[]:null;
  if(cmd==='app_data_dir')return '/qa/data';
  if(cmd==='plugin:fs|mkdir'||cmd.startsWith('plugin:event|'))return 1;
  throw Error('未预期 IPC '+cmd);
 }};});
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():(blocked.push(r.request().url()),r.abort()));
 try{await page.goto(origin+'/'+relative(process.cwd(),join(dir,'index.html')).replaceAll('\\','/'),{timeout:180000});await page.waitForFunction(()=>window.p12?.ready);console.log('夹具已就绪：'+name);}catch(e){await browser.close();await server.close();throw Error(e.message+'; browser errors: '+JSON.stringify(errors)+'; console: '+JSON.stringify(consoleErrors)+'; blocked: '+JSON.stringify(blocked));}
 return {page,errors,blocked,close:async()=>{await browser.close();await server.close();}};
}
export async function report(name,result){result.environment={node:process.version,port,TEMP:process.env.TEMP,TMP:process.env.TMP,TMPDIR:process.env.TMPDIR,offline:true,desktopIpc:'桩；不调用原生模型/文件/生产工具'};result.sourceHashes={};for(const file of ['src/core/layering.ts','src/core/partsVector.ts','src/core/partsAssembly.ts','src/core/partsAssemble.ts','src/modules/canvas/parts/AssembleStep.tsx','src/modules/canvas/parts/AssemblyLayers.tsx','src/modules/canvas/parts/AssemblyPreview.tsx','src/modules/canvas/parts/ExportStep.tsx','scripts/p12-group-harness.mjs','scripts/test-parts-assembly-cache-runtime.mjs','scripts/test-parts-export-nocanvas.mjs'])result.sourceHashes[file]=createHash('sha256').update(await readFile(file)).digest('hex');result.finishedAt=new Date().toISOString();await mkdir(evidence,{recursive:true});await writeFile(join(evidence,'test-'+name+'.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));}
