/** ComfyUI 输出文件只按服务返回的文件描述读取，不修改源工作流或重新生成。 */
export type ComfyOutputFile = {filename:string;subfolder?:string;type?:string};

function comfyHostUrl(host:string):URL {
 const value=host.trim();return new URL(/^https?:\/\//i.test(value)?value:`http://${value}`);
}

export function localComfyHost(host:string):boolean {
 try {return ['localhost','127.0.0.1','[::1]','::1'].includes(comfyHostUrl(host).hostname.toLowerCase());} catch {return false;}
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

/** 已有输出本机恢复；根目录只来自用户的 ComfyUI 启动配置。 */
export async function readLocalComfyImage(host:string,file:ComfyOutputFile,roots:string[],signal?:AbortSignal):Promise<string> {
 signal?.throwIfAborted();
 if(!localComfyHost(host)||!roots.length)throw Error('未配置此本机 ComfyUI 的输出目录');
 const parts=comfyOutputSegments(file);
 const [{join},{readFile,stat}]=await Promise.all([import('@tauri-apps/api/path'),import('@tauri-apps/plugin-fs')]);
 let last:unknown;
 for(const root of roots){for(const base of [root,await join(root,'ComfyUI')]){
  signal?.throwIfAborted();
  try {
   const path=await join(base,...parts),info=await stat(path);
   if(!info.isFile||info.size>100*1024*1024)throw Error('ComfyUI 图片文件无效或超过 100MB');
   const bytes=await readFile(path);signal?.throwIfAborted();return comfyImageDataUrl(bytes);
  }catch(error){signal?.throwIfAborted();last=error;}
 }}
 throw Error(`已生成的图片无法从本机输出目录读取：${last instanceof Error?last.message:String(last)}`);
}

/** 当前服务HTTP是输出来源；旧本机回调缺原job/字节证明，保留参数兼容但不自动使用同名文件。 */
export async function downloadComfyImage(readHttp:(signal:AbortSignal)=>Promise<string>,_readLocal?:()=>Promise<string>,signal?:AbortSignal,timeoutMs=300000):Promise<string> {
 signal?.throwIfAborted();
 const controller=new AbortController();
 let rejectCancellation:(reason?:unknown)=>void=()=>{};
 const cancellation=new Promise<never>((_,reject)=>{rejectCancellation=reject;});
 const forward=()=>{controller.abort(signal?.reason);rejectCancellation(signal?.reason??new DOMException('已取消图片读取','AbortError'));};
 signal?.addEventListener('abort',forward,{once:true});
 let timer:ReturnType<typeof setTimeout>|undefined;
 const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('图片回传超时'));},timeoutMs);});
 try {const src=await Promise.race([readHttp(controller.signal),timeout,cancellation]);signal?.throwIfAborted();return validateComfyImageDataUrl(src);}
 catch(error){signal?.throwIfAborted();throw Error(`图片已生成，但回传失败；可稍后重新读取，无需重新生成。${error instanceof Error?error.message:String(error)}`);}
 finally{if(timer)clearTimeout(timer);signal?.removeEventListener('abort',forward);}
}

/** 单个生成视频的读取上限；本机 stat 与远程实际流量均受约束。 */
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

/** 显式读取配置目录文件；仅文件名不能证明原job归属，不用于自动生成结果回退。 */
export async function readLocalComfyVideo(host:string,file:ComfyOutputFile,roots:string[],signal?:AbortSignal):Promise<string> {
 signal?.throwIfAborted();
 if(!localComfyHost(host)||!roots.length)throw Error('未配置此本机 ComfyUI 的输出目录');
 const parts=comfyOutputSegments(file);
 if(roots.some(root=>!(/^[a-z]:[\\/]/i.test(root)||/^\\\\/.test(root)||root.startsWith('/'))))throw Error('ComfyUI 输出根目录必须是已配置的绝对路径');
 const [{join},{readFile,stat}]=await Promise.all([import('@tauri-apps/api/path'),import('@tauri-apps/plugin-fs')]);
 let last:unknown;
 for(const root of roots){for(const base of [root,await join(root,'ComfyUI')]){
  signal?.throwIfAborted();
  try{
   const path=await join(base,...parts),info=await stat(path);
   if(!info.isFile||!Number.isFinite(info.size)||info.size<=0||info.size>COMFY_VIDEO_MAX_BYTES)throw Error('ComfyUI 视频文件无效、为空或超过 256MiB');
   signal?.throwIfAborted();
   const bytes=await readFile(path);signal?.throwIfAborted();validateComfyVideoBytes(bytes);return path;
  }catch(error){signal?.throwIfAborted();last=error;}
 }}
 throw Error(`已生成的视频无法从本机输出目录读取：${last instanceof Error?last.message:String(last)}`);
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

/** 只读取已有视频；总时限覆盖本机读取、HTTP响应和响应体，失败保留原任务恢复机会。 */
export async function downloadComfyVideo(readHttp:(signal:AbortSignal)=>Promise<Response>,_readLocal?: (signal:AbortSignal)=>Promise<string>,signal?:AbortSignal,timeoutMs=300000):Promise<string> {
 signal?.throwIfAborted();
 const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,createdUrl:string|undefined,returned=false;
 let rejectCancellation:(reason?:unknown)=>void=()=>{};
 const cancellation=new Promise<never>((_,reject)=>{rejectCancellation=reject;});
 const forward=()=>{controller.abort(signal?.reason);rejectCancellation(signal?.reason??new DOMException('已取消视频读取','AbortError'));};
 signal?.addEventListener('abort',forward,{once:true});
 const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{reject(Error('视频回传超时'));controller.abort();},timeoutMs);});
 const read=async()=>{
  const response=await readHttp(controller.signal),blob=await readComfyVideoResponse(response,controller.signal);
  controller.signal.throwIfAborted();createdUrl=URL.createObjectURL(blob);return createdUrl;
 };
 try{const src=await Promise.race([read(),timeout,cancellation]);signal?.throwIfAborted();returned=true;return src;}
 catch(error){signal?.throwIfAborted();throw Error(`视频已生成，但回传失败；可稍后重新读取，无需重新生成。${error instanceof Error?error.message:String(error)}`);}
 finally{if(timer)clearTimeout(timer);signal?.removeEventListener('abort',forward);if(createdUrl&&!returned)URL.revokeObjectURL(createdUrl);}
}
