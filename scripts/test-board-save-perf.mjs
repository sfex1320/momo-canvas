// Chromium 主线程与 CDP 堆采样；旧生产源码保存在测试夹具中，前后使用同一场景。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {blobCode,sources,transform,report,digest} from './p10d1-save-harness.mjs';
const require=createRequire(import.meta.url),runtime=process.env.MOMO_QA_NODE_MODULES;
assert(runtime,'请指定 MOMO_QA_NODE_MODULES');
const {chromium}=require(join(runtime,'playwright')),phase=process.env.MOMO_QA_PHASE??'after';
const {save,blob}=await sources(phase),code=await blobCode(phase);
const hostCode=(await transform(`window.makeSaveHost=(externalizeBoards,initial)=>{let state=initial,protectMode=false,saveSeq=0,boardSaveChain=Promise.resolve(),saveTimer=null,lastRollingBackup=0;const BACKUP_ROLLING='boards.backup.rolling.json';const useBoard={getState:()=>state,setState:p=>{state={...state,...p};}};const saveJSON=async(f,k,v)=>{window.persisted=JSON.stringify({[k]:v});};${save.replace(/^export /gm,'')}return {save:saveBoardSnapshot,change:i=>{state={...state,nodes:state.nodes.map((n,j)=>j===3?{...n,position:{x:i,y:0}}:n)};}};};`,{loader:'ts',target:'es2022'})).code;
const server=createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta charset="utf-8"><title>P10d1 隔离保存基准</title>');});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(Number(process.env.MOMO_QA_PORT??1430),'127.0.0.1',resolve);});
let browser;
try{
 browser=await chromium.launch({headless:true,args:['--js-flags=--expose-gc','--enable-precise-memory-info']});
 const page=await browser.newPage();await page.goto(`http://127.0.0.1:${server.address().port}`, { timeout: 120000 });
 await page.evaluate(({code,hostCode})=>{
  const files=new Set(),ports={fs:{exists:async p=>p.endsWith('/blobs')||files.has(p),mkdir:async()=>{},writeTextFile:async p=>{files.add(p);}},path:{appDataDir:async()=> 'G:/isolated',join:async(...p)=>p.join('/')}},module={exports:{}};
  new Function('module','exports','ports',code)(module,module.exports,ports);new Function(hostCode)();
  const make=(size,id)=>{const bytes=new Uint8Array(size);bytes.fill(65+id%26);const head=new TextEncoder().encode('data:image/png;base64,'+String(id).padStart(12,'0'));bytes.set(head);return new TextDecoder().decode(bytes);};
  const images=(n,size,offset)=>Array.from({length:n},(_,i)=>({id:'img-'+(offset+i),type:'image',position:{x:0,y:0},data:{src:make(size,offset+i)}}));
  const nodes=[...images(3,8*1024**2,0),...Array.from({length:50},(_,i)=>({id:'plain-'+i,type:'note',position:{x:0,y:0},data:{text:'普通节点 '+i}}))];
  const rec=(id,nodes)=>({meta:{id,name:id,updatedAt:1},nodes,edges:[]}),boards={active:rec('active',nodes)};let inactiveReads=0;
  for(let i=0;i<10;i++){const imgs=images(2,4*1024**2,3+i*2),record=rec('b'+i,imgs);Object.defineProperty(record,'nodes',{enumerable:true,get:()=>{inactiveReads++;return imgs;}});boards['b'+i]=record;}
  window.qa={host:window.makeSaveHost(module.exports.externalizeBoards,{boards,order:Object.keys(boards),activeId:'active',archived:{},nodes,edges:[],loaded:true}),reads:()=>inactiveReads,reset:()=>{inactiveReads=0;}};
 },{code,hostCode});
 const cdp=await page.context().newCDPSession(page);await cdp.send('HeapProfiler.collectGarbage');
 const heap=async()=>{const h=await cdp.send('Runtime.getHeapUsage');return {heap:h.usedSize,backing:h.backingStorageSize??0,total:h.usedSize+(h.backingStorageSize??0)};};
 const runs=[];
 async function measure(name,count){await cdp.send('HeapProfiler.collectGarbage');const base=await heap(),samples=[base];let running=true;
  const sampling=(async()=>{while(running){samples.push(await heap());await new Promise(r=>setTimeout(r,5));}})();
  const result=await page.evaluate(async count=>{const sync=[],memory=[],memoryBase=performance.memory.usedJSHeapSize,start=performance.now();for(let i=0;i<count;i++){qa.host.change(i);const t=performance.now(),p=qa.host.save(false);sync.push(performance.now()-t);memory.push(performance.memory.usedJSHeapSize);await p;memory.push(performance.memory.usedJSHeapSize);}return {syncMs:sync,totalMs:performance.now()-start,inactiveReads:qa.reads(),savedBytes:window.persisted.length,mainThreadHeapPeakExtraBytes:Math.max(...memory)-memoryBase};},count);
  running=false;await sampling;samples.push(await heap());await cdp.send('HeapProfiler.collectGarbage');
  runs.push({name,...result,base,peakExtraBytes:Math.max(...samples.map(s=>s.total))-base.total,afterGC:await heap(),samples:samples.length});
 }
 await measure('cold-single',1);await page.evaluate(()=>qa.reset());await measure('warm-single',1);await page.evaluate(()=>qa.reset());await measure('20-changes-and-saves',20);
 if(phase==='after')assert.equal(runs.at(-1).inactiveReads,0,'非活动画布不得再次深走');
 await report('save-perf-'+phase,{phase,blobSHA256:digest(blob),saveSHA256:digest(save),engine:await browser.version(),scenario:{activeImages:3,activeImageChars:8*1024**2,ordinaryNodes:50,inactiveBoards:10,inactiveImagesEach:2,inactiveImageChars:4*1024**2},memoryMethod:'Runtime.getHeapUsage usedSize + backingStorageSize，5ms异步采样，额外内存相对各段GC后基线；隔离文件边界，不含Rust/IPC。',runs,targetSyncMs:50,withinTarget:runs.every(r=>Math.max(...r.syncMs)<=50)});
}finally{await browser?.close();await new Promise(r=>server.close(r));}
