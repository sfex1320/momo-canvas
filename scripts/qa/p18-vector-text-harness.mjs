/** P18 受限浏览器验收：原生能力经本地 HTTP 桩/真实 worker 桥接，Chrome 配置与缓存全部在 G。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
export const root=process.cwd();
const stubs={
 core:`export class Channel{};export class Resource{};export const convertFileSrc=p=>p;export const invoke=(cmd,args={})=>window.p18Invoke(cmd,cmd==='parts_vector_pdf'?{...args,svg:new TextDecoder().decode(window.p18Files[args.svgPath])}:args);`,
 path:`export const appDataDir=async()=>'/p18/poster-data';export const join=async(...p)=>p.join('/');export const basename=p=>p.split('/').pop();export const dirname=p=>p.slice(0,p.lastIndexOf('/'));export const extname=p=>p.slice(p.lastIndexOf('.'));export const tempDir=async()=>'/p18/temp';`,
 fs:`export const exists=p=>window.p18Invoke('qa_exists',{path:p});export const mkdir=async()=>{};export const writeFile=async(p,b)=>{window.p18Files[p]=new Uint8Array(b);};export const readFile=async p=>{if(!window.p18Files[p])throw Error('隔离文件不存在 '+p);return window.p18Files[p];};export const remove=async p=>{delete window.p18Files[p];};export const readDir=async()=>[];export const stat=async()=>({});export const rename=async()=>{};export const copyFile=async()=>{};export const readTextFile=async p=>new TextDecoder().decode(await readFile(p));export const writeTextFile=async(p,s)=>writeFile(p,new TextEncoder().encode(s));`,
 dialog:`export const save=async()=>'/p18/output.pdf';export const open=async()=>null;`,
};
const harness=`
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {VectorStructuredText,VectorStructuredTextStatus} from '/src/modules/canvas/VectorStructuredText';
import {VectorRebuildEditor} from '/src/modules/canvas/VectorRebuildPanel';
import {structuredTextAvailability,recognizeStructuredText,prepareStructuredTextForRun,structuredTextRemovalMask,selectedStructuredText,prepareStructuredTextInput} from '/src/core/vectorRebuild/structuredText';
import * as text from '/src/core/vectorRebuild/structured/text';
import {createOffscreenRasterBackend} from '/src/core/vectorRebuild/structured/backend';
import {startStructuredRedraw} from '/src/core/vectorRebuild/structured/client';
import {compactStructuredResult,structuredSvg,validateStructured,switchStructureOptimization} from '/src/core/vectorRebuild/structuredCandidate';
import {structuredPng} from '/src/core/vectorRebuild/structuredRender';
import {auditSvg} from '/src/core/vectorRebuild/svgAudit';
import {asVectorRebuildDraft} from '/src/core/vectorRebuild/draft';
import {exportStructuredPdf} from '/src/core/vectorRebuild/structuredTextExport';
import '/src/styles/theme.css';import '/src/styles/base.css';
const w=window;w.p18Files={};w.p18Invoke=async(cmd,args={})=>{const r=await fetch('/p18-api',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({cmd,args,fixture:w.p18Fixture})});const value=await r.json();if(!r.ok)throw Error(value.error);return value;};
const b64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(s);};
let updateSource,updateConfig,updateVisual,showEditor;
function App(){const [source,setSource]=useState(null),[config,setConfig]=useState({engine:'structured-redraw',tolerance:1,protectDetails:false,lockedPalette:[],partEngine:'geometry',gradient:'auto',layering:'stacked',colorCount:16}),[busy,setBusy]=useState(false),[visual,setVisual]=useState(null),[editor,setEditor]=useState(null);
 updateSource=setSource;updateConfig=setConfig;updateVisual=setVisual;showEditor=setEditor;w.p18Source=source;w.p18Config=config;w.p18Busy=busy;
 if(editor)return <VectorRebuildEditor nodeId="p18-fixture" fixture={{draft:editor}} onClose={()=>setEditor(null)}/>;
 return <main style={{maxWidth:1120,margin:'24px auto',padding:16,color:'var(--text-1)',background:'var(--panel-solid)',border:'1px solid var(--border)',borderRadius:12}}><h2>结构化矢量 · 真字体</h2><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,280px),1fr))',gap:20}}>{source?<section><VectorStructuredText source={source} config={config} disabled={busy} onBusy={setBusy} onAction={work=>work(new AbortController().signal)} onChange={settings=>setConfig(c=>({...c,...settings}))}/>{visual?<VectorStructuredTextStatus value={visual.font.structured}/>:null}</section>:null}{visual?<section><div style={{display:'flex',gap:12,alignItems:'start'}}>{[['描摹',visual.trace.png],['真字体',visual.font.png]].map(([name,src])=><figure key={name} style={{margin:0,minWidth:0,flex:1}}><figcaption>{name}</figcaption><img src={'data:image/png;base64,'+src} style={{width:'100%',height:'auto'}}/></figure>)}</div></section>:null}</div></main>;
}
createRoot(document.getElementById('root')).render(<App/>);
w.p18Api={setTextDraft(draft){updateConfig(c=>({...c,textMode:'font',textDraft:draft}));},...text,structuredTextAvailability,recognizeStructuredText,structuredTextRemovalMask,selectedStructuredText,prepareStructuredTextInput,auditSvg,validateStructured,asVectorRebuildDraft,exportStructuredPdf,
 async setFixture(f){w.p18Fixture=f.name;const bytes=Uint8Array.from(atob(f.base64),c=>c.charCodeAt(0)),pixels=await createOffscreenRasterBackend().decode(bytes),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(n=>n.toString(16).padStart(2,'0')).join('');w.p18Pixels=pixels;updateSource({src:'data:image/png;base64,'+f.base64,hash,width:pixels.width,height:pixels.height,revision:0});updateConfig({engine:'structured-redraw',tolerance:1,protectDetails:false,lockedPalette:[],partEngine:'geometry',gradient:'auto',layering:'stacked',colorCount:16});updateVisual(null);return {width:pixels.width,height:pixels.height,hash};},
 async run(mode='font'){
 const signal=new AbortController().signal,config={...w.p18Config,textMode:mode},input=mode==='font'?await prepareStructuredTextForRun(w.p18Pixels,w.p18Source,config,signal,()=>{}):{},options={tolerance:1,computeDevice:'cpu',structureOptimize:'auto',colorCount:16,gradient:'auto',layering:'stacked',...(input.text?{textMode:'font'}:{})};
 const started=performance.now(),result=await startStructuredRedraw({...w.p18Pixels,options,...(input.text?{text:input.text}:{})}).promise;
 const s=compactStructuredResult(result,1),svg=structuredSvg(s,w.p18Pixels.width,w.p18Pixels.height),audit=auditSvg(svg);if(!audit.ok)throw Error(audit.reason);
 const png=await structuredPng(s,w.p18Pixels.width,w.p18Pixels.height),value={structured:s,svg,png:b64(png),ms:performance.now()-started,metrics:result.metrics};w['p18_'+mode]=value;return value;},
 showComparison(){updateVisual({trace:w.p18_trace,font:w.p18_font});},
 showPanel(){const source=w.p18Source,r=w.p18_font,candidate={id:'p18-result',engine:'structured-redraw',engineVersion:'p18-fixed-ocr',svg:r.svg,structured:r.structured,preview:'data:image/png;base64,'+r.png,width:source.width,height:source.height,elapsedMs:r.ms,objects:[],objectsTruncated:false,quality:{status:'NEEDS_REVIEW',profile:'structured-redraw',issues:[]}};const draft={schemaVersion:1,id:'p18-draft',nodeId:'p18-fixture',boardId:'p18-board',source,host:source,config:w.p18Config,execution:'done',attachment:'draft',operationRevision:0,candidates:[candidate],selectedCandidateId:candidate.id,protectedRegions:[],selectedObjectIds:[]};const normalized=asVectorRebuildDraft(draft);if(!normalized)throw Error('完整面板草稿无法回开');showEditor(normalized);return true;},
};w.p18Ready=true;
`;
export async function startTextHarness({cache,evidence,port=1722,handle}){
 const dir=path.resolve(cache,'browser');await fs.mkdir(dir,{recursive:true});await fs.mkdir(evidence,{recursive:true});
 await fs.writeFile(path.join(dir,'index.html'),`<meta charset="utf-8"><script>if(!location.search.includes('browser=1'))window.__TAURI_INTERNALS__={};</script><div id="root"></div><script type="module" src="./harness.tsx"></script>`);await fs.writeFile(path.join(dir,'harness.tsx'),harness);
 const calls=[],errors=[];
 const server=await createServer({root,configFile:false,cacheDir:path.join(dir,'vite-cache'),plugins:[react({include:/\.(jsx|tsx)$/}),{name:'p18-native-bridge',enforce:'pre',resolveId(id){const name={'@tauri-apps/api/core':'core','@tauri-apps/api/path':'path','@tauri-apps/plugin-fs':'fs','@tauri-apps/plugin-dialog':'dialog'}[id];return name?'\0p18-'+name:undefined;},load(id){return id.startsWith('\0p18-')?stubs[id.slice(5)]:undefined;},configureServer(server){server.middlewares.use(async(req,res,next)=>{if(req.url!=='/p18-api')return next();try{let body='';for await(const chunk of req){body+=chunk;if(body.length>128*1024*1024)throw Error('桥接请求超限');}const request=JSON.parse(body);calls.push({cmd:request.cmd,operation:request.args?.operation,fixture:request.fixture});const result=await handle(request);res.setHeader('content-type','application/json');res.end(JSON.stringify(result??null));}catch(e){res.statusCode=500;res.setHeader('content-type','application/json');res.end(JSON.stringify({error:e.message}));}});}}],server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','nanoid','zustand','ag-psd','jszip','@xyflow/react','@tauri-apps/api/event','@tauri-apps/plugin-http','@tauri-apps/plugin-store'],entries:[path.join(dir,'index.html')]}});await server.listen();
 const chrome=process.env.MOMO_QA_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe';
 const require=createRequire(path.resolve('package.json')),moduleRoot=process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
 const {chromium}=require(path.join(moduleRoot,'playwright'));let browser,page;
 const url='http://127.0.0.1:'+port+'/'+path.relative(root,path.join(dir,'index.html')).replaceAll('\\','/');
 const evaluate=expression=>page.evaluate(expression);
 async function waitFor(expression,timeout=120000){try{await page.waitForFunction(expression,undefined,{timeout});}catch(e){throw Error(e.message+'；'+errors.join('；'));}}
 async function navigate(browserMode=false){await page.goto(url+(browserMode?'?browser=1':''),{waitUntil:'commit',timeout:120000});await waitFor('!!window.p18Ready');}
 async function screenshot(name,width=1440,height=1050){await page.setViewportSize({width,height});await page.waitForTimeout(200);await page.screenshot({path:path.join(evidence,name),fullPage:false});}
 async function close(){if(browser)await browser.close();await server.close();}
 try{
  // 依赖只读复用项目既有测试运行库；浏览器用户目录、下载、缓存均在本工作区。
  browser=await chromium.launchPersistentContext(path.join(dir,'playwright-profile'),{executablePath:chrome,headless:true,viewport:{width:1440,height:1050},downloadsPath:path.join(dir,'downloads'),env:process.env,args:['--disable-gpu','--disk-cache-dir='+path.join(dir,'chrome-cache')]});
  page=await browser.newPage();page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')console.error('browser:',m.text().slice(0,500));});await navigate();
  return {evaluate,waitFor,screenshot,navigate,close,calls,errors};
 }catch(e){await close();throw e;}
}
