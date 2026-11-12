/** ComfyUI 输出文件只按服务返回的文件描述读取，不修改源工作流或重新生成。 */
export type ComfyOutputFile = {filename:string;subfolder?:string;type?:string};

function comfyHostUrl(host:string):URL {
 const value=host.trim();return new URL(/^https?:\/\//i.test(value)?value:`http://${value}`);
}

export function localComfyHost(host:string):boolean {
 try {const url=comfyHostUrl(host);return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password&&['localhost','127.0.0.1','[::1]'].includes(url.hostname.toLowerCase());} catch {return false;}
}

/** 限制在已配置的输出目录内，拒绝绝对路径、父目录与嵌入的文件名路径。 */
export function comfyOutputSegments(file:ComfyOutputFile):string[] {
 if(!file.filename||/[\\/:\0]/.test(file.filename)||/[. ]$/.test(file.filename)||['.','..'].includes(file.filename))throw Error('ComfyUI 返回的图片文件名无效');
 const type=file.type??'output';
 if(!['output','input','temp'].includes(type))throw Error('ComfyUI 返回的图片目录类型无效');
 const subfolder=file.subfolder??'';
 if(/^[\\/]|[:\0]/.test(subfolder))throw Error('ComfyUI 返回的图片子目录无效');
 const parts=subfolder.split(/[\\/]/).filter(Boolean);
 if(parts.some(part=>part==='.'||part==='..'||/[. ]$/.test(part)))throw Error('ComfyUI 图片路径不能越出输出目录');
 return [type,...parts,file.filename];
}

export function comfyFileFromView(src:string,host:string):ComfyOutputFile|null {
 try {
  const url=new URL(src),base=comfyHostUrl(host.replace(/\/+$/,'')+'/');
  if(url.origin!==base.origin||url.pathname!==`${base.pathname}view`)return null;
  const file={filename:url.searchParams.get('filename')??'',subfolder:url.searchParams.get('subfolder')??'',type:url.searchParams.get('type')??'output'};
  comfyOutputSegments(file);return file;
 } catch {return null;}
}

/** 便携目录和直接启动目录均可用；不扫描其它盘或猜测远程服务的本机目录。 */
export function comfyOutputRoots(config:{directory?:string;directRoot?:string;bridgeDir?:string}):string[] {
 const roots=[config.directRoot,config.directory];
 if(config.bridgeDir){const match=config.bridgeDir.match(/^(.*)[\\/]custom_nodes[\\/][^\\/]+[\\/]?$/i);if(match)roots.push(match[1]);}
 return [...new Set(roots.filter((value):value is string=>!!value))];
}

function imageMime(bytes:Uint8Array):string|null {
 const at=(offset:number,...values:number[])=>values.every((value,index)=>bytes[offset+index]===value);
 if(at(0,137,80,78,71,13,10,26,10))return 'image/png';
 if(at(0,255,216,255))return 'image/jpeg';
 if(at(0,71,73,70,56))return 'image/gif';
 if(at(0,82,73,70,70)&&at(8,87,69,66,80))return 'image/webp';
 if(at(4,102,116,121,112)&&[97,109].includes(bytes[8])&&at(9,118,105,102))return 'image/avif';
 return null;
}

export function comfyImageDataUrl(bytes:Uint8Array):string {
 const mime=imageMime(bytes);if(!mime)throw Error('ComfyUI 输出文件不是可读取的图片');
 let binary='';for(let offset=0;offset<bytes.length;offset+=32768)binary+=String.fromCharCode(...bytes.subarray(offset,offset+32768));
 return `data:${mime};base64,${btoa(binary)}`;
}

/** HTTP 的 MIME 可能错误；与本机读取共用实际文件头校验，并保留原始图片字节。 */
export function validateComfyImageDataUrl(src:string):string {
 const match=src.match(/^data:[^,]*;base64,([\s\S]+)$/);
 if(!match)throw Error('返回内容不是图片');
 let binary:string;try{binary=atob(match[1]);}catch{throw Error('ComfyUI 图片编码无效');}
 const bytes=Uint8Array.from(binary,char=>char.charCodeAt(0));
 return comfyImageDataUrl(bytes);
}

/** 超时与取消立即停止等待；迟到返回仍须检查此信号，不能发布结果。 */
async function boundedComfyRead<T>(read:(signal:AbortSignal)=>Promise<T>,signal:AbortSignal|undefined,timeoutMs:number,message:string):Promise<T> {
 signal?.throwIfAborted();
 if(!Number.isFinite(timeoutMs)||timeoutMs<=0)throw Error(message);
 const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
 let rejectStop:(reason:unknown)=>void=()=>{};
 const stopped=new Promise<never>((_,reject)=>{rejectStop=reject;});
 const cancel=()=>{const reason=signal?.reason??new DOMException('已取消读取','AbortError');rejectStop(reason);controller.abort(reason);};
 signal?.addEventListener('abort',cancel,{once:true});
 timer=setTimeout(()=>{const error=Error(message);rejectStop(error);controller.abort(error);},timeoutMs);
 try {const result=await Promise.race([read(controller.signal),stopped]);controller.signal.throwIfAborted();signal?.throwIfAborted();return result;}
 finally {clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}

/** 原生端口只返回经同一文件句柄校验的字节；前端永远不再打开原始输出路径。 */
async function readNativeComfyBytes(host:string,file:ComfyOutputFile,roots:string[],maxBytes:number,signal?:AbortSignal,timeoutMs=30000):Promise<Uint8Array<ArrayBuffer>> {
 signal?.throwIfAborted();
 if(!localComfyHost(host))throw Error('只有本机 ComfyUI 地址可以从本机文件恢复');
 if(typeof window==='undefined'||!('__TAURI_INTERNALS__' in window))throw Error('浏览器预览不支持从本机文件恢复，请使用桌面版或恢复 ComfyUI 服务后重新读取');
 if(!roots.length)throw Error('未配置此本机 ComfyUI 的输出目录');
 if(roots.some(root=>!root||!(/^[a-z]:[\\/]/i.test(root)||/^\/(?!\/)/.test(root))||/[\0]/.test(root)||/^[\\/]{2}/.test(root)))throw Error('ComfyUI 输出根目录必须是已配置的本机绝对路径，不支持网络目录');
 const [fileType]=comfyOutputSegments(file);
 if(!['output','temp'].includes(fileType))throw Error('本机恢复只支持 output 和 temp 目录');
 return boundedComfyRead(async readSignal=>{
  const {invoke}=await import('@tauri-apps/api/core');readSignal.throwIfAborted();
  const requestId=crypto.randomUUID();
  const cancel=()=>{void invoke('comfy_local_read_cancel',{requestId}).catch(()=>{});};
  readSignal.addEventListener('abort',cancel,{once:true});
  try {
   const result=await invoke<ArrayBuffer>('comfy_local_read',{roots,fileType,subfolder:file.subfolder??'',filename:file.filename,maxBytes,requestId,timeoutMs});
   readSignal.throwIfAborted();
   if(!(result instanceof ArrayBuffer))throw Error('本机文件读取返回内容无效，请重新构建桌面版');
   const bytes=new Uint8Array(result);
   if(!bytes.byteLength||bytes.byteLength>maxBytes)throw Error('ComfyUI 本机文件为空或超过读取大小上限');
   return bytes;
  } catch(error){readSignal.throwIfAborted();throw error instanceof Error?error:Error(String(error));}
  finally {readSignal.removeEventListener('abort',cancel);}
 },signal,timeoutMs,'本机文件读取超时');
}

/** 已有输出本机恢复；根目录只来自用户的 ComfyUI 启动配置。 */
export async function readLocalComfyImage(host:string,file:ComfyOutputFile,roots:string[],signal?:AbortSignal,timeoutMs=30000):Promise<string> {
 return comfyImageDataUrl(await readNativeComfyBytes(host,file,roots,100*1024*1024,signal,timeoutMs));
}

/** 图片先走 HTTP；服务离线、内容无效或回传超时后，只读取原文件。 */
export async function downloadComfyImage(readHttp:(signal:AbortSignal)=>Promise<string>,readLocal?: (signal:AbortSignal)=>Promise<string>,signal?:AbortSignal,timeoutMs=300000,onLocalRecovery?:()=>void,preferLocal=false):Promise<string> {
 signal?.throwIfAborted();let localFailure:unknown;
 const local=async()=>{
  const src=await boundedComfyRead(async localSignal=>validateComfyImageDataUrl(await readLocal!(localSignal)),signal,30000,'本机文件读取超时');
  signal?.throwIfAborted();onLocalRecovery?.();return src;
 };
 try {
  if(preferLocal&&readLocal){try{return await local();}catch(error){signal?.throwIfAborted();localFailure=error;}}
  try {return await boundedComfyRead(async httpSignal=>validateComfyImageDataUrl(await readHttp(httpSignal)),signal,timeoutMs,'图片回传超时');}
  catch(error){signal?.throwIfAborted();if(readLocal&&!preferLocal)return await local();throw error;}
 } catch(error){signal?.throwIfAborted();throw Error(`图片已生成，但回传失败；可稍后重新读取，无需重新生成。${error instanceof Error?error.message:String(error)}${localFailure?'；'+(localFailure instanceof Error?localFailure.message:String(localFailure)):''}`);}
}

/** 单个生成视频的读取上限；本机句柄读取与远程实际流量均受约束。 */
const COMFY_VIDEO_MAX_BYTES=256*1024*1024;

/** 校验容器文件头而非 HTTP MIME；逐帧解码与视觉质量由后续媒体验收负责。 */
export function validateComfyVideoBytes(bytes:Uint8Array):string {
 if(bytes.byteLength<12||bytes.byteLength>COMFY_VIDEO_MAX_BYTES)throw Error('ComfyUI 视频文件为空、文件头不完整或超过 256MiB');
 const at=(offset:number,...values:number[])=>values.every((value,index)=>bytes[offset+index]===value);
 if(bytes.byteLength>=16&&at(4,102,116,121,112)){
  const brand=String.fromCharCode(...bytes.subarray(8,12));
  if(!['avif','avis','heic','heix','hevc','hevx','mif1','msf1','M4A ','M4B '].includes(brand))return brand==='qt  '?'video/quicktime':'video/mp4';
 }
 if(at(0,82,73,70,70)&&at(8,65,86,73,32))return 'video/x-msvideo';
 if(at(0,0x1a,0x45,0xdf,0xa3)){
  const header=new TextDecoder().decode(bytes.subarray(0,4096));
  if(header.includes('webm'))return 'video/webm';
  if(header.includes('matroska'))return 'video/x-matroska';
 }
 throw Error('ComfyUI 输出文件不是可读取的视频容器');
}

/** 视频只发布已校验字节的 Blob，不向预览或资产收录交付原始路径。 */
export async function readLocalComfyVideo(host:string,file:ComfyOutputFile,roots:string[],signal?:AbortSignal,timeoutMs=30000):Promise<string> {
 const bytes=await readNativeComfyBytes(host,file,roots,COMFY_VIDEO_MAX_BYTES,signal,timeoutMs);
 const mime=validateComfyVideoBytes(bytes);signal?.throwIfAborted();
 return URL.createObjectURL(new Blob([bytes],{type:mime}));
}

async function readComfyVideoResponse(response:Response,signal:AbortSignal):Promise<Blob> {
 try{
  signal.throwIfAborted();
  if(!response.ok)throw Error(`视频下载失败 HTTP ${response.status}`);
  const declared=Number(response.headers.get('content-length')??NaN);
  if(Number.isFinite(declared)&&(declared<=0||declared>COMFY_VIDEO_MAX_BYTES))throw Error('ComfyUI 视频文件为空或超过 256MiB');
  if(!response.body)throw Error('ComfyUI 视频响应为空');
 }catch(error){await response.body?.cancel().catch(()=>{});throw error;}
 const reader=response.body!.getReader(),chunks:BlobPart[]=[],header=new Uint8Array(4096);
 let total=0,headerLength=0,complete=false;
 const cancel=()=>{void reader.cancel(signal.reason).catch(()=>{});};
 signal.addEventListener('abort',cancel,{once:true});
 try{
  for(;;){
   signal.throwIfAborted();const {done,value}=await reader.read();signal.throwIfAborted();if(done)break;
   total+=value.byteLength;if(total>COMFY_VIDEO_MAX_BYTES)throw Error('ComfyUI 视频实际字节超过 256MiB 上限');
   const chunk=new Uint8Array(value);chunks.push(chunk);
   const count=Math.min(chunk.byteLength,header.length-headerLength);header.set(chunk.subarray(0,count),headerLength);headerLength+=count;
  }
  const mime=validateComfyVideoBytes(header.subarray(0,headerLength));complete=true;
  return new Blob(chunks,{type:mime});
 }finally{
  signal.removeEventListener('abort',cancel);if(!complete)void reader.cancel().catch(()=>{});reader.releaseLock();
 }
}

/** 只读取已有视频；总时限覆盖本机读取、HTTP响应和响应体。 */
export async function downloadComfyVideo(readHttp:(signal:AbortSignal)=>Promise<Response>,readLocal?: (signal:AbortSignal)=>Promise<string>,signal?:AbortSignal,timeoutMs=300000,onLocalRecovery?:()=>void):Promise<string> {
 signal?.throwIfAborted();let createdUrl:string|undefined,returned=false,localFailure:unknown;
 try {
  const src=await boundedComfyRead(async readSignal=>{
   if(readLocal){
    try {
     const local=await readLocal(readSignal);
     if(readSignal.aborted){if(local.startsWith('blob:'))URL.revokeObjectURL(local);readSignal.throwIfAborted();}
     createdUrl=local.startsWith('blob:')?local:undefined;onLocalRecovery?.();return local;
    }catch(error){readSignal.throwIfAborted();if(createdUrl){URL.revokeObjectURL(createdUrl);createdUrl=undefined;}if(signal?.aborted)throw error;localFailure=error;}
   }
   const response=await readHttp(readSignal),blob=await readComfyVideoResponse(response,readSignal);
   readSignal.throwIfAborted();createdUrl=URL.createObjectURL(blob);return createdUrl;
  },signal,timeoutMs,'视频回传超时');
  signal?.throwIfAborted();returned=true;return src;
 }catch(error){signal?.throwIfAborted();throw Error(`视频已生成，但回传失败；可稍后重新读取，无需重新生成。${error instanceof Error?error.message:String(error)}${localFailure?'；'+(localFailure instanceof Error?localFailure.message:String(localFailure)):''}`);}
 finally {if(createdUrl&&!returned)URL.revokeObjectURL(createdUrl);}
}
