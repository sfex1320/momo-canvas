/** I2e：真实 store/适配器，隔离宿主边界；不启动应用、不下载。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
// 本测试只需打包状态模块；产物沿用本次 TEMP，不加载像素测试的固定缓存。
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const out=path.resolve(process.env.TEMP??'work/build-cache/p12x-vinstall');await fs.mkdir(out,{recursive:true});
const bundle=await build({stdin:{contents:"export * from './src/core/stores/vectorPartsStore';export * from './src/core/vectorRebuild/structured/partDetection';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'isolated-host',setup(b){
  b.onResolve({filter:/\/utils$/},()=>({path:'utils',namespace:'stub'}));
  b.onResolve({filter:/\/uiStore$/},()=>({path:'ui',namespace:'stub'}));
  b.onResolve({filter:/\/settingsStore$/},()=>({path:'settings',namespace:'stub'}));
  b.onLoad({filter:/.*/,namespace:'stub'},({path:p})=>({contents:p==='utils'?'export const isTauri=false;let i=0;export const uid=()=>String(++i);export const errMsg=String;':p==='ui'?'export const pushError=()=>{};export const useUi={getState:()=>({openSettings(){}})};':'export const useSettings={getState:()=>({settings:{network:{directAll:false}}})};'}));
}}]});
const file=path.join(out,'parts-status.mjs');await fs.writeFile(file,bundle.outputFiles[0].text);
const api=await import(pathToFileURL(file).href+'?'+Date.now());
const calls=[];let resolveStatus, resolveFull, rejectFull, progress;
const host={desktop:true,listen:async(_event,cb)=>{progress=cb;return()=>{progress=undefined;};},invoke:async(cmd,args)=>{
  calls.push({cmd,args});
  if(cmd==='vector_parts_status')return args?.full?new Promise((res,rej)=>{resolveFull=res;rejectFull=rej;}):new Promise(res=>{resolveStatus=res;});
  if(cmd==='vector_parts_install')throw '部件模型下载失败：连接断开。已下载的部分已保留，可稍后继续，或切换下载源后继续';
  if(cmd==='vector_parts_detect')return {width:1,height:1,modelVersion:'test',detections:[]};
  if(cmd==='vector_parts_cancel')rejectFull(Error('已取消'));
  if(cmd==='vector_parts_uninstall')return {state:'notInstalled'};
}};
const store=api.createVectorPartsStore(host);
assert.equal(store.getState().status.state,'checking','首次检查完成前不能宣称未安装');
const a=store.getState().refresh(),b=store.getState().refresh();
assert.equal(calls.length,1,'并发挂载只发起一次状态检查');
resolveStatus({state:'installed'});await Promise.all([a,b]);
await api.detectParts(new Uint8Array(),{width:1,height:1},undefined,host);
await api.detectParts(new Uint8Array(),{width:1,height:1},undefined,host);
assert.equal(calls.filter(c=>c.cmd==='vector_parts_status').length,1,'生成复用会话内已确认状态');
let pending=store.getState().verify();await new Promise(r=>setTimeout(r,0));
assert.equal(store.getState().status.state,'checking');
const taskId=store.getState().taskId;assert.ok(taskId);
progress({payload:{taskId,stage:'完整校验',received:5,total:10,completed:0,steps:1,step:1}});
assert.equal(store.getState().progress.received,5);
resolveFull({state:'installed'});await pending;
assert.equal(store.getState().status.state,'installed');assert.equal(store.getState().taskId,undefined);
pending=store.getState().verify();await new Promise(r=>setTimeout(r,0));
await store.getState().cancel();await new Promise(r=>setTimeout(r,0));
// 取消后恢复原状态，不立即启动另一轮检查；陈旧成功缓存已失效。
await pending;
assert.equal(store.getState().status.state,'installed');assert.equal(store.getState().error,undefined);
const now=Date.now;Date.now=()=>now()+10*60*1000+1;
const expired=api.partDetectionStatus(host);await new Promise(r=>setTimeout(r,0));resolveStatus({state:'installed'});await expired;Date.now=now;
assert.equal(calls.filter(c=>c.cmd==='vector_parts_status'&&!c.args?.full).length,2,'超过十分钟重新快检');
await store.getState().uninstall();
const afterUninstall=api.partDetectionStatus(host);await new Promise(r=>setTimeout(r,0));resolveStatus({state:'notInstalled'});assert.equal((await afterUninstall).state,'notInstalled');
const partialRefresh=store.getState().refresh(true);await new Promise(r=>setTimeout(r,0));resolveStatus({state:'notInstalled',partialBytes:12345});await partialRefresh;
assert.equal(store.getState().status.partialBytes,12345,'保留 Rust 返回的 partialBytes');
const failedInstall=store.getState().install('mirror');await new Promise(r=>setTimeout(r,0));resolveStatus({state:'notInstalled',partialBytes:23456});await failedInstall;
assert.equal(store.getState().status.partialBytes,23456);
assert.equal(store.getState().error,'部件模型下载失败：连接断开。已下载的部分已保留，可稍后继续，或切换下载源后继续','失败文案不得二次包装');
console.log('PASS I2e：初始检查中、并发去重、生成复用、完整校验进度/取消、十分钟过期、卸载失效、partialBytes透传、下载错误原文');
