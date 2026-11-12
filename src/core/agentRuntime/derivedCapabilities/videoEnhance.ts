import type {AgentQualityCheck} from '../../types';
import type {AgentDerivedOutputFacts,DerivedCapability} from './types';

export type AgentDerivedVideoFacts = {
  width?:number;height?:number;sourceWidth?:number;sourceHeight?:number;
  sourceFrames?:number;outputFrames?:number;sourceHasAudio?:boolean;outputHasAudio?:boolean;
  sourceAudioStreams?:number;outputAudioStreams?:number;framesVerified?:boolean;
  dimensionsVerified?:boolean;audioPreserved?:boolean;productionReady?:boolean;reason?:string;
  sourceSha256?:string;outputSha256?:string;audioContentVerified?:boolean;sourceAudioSha256?:string;outputAudioSha256?:string;
};
const schemas:Record<string,Record<string,unknown>>={
  resolution:{enum:[720,1080,1440,2160]},batchSize:{type:'integer',minimum:1,maximum:33},keepAudio:{const:true},
  ditModel:{type:'string',minLength:1,maxLength:200},vaeModel:{type:'string',minLength:1,maxLength:200},
};
export function agentDerivedVideoChecks(data:Record<string,unknown>,actual:AgentDerivedOutputFacts):AgentQualityCheck[]{
  const f=(actual.videoFacts??{}) as AgentDerivedVideoFacts;
  const silent=f.sourceHasAudio===false&&f.outputHasAudio===false&&f.sourceAudioStreams===0&&f.outputAudioStreams===0;
  const audible=f.sourceHasAudio===true&&f.outputHasAudio===true&&f.sourceAudioStreams===1&&f.outputAudioStreams===1&&typeof f.sourceAudioSha256==='string'&&/^[a-f0-9]{64}$/u.test(f.sourceAudioSha256)&&f.sourceAudioSha256===f.outputAudioSha256;
  const audioProof=f.audioContentVerified===true&&(silent||audible);
  return [
    {rule:'derived-output',passed:data.status==='done'&&typeof(data.resultUrl??data.result)==='string'&&!!(data.resultUrl??data.result),evidence:'读取本轮视频放大结果'},
    {rule:'derived-dimensions',passed:f.dimensionsVerified===true&&actual.width===f.width&&actual.height===f.height&&data.resultW===f.width&&data.resultH===f.height,evidence:`请求短边 ${data.resolution??1080} / 实测 ${f.width??'?'}×${f.height??'?'}`},
    {rule:'derived-video-frames',passed:f.framesVerified===true&&Number.isSafeInteger(f.sourceFrames)&&Number(f.sourceFrames)>0&&f.sourceFrames===f.outputFrames,evidence:`完整解码原片 ${f.sourceFrames??'?'} 帧 / 结果 ${f.outputFrames??'?'} 帧；不采用时长×帧率估算`},
    {rule:'derived-video-audio',passed:f.audioPreserved===true&&audioProof&&data.keepAudio!==false,evidence:f.sourceHasAudio===false?'原片无音轨，结果已核对':`原片 ${f.sourceAudioStreams??'?'} 条音轨 / 结果 ${f.outputAudioStreams??'?'} 条；完整解码后逐音频样本SHA-256必须相同`},
    {rule:'derived-production',passed:f.productionReady===true&&audioProof,evidence:f.productionReady?'尺寸、完整帧数与原音轨检查通过':String(f.reason??'尚未取得原视频与结果文件的完整检查证明').slice(0,1000)},
  ];
}
export const videoEnhanceCapability:DerivedCapability={
  evidenceEngine: () => 'seedvr',
  editActions:{'视频放大（SeedVR2）':true},
  kind:'videoEnhance',fields:Object.keys(schemas),defaults:{resolution:1080,batchSize:5,keepAudio:true},
  fieldSchema:field=>schemas[field],
  validate(data){
    if(Object.keys(data).some(key=>!Object.prototype.hasOwnProperty.call(schemas,key)))throw Error('视频放大包含未开放的参数');
    if(data.resolution!==undefined&&![720,1080,1440,2160].includes(Number(data.resolution))||data.resolution!==undefined&&typeof data.resolution!=='number')throw Error('视频目标短边仅支持720、1080、1440或2160像素');
    if(data.batchSize!==undefined&&(!Number.isInteger(data.batchSize)||Number(data.batchSize)<1||Number(data.batchSize)>33||(Number(data.batchSize)-1)%4!==0))throw Error('视频批大小须为1–33内的4n+1整数，例如1、5或9');
    if(data.keepAudio!==undefined&&data.keepAudio!==true)throw Error('创作助手视频放大必须保留原音轨');
    for(const key of ['ditModel','vaeModel'])if(data[key]!==undefined&&(typeof data[key]!=='string'||!String(data[key]).trim()||String(data[key]).length>200||/[\r\n]/u.test(String(data[key]))))throw Error('视频放大模型名称无效');
  },
  source:{media:'video',min:1,max:1,dependencyKinds:['videoGen','comfy','videoEnhance']},
  costClass:'free-local',
  assertAvailable(_data,resources){if(!resources.seedvr?.available)throw Error(`视频放大暂不可规划或执行：${resources.seedvr?.reason??'尚未核实本机ComfyUI在线、队列空闲和可用显存'}`);},
  requirements:()=>['seedvr'],retainRejectedOutputs:true,
  outputPaths:data=>{const path=data.resultUrl??data.result;return typeof path==='string'&&path?[path]:[];},
  execute:context=>context.original(context.id),outputChecks:agentDerivedVideoChecks,
  requiredChecks:['derived-output','derived-dimensions','derived-video-frames','derived-video-audio','derived-production','derived-inspection-bytes','derived-inspection-source'],
  engines:['seedvr'],maxOutputs:1,outputKind:'video',assetName:'Agent 视频放大',sectionPattern:/视频|影片|放大|高清|超清/u,
  purpose:'免费本机SeedVR2视频放大；连接唯一视频，resolution指定720/1080/1440/2160短边，保留原音轨；须本机ComfyUI队列空闲并有足够显存，完整帧数或音轨无法核实时保留结果待检查。',
};
