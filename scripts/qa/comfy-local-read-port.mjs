import assert from 'node:assert/strict';

/** 只替代 Tauri 原生端口；所有路径、下载、媒体校验仍运行生产模块。 */
export const comfyLocalReadPortSource = state => `export const convertFileSrc=s=>s;export const invoke=(command,args)=>globalThis[${JSON.stringify(state)}].invoke(command,args);`;

export function resetComfyLocalReadPort(q, {maxBytes, file}) {
 Object.assign(q,{nativeCalls:[],cancels:[],stats:[],reads:[],onRead:undefined,onNative:undefined,nativeError:undefined});
 q.invoke=async(command,args)=>{
  if(command==='comfy_local_read_cancel'){
   assert.deepEqual(Object.keys(args),['requestId']);
   assert.equal(typeof args.requestId,'string');
   q.cancels.push(args.requestId);return;
  }
  assert.equal(command,'comfy_local_read','本机恢复只允许新的句柄校验命令');
  assert.deepEqual(Object.keys(args).sort(),['fileType','filename','maxBytes','requestId','roots','subfolder','timeoutMs']);
  assert.ok(Array.isArray(args.roots)&&args.roots.length>0);
  assert.deepEqual({fileType:args.fileType,filename:args.filename,subfolder:args.subfolder},{fileType:q.file?.type??file.type,filename:q.file?.filename??file.filename,subfolder:q.file?.subfolder??file.subfolder});
  assert.equal(args.maxBytes,maxBytes,'原生上限必须与实际媒体类型一致');
  assert.ok(Number.isFinite(args.timeoutMs)&&args.timeoutMs>0&&args.timeoutMs<=300000);
  assert.match(args.requestId,/^[\w-]{8,128}$/);
  q.nativeCalls.push(structuredClone(args));
  if(q.nativeError)throw q.nativeError;
  if(q.onNative)return q.onNative(args);
  for(const root of args.roots)for(const base of [root,root+'/ComfyUI']){
   const path=[base,args.fileType,args.subfolder,args.filename].filter(Boolean).join('/').replaceAll('\\','/');
   q.stats.push(path);const entry=q.files.get(path);if(!entry)continue;
   const size=entry.size??entry.bytes.byteLength;
   if(entry.isFile===false||!Number.isFinite(size)||size<=0||size>args.maxBytes)throw Error('ComfyUI 本机文件无效或超过大小上限');
   q.reads.push(path);await q.onRead?.(args);
   return entry.bytes.slice().buffer;
  }
  throw Error('ComfyUI 本机文件不存在');
 };
}
