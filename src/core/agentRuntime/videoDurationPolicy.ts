import type {AgentVideoDurationValue,AgentVideoAspectValue,AgentVideoAudioValue,ModelCard,CustomProtocol,AgentRuntimeTask,AppNode,AgentInputRebindEdge} from '../types';
import {videoFamily,videoMeta,videoWh} from '../videoMeta';
import {assertRemotePreset} from '../services/remoteSubmitGuard';
export const AGENT_VIDEO_DURATION_FIELDS=['duration'] as const;
export function validateAgentVideoDuration(value:unknown):asserts value is AgentVideoDurationValue{
 if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw Error('视频时长须为普通结构值');const v=value as Record<string,unknown>;
 if(Object.keys(v).some(k=>k!=='duration')||(typeof v.duration!=='string'||!/^[1-9]\d{0,2}$/u.test(v.duration)||Number(v.duration)>600))throw Error('视频时长须为明确的规范整数秒字符串');
}
export function readAgentVideoDuration(data:Record<string,unknown>):AgentVideoDurationValue{const v={duration:data.duration};validateAgentVideoDuration(v);return structuredClone(v);}
export function applyAgentVideoDuration(data:Record<string,unknown>,value:AgentVideoDurationValue):Record<string,unknown>{validateAgentVideoDuration(value);return {...data,duration:value.duration};}
export function agentVideoDurationValues(card:Pick<ModelCard,'protocol'|'model'>,proto?:CustomProtocol):string[]{
 if(card.protocol!=='custom:preset-apimart-video'||videoFamily(card)!=='seedance'||!/seedance[-_.]?2(?:[._-]|$)/iu.test(card.model)||!proto)throw Error('时长事务目前仅开放原已核对的APIMart Seedance 2接口');
 assertRemotePreset(proto,card.protocol,'video');const meta=videoMeta('seedance');
 // 复用原UI家族表；原表注释明确2.0为4–15秒，不沿用1.0的2秒下限。
 const min=Math.max(4,meta.durationRange?.min??4),max=Math.min(15,meta.durationRange?.max??15);return Array.from({length:Math.max(0,max-min+1)},(_,i)=>String(i+min));
}
export function assertAgentVideoDurationValue(card:Pick<ModelCard,'protocol'|'model'>,value:AgentVideoDurationValue,proto?:CustomProtocol):void{validateAgentVideoDuration(value);const allowed=agentVideoDurationValues(card,proto);if(!allowed.includes(value.duration))throw Error('该原模型时长须明确为4–15秒整数');}

const ASPECT_VALUES=['adaptive','16:9','9:16','1:1','4:3','3:4','21:9'];
export function validateAgentVideoAspect(value:unknown):asserts value is AgentVideoAspectValue{
 if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw Error('视频画幅须为普通结构值');const v=value as Record<string,unknown>;
 if(v.present===false&&Object.keys(v).length===1)return;
 if(v.present!==true||Object.keys(v).length!==2||!Object.prototype.hasOwnProperty.call(v,'value')||typeof v.value!=='string'||!ASPECT_VALUES.includes(v.value))throw Error('视频画幅须为原枚举或明确未设置值');
}
export function readAgentVideoAspect(data:Record<string,unknown>):AgentVideoAspectValue{const v:unknown=data.aspect===undefined?{present:false}:{present:true,value:data.aspect};validateAgentVideoAspect(v);return structuredClone(v);}
export function applyAgentVideoAspect(data:Record<string,unknown>,value:AgentVideoAspectValue):Record<string,unknown>{validateAgentVideoAspect(value);const next={...data};if(value.present)next.aspect=value.value;else delete next.aspect;return next;}
type AspectInputProof={images:number;videos:number;audios:number;nonTextDependencies:string[];sources:string[]};
/** 纯来源检查；真实媒体由原collectUpstream提供，未出图依赖仍按原物理边/任务DAG识别。 */
export function agentVideoAspectInputProof(task:Pick<AgentRuntimeTask,'nodeId'|'dependsOn'>,tasks:Pick<AgentRuntimeTask,'id'|'nodeId'|'kind'|'dependsOn'>[],board:{nodes:Pick<AppNode,'id'|'type'|'parentId'|'data'>[];edges:Pick<AgentInputRebindEdge,'source'|'target'>[]},upstream:{images:string[];videos:string[];audios:string[]}):AspectInputProof{
 const textKinds=['prompt','note','llmText','chat','combine','stylePreset'],nonText=new Set<string>(),sources=new Set<string>(),seenTasks=new Set<string>(),seenNodes=new Set<string>();
 const visitNode=(id:string)=>{if(seenNodes.has(id))return;seenNodes.add(id);const nodes=board.nodes.filter(n=>n.id===id);if(nodes.length!==1)throw Error('画幅输入节点归属不唯一或已缺失');const n=nodes[0];if(n.data.ignored)return;sources.add(n.id+':'+n.type);if(n.type==='group'){for(const child of board.nodes.filter(c=>c.parentId===n.id))visitNode(child.id);}else if(!textKinds.includes(n.type))nonText.add(n.id+':'+n.type);for(const e of board.edges.filter(e=>e.target===n.id))visitNode(e.source);};
 const visitTask=(id:string)=>{if(seenTasks.has(id))return;seenTasks.add(id);const rows=tasks.filter(t=>t.id===id);if(rows.length!==1)throw Error('画幅输入任务依赖归属不唯一或已缺失');const t=rows[0];if(!textKinds.includes(t.kind))nonText.add(t.nodeId+':'+t.kind);visitNode(t.nodeId);for(const dep of t.dependsOn)visitTask(dep);};
 for(const e of board.edges.filter(e=>e.target===task.nodeId))visitNode(e.source);for(const id of task.dependsOn)visitTask(id);
 return{images:upstream.images.length,videos:upstream.videos.length,audios:upstream.audios.length,nonTextDependencies:[...nonText].sort(),sources:[...sources].sort()};
}
const WAN_T2V_RESOLUTIONS:Record<string,readonly string[]>={'wan2.6-t2v':['720p','1080p'],'wan2.5-t2v-preview':['480p','720p','1080p'],'wan2.2-t2v-plus':['480p','1080p'],'wanx2.1-t2v-turbo':['480p','720p'],'wanx2.1-t2v-plus':['720p']};
/** 原APIMart模板缺省固定16:9；runner仅该协议显式保留这一实际默认。 */
export function agentVideoAspectDefault(card:Pick<ModelCard,'protocol'|'model'>):string{return card.protocol==='custom:preset-apimart-video'?'16:9':videoMeta(videoFamily(card)).aspects[0];}
/** 仅新增协议返回额外请求证明，旧协议undefined使既有策略签名字节不变。 */
export function agentVideoAspectPolicyProof(card:Pick<ModelCard,'protocol'|'model'>,proto?:CustomProtocol,data:Record<string,unknown>={},inputs?:AspectInputProof){
 if(card.protocol!=='custom:preset-apimart-video'&&card.protocol!=='dashscope')return;
 const family=videoFamily(card),meta=videoMeta(family),resolution=data.resolution??meta.defaultResolution;
 if(data.resolution!==undefined&&typeof data.resolution!=='string')throw Error('原视频分辨率须为明确档位，禁止回退解释');
 if(!inputs)throw Error('原画幅须先核对真实输入及任务依赖，禁止把协议保兼容当成画幅支持');
 const directMedia=['image','lastFrame','refImages','referenceImages','video','refAudio'].some(k=>Array.isArray(data[k])?(data[k] as unknown[]).length>0:!!data[k]);
 let aspects:string[];
 if(card.protocol==='custom:preset-apimart-video'){
  if(!['seedance-2.0','seedance-2.0-fast','seedance-2.0-mini'].includes(card.model)||!proto)throw Error('画幅事务仅开放精确已核对的APIMart Seedance型号和完整内置协议');
  assertRemotePreset(proto,card.protocol,'video');
  if(resolution!=='720p')throw Error('原APIMart模板实际仅消费720p，本次不改分辨率或模板');
  if(directMedia||inputs.images>1||inputs.videos||inputs.audios||data.refMode==='reference')throw Error('原APIMart画幅仅支持现协议实际消费的单首图或纯文输入，参考组/视频/音频尚未开放');
  aspects=meta.aspects.filter(a=>ASPECT_VALUES.includes(a));
 }else{
  const supported=WAN_T2V_RESOLUTIONS[card.model];if(!supported||typeof resolution!=='string'||!supported.includes(resolution))throw Error('当前DashScope型号或分辨率未核对旧文生size协议');
  if(directMedia||inputs.images||inputs.videos||inputs.audios||inputs.nonTextDependencies.length||data.refMode==='reference')throw Error('DashScope画幅事务仅开放已确认的纯文T2V，媒体输入或未来多模依赖尚未开放');
  aspects=meta.aspects.filter(a=>['16:9','9:16','1:1'].includes(a));
 }
 if(!aspects.length)throw Error('该原型号与已核协议没有画幅交集');
 return{policy:'video-aspect-request-v1',protocol:card.protocol,model:card.model,aspects,resolution:{present:data.resolution!==undefined,...(data.resolution!==undefined?{value:data.resolution}:{}),effective:resolution},effectiveDefault:agentVideoAspectDefault(card),inputs:{mode:card.protocol==='dashscope'?'pure-t2v':'text-or-single-first-frame',sources:inputs.sources}};
}
/** 与原runner/实际请求构造取交集；不把UI枚举当成协议已经消费。 */
export function agentVideoAspectValues(card:Pick<ModelCard,'protocol'|'model'>,proto?:CustomProtocol,data:Record<string,unknown>={},inputs?:AspectInputProof):string[]{
 const request=agentVideoAspectPolicyProof(card,proto,data,inputs);if(request)return request.aspects;
 const family=videoFamily(card),meta=videoMeta(family);
 if(family==='generic'||!meta.aspects.length)throw Error('该原模型尚未核对独立画幅枚举');
 if(card.protocol==='ark'&&family==='seedance')return [...meta.aspects];
 if(card.protocol==='google'&&family==='veo')return meta.aspects.filter(a=>['16:9','9:16','1:1'].includes(a));
 if(card.protocol==='openai'||card.protocol==='zhipu'&&family==='cogvideo'||card.protocol==='siliconflow'&&['wan','cogvideo'].includes(family))return meta.aspects.filter(a=>a!=='adaptive'&&videoWh(meta.defaultResolution,a)!==null);
 throw Error('当前协议未消费可更新的视频画幅，保留原参数；该路径尚未开放');
}
export function assertAgentVideoAspectValue(card:Pick<ModelCard,'protocol'|'model'>,value:AgentVideoAspectValue,data:Record<string,unknown>={},proto?:CustomProtocol,inputs?:AspectInputProof):void{
 validateAgentVideoAspect(value);const family=videoFamily(card),meta=videoMeta(family),allowed=agentVideoAspectValues(card,proto,data,inputs),effective=value.present?value.value:agentVideoAspectDefault(card);
 // 原缺省adaptive不会发送size；仅事务的reversesId镜像守卫可恢复“未设置”，不冒称显式adaptive已消费。
 if(!value.present&&effective==='adaptive'&&card.protocol==='openai')return;
 if(!allowed.includes(effective))throw Error('该原模型或协议不支持本次视频画幅');
 if(['openai','zhipu','siliconflow'].includes(card.protocol)&&!(card.protocol==='openai'&&family==='sora')){const resolution=data.resolution??meta.defaultResolution;if(typeof resolution!=='string'||!videoWh(resolution,effective))throw Error('当前分辨率使原协议未消费画幅，请核对原参数');}
}

/** 显式生成音频选择；未设置继续原runner缺省，不从禁止音效推导静音。 */
export function validateAgentVideoAudio(value:unknown):asserts value is AgentVideoAudioValue{
 if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw Error('生成音频须为普通结构值');const v=value as Record<string,unknown>;
 if(v.present===false&&Object.keys(v).length===1)return;
 if(v.present!==true||Object.keys(v).length!==2||!Object.prototype.hasOwnProperty.call(v,'value')||typeof v.value!=='boolean')throw Error('生成音频须为明确布尔值或原未设置值');
}
export function readAgentVideoAudio(data:Record<string,unknown>):AgentVideoAudioValue{const v:unknown=data.audio===undefined?{present:false}:{present:true,value:data.audio};validateAgentVideoAudio(v);return structuredClone(v);}
export function applyAgentVideoAudio(data:Record<string,unknown>,value:AgentVideoAudioValue):Record<string,unknown>{validateAgentVideoAudio(value);const next={...data};if(value.present)next.audio=value.value;else delete next.audio;return next;}
/** 只认原metadata开关和确实保留true/false的现有协议；不替旧适配器补发字段。 */
export function agentVideoAudioPolicyProof(card:Pick<ModelCard,'protocol'|'model'>){
 const family=videoFamily(card),meta=videoMeta(family);if(!meta.audioToggle)throw Error('原模型未开放生成音频开关');
 if(card.protocol==='custom:preset-apimart-video')throw Error('原APIMart协议固定关闭生成音频，不支持切换此开关');
 const field=card.protocol==='ark'&&family==='seedance'&&/seedance[-_.](?:1[-_.]5|2[-_.][05])(?:[-_.]|$)/iu.test(card.model)?'generate_audio':card.protocol==='dashscope'&&family==='wan'?'parameters.audio':card.protocol==='zhipu'&&family==='cogvideo'?'with_audio':undefined;
 if(!field)throw Error('原协议尚无已确认保留布尔值的生成音频字段');
 return{policy:'video-audio-v1',protocol:card.protocol,model:card.model,family,audioToggle:meta.audioToggle,field,values:[true,false]};
}
export function assertAgentVideoAudioValue(card:Pick<ModelCard,'protocol'|'model'>,value:AgentVideoAudioValue){validateAgentVideoAudio(value);agentVideoAudioPolicyProof(card);}
