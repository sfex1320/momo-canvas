/** M1生产Worker：缓存命中性能、并行/串行逐字节合同、冷缓存恢复与取消。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build,preview} from 'vite';
import {loadInput} from '../test-vector-structured-parity.mjs';
const root=process.cwd(),tmp=path.resolve('work/build-cache/tmp/vr-m1-worker'),out=path.resolve('work/build-cache/vr-m1-shots');
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=path.resolve('work/build-cache/tmp');
await fs.mkdir(tmp,{recursive:true});await fs.mkdir(out,{recursive:true});
const input=await loadInput('画板 1');
const encoded={...input,rgba:Buffer.from(input.rgba).toString('base64'),masks:input.masks.map(m=>({...m,mask:Buffer.from(m.mask).toString('base64')}))};
await fs.writeFile(path.join(tmp,'index.html'),'<meta charset="utf-8"><script type="module" src="./harness.ts"></script>');
await fs.writeFile(path.join(tmp,'harness.ts'),`
import {startStructuredRedraw,startRefitParts,releaseStructuredSession} from '/src/core/vectorRebuild/structured/client';
import {createReplay,StructuredRefitSessions} from '/src/core/vectorRebuild/structured/refit';
import {compactStructuredResult} from '/src/core/vectorRebuild/structuredCandidate';
import {createOffscreenRasterBackend} from '/src/core/vectorRebuild/structured/backend';
window.ready=true;window.run=async encoded=>{
 const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)),input={...encoded,rgba:new Uint8ClampedArray(bytes(encoded.rgba)),masks:encoded.masks.map(m=>({...m,mask:bytes(m.mask)}))};
 const result=await startStructuredRedraw(input,{candidateId:'perf'}).promise,candidate=compactStructuredResult(result,1);candidate.replay=await createReplay(result,input.masks);
 const rows=[],outputs=[];
 for(const name of ['手（右）','鞋（左）','文字','全部']){
  const ids=name==='全部'?candidate.parts:candidate.parts.filter(p=>p.name===name),patch=Object.fromEntries(ids.map(p=>[p.id,{tolerance:3,smoothing:100}]));
  const id=name==='全部'?'all':'perf';if(name==='全部')await startStructuredRedraw(input,{candidateId:id}).promise;
  const start=performance.now(),refit=await startRefitParts(id,candidate,patch,{recover:async()=>input}).promise;
  rows.push({name,elapsedMs:refit.elapsedMs,wallMs:performance.now()-start});outputs.push({patch,svg:refit.svg,candidate:refit.candidate});
 }
 const serial=new StructuredRefitSessions();await serial.run('serial',input,createOffscreenRasterBackend());
 for(const output of outputs){const expected=await serial.refit('serial',candidate,output.patch,createOffscreenRasterBackend());if(expected.svg!==output.svg||JSON.stringify(expected.candidate.parts)!==JSON.stringify(output.candidate.parts))throw Error('并行与串行几何逐字节不一致');}
 releaseStructuredSession('perf');const restored=await startRefitParts('perf',outputs[2].candidate,outputs[2].patch,{recover:async()=>input}).promise;
 if(restored.svg!==outputs[2].svg)throw Error('缓存回收后恢复不一致');
 const ctrl=new AbortController(),job=startRefitParts('all',candidate,outputs[3].patch,{signal:ctrl.signal,recover:async()=>input});ctrl.abort();const cancelled=await job.promise.then(()=>'',e=>e.name);
 return {rows,parallelByteEqual:true,recoveredByteEqual:true,cancelled};
};`);
const dist=path.join(tmp,'dist');await build({configFile:false,root,cacheDir:path.join(tmp,'vite-cache'),build:{outDir:dist,emptyOutDir:false,rollupOptions:{input:path.join(tmp,'index.html')}}});
const server=await preview({configFile:false,root,build:{outDir:dist},preview:{host:'127.0.0.1',port:0}});
const {chromium}=createRequire('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/placeholder.js')('playwright');
let context;
try{
 context=await chromium.launchPersistentContext(path.join(tmp,'chrome-profile'),{headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',env:process.env,args:['--disk-cache-dir='+path.join(tmp,'chrome-cache')],downloadsPath:path.join(tmp,'downloads')});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(String(e)));await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/work/build-cache/tmp/vr-m1-worker/index.html', { timeout: 120000 });await page.waitForFunction(()=>window.ready);
 const result=await page.evaluate(encoded=>window.run(encoded),encoded);assert.deepEqual(errors,[]);assert.equal(result.cancelled,'AbortError');
 await fs.writeFile(path.join(out,'production-worker.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
 for(const row of result.rows.filter(r=>r.name!=='全部'))assert.ok(row.wallMs<=1000,`${row.name}缓存命中须≤1秒，实际${row.wallMs}ms`);
 assert.ok(result.rows.find(r=>r.name==='全部').wallMs<=15000,'全部部件须≤15秒');
 console.log('PASS：生产Worker并行/串行逐字节一致、缓存恢复逐字节一致、取消、单部件≤1秒、全部≤15秒');
}finally{await context?.close();await new Promise(r=>server.httpServer.close(r));}
