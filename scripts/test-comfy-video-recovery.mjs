// 真实输出恢复与字节读取模块；仅隔离 HTTP/Tauri 文件端口，不连接服务或生成媒体。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existsSync,statSync} from 'node:fs';
import {resolve,join,relative} from 'node:path';
const root=resolve('.'),checkout=resolve(process.env.MOMO_VIDEO_CHECKOUT||root);
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve(join(root,'node_modules/vite/package.json')))('esbuild');
const source=name=>existsSync(join(checkout,name))?join(checkout,name):join(root,name);
const saved=new Map(['window','fetch','__comfyVideoRecovery'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
const mp4=new Uint8Array(Buffer.from('000000186674797069736f6d0000020069736f6d69736f32000000086d646174','hex'));
const file={filename:'镜头一_00001.mp4',subfolder:'H3/原始输出',type:'output'};
const localPath='G:/便携Comfy/ComfyUI/output/H3/原始输出/镜头一_00001.mp4';
const html=new TextEncoder().encode('<html>403 Origin forbidden</html>');
const q=globalThis.__comfyVideoRecovery={};
const ports={
 './http':`export const trimBase=s=>s.replace(/\\/+$/,'');export const readErrorBody=async r=>r.text();export const xfetch=(...a)=>globalThis.__comfyVideoRecovery.fetch(...a);`,
 '@tauri-apps/api/core':`export const convertFileSrc=s=>s;`,
 '@tauri-apps/api/path':`export const join=async(...p)=>p.join('/').replace(/\\\\/g,'/');`,
 '@tauri-apps/plugin-fs':`export const stat=async path=>{const q=globalThis.__comfyVideoRecovery;q.stats.push(path);const f=q.files.get(path);if(!f)throw Error('文件不存在');await q.onStat?.(path);return {isFile:f.isFile??true,size:f.size??f.bytes.byteLength};};export const readFile=async path=>{const q=globalThis.__comfyVideoRecovery;q.reads.push(path);const f=q.files.get(path);if(!f)throw Error('文件不存在');await q.onRead?.(path);return f.bytes;};`,
};
let passed=0,failed=0;
const test=async(name,fn)=>{try{await fn();passed++;console.log('通过：'+name);}catch(e){failed++;console.error('失败：'+name+'\n'+(e.stack||e));}};
function reset(host='http://127.0.0.1:8909'){
 Object.assign(q,{host,files:new Map(),stats:[],reads:[],requests:[],file:{...file},additionalFiles:[],key:'images',onStat:undefined,onRead:undefined,view:()=>new Response(html,{status:403,headers:{'content-type':'text/html'}})});
 q.fetch=async(input,init={})=>{init.signal?.throwIfAborted();const url=new URL(String(input));assert.equal(url.origin,host,'只允许当前隔离服务');q.requests.push({method:init.method??'GET',path:url.pathname});if(url.pathname==='/history/owned-job')return Response.json({'owned-job':{status:{status_str:'success'},outputs:{'19':{[q.key]:[q.file,...q.additionalFiles]},'99':{videos:[{filename:'不属于本分支.mp4'}]}}}});if(url.pathname==='/view')return q.view(url,init);throw Error('禁止的请求 '+url.pathname);};
 return {kind:'comfy',host,id:'owned-job',acceptedAt:1,outputNodeIds:['19'],workflowNodeIds:['19']};
}
try{
 globalThis.window={__TAURI_INTERNALS__:{}};
 globalThis.fetch=async()=>{throw Error('禁止真实联网');};
 const built=await build({stdin:{contents:`export * from ${JSON.stringify(source('src/core/services/comfy.ts'))};export * from ${JSON.stringify(source('src/core/comfyOutput.ts'))};export {fetchBytes} from ${JSON.stringify(source('src/core/services/assetFiles.ts'))};`,resolveDir:root},bundle:true,write:false,platform:'node',format:'cjs',logLevel:'silent',plugins:[{name:'本机视频只读端口',setup(b){
  b.onResolve({filter:/.*/},a=>{
   if(Object.hasOwn(ports,a.path))return {path:a.path,namespace:'port'};
   if(a.path.startsWith('.')||/^[a-z]:[\\/]/i.test(a.path)){
    const raw=resolve(a.resolveDir,a.path),candidates=[raw,raw+'.ts',raw+'.tsx',join(raw,'index.ts')],isFile=p=>existsSync(p)&&statSync(p).isFile();
    const found=candidates.find(isFile)||candidates.map(p=>join(root,relative(checkout,p))).find(isFile);
    if(found)return {path:found};
   }
  });b.onLoad({filter:/.*/,namespace:'port'},a=>({contents:ports[a.path],loader:'js'}));
 }}]});
 const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);const api=m.exports;
 await test('本机H3 images键的MP4从配置目录恢复为绝对路径，原fetchBytes可读取',async()=>{
  const job=reset();q.files.set(localPath,{bytes:mp4});
  const result=await api.recoverComfyJobResult(job,{localOutputRoots:['G:/便携Comfy']});
  assert.deepEqual(result.videos,[localPath]);assert.deepEqual((await api.fetchBytes(result.videos[0])).bytes,mp4);
  assert.ok(q.requests.every(r=>r.method==='GET'));assert.equal(q.requests.filter(r=>r.path==='/view').length,0,'可用本机原文件无需经过Origin受限HTTP');
 });
 for(const key of ['videos','gifs'])await test(`本机${key}视频沿用原文件描述与分支范围`,async()=>{
  const job=reset();q.key=key;q.files.set(localPath,{bytes:mp4});const result=await api.recoverComfyJobResult(job,{localOutputRoots:['G:/便携Comfy/ComfyUI']});assert.deepEqual(result.videos,[localPath]);
 });
 await test('本机目录不可用时HTTP成功仍取实际视频字节，不回退原URL',async()=>{
  const job=reset();q.view=()=>new Response(mp4,{headers:{'content-type':'application/octet-stream'}});const result=await api.recoverComfyJobResult(job,{localOutputRoots:['G:/便携Comfy']});assert.match(result.videos[0],/^blob:/);URL.revokeObjectURL(result.videos[0]);assert.ok(q.requests.every(r=>r.method==='GET'));
 });
 await test('远程服务即使携带本机roots也禁止尝试本机文件',async()=>{
  const job=reset('https://remote.invalid');q.files.set(localPath,{bytes:mp4});q.view=()=>new Response(mp4,{headers:{'content-type':'video/mp4'}});const result=await api.recoverComfyJobResult(job,{localOutputRoots:['G:/便携Comfy']});assert.match(result.videos[0],/^blob:/);assert.equal(q.stats.length,0);URL.revokeObjectURL(result.videos[0]);
 });
 await test('HTTP403和HTML不得回传blob或原URL，恢复失败不POST新任务',async()=>{
  const job=reset('https://remote.invalid');await assert.rejects(api.recoverComfyJobResult(job),/视频已生成.*无需重新生成/);assert.ok(q.requests.every(r=>r.method==='GET'));
 });
 await test('伪装video MIME的200 HTML同样拒绝',async()=>{
  const job=reset('https://remote.invalid');q.view=()=>new Response(html,{headers:{'content-type':'video/mp4'}});await assert.rejects(api.recoverComfyJobResult(job),/视频已生成.*无需重新生成/);
 });
 for(const bytes of [new Uint8Array(),new Uint8Array([0,0,0,16,102,116,121,112])])await test(`空文件或截断视频头不能成功（${bytes.length}字节）`,async()=>{
  const job=reset('https://remote.invalid');q.view=()=>new Response(bytes);await assert.rejects(api.recoverComfyJobResult(job),/视频已生成.*无需重新生成/);
 });
 for(const bad of [{...file,filename:'../settings.mp4'},{...file,subfolder:'../private'},{...file,subfolder:'.. /private'},{...file,subfolder:'C:/private'},{...file,type:'other'}])await test('危险视频路径在文件读取和HTTP/view前拒绝：'+JSON.stringify(bad),async()=>{
  const job=reset();q.file=bad;await assert.rejects(api.recoverComfyJobResult(job,{localOutputRoots:['G:/便携Comfy']}));assert.equal(q.stats.length,0);assert.equal(q.requests.filter(r=>r.path==='/view').length,0);
 });
 await test('未配置和相对根目录不猜测文件位置',async()=>{
  reset();await assert.rejects(api.readLocalComfyVideo(q.host,file,[]));await assert.rejects(api.readLocalComfyVideo(q.host,file,['relative']));assert.equal(q.stats.length,0);
 });
 for(const value of [{size:0},{size:256*1024*1024+1},{isFile:false}])await test('本机非文件、空文件与超过256MiB在readFile前拒绝：'+JSON.stringify(value),async()=>{
  reset();q.files.set(localPath,{bytes:mp4,...value});await assert.rejects(api.readLocalComfyVideo(q.host,file,['G:/便携Comfy']));assert.equal(q.reads.length,0);
 });
 await test('本机实际内容仍核对视频头，stat不能让HTML通过',async()=>{
  reset();q.files.set(localPath,{bytes:html});await assert.rejects(api.readLocalComfyVideo(q.host,file,['G:/便携Comfy']),/视频|读取/);
 });
 await test('远程Content-Length超过上限直接拒绝',async()=>{
  const job=reset('https://remote.invalid');q.view=()=>new Response(mp4,{headers:{'content-length':String(256*1024*1024+1)}});await assert.rejects(api.recoverComfyJobResult(job),/视频已生成.*无需重新生成/);
 });
 await test('无Content-Length的流同样限制实际累计字节',async()=>{
  const chunk=new Uint8Array(16*1024*1024);chunk.set(mp4);let reads=0;
  await assert.rejects(api.downloadComfyVideo(async()=>new Response(new ReadableStream({pull(c){if(reads++<17)c.enqueue(chunk);else c.close();}}))),/超过|上限/);
 });
 await test('总时限涵盖HTTP响应体而非只等待响应头',async()=>{
  await assert.rejects(api.downloadComfyVideo(async()=>new Response(new ReadableStream({start(c){c.enqueue(mp4);}})),undefined,undefined,10),/视频已生成.*超时/);
 });
 await test('总时限涵盖本机文件读取，迟到文件不发布',async()=>{
  let release,reads=0;const pending=api.downloadComfyVideo(async()=>{reads++;throw Error('不能继续HTTP');},()=>new Promise(r=>release=r),undefined,10);await assert.rejects(pending,/视频已生成.*超时/);release(localPath);await new Promise(r=>setTimeout(r,0));assert.equal(reads,0);
 });
 await test('响应体读取中取消立即退出，不返回结果或发新提交',async()=>{
  const job=reset('https://remote.invalid'),controller=new AbortController();let entered;
  const gate=new Promise(r=>entered=r);q.view=()=>{entered();return new Response(new ReadableStream({start(c){c.enqueue(mp4);}}));};
  const pending=api.recoverComfyJobResult(job,{signal:controller.signal});await gate;controller.abort();await assert.rejects(pending,e=>e.name==='AbortError');assert.ok(q.requests.every(r=>r.method==='GET'));
 });
 await test('本机读取后取消不回退HTTP或发布迟到路径',async()=>{
  const job=reset(),controller=new AbortController();q.files.set(localPath,{bytes:mp4});q.onRead=()=>controller.abort();await assert.rejects(api.recoverComfyJobResult(job,{localOutputRoots:['G:/便携Comfy'],signal:controller.signal}),e=>e.name==='AbortError');assert.equal(q.requests.filter(r=>r.path==='/view').length,0);
 });
 await test('多视频后项失败时撤回本轮未交付blob，避免失败任务遗留对象URL',async()=>{
  const job=reset('https://remote.invalid');q.additionalFiles=[{...file,filename:'second.mp4'}];q.view=url=>url.searchParams.get('filename')===file.filename?new Response(mp4):new Response(html,{status:403});
  const create=URL.createObjectURL,revoke=URL.revokeObjectURL,created=[],revoked=[];
  URL.createObjectURL=blob=>{const url=create(blob);created.push(url);return url;};URL.revokeObjectURL=url=>{revoked.push(url);revoke(url);};
  try{await assert.rejects(api.recoverComfyJobResult(job));assert.equal(created.length,1);assert.deepEqual(revoked,created);}finally{URL.createObjectURL=create;URL.revokeObjectURL=revoke;for(const url of created)revoke(url);}
 });
 await test('文件头决定MP4/WebM/AVI类型，拒绝AVIF图片头',async()=>{
  assert.equal(api.validateComfyVideoBytes(mp4),'video/mp4');
  assert.equal(api.validateComfyVideoBytes(new Uint8Array([0x1a,0x45,0xdf,0xa3,...new TextEncoder().encode('....webm....')])),'video/webm');
  assert.equal(api.validateComfyVideoBytes(new Uint8Array([82,73,70,70,16,0,0,0,65,86,73,32,0,0,0,0])),'video/x-msvideo');
  const avif=mp4.slice();avif.set(new TextEncoder().encode('avif'),8);assert.throws(()=>api.validateComfyVideoBytes(avif),/视频/);
 });
 console.log(`${passed} 项通过，${failed} 项失败；使用真实恢复/路径/字节模块与隔离HTTP和文件端口，无真实生成。`);process.exitCode=failed?1:0;
}finally{for(const [key,descriptor] of saved)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
