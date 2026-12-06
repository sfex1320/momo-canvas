/** 新分支真实runner/store/runControl/SVG/Canvas；仅隔离IPC和磁盘，不运行旧模型路线。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import http from 'node:http';
import {pathToFileURL} from 'node:url';
const project=path.resolve('.'),out=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-vector-reference-redraw-lifecycle");
const cache=path.join(process.env.TEMP??path.resolve('work/build-cache/p11-w6'),'vector-reference-lifecycle');
await fs.mkdir(out,{recursive:true});await fs.mkdir(cache,{recursive:true});
let prelude=(await fs.readFile('scripts/test-vector-reference.mjs','utf8')).split('const rows=[];')[0];
prelude=prelude.replace("const root=path.resolve(fileURLToPath(new URL('..',import.meta.url)));",`const root=${JSON.stringify(project)};`);
await fs.writeFile(path.join(out,'protocol.mjs'),prelude+'\nexport {api,reset,protocolEntry,protocolPlugin,build,runtime,a,b,doubled};');
const h=await import(pathToFileURL(path.join(out,'protocol.mjs')).href);
const built=await h.build({stdin:{contents:h.protocolEntry,resolveDir:project},loader:{'.md':'text'},bundle:true,platform:'browser',format:'iife',globalName:'pipelineApi',write:false,plugins:[h.protocolPlugin]});
const server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><meta charset="UTF-8"><title>参考校准候选生命周期隔离验证</title>');});
await new Promise(r=>server.listen(Number(process.env.MOMO_QA_PORT??1432),'127.0.0.1',r));
let browser;const rows=[];
try{
 const {chromium}=h.runtime('playwright');
 browser=await chromium.launchPersistentContext(path.join(cache,'chrome-profile'),{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--disk-cache-dir='+path.join(cache,'chrome-cache')],downloadsPath:path.join(cache,'downloads')});
 const test=async(name,fn)=>{
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(String(e)));
  try{
   await page.goto('http://127.0.0.1:'+server.address().port, { timeout: 120000 });await page.addScriptTag({content:built.outputFiles[0].text});
   const seed=h.reset();
   await page.evaluate(({draft,files})=>{
    const q=globalThis.__q={draft,files:Object.fromEntries(Object.entries(files).map(([p,v])=>[p,new Uint8Array(v)])),ids:0,stores:0,invokes:[],deleted:[],errors:[],fetchGates:{},models:new Set()};
    q.dimensions=async bytes=>{const bitmap=await createImageBitmap(new Blob([new Uint8Array(bytes)]));try{return{w:bitmap.width,h:bitmap.height};}finally{bitmap.close();}};
    q.defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};q.tick=()=>new Promise(r=>setTimeout(r,0));
    q.until=async fn=>{for(let i=0;i<1000;i++){if(fn())return;await q.tick();}throw Error('bounded lifecycle wait failed');};
    q.board=pipelineApi.createStore(set=>({activeId:'board',boards:{board:{nodes:[],edges:[]}},nodes:[{id:'n',data:{src:'G:/source.png',rev:0,vectorRebuild:structuredClone(draft)}}],edges:[],updateData(id,patch){set(s=>({nodes:s.nodes.map(n=>n.id===id?{...n,data:{...n.data,...patch}}:n)}));}}));
    q.plan={schemaVersion:1,source:{hash:draft.source.hash,width:20,height:15,revision:0},reference:{hash:draft.reference.hash,width:40,height:30},referenceToSource:[.5,0,0,.5,0,0],maxResidualPx:.5,objects:[{id:'rect',geometry:{kind:'rectangle',x:0,y:0,width:10,height:10},front:[{model:[0,0],reference:[4,4]},{model:[10,0],reference:[24,4]},{model:[0,10],reference:[4,24]}],planar:true,joins:[],style:{fill:'none',stroke:'#1557cc',strokeWidth:1,opacity:1},occluders:[]}]};
    q.start=()=>pipelineApi.runVectorReferenceRedraw(q.draft,q.plan,()=>{});
   },{draft:seed.draft,files:Object.fromEntries(Object.entries(seed.files).map(([p,v])=>[p,Array.from(v)]))});
   await fn(page);assert.deepEqual(errors,[]);rows.push({name,passed:true});console.log('PASS',name);
  }catch(e){rows.push({name,passed:false,error:String(e)});console.error('FAIL',name,String(e));}finally{await page.close();}
 };
 await test('真实SVG审计/Canvas渲染/候选回开/冻结参考打包',async page=>{
  const r=await page.evaluate(async()=>{const q=__q,d=await q.start(),c=d.candidates.at(-1),opened=pipelineApi.asVectorRebuildDraft(JSON.parse(JSON.stringify(d)));const packed=await pipelineApi.inlineVectorMedia({vectorRebuild:{...d,reference:undefined},vectorRebuildHistory:[d]});const bad=structuredClone(d);delete bad.candidates.at(-1).referenceRedraw;return{execution:d.execution,engine:c.engine,meta:opened.candidates.at(-1).referenceRedraw,packed:packed.vectorRebuild.candidates.at(-1).referenceRedraw.reference.src,invalid:pipelineApi.asVectorRebuildDraft(bad)===undefined,invokes:q.invokes.length,stores:q.stores};});
  assert.equal(r.execution,'done');assert.equal(r.engine,'reference-calibrated');assert.ok(r.meta.calibration);assert.ok(r.packed.startsWith('data:image/png;base64,'));assert.equal(r.invalid,true);assert.equal(r.invokes,0);assert.equal(r.stores,1);
 });
 await test('空校准不误启动默认引擎',async page=>{const r=await page.evaluate(()=>{let n=0;for(const value of [undefined,null,[],0,''])try{pipelineApi.runVectorReferenceRedraw(__q.draft,value,()=>{});}catch{n++;}return{n,invokes:__q.invokes.length};});assert.equal(r.n,5);assert.equal(r.invokes,0);});
 await test('存储期间取消回收本次资产且保留旧候选',async page=>{const r=await page.evaluate(async()=>{const q=__q;q.storeGate=q.defer();const pending=q.start();await q.until(()=>q.stores===1);pipelineApi.cancelVectorRebuild(q.draft);q.storeGate.resolve();const d=await pending;return{execution:d.execution,deleted:q.deleted.length,candidates:d.candidates.length,old:!!q.files['G:/assets/preview.png']};});assert.equal(r.execution,'canceled');assert.equal(r.deleted,1);assert.equal(r.candidates,1);assert.equal(r.old,true);});
 await test('CAS冲突不覆盖新稿并回收本次资产',async page=>{const r=await page.evaluate(async()=>{const q=__q;q.storeGate=q.defer();const pending=q.start().catch(()=>null);await q.until(()=>q.stores===1);const cur=q.board.getState().nodes[0].data.vectorRebuild;q.board.getState().updateData('n',{vectorRebuild:{...cur,operationRevision:88,error:'other-owner'}});q.storeGate.resolve();await pending;return{draft:q.board.getState().nodes[0].data.vectorRebuild,deleted:q.deleted.length};});assert.equal(r.draft.operationRevision,88);assert.equal(r.draft.error,'other-owner');assert.equal(r.deleted,1);});
 await test('参考字节外部改写拒绝迟到候选并回收资产',async page=>{const r=await page.evaluate(async()=>{const q=__q;q.storeGate=q.defer();const pending=q.start();await q.until(()=>q.stores===1);q.files[q.draft.reference.src]=q.files['G:/other.png'];q.storeGate.resolve();const d=await pending;return{execution:d.execution,deleted:q.deleted.length,candidates:d.candidates.length,error:d.error};});assert.equal(r.execution,'failed');assert.equal(r.deleted,1);assert.equal(r.candidates,1);assert.match(r.error,/参考/);});
}finally{await browser?.close();await new Promise(r=>server.close(r));}
await fs.writeFile(path.join(out,'RESULT.json'),JSON.stringify({scope:'actual new runner plus browser SVG/Canvas; isolated disk/IPC; no desktop/model',rows},null,2));
if(rows.some(r=>!r.passed))process.exitCode=1;
