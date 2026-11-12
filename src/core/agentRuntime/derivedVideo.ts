import type {ImageEditExecutionResult,DerivedAvailability} from './derivedCapabilities/types';
import type {AgentDerivedVideoFacts} from './derivedCapabilities/videoEnhance';
import {videoEnhanceCapability} from './derivedCapabilities/videoEnhance';
import {readAgentSeedvrAvailability} from './derivedAvailability';
import {checkSeedvrVideoAvailability,readSeedvrVideoMetadata,runSeedvrVideoUpscale} from '../enhanceSeedvrVideo';
import {buildSeedvrVideoWorkflow,estimateSeedvrVideoResources,type SeedvrVideoMetadata} from '../enhanceSeedvrVideoWorkflow';
import {useSettings} from '../stores/settingsStore';
import {useDirector} from '../stores/directorStore';
import {xfetch} from '../services/http';
import {localAssetPath,fetchBytes} from '../services/assetFiles';
import {isTauri} from '../utils';
import {readAgentFullVideoDecode} from './videoDecodeHost';
import {invoke} from '@tauri-apps/api/core';

type VideoProbe={width?:number;height?:number;durationSec?:number;hasAudio?:boolean;corrupt?:boolean;audioMetadataVersion?:number;audioStreamCount?:number;audioSampleRate?:number;audioChannels?:number};
const blocked=(reason:string)=>Object.assign(Error(reason),{codexNotDispatched:true,agentBlocked:true,agentDerivedBlocked:true});
const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0;
/** 只读现有本机服务。已有视频时按实际尺寸、时长和请求批量检查资源，不启动服务或释放他人的模型。 */
export async function readAgentVideoEnhanceAvailability(data:Record<string,unknown>,signal?:AbortSignal,source?:SeedvrVideoMetadata):Promise<DerivedAvailability>{
  videoEnhanceCapability.validate(data);signal?.throwIfAborted();
  const host=useSettings.getState().settings.comfy.host;
  const shared=await readAgentSeedvrAvailability(host,signal);signal?.throwIfAborted();
  if(!shared.available)return shared;
  try{
    const availability=await checkSeedvrVideoAvailability({host,signal,refresh:true});signal?.throwIfAborted();
    if(!availability.ok||!availability.objectInfo)return{available:false,reason:availability.message};
    const options={...data,keepAudio:true};
    const plan=buildSeedvrVideoWorkflow(availability.objectInfo,options);
    if(plan.resolution!==Number(data.resolution??1080))return{available:false,reason:'插件无法满足请求的视频分辨率，未自动改尺寸'};
    const response=await xfetch(`${host.replace(/\/+$/u,'')}/system_stats`,{signal},{timeoutMs:5000});signal?.throwIfAborted();
    if(!response.ok)return{available:false,reason:'无法读取视频放大所需的实际显存'};
    const stats=await response.json();signal?.throwIfAborted();
    const devices=Array.isArray(stats.devices)?stats.devices:[];
    const free=devices.filter((v:{type?:string;vram_free?:number})=>v.type!=='cpu'&&positive(v.vram_free)).map((v:{vram_free:number})=>v.vram_free/1048576);
    if(!free.length)return{available:false,reason:'未核实可用GPU显存'};
    if(source){
      const estimate=estimateSeedvrVideoResources(source,{...options,ditModel:plan.models.dit,resolution:plan.resolution});
      if(!free.some((mb:number)=>mb>=estimate.vramMb))return{available:false,reason:`视频放大预计需要${estimate.vramMb}MiB显存，当前可用${Math.floor(Math.max(...free))}MiB；请降低目标或批大小后重新规划`};
      if(positive(stats.system?.ram_free)&&stats.system.ram_free/1048576<estimate.ramMb)return{available:false,reason:`视频放大预计需要${estimate.ramMb}MiB内存，当前内存不足`};
    }
    return{available:true};
  }catch(error){signal?.throwIfAborted();return{available:false,reason:error instanceof Error?error.message:'本机视频放大环境检查失败'};}
}

/** 实际处理仍走原SeedVR2视频核心；估算帧数只写明估算，绝不作为交付证明。 */
export async function runAgentVideoEnhance(source:string,data:Record<string,unknown>,signal?:AbortSignal,onProgress:(message:string)=>void=()=>{},assertCurrent:()=>void=()=>{}):Promise<ImageEditExecutionResult>{
  const guard=()=>{signal?.throwIfAborted();assertCurrent();};guard();
  videoEnhanceCapability.validate(data);
  if(!isTauri)throw blocked('视频放大需要MOMO桌面版本和已启动的本机ComfyUI');
  onProgress('Agent 正在检查视频放大环境…');
  const meta=await readSeedvrVideoMetadata(source,signal);guard();
  const availability=await readAgentVideoEnhanceAvailability(data,signal,meta);guard();
  if(!availability.available)throw blocked(availability.reason??'本机视频放大环境不可用');
  const result=await runSeedvrVideoUpscale(source,{...data,keepAudio:true,host:useSettings.getState().settings.comfy.host},{signal,assertCurrent:guard,onProgress:p=>{guard();onProgress(`Agent ${p.message}`);}});guard();
  if(!result.ok)throw Object.assign(Error(result.message),result.reason==='unavailable'||result.reason==='invalid'?{codexNotDispatched:true,agentBlocked:true}:{});
  return{outputs:[{src:result.src,w:result.width,h:result.height}],report:'Agent 视频放大',
    reportDetail:[`Agent 使用SeedVR2将视频放大至${result.width}×${result.height}，请求保留原音轨，结果待检查。`,`模型：${result.models.dit}；处理耗时${(result.durationMs/1000).toFixed(1)}秒。`,'实际帧数、分辨率和音轨在结果入库后检查；估算帧数不作为交付依据。',...result.notices].join('\n'),
    facts:{engine:'seedvr',estimatedFrames:result.frames,framesEstimated:true,keepAudio:true}};
}

/** 完整EOF证明和音轨元数据必须属于同一真实文件；不接受路径缓存或节点自报。 */
async function inspectFile(src:string,signal:AbortSignal,assertCurrent:()=>void){
  const guard=()=>{signal.throwIfAborted();assertCurrent();};guard();
  const path=localAssetPath(src);if(!isTauri||!path)throw Error('完整视频检查需要已落盘的本地视频文件');
  const full=await readAgentFullVideoDecode(path,guard,signal);guard();
  const probe=await invoke<VideoProbe>('media_probe',{input:path,ffprobePath:useDirector.getState().mediaTool?.ffprobePath??null});guard();
  if(probe.corrupt||!positive(probe.width)||!positive(probe.height)||!positive(probe.durationSec)||probe.width!==full.meta.width||probe.height!==full.meta.height||Math.abs(probe.durationSec-full.meta.durationSec)>0.05)throw Error('视频探测与完整解码的尺寸或时长不一致');
  const {bytes}=await fetchBytes(path,{maxBytes:128*1024*1024,assertCurrent:guard});guard();
  const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes).buffer)),n=>n.toString(16).padStart(2,'0')).join('');guard();
  if(sha256!==full.proof.sha256||bytes.byteLength!==full.proof.byteLength)throw Error('视频探测期间原文件字节变化，旧检查不能采用');
  return{probe,proof:full.proof,bytes};
}


const pcmLimit=128*1024*1024;
/** 对已绑定视频SHA的原字节解码；同一离线音频上下文，不播放声音、不请求模型。 */
async function exactAudioContent(a:Awaited<ReturnType<typeof inspectFile>>,b:Awaited<ReturnType<typeof inspectFile>>,guard:()=>void){
  const sampleRate=a.probe.audioSampleRate!,channels=a.probe.audioChannels!;
  if(!Number.isSafeInteger(sampleRate)||!Number.isSafeInteger(channels)||channels<1||channels>32)throw Error('原音轨缺少可核实的采样率或声道');
  if(Math.max(a.probe.durationSec!,b.probe.durationSec!)*sampleRate*channels*4>pcmLimit)throw Error('音轨超过128MiB逐样本检查上限，保留结果待检查');
  if(typeof OfflineAudioContext==='undefined')throw Error('当前环境不能解码音频内容，尚未证明原音轨保留');
  const context=new OfflineAudioContext(channels,1,sampleRate);
  const digest=async(bytes:ArrayBuffer)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
  const hash=async(bytes:Uint8Array)=>{
    guard();const audio=await context.decodeAudioData(new Uint8Array(bytes).buffer);guard();
    if(audio.sampleRate!==sampleRate||audio.numberOfChannels!==channels||!Number.isSafeInteger(audio.length)||audio.length<1||audio.length*channels*4>pcmLimit)throw Error('音频内容解码结果不完整或超出安全上限');
    const hashes:string[]=[];
    for(let c=0;c<channels;c++){
      guard();const samples=audio.getChannelData(c);if(samples.length!==audio.length)throw Error('音频声道样本不完整');
      const raw=new ArrayBuffer(samples.length*4),view=new DataView(raw);
      for(let i=0;i<samples.length;i++){if(i>0&&i%262144===0){guard();await new Promise<void>(done=>setTimeout(done,0));guard();}if(!Number.isFinite(samples[i]))throw Error('音频内容包含无效样本');view.setFloat32(i*4,samples[i],true);}
      hashes.push(await digest(raw));guard();
    }
    return digest(new Uint8Array(new TextEncoder().encode(JSON.stringify({version:'momo-audio-pcm-f32le-v1',sampleRate,channels,length:audio.length,channelsSha256:hashes}))).buffer);
  };
  const sourceAudioSha256=await hash(a.bytes);guard();const outputAudioSha256=await hash(b.bytes);guard();
  return{audioContentVerified:sourceAudioSha256===outputAudioSha256,sourceAudioSha256,outputAudioSha256};
}

/** 再读原视频与当前结果，逐帧和逐音频样本检查；缺环境时保留负面事实。 */
export async function inspectAgentDerivedVideo(source:string,output:string,data:Record<string,unknown>,signal:AbortSignal=new AbortController().signal,assertCurrent:()=>void=()=>{}):Promise<AgentDerivedVideoFacts>{
  const guard=()=>{signal.throwIfAborted();assertCurrent();};guard();
  try{
    videoEnhanceCapability.validate(data);
    const a=await inspectFile(source,signal,guard);guard();const b=await inspectFile(output,signal,guard);guard();
    const resolution=Number(data.resolution??1080),scale=resolution/Math.min(a.probe.width!,a.probe.height!);
    const width=Math.max(2,Math.round(a.probe.width!*scale/2)*2),height=Math.max(2,Math.round(a.probe.height!*scale/2)*2);
    const dimensionsVerified=b.probe.width===width&&b.probe.height===height;
    const framesVerified=Number.isSafeInteger(a.proof.decodedFrames)&&a.proof.decodedFrames>0&&a.proof.decodedFrames===b.proof.decodedFrames;
    const audioMetadata=a.probe.audioMetadataVersion===1&&b.probe.audioMetadataVersion===1&&typeof a.probe.hasAudio==='boolean'&&typeof b.probe.hasAudio==='boolean'&&Number.isSafeInteger(a.probe.audioStreamCount)&&Number.isSafeInteger(b.probe.audioStreamCount);
    const silent=audioMetadata&&a.probe.hasAudio===false&&b.probe.hasAudio===false&&a.probe.audioStreamCount===0&&b.probe.audioStreamCount===0;
    const single=audioMetadata&&a.probe.hasAudio===true&&b.probe.hasAudio===true&&a.probe.audioStreamCount===1&&b.probe.audioStreamCount===1&&positive(a.probe.audioSampleRate)&&positive(a.probe.audioChannels)&&a.probe.audioSampleRate===b.probe.audioSampleRate&&a.probe.audioChannels===b.probe.audioChannels;
    let audio:{audioContentVerified:boolean;sourceAudioSha256?:string;outputAudioSha256?:string}={audioContentVerified:silent},audioReason='';
    if(single)try{audio=await exactAudioContent(a,b,guard);guard();if(!audio.audioContentVerified)audioReason='源片与结果音频样本不同（可能已重编码），尚不能证明原音轨保留';}catch(error){guard();audioReason=error instanceof Error?error.message:'音频内容检查失败';}
    const audioPreserved=(silent||single)&&audio.audioContentVerified&&data.keepAudio!==false&&a.proof.audioChecked&&b.proof.audioChecked&&Math.abs(a.probe.durationSec!-b.probe.durationSec!)<=0.05;
    const reason=[!dimensionsVerified?'输出分辨率与请求不一致':'',!framesVerified?'完整解码帧数与原片不一致':'',!audioPreserved?audioReason||'尚未核实原音轨内容完整保留':''].filter(Boolean).join('；');
    return{width:b.probe.width,height:b.probe.height,sourceWidth:a.probe.width,sourceHeight:a.probe.height,sourceFrames:a.proof.decodedFrames,outputFrames:b.proof.decodedFrames,sourceHasAudio:a.probe.hasAudio,outputHasAudio:b.probe.hasAudio,sourceAudioStreams:a.probe.audioStreamCount,outputAudioStreams:b.probe.audioStreamCount,sourceSha256:a.proof.sha256,outputSha256:b.proof.sha256,dimensionsVerified,framesVerified,...audio,audioPreserved,productionReady:dimensionsVerified&&framesVerified&&audioPreserved,...(reason?{reason}:{})};
  }catch(error){guard();return{productionReady:false,dimensionsVerified:false,framesVerified:false,audioContentVerified:false,audioPreserved:false,reason:error instanceof Error?error.message:'视频完整检查未通过'};}
}
