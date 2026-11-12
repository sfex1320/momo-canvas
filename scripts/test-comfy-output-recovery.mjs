// 真实恢复模块；隔离 HTTP 和 Tauri 原生字节端口，不访问真实服务或源文件。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {comfyLocalReadPortSource,resetComfyLocalReadPort} from './qa/comfy-local-read-port.mjs';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const saved=new Map(['window','fetch','__comfyImageRecovery'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
const q=globalThis.__comfyImageRecovery={allRequests:[]};
const file={filename:'图像_00010_.png',subfolder:'Qwen21_统一工作台',type:'output'};
const root='G:/便携Comfy',localPath=root+'/ComfyUI/output/'+file.subfolder+'/'+file.filename;
const bytes=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'));
const image='data:image/png;base64,'+Buffer.from(bytes).toString('base64');
const host='http://127.0.0.1:8909/',url=new URL('view',host);url.search=new URLSearchParams(file).toString();
const results=[];
const test=async(name,fn)=>{try{await fn();results.push({name,passed:true});console.log('通过：'+name);}catch(error){results.push({name,passed:false,error:error.stack||String(error)});console.error('失败：'+name+'\n'+(error.stack||error));}};
function reset(){
 Object.assign(q,{file:{...file},files:new Map(),requests:[]});resetComfyLocalReadPort(q,{maxBytes:100*1024*1024,file});
 q.fetch=async(input,init={})=>{init.signal?.throwIfAborted();const req={url:String(input),method:init.method??'GET'};q.requests.push(req);q.allRequests.push(req);assert.equal(req.method,'GET','恢复不允许重新提交生成');assert.equal(new URL(req.url).origin,new URL(host).origin);throw Error('服务离线');};
}
try{
 globalThis.window={__TAURI_INTERNALS__:{}};
 globalThis.fetch=async()=>{throw Error('禁止真实联网');};
 const ports={
  '@tauri-apps/api/core':comfyLocalReadPortSource('__comfyImageRecovery'),
  '@tauri-apps/plugin-fs':'export const stat=()=>{throw Error("恢复不得按源路径stat")};export const readFile=()=>{throw Error("恢复不得重新打开源路径")};',
  './http':'export const trimBase=s=>s.replace(/\\/+$/,"");export const readErrorBody=async r=>r.text();export const xfetch=(...args)=>globalThis.__comfyImageRecovery.fetch(...args);',
 };
 const built=await build({stdin:{contents:'export * from "./src/core/comfyOutput.ts";export {recoverComfyImageUrl} from "./src/core/services/comfy.ts";',resolveDir:resolve('.')},bundle:true,write:false,platform:'node',format:'cjs',logLevel:'silent',plugins:[{name:'图片恢复原生端口',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(ports,a.path)?{path:a.path,namespace:'port'}:undefined);b.onLoad({filter:/.*/,namespace:'port'},a=>({contents:ports[a.path],loader:'js'}));}}]});
 const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);const api=m.exports;
 await test('中文输出描述、原地址与配置根目录保持原值',async()=>{
  assert.deepEqual(api.comfyOutputSegments(file),['output','Qwen21_统一工作台','图像_00010_.png']);
  assert.deepEqual(api.comfyFileFromView(url.href,host),file);
  assert.deepEqual(api.comfyFileFromView(url.href,'127.0.0.1:8909'),file,'裸服务地址同样可以恢复已有图片');
  assert.equal(api.comfyFileFromView(url.href,'http://127.0.0.1:8188'),null);
  assert.equal(api.comfyFileFromView('http://evil.invalid/view?filename=a.png',host),null);
  assert.deepEqual(api.comfyOutputRoots({directory:'G:/Comfy',directRoot:'G:/Comfy/ComfyUI',bridgeDir:'G:/Comfy/ComfyUI/custom_nodes/momo_sync_bridge'}),['G:/Comfy/ComfyUI','G:/Comfy']);
 });
 await test('危险文件名、子目录和类型拒绝且不访问原生端口',async()=>{
  for(const bad of [{...file,filename:'../settings.json'},{...file,subfolder:'../input'},{...file,subfolder:'.. /input'},{...file,subfolder:'C:/Users'},{...file,filename:'.. '},{...file,type:'unknown'}]){
   reset();assert.throws(()=>api.comfyOutputSegments(bad));await assert.rejects(api.readLocalComfyImage(host,bad,[root]));assert.equal(q.nativeCalls.length,0);
  }
 });
 await test('真实文件头决定图片类型，HTML和错误MIME不能冒充图片',async()=>{
  assert.equal(api.comfyImageDataUrl(bytes),image);
  assert.equal(api.validateComfyImageDataUrl(image.replace('image/png','application/octet-stream')),image,'文件头决定实际图片类型');
  assert.throws(()=>api.validateComfyImageDataUrl('data:image/png;base64,PGh0bWw+NDA0PC9odG1sPg=='),/不是可读取的图片/);
  assert.throws(()=>api.comfyImageDataUrl(new TextEncoder().encode('<html>404</html>')),/不是可读取的图片/);
 });
 await test('HTTP成功不读取本机；HTTP失败或无效图片恢复原始字节',async()=>{
  let reads=0;assert.equal(await api.downloadComfyImage(async()=>image,async()=>{reads++;return image;}),image);assert.equal(reads,0);
  assert.equal(await api.downloadComfyImage(async()=>{throw Error('服务离线');},async()=>{reads++;return image;}),image);assert.equal(reads,1);
  assert.equal(await api.downloadComfyImage(async()=>'data:text/html;base64,ZXJyb3I=',async()=>image),image);
  await assert.rejects(api.downloadComfyImage(async()=>{throw Error('服务离线');}),/图片已生成.*无需重新生成/);
 });
 await test('完整HTTP下载超时后仍能恢复已生成本机图片',async()=>{
  assert.equal(await api.downloadComfyImage(()=>new Promise(()=>{}),async()=>image,undefined,10),image,'完整图片下载包含读取响应体的总时限');
 });
 await test('开始前和HTTP下载中取消均不触发本机回退',async()=>{
  const controller=new AbortController();controller.abort();
  await assert.rejects(api.downloadComfyImage(async()=>{throw Error('不能执行');},async()=>{throw Error('不能读取');},controller.signal),error=>error.name==='AbortError');
  const inFlight=new AbortController();let fallbackReads=0;
  const pending=api.downloadComfyImage(()=>new Promise(()=>{}),async()=>{fallbackReads++;return image;},inFlight.signal,10000);
  inFlight.abort();await assert.rejects(pending,error=>error.name==='AbortError');assert.equal(fallbackReads,0,'取消不应触发本机恢复或等待响应体超时');
 });
 await test('原生图片端口按完整文件描述、100MB与独立请求ID读取',async()=>{
  reset();q.files.set(localPath,{bytes});assert.equal(await api.readLocalComfyImage(host,file,[root]),image);
  assert.equal(q.nativeCalls.length,1);assert.deepEqual(q.nativeCalls[0].roots,[root]);assert.equal(q.nativeCalls[0].timeoutMs,30000);assert.equal(q.cancels.length,0);assert.deepEqual(q.reads,[localPath]);
 });
 await test('原生临时输出与localhost、IPv6回环地址均可读取',async()=>{
  for(const localHost of ['http://localhost:8188','http://[::1]:8188']){reset();q.file={...file,type:'temp'};q.files.set(root+'/temp/'+file.subfolder+'/'+file.filename,{bytes});assert.equal(await api.readLocalComfyImage(localHost,q.file,[root]),image);assert.equal(q.nativeCalls[0].fileType,'temp');}
 });
 await test('远程服务、未配置与不安全根目录在调用原生之前拒绝',async()=>{
  for(const [address,roots] of [['https://remote.invalid',[root]],['https://localhost.evil.invalid',[root]],[host,[]],[host,['relative']],[host,['\\\\server\\share']],[host,['\\\\?\\G:\\Comfy']]]){
   reset();await assert.rejects(api.readLocalComfyImage(address,file,roots));assert.equal(q.nativeCalls.length,0);assert.equal(q.requests.length,0);
  }
 });
 await test('input类型不属于本机恢复范围',async()=>{
  reset();await assert.rejects(api.readLocalComfyImage(host,{...file,type:'input'},[root]));assert.equal(q.nativeCalls.length,0);
 });
 await test('浏览器预览明确提示不支持本机恢复，且不调用原生',async()=>{
  reset();const original=globalThis.window;globalThis.window={};
  try{await assert.rejects(api.readLocalComfyImage(host,file,[root]),/浏览器.*(不支持|无法|不能)|桌面版/);assert.equal(q.nativeCalls.length,0);}finally{globalThis.window=original;}
 });
 await test('原生文件不存在、超时和超限错误均不被当作成功',async()=>{
  for(const message of ['ComfyUI 本机文件不存在','ComfyUI 本机文件读取超时','ComfyUI 本机文件超过100MB']){reset();q.nativeError=message;await assert.rejects(api.readLocalComfyImage(host,file,[root]),new RegExp(message));assert.equal(q.nativeCalls.length,1);}
 });
 await test('原生空文件与HTML字节仍在图片校验拒绝',async()=>{
  for(const invalid of [new Uint8Array(),new TextEncoder().encode('<html>404</html>')]){reset();q.onNative=async()=>invalid.buffer;await assert.rejects(api.readLocalComfyImage(host,file,[root]),/图片|为空/);}
 });
 await test('原生读取中取消只取消相同请求ID，迟到字节不发布',async()=>{
  reset();const controller=new AbortController();let entered,release;const gate=new Promise(r=>entered=r);
  q.onNative=()=>{entered();return new Promise(r=>release=r);};
  const pending=api.readLocalComfyImage(host,file,[root],controller.signal);await gate;controller.abort();await assert.rejects(pending,e=>e.name==='AbortError');
  assert.deepEqual(q.cancels,[q.nativeCalls[0].requestId]);release(bytes.slice().buffer);await new Promise(r=>setImmediate(r));
 });
 await test('原生总时限会取消后台读取，且迟到字节不能成功',async()=>{
  reset();let release;q.onNative=()=>new Promise(r=>release=r);
  await assert.rejects(api.readLocalComfyImage(host,file,[root],undefined,10),/超时/);assert.deepEqual(q.cancels,[q.nativeCalls[0].requestId]);assert.equal(q.nativeCalls[0].timeoutMs,10);release(bytes.slice().buffer);await new Promise(r=>setImmediate(r));
 });
 await test('当前Comfy图片地址离线时走原生恢复，并给出恢复来源且零POST',async()=>{
  reset();q.files.set(localPath,{bytes});let recovered=0;
  assert.equal(await api.recoverComfyImageUrl(host,url.href,[root],undefined,false,()=>recovered++),image);
  assert.equal(recovered,1);assert.equal(q.nativeCalls.length,1);assert.equal(q.requests.length,1);assert.ok(q.requests.every(r=>r.method==='GET'));
 });
 await test('浏览器优先本机恢复且HTTP离线时保留桌面版提示，零原生调用和POST',async()=>{
  reset();const original=globalThis.window;globalThis.window={};
  try{await assert.rejects(api.recoverComfyImageUrl(host,url.href,[root],undefined,true),/浏览器.*(不支持|无法|不能)|桌面版/);assert.equal(q.nativeCalls.length,0);assert.equal(q.requests.length,1);assert.ok(q.requests.every(r=>r.method==='GET'));}finally{globalThis.window=original;}
 });
 await test('优先本机读取不存在且HTTP离线时同时保留两项失败原因',async()=>{
  reset();q.nativeError='ComfyUI 本机文件不存在';
  await assert.rejects(api.recoverComfyImageUrl(host,url.href,[root],undefined,true),error=>{assert.match(error.message,/本机文件不存在/);assert.match(error.message,/服务离线/);return true;});
  assert.equal(q.nativeCalls.length,1);assert.equal(q.requests.length,1);assert.ok(q.requests.every(r=>r.method==='GET'));
 });
 assert.ok(q.allRequests.every(r=>r.method==='GET'),'所有恢复场景均无POST');
 const failed=results.filter(r=>!r.passed).length;console.log(results.length-failed+' 项通过，'+failed+' 项失败；无真实网络、源路径重开或重新生成。');
 if(process.env.MOMO_QA_EVIDENCE){await mkdir(process.env.MOMO_QA_EVIDENCE,{recursive:true});await writeFile(resolve(process.env.MOMO_QA_EVIDENCE,'image-results.json'),JSON.stringify({passed:results.length-failed,failed,results},null,2));}
 process.exitCode=failed?1:0;
}finally{for(const [key,descriptor] of saved)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
