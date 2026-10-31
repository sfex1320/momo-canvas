/** APIMart 首尾帧的纯校验/映射；不读取配置、不联网、不生成素材。
 * 官方字段核对：2026-10-20，docs.apimart.ai/en/api-reference/videos/seedance-2-0/generation
 * 上传回执核对：同站 /en/api-reference/uploads/images。旧模型别名是否仍接受未实测。 */
import type {ModelCard, ApimartFrameUploadAudit} from '../types';
import {CanvasRunnerPolicy,hasCanvasNodeFlight} from '../canvasTask/runnerPolicy';
import {xfetch,trimBase} from './http';

export const APIMART_FRAME_PREPARATION: unique symbol = Symbol('apimart-frame-preparation');
type FrameRole = 'first_frame' | 'last_frame';
type FrameRequest = {image?:string;lastFrame?:string;refImages?:string[];video?:string;refAudio?:string};
export type ApimartFrameImage = {role:FrameRole;source:string;mime:string;filename:string;bytes:Uint8Array};
export type ApimartFrameUpload = {role:FrameRole;source:string;sourceSHA256:string;mime:string;bytes:number;url:string;createdAt:number;responseSHA256:string;requestFilename:string;responseFilename:string};
export type ApimartFrameRequest = FrameRequest & {[APIMART_FRAME_PREPARATION]?:readonly ApimartFrameUpload[]};
/** 仅原节点 flight 在预算/submit 后传入；普通JSON不是CanvasRunnerPolicy实例。 */
type FrameUploadPorts={assertCurrent:()=>void;revalidate:()=>Promise<void>;onEntries:(entries:ApimartFrameUploadAudit[])=>void};
export type CanvasFrameUploadContext=FrameUploadPorts&{policy:CanvasRunnerPolicy;nodeId:string};
const OWNER:unique symbol=Symbol('apimart-canvas-upload-owner');
type OwnedRequest=ApimartFrameRequest&{[OWNER]?:object};
type Owner={route:string;identity:string;entries:readonly ApimartFrameUpload[];check:()=>void;dispatched:boolean};
const owners=new WeakMap<object,Owner>();
// 只比较生成语义与本次回执，不包含signal/callback，也不以另一个hash替换原请求证明。
const identity=(req:ApimartFrameRequest)=>canonical(Object.fromEntries(['prompt','image','lastFrame','refImages','video','refAudio','duration','resolution','aspect','audio','fps','negative','seed'].map(k=>[k,(req as Record<string,unknown>)[k]])));
/** 私有token只能由本模块实际xfetch上传成功之后产生，bind的字段数据本身没有授权。 */
export function requireApimartUploadOwner(req?:ApimartFrameRequest,card?:ModelCard):void{
  const token=(req as OwnedRequest|undefined)?.[OWNER],owner=token&&owners.get(token);
  need(owner&&card,'缺少本次原节点flight的私有上传所有者；纯准备/pinned/拼装回执不授权');
  owner!.check();
  need(!owner!.dispatched&&owner!.route===canonical(card)&&owner!.identity===identity(req!)&&canonical(owner!.entries)===canonical(req![APIMART_FRAME_PREPARATION]),'本次上传路由/原请求/回执变化或已提交，禁止新凭证重投');
}
export function markApimartFrameDispatch(req:ApimartFrameRequest,card:ModelCard):void{
  requireApimartUploadOwner(req,card);owners.get((req as OwnedRequest)[OWNER]!)!.dispatched=true;
}
const need=(ok:unknown,message:string):void=>{if(!ok)throw Error('APIMart 首尾帧 UNVERIFIED：'+message);};
const canonical=(v:unknown):string=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))):x);
const sha=async(value:string|Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof value==='string'?new TextEncoder().encode(value):value as Uint8Array<ArrayBuffer>)),b=>b.toString(16).padStart(2,'0')).join('');

/** 角色/顺序全值比较使用本函数；预检可使用哨兵，实际上传另核真实字节。 */
export function apimartFrameImages(req:FrameRequest):Array<{url:string;role:FrameRole}>{
  need(typeof req.image==='string'&&!!req.image.trim()&&typeof req.lastFrame==='string'&&!!req.lastFrame.trim(),'必须同时给定首帧和尾帧');
  need(!req.refImages?.length&&!req.video&&!req.refAudio,'首尾帧不能混用参考图、参考视频或参考音频');
  return [{url:req.image!,role:'first_frame'},{url:req.lastFrame!,role:'last_frame'}];
}
function publicURL(value:unknown):string{
  need(typeof value==='string'&&!!value,'上传未返回公共URL');
  let u:URL;try{u=new URL(value as string);}catch{throw Error('APIMart 首尾帧 UNVERIFIED：公共URL无效');}
  need(/^https?:$/.test(u.protocol)&&!u.username&&!u.password&&!u.hash,'上传URL必须为完整HTTP(S)地址');
  need(!/^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|\[?::1\]?)/i.test(u.hostname)&&!/^172\.(1[6-9]|2\d|3[01])\./.test(u.hostname),'不能使用本机/局域网图片URL');
  return value as string;
}
export function readApimartFrameImage(source:string,role:FrameRole):ApimartFrameImage{
  const m=/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/u.exec(source);
  need(m,'需要已读取的原始图片dataURL以绑定源字节；不猜公共URL背后的字节');
  let raw:string;try{raw=atob(m![2]);}catch{throw Error('APIMart 首尾帧 UNVERIFIED：图片base64无效');}
  need(btoa(raw)===m![2],'图片base64须为完整规范编码');
  const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));need(bytes.length>0&&bytes.length<=20*1024*1024,'上传图片须为1–20MiB，禁止自动压缩或截取');
  const ext:{[mime:string]:string}={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif'};
  return {role,source,mime:m![1],filename:`momo-${role}.${ext[m![1]]}`,bytes};
}
/** 只接受官方已展开的上传回执；字节SHA→响应SHA→URL是本次准备关系，不宣称已回读URL字节。 */
export async function bindApimartFrameUpload(image:ApimartFrameImage,response:unknown):Promise<ApimartFrameUpload>{
  const r=response as {url?:unknown;filename?:unknown;content_type?:unknown;bytes?:unknown;created_at?:unknown};
  need(!!r&&typeof r==='object'&&!Array.isArray(r),'上传回执不是对象');
  const url=publicURL(r.url);
  // 官方未承诺不重命名；文件名只作安全审计，实际来源由multipart/回执私有owner与字节SHA绑定。
  need(typeof r.filename==='string'&&r.filename===r.filename.trim()&&r.filename.length>0&&r.filename.length<=255&&!/[\\/\u0000-\u001f\u007f:<>"|?*]/u.test(r.filename)&&!['.','..'].includes(r.filename),'上传返回文件名须为合理非空basename');
  need(r.content_type===image.mime&&r.bytes===image.bytes.length,'上传回执的MIME/字节数不等原上传');
  need(Number.isSafeInteger(r.created_at)&&Number(r.created_at)>0,'上传回执缺少创建时间');
  const entry={role:image.role,source:image.source,sourceSHA256:await sha(image.bytes),mime:image.mime,bytes:image.bytes.length,url,createdAt:Number(r.created_at),responseSHA256:await sha(canonical(response)),requestFilename:image.filename,responseFilename:r.filename as string};
  need(entry.createdAt<=Date.now()/1000+300&&entry.createdAt+72*3600>Date.now()/1000,'上传URL已过期或创建时间异常');
  return entry;
}
export async function assertApimartFramePreparation(req:ApimartFrameRequest):Promise<void>{
  const expected=apimartFrameImages(req),entries=req[APIMART_FRAME_PREPARATION];
  need(Array.isArray(entries)&&entries.length===2,'缺少本次上传源字节与URL冻结关系');
  for(let i=0;i<2;i++){
    const entry=entries![i],image=readApimartFrameImage(entry.source,expected[i].role);
    need(entry.role===expected[i].role&&publicURL(entry.url)===expected[i].url,'首尾帧上传角色/URL/顺序不等冻结');
    need(entry.mime===image.mime&&entry.bytes===image.bytes.length&&entry.sourceSHA256===await sha(image.bytes),'上传源字节SHA或MIME/数量变化');
    need(/^[a-f0-9]{64}$/u.test(entry.responseSHA256)&&Number.isSafeInteger(entry.createdAt)&&entry.createdAt+72*3600>Date.now()/1000&&entry.createdAt<=Date.now()/1000+300,'上传回执不完整或URL已过期，禁止重传替换原凭证');
  }
}

/** Canvas只是所有者包装；未来director须由自己的原flight包装复用同一个私有上传核心。 */
export async function uploadApimartCanvasFrames<T extends ApimartFrameRequest&{signal?:AbortSignal}>(card:ModelCard,req:T,ctx:CanvasFrameUploadContext):Promise<T>{
  const check=()=>{
    req.signal?.throwIfAborted();
    need(ctx.policy instanceof CanvasRunnerPolicy&&ctx.policy.submitted&&hasCanvasNodeFlight(ctx.policy.boardId,ctx.nodeId),'必须在原CanvasRunnerPolicy.submit及节点flight内上传');
    ctx.assertCurrent();
  };
  check();return uploadApimartOwnedFrames(card,req,{assertCurrent:check,revalidate:ctx.revalidate,onEntries:ctx.onEntries});
}
/** 导演包装仅接原flight闭包；模型JSON不能提供函数。私有owner仍只在真实上传回执后创建。 */
export async function uploadApimartDirectorFrames<T extends ApimartFrameRequest&{signal?:AbortSignal}>(card:ModelCard,req:T,ctx:FrameUploadPorts):Promise<T>{
 need(!!ctx&&typeof ctx.assertCurrent==='function'&&typeof ctx.revalidate==='function'&&typeof ctx.onEntries==='function','导演上传必须提供原flight/预算/Take/来源闭包端口');
 const check=()=>{req.signal?.throwIfAborted();ctx.assertCurrent();};check();return uploadApimartOwnedFrames(card,req,{assertCurrent:check,revalidate:async()=>{check();await ctx.revalidate();check();},onEntries:entries=>ctx.onEntries(entries)});
}
/** 不导出无所有者mint入口。核心只收已核flight的私有端口，不包含Canvas/Director调度逻辑。
 * 每条原调用至多2次；每次请求头等待60秒、响应体10秒/64KiB，不自动重传。 */
async function uploadApimartOwnedFrames<T extends ApimartFrameRequest&{signal?:AbortSignal}>(card:ModelCard,req:T,ctx:FrameUploadPorts):Promise<T>{
  const check=()=>{req.signal?.throwIfAborted();ctx.assertCurrent();};
  check();need(card.protocol==='custom:preset-apimart-video','上传仅开放原APIMart视频协议');
  const target=publicURL(trimBase(card.baseUrl)+'/v1/uploads/images'),route=canonical(card);
  const images=apimartFrameImages(req).map(x=>readApimartFrameImage(x.url,x.role));
  const entries:ApimartFrameUpload[]=[],audits:ApimartFrameUploadAudit[]=[];
  let dispatched=0;
  for(const image of images){
    await ctx.revalidate();check();
    const form=new FormData();form.append('file',new Blob([image.bytes as Uint8Array<ArrayBuffer>],{type:image.mime}),image.filename);
    const response=await xfetch(target,{method:'POST',headers:card.apiKey?{Authorization:`Bearer ${card.apiKey}`}:{},body:form,signal:req.signal},{timeoutMs:60_000,dispatchGuard:{beforeDispatch:async()=>{await ctx.revalidate();check();need(dispatched<2,'本次上传次数已用尽');},assertDispatch:check,onDispatch:()=>{check();dispatched++;}}});
    const bytes=await readUploadResponse(response);
    const audit:ApimartFrameUploadAudit={role:image.role,sourceSHA256:await sha(image.bytes),bytes:image.bytes.length,mime:image.mime,responseSHA256:await sha(bytes),uploadedAt:Date.now(),outcome:'rejected',httpStatus:response.status,requestFilename:image.filename};
    audits.push(audit);
    const record=()=>ctx.onEntries(structuredClone(audits));
    let data:unknown;
    try{data=JSON.parse(new TextDecoder().decode(bytes));}catch{record();throw Error('APIMart上传未返回JSON；不自动重传/生成');}
    const fields=data as {url?:unknown;created_at?:unknown}|null;
    if(fields&&typeof fields.url==='string')audit.urlSHA256=await sha(fields.url);
    if(fields&&Number.isSafeInteger(fields.created_at)&&Number(fields.created_at)>0)audit.createdAt=Number(fields.created_at);
    if(!response.ok){record();throw Error('APIMart图片上传失败 '+response.status+'；不自动重传/生成');}
    // 即使响应到达时已取消/漂移，先保存这次已取得的真实回执，再拒绝后续网络。
    let entry:ApimartFrameUpload;try{entry=await bindApimartFrameUpload(image,data);}catch(error){record();throw error;}
    entries.push(Object.freeze(entry));audit.outcome='validated';audit.responseFilename=entry.responseFilename;record();
    await ctx.revalidate();check();
  }
  need(dispatched===2&&entries.length===2&&route===canonical(card),'上传未完整绑定本次原路由');
  const token=Object.freeze({}),prepared={...req,image:entries[0].url,lastFrame:entries[1].url,[APIMART_FRAME_PREPARATION]:Object.freeze(entries),[OWNER]:token};
  owners.set(token,{route,identity:identity(prepared),entries:prepared[APIMART_FRAME_PREPARATION],check,dispatched:false});
  return prepared;
}

async function readUploadResponse(response:Response):Promise<Uint8Array>{
  const reader=response.body?.getReader();need(reader,'上传回执为空');
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    return await Promise.race([async function(){const chunks:Uint8Array[]=[];let length=0;for(;;){const part=await reader!.read();if(part.done)break;length+=part.value.length;need(length<=65536,'上传回执超过64KiB');chunks.push(part.value);}const all=new Uint8Array(length);let at=0;for(const part of chunks){all.set(part,at);at+=part.length;}return all;}(),new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>reject(Error('APIMart上传响应体等待超过10秒；不自动重传')),10_000);})]);
  }catch(error){void reader!.cancel().catch(()=>{});throw error;}
  finally{if(timer!==undefined)clearTimeout(timer);}
}

/** 两种受控兼容形状，非官方schema/真实后端证明；只接受一个videos元素和一个明确HTTP(S) URL。 */
export function decodeApimartFrameVideo(final:unknown,taskId:string):string{
  const data=(final as {data?:{id?:unknown;status?:unknown;result?:{videos?:unknown}}})?.data;
  need(data?.status==='completed'&&(data.id===undefined||data.id===taskId),'原任务未明确completed或任务ID变化');
  const videos=data?.result?.videos;need(Array.isArray(videos)&&videos.length===1,'视频结果缺失或不是唯一结果，保留原任务ID，不重投');
  const raw=(videos as Array<{url?:unknown}>)[0]?.url,value=Array.isArray(raw)&&raw.length===1?raw[0]:raw;
  need(typeof value==='string'&&value===value.trim(),'视频URL须为字符串或恰一项string[]，不猜元素结构');
  const url=publicURL(value);need(!/(?:\/tasks?|\/jobs?|\/status)(?:\/|$)/i.test(new URL(url).pathname),'结果URL仍为任务地址');return url;
}
