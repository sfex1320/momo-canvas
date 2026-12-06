import type { ModelCard, DirectorRemoteProviderJob, DirectorRemotePreparedProof } from '../types';
import { PROTO_PRESETS, presetProtoId } from '../protoPresets';
import { xfetch,trimBase } from './http';
import {grsaiGptRoute} from '../modelMeta';
import {APIMART_FRAME_PREPARATION,apimartFrameImages,assertApimartFramePreparation,requireApimartUploadOwner} from './apimartVideoInputs';

/** 仅本轮运行时使用；不是JSON授权，也不把原始图片或密钥写进回执。 */
export type RemoteInput = { role:string; value:string };
export type RemotePreparedProof = DirectorRemotePreparedProof;
export type RemoteSubmitHooks = {
  expected?:RemotePreparedProof;
  beforeSubmit:(proof:RemotePreparedProof)=>Promise<void>;
  assertCurrent:(proof:RemotePreparedProof)=>void;
  onDispatch:()=>void;
  onProviderJob:(job:DirectorRemoteProviderJob)=>Promise<void>;
  onTerminal?:(evidence:{jobId:string;status:string;responseSHA256:string})=>void;
  [REMOTE_CAPTURE]?:(proof:RemotePreparedProof)=>never;
};
export type RemotePreparedSubmission<T>={proof:RemotePreparedProof;submit:(hooks:RemoteSubmitHooks)=>Promise<T>};
export type RemoteDispatchGuard={beforeDispatch:()=>Promise<void>;assertDispatch:()=>void;onDispatch:()=>void};
export const REMOTE_CAPTURE:unique symbol=Symbol('remote-prepare-only');
export const REMOTE_SOURCE:unique symbol=Symbol('remote-original-source');
export const REMOTE_PREPARATION:unique symbol=Symbol('remote-preparation');
const reservedHooks=new WeakSet<RemoteSubmitHooks>();
export type GuardedRequest={submitGuard?:RemoteSubmitHooks;[REMOTE_SOURCE]?:RemoteInput[];[REMOTE_PREPARATION]?:unknown};
export const remoteCanonical=(v:unknown):string=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b))):x);
export async function remoteSHA(value:string|Uint8Array):Promise<string>{const b=typeof value==='string'?new TextEncoder().encode(value):value;return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b as BufferSource)),x=>x.toString(16).padStart(2,'0')).join('');}
function need(v:unknown,message:string):asserts v{if(!v)throw Error('远程本镜 UNVERIFIED：'+message);}
export function remoteInputs(req:{refImages?:string[];image?:string;lastFrame?:string;video?:string;refAudio?:string;mask?:string},kind:'image'|'video'):RemoteInput[]{return[...(kind==='video'&&req.image?[{role:'firstFrame',value:req.image}]:[]),...(req.refImages??[]).map((value,i)=>({role:'referenceImage:'+i,value})),...(req.lastFrame?[{role:'lastFrame',value:req.lastFrame}]:[]),...(req.video?[{role:'video',value:req.video}]:[]),...(req.refAudio?[{role:'audio',value:req.refAudio}]:[]),...(req.mask?[{role:'mask',value:req.mask}]:[])];}
export function assertRemoteProtocol(card:ModelCard,kind:'image'|'video'){
  const supported=kind==='image'?['openai','gemini']:['openai','zhipu','siliconflow','ark','dashscope','google'];
  need(supported.includes(card.protocol)||card.protocol.startsWith('custom:'),'该协议尚无真正提交守卫：'+card.protocol);
}
export function assertRemotePreset(proto:unknown,protocol:string,kind:'image'|'video'){
  const expected=PROTO_PRESETS.find(p=>'custom:'+presetProtoId(p.key)===protocol&&p.proto.role===kind);
  need(expected&&remoteCanonical(proto)===remoteCanonical({id:presetProtoId(expected.key),...expected.proto}),'仅开放完整内容相等的内置'+kind+'协议');
}
/** 持久证明只展示无查询/片段的地址；完整实际URL另外取SHA，绝不改变真实提交URL。 */
export function remoteEndpoint(url:string){const u=new URL(url);need(/^https?:$/.test(u.protocol)&&!u.username&&!u.password,'非法服务地址');u.search='';u.hash='';return u.toString();}
function inline(value:string){const m=/^data:([^;,]+);base64,(.*)$/s.exec(value);need(m,'参考必须为已读取的dataURL');return{mime:m[1],data:m[2]};}
/** 按实际协议字段核完整映射，不以“body包含若干URL”冒充角色/顺序相同。 */
function assertBody(card:ModelCard,kind:'image'|'video',req:any,body:any,form?:Array<[string,FormDataEntryValue]>){
  need((req.n??1)===1,'本批每Take只允许一次单结果生成');
  if(!form&&!['gemini','google'].includes(card.protocol))need(body.model===card.model,'实际提交模型不等所选模型');
  const refs:string[]=req.refImages??[],eq=(a:unknown,b:unknown)=>remoteCanonical(a)===remoteCanonical(b);
  if(kind==='image'){
    if(card.protocol==='openai'&&form){const text=(k:string)=>form.find(([n])=>n===k)?.[1];need(text('prompt')===req.prompt&&text('model')===card.model,'multipart文本/模型不等');need(refs.length<=16,'超过16张参考，禁止静默截断');const images=form.filter(([k])=>k==='image'||k==='image[]');need(images.length===refs.length,'multipart参考数量不等');return;}
    if(card.protocol==='gemini'){need(refs.length<=14,'超过14张参考，禁止静默截断');const parts=body.contents?.[0]?.parts;need(Array.isArray(parts)&&eq(parts.filter((x:any)=>x.inline_data).map((x:any)=>x.inline_data),refs.map(x=>{const i=inline(x);return{mime_type:i.mime,data:i.data};}))&&parts.filter((x:any)=>typeof x.text==='string').map((x:any)=>x.text).join('')===req.prompt,'Gemini实际图序/文本不等');need(!req.mask,'此图片通道不消费蒙版');return;}
    need(body.prompt===req.prompt,'实际提示词不等');
    if(card.protocol.startsWith('custom:')){need(eq(body.image_urls??[],refs),'preset实际图序/数量不等');need(!req.mask||body.mask?.image_url===req.mask,'preset蒙版未消费');}else need(!refs.length&&!req.mask,'JSON通道丢失图片/蒙版');return;
  }
  const allImages=[...(req.image?[req.image]:[]),...refs,...(req.lastFrame?[req.lastFrame]:[])];
  if(card.protocol==='custom:preset-apimart-video')need(Number.isSafeInteger(body.duration)&&body.duration===Number(req.duration||5),'实际APIMart时长未完整消费本次节点值');
  if(card.protocol==='custom:preset-apimart-video'&&req.lastFrame){
    need(body.prompt===req.prompt&&eq(body.image_with_roles,apimartFrameImages(req)),'APIMart首尾角色/URL/数量/顺序不等原输入');
    need(!['image','image_urls','video_urls','audio_urls','first_frame_image','last_frame_image'].some(k=>k in body),'首尾帧混入其他媒体字段');
    return;
  }
  if(card.protocol==='ark'){const c=body.content??[];need(eq(c.filter((x:any)=>x.type==='text').map((x:any)=>x.text),[req.prompt])&&eq(c.filter((x:any)=>x.type==='image_url').map((x:any)=>x.image_url.url),allImages),'Ark图序/文本不等');need(!req.refAudio&&eq(c.filter((x:any)=>x.type==='video_url').map((x:any)=>x.video_url.url),req.video?[req.video]:[]),'Ark参考视/音未完整消费');return;}
  if(card.protocol==='google'){const i=body.instances?.[0];need(i?.prompt===req.prompt&&allImages.length<=1&&!req.video&&!req.refAudio,'Google输入形状未完整消费');if(allImages.length){const x=inline(allImages[0]);need(eq(i.image,{bytesBase64Encoded:x.data,mimeType:x.mime}),'Google首图不等');}return;}
  if(card.protocol==='dashscope'){const i=body.input;need(i?.prompt===req.prompt&&refs.length<=(req.image?0:1),'DashScope多图未完整消费');const first=req.image??refs[0];need(!req.video||(!first&&!req.lastFrame&&i.first_clip_url===req.video),'DashScope视频被互斥首图覆盖');need(!first||(req.lastFrame?i.first_frame_url:i.img_url)===first,'DashScope首图不等');need(!req.lastFrame||!!first&&i.last_frame_url===req.lastFrame,'DashScope尾图不等');need(!req.refAudio||i.driving_audio_url===req.refAudio,'DashScope音频不等');return;}
  need(body.prompt===req.prompt&&!req.video&&!req.refAudio,'实际文本或参考视/音未完整消费');
  if(card.protocol==='openai'){const first=req.image??refs[0];need(!first||body.input_reference===first,'首图不等');need(!req.lastFrame||body.input_reference_last===req.lastFrame,'尾图未消费');need(refs.length>1?eq(body.reference_images,refs):refs.length===0||!req.image,'单参考被首图覆盖');return;}
  need(allImages.length<=1&&!req.lastFrame,'本协议仅消费单首图');const expected=req.image??refs[0];need(!expected||(card.protocol==='zhipu'?body.image_url:body.image)===expected,'首图未消费');
}
export async function remoteRequestGuard(card:ModelCard,kind:'image'|'video',req:GuardedRequest&any,url:string,init:RequestInit,protocolProof?:unknown):Promise<RemoteDispatchGuard|undefined>{
  const hooks=req.submitGuard;if(!hooks)return;assertRemoteProtocol(card,kind);
  const u=new URL(url),origin=new URL(card.baseUrl||(card.protocol==='gemini'?'https://generativelanguage.googleapis.com':url));need(u.origin===origin.origin,'实际提交地址不等所选路由');if(card.protocol==='gemini')need(decodeURIComponent(u.pathname).endsWith('/models/'+card.model+':generateContent'),'Gemini实际模型路径不等');if(card.protocol==='google')need(decodeURIComponent(u.pathname).endsWith('/models/'+(card.model.includes(':')?card.model:card.model+':predictLongRunning')),'Google实际模型路径不等');
  const checkedSHA=async(value:string|Uint8Array)=>{const hash=await remoteSHA(value);hooks.assertCurrent(hooks.expected!);return hash;};
  const form=init.body instanceof FormData?[...init.body.entries()] as Array<[string,FormDataEntryValue]>:undefined;
  const body=form?undefined:JSON.parse(String(init.body??'{}'));assertBody(card,kind,req,body,form);
  const apimartFrames=kind==='video'&&card.protocol==='custom:preset-apimart-video'&&req.lastFrame?req[APIMART_FRAME_PREPARATION]:undefined;
  if(kind==='video'&&card.protocol==='custom:preset-apimart-video'&&req.lastFrame){
    await assertApimartFramePreparation(req);hooks.assertCurrent(hooks.expected!);
    const source=req[REMOTE_SOURCE];need(source?.length===2&&source[0].role==='firstFrame'&&source[1].role==='lastFrame'&&source[0].value===apimartFrames[0].source&&source[1].value===apimartFrames[1].source,'APIMart上传源字节不等原REMOTE_SOURCE');
    requireApimartUploadOwner(req,card);
  }
  const fields=[] as unknown[];
  if(form){let image=0;for(const[name,value]of form){if(typeof value==='string')fields.push({name,value});else{const bytes=new Uint8Array(await value.arrayBuffer());hooks.assertCurrent?.(hooks.expected!);if(name==='image'||name==='image[]'){const x=inline(req.refImages[image++]);need(await checkedSHA(bytes)===await checkedSHA(Uint8Array.from(atob(x.data),c=>c.charCodeAt(0))),'multipart实际Blob与准备副本不等');}if(name==='mask'){const x=inline(req.mask);need(await checkedSHA(bytes)===await checkedSHA(Uint8Array.from(atob(x.data),c=>c.charCodeAt(0))),'multipart蒙版Blob不等');}fields.push({name,mime:value.type,filename:(value as File).name,bytes:bytes.length,sha256:await checkedSHA(bytes)});}}}
  const hashes=async(values:RemoteInput[])=>{const r=[];for(const x of values){r.push({role:x.role,sha256:await checkedSHA(x.value)});}return r;};
  const proof:RemotePreparedProof={schemaVersion:1,kind,protocol:card.protocol,model:card.model,routeSHA256:await checkedSHA(remoteCanonical(card)),preparationSHA256:await checkedSHA(remoteCanonical({settings:req[REMOTE_PREPARATION],protocol:protocolProof})),sourceMedia:await hashes(req[REMOTE_SOURCE]??remoteInputs(req,kind)),preparedMedia:await hashes(remoteInputs(req,kind)),request:{method:init.method??'POST',endpoint:remoteEndpoint(url),endpointSHA256:await checkedSHA(url),encoding:form?'form':'json',sha256:await checkedSHA(form?remoteCanonical(fields):String(init.body))}};
  if(hooks[REMOTE_CAPTURE])return hooks[REMOTE_CAPTURE]!(proof);
  need(hooks.expected&&remoteCanonical(hooks.expected)===remoteCanonical(proof),'准备后实际请求不等原入队冻结，禁止新hash替换');
  return{beforeDispatch:async()=>{need(!reservedHooks.has(hooks),'本轮提交hook已使用，未知/终态不重复发送');reservedHooks.add(hooks);hooks.assertCurrent(proof);await hooks.beforeSubmit(proof);},assertDispatch:()=>hooks.assertCurrent(proof),onDispatch:()=>hooks.onDispatch()};
}
export async function captureRemote<T>(run:(hooks:RemoteSubmitHooks)=>Promise<T>,assertCurrent:()=>void):Promise<RemotePreparedSubmission<T>>{
  const token={},capture:{proof?:RemotePreparedProof}={};const h:RemoteSubmitHooks={beforeSubmit:async()=>{},assertCurrent:()=>assertCurrent(),onDispatch:()=>{throw Error('prepare不得提交');},onProviderJob:async()=>{throw Error('prepare不得接受任务');},[REMOTE_CAPTURE]:proof=>{capture.proof=proof;throw token;}};
  try{await run(h);}catch(e){if(e!==token)throw e;}assertCurrent();need(capture.proof,'未得到实际请求准备证明');const proof=structuredClone(capture.proof);return{proof,submit:hooks=>{need(remoteCanonical(hooks.expected)===remoteCanonical(proof),'原准备证明不等');assertCurrent();return run(hooks);}};
}
export async function reportRemoteJob(card:ModelCard,req:GuardedRequest,id:string,query?:{method:'GET'|'POST';url:string;body?:string}){
  if(!req.submitGuard)return;need(id&&id.length<=512,'原任务ID缺失/超限');let safeQuery:DirectorRemoteProviderJob['query'];if(query){const q={method:query.method,url:query.url,...(query.body!==undefined?{body:query.body}:{})};try{if(validQuery(card,id,q))safeQuery=q;}catch{/* 非法/带签名地址仍须先保存原任务ID，不持久化或猜测查询凭据。 */}}
  const job:DirectorRemoteProviderJob={kind:'remote',protocol:card.protocol,model:card.model,routeSHA256:await remoteSHA(remoteCanonical(card)),id,acceptedAt:Date.now(),query:safeQuery};
  await req.submitGuard.onProviderJob(job);req.submitGuard.assertCurrent(req.submitGuard.expected!);
  if(query&&!safeQuery)throw Error('原任务ID已保留，但查询凭据含查询/片段或地址/请求体不受支持，结果未知');
}
export async function reportRemoteTerminal(req:GuardedRequest,id:string,status:string,response:unknown){if(req.submitGuard){req.submitGuard.assertCurrent(req.submitGuard.expected!);req.submitGuard.onTerminal?.({jobId:id,status,responseSHA256:await remoteSHA(remoteCanonical(response))});}}
function validQuery(card:ModelCard,id:string,q:NonNullable<DirectorRemoteProviderJob['query']>){
 const base=trimBase(card.baseUrl),u=new URL(q.url);if(Object.keys(q).some(k=>!['method','url','body'].includes(k))||!/^https?:$/.test(u.protocol)||u.origin!==new URL(base).origin||u.username||u.password||u.search||u.hash)return false;
 const known:Record<string,string>={zhipu:`${base}/async-result/${encodeURIComponent(id)}`,ark:`${base}/api/v3/contents/generations/tasks/${encodeURIComponent(id)}`,dashscope:`${base}/api/v1/tasks/${encodeURIComponent(id)}`,'custom:preset-65535-image':`${base}/v1/images/async-generations/${encodeURIComponent(id)}`,'custom:preset-apimart-image':`${base}/v1/tasks/${encodeURIComponent(id)}`,'custom:preset-apimart-video':`${base}/v1/videos/tasks/${encodeURIComponent(id)}`};
 if(card.protocol==='siliconflow')return q.method==='POST'&&q.url===`${base}/video/status`&&q.body===JSON.stringify({requestId:id});
 if(q.method!=='GET'||q.body)return false;
 if(card.protocol==='google')return /^operations\/[A-Za-z0-9_-]+$/.test(id)&&q.url===`${base}/v1beta/${id}`;
 if(card.protocol==='custom:preset-apimart-video')return q.url===`${base}/v1/videos/tasks/${encodeURIComponent(id)}`||q.url===`${base}/v1/tasks/${encodeURIComponent(id)}`;
 if(known[card.protocol])return q.url===known[card.protocol];
 if(card.protocol==='openai'&&q.url===`${base}/videos/${encodeURIComponent(id)}`)return true;
 return card.role==='image'&&/(?:tasks?|jobs?|async-result|async-generations)/i.test(u.pathname)&&u.pathname.split('/').includes(id)&&!u.search;
}
export async function captureImageQueryJob(card: ModelCard, id: string, base: string, statusUrl: string) {
  if (!id || id.length > 512) return;
  try {
    const query = { method: "GET" as const, url: new URL(statusUrl, base + "/").href };
    if (!validQuery(card, id, query)) return;
    return { kind: "remote" as const, id, query, acceptedAt: Date.now(), protocol: card.protocol, model: card.model,
      routeSHA256: await remoteSHA(remoteCanonical(card)) };
  } catch { /* 地址无法证明属于原通道。 */ }
}
type RemoteRouteProof = Pick<RemotePreparedProof, "kind" | "protocol" | "model" | "routeSHA256">;
async function matchRemoteJob(card:ModelCard,job:DirectorRemoteProviderJob,proof:RemoteRouteProof){card=proof.kind==='image'?grsaiGptRoute(card):card;need(job.kind==='remote'&&job.id&&job.protocol===proof.protocol&&job.model===proof.model&&job.routeSHA256===proof.routeSHA256&&await remoteSHA(remoteCanonical(card))===job.routeSHA256,'原远程任务/模型路由变化，不猜新服务');need(job.query&&validQuery(card,job.id,job.query),'原任务查询凭据缺失/不合法');return card;}
export async function queryRemotePinnedJob(card:ModelCard,job:DirectorRemoteProviderJob,proof:RemoteRouteProof,signal?:AbortSignal){card=await matchRemoteJob(card,job,proof);signal?.throwIfAborted();const q=job.query!,headers:Record<string,string>=card.protocol==='google'?{'x-goog-api-key':card.apiKey}:{Authorization:`Bearer ${card.apiKey}`};if(q.body)headers['Content-Type']='application/json';const response=await xfetch(q.url,{method:q.method,headers,body:q.body,signal},{timeoutMs:10000});if(!response.ok)throw Error('原远程任务查询失败 '+response.status);return{providerJob:structuredClone(job),response:await response.json(),readOnlyQuery:true,newGenerationCalls:0};}
export async function cancelRemotePinnedJob(card:ModelCard,job:DirectorRemoteProviderJob,proof:RemotePreparedProof){card=await matchRemoteJob(card,job,proof);const base=trimBase(card.baseUrl),headers:Record<string,string>=card.protocol==='google'?{'x-goog-api-key':card.apiKey}:{Authorization:`Bearer ${card.apiKey}`};let url:string,method:string;if(card.protocol==='ark'){url=`${base}/api/v3/contents/generations/tasks/${encodeURIComponent(job.id)}`;method='DELETE';}else if(card.protocol==='dashscope'){url=`${base}/api/v1/tasks/${encodeURIComponent(job.id)}/cancel`;method='POST';}else if(card.protocol==='google'){url=`${base}/v1beta/${job.id}:cancel`;method='POST';}else return{cancelled:false,note:'原协议没有已实现的定向取消；仅停止本地等待，保留未知'};const r=await xfetch(url,{method,headers},{timeoutMs:10000});return{cancelled:r.ok,note:'仅请求原任务取消；不证明已终态，不允许重投'};}
