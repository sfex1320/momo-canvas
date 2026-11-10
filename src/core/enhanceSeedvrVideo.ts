/** 只使用用户已启动的 ComfyUI；视频失败不重试、不换模型或处理方式。 */
import {checkSeedvrAvailability} from './enhanceSeedvr';
import {awaitComfyTask,interruptComfy,runComfyTemplate} from './services/comfy';
import {isTauri} from './utils';
import {localAssetPath} from './services/assetFiles';
import {
  buildSeedvrVideoWorkflow,estimateSeedvrVideoResources,SEEDVR_VIDEO_REQUIRED_NODES,SEEDVR_VIDEO_OUTPUT_NOTICE,
  type SeedvrVideoOptions,type SeedvrVideoMetadata,
} from './enhanceSeedvrVideoWorkflow';
export {buildSeedvrVideoWorkflow,estimateSeedvrVideoResources} from './enhanceSeedvrVideoWorkflow';

export const checkSeedvrVideoAvailability=(options:{host?:string;signal?:AbortSignal;refresh?:boolean}={})=>
  checkSeedvrAvailability({...options,requiredNodes:SEEDVR_VIDEO_REQUIRED_NODES});
export type SeedvrVideoStage='checking'|'reading'|'uploading'|'queued'|'loading'|'processing'|'encoding'|'downloading'|'inspecting'|'done';
export type SeedvrVideoProgress={stage:SeedvrVideoStage;message:string;percent?:number;elapsedMs:number};
type Timing={stage:SeedvrVideoStage;ms:number};
type ResultCommon={durationMs:number;stageTimings:Timing[];promptId?:string;notices:string[]};
export type SeedvrVideoResult=ResultCommon&({ok:true;src:string;width:number;height:number;durationSec:number;fps?:number;
  frames:number;framesEstimated:true;models:{dit:string;vae:string};batchSize:number;temporalOverlap:number;keepAudio:boolean;resolution:number;
} | {ok:false;reason:'unavailable'|'invalid'|'comfy'|'cancelled';message:string});

/** 尺寸/时长读实际媒体；桌面已有 ffprobe 时补原 fps，浏览器不冒称能读精确帧数。 */
export async function readSeedvrVideoMetadata(src:string,signal?:AbortSignal):Promise<SeedvrVideoMetadata> {
  signal?.throwIfAborted();
  const metadata=await new Promise<SeedvrVideoMetadata>((resolve,reject)=>{
    const video=document.createElement('video');video.preload='metadata';video.muted=true;video.crossOrigin='anonymous';
    const finish=(error?:Error)=>{
      clearTimeout(timer);signal?.removeEventListener('abort',abort);video.onloadedmetadata=null;video.onerror=null;
      const result={width:video.videoWidth,height:video.videoHeight,durationSec:video.duration};
      video.pause();video.removeAttribute('src');video.load();
      if(error)reject(error);
      else if(!Number.isFinite(result.durationSec)||result.durationSec<=0||!result.width||!result.height)reject(Error('无法读取视频尺寸或时长，请先转换为有效的视频文件'));
      else resolve(result);
    };
    const abort=()=>finish(new DOMException('已取消视频读取','AbortError'));
    const timer=setTimeout(()=>finish(Error('读取视频信息超时，请检查源视频')),15000);
    signal?.addEventListener('abort',abort,{once:true});
    video.onloadedmetadata=()=>finish();video.onerror=()=>finish(Error('视频加载失败，请检查素材是否可读取'));
    video.src=src;
  });
  const local=isTauri?localAssetPath(src):null;
  if(local) {
    try {
      const [{invoke},{useDirector}]=await Promise.all([import('@tauri-apps/api/core'),import('./stores/directorStore')]);
      const probe=await awaitComfyTask(invoke<{fps?:number}>('media_probe',{input:local,ffprobePath:useDirector.getState().mediaTool.ffprobePath??null}),signal);
      if(probe.fps&&Number.isFinite(probe.fps)&&probe.fps>0)metadata.fps=probe.fps;
    }catch {signal?.throwIfAborted();/* 未配置 ffprobe 时仍可运行；只把帧数标为估算。 */}
  }
  return metadata;
}

export async function runSeedvrVideoUpscale(video:string,options:SeedvrVideoOptions={},callbacks:{
  signal?:AbortSignal;onProgress?:(progress:SeedvrVideoProgress)=>void;assertCurrent?:()=>void;
}={}):Promise<SeedvrVideoResult> {
  const {signal,onProgress,assertCurrent}=callbacks,started=performance.now();
  let stage:SeedvrVideoStage='checking',stageStarted=started,promptId:string|undefined,host='',submitted=false,attempted=false;
  let cancellation:Promise<unknown>|undefined,ownedVideos:string[]=[];
  const stageTimings:Timing[]=[],notices:string[]=[];
  const check=()=>{signal?.throwIfAborted();assertCurrent?.();};
  const progress=(next:SeedvrVideoStage,message:string,percent?:number)=>{
    if(next!==stage){stageTimings.push({stage,ms:Math.max(0,performance.now()-stageStarted)});stageStarted=performance.now();}
    stage=next;onProgress?.({stage,message,percent:percent===undefined?undefined:Math.max(0,Math.min(100,Math.round(percent))),elapsedMs:Math.round(performance.now()-started)});
  };
  const common=():ResultCommon=>({durationMs:Math.round(performance.now()-started),stageTimings:[...stageTimings,{stage,ms:Math.max(0,performance.now()-stageStarted)}],promptId,notices});
  // 只有本次收到受理 ID 且仍在推理时调用全局中断；准备、下载和本地检查不干扰其他队列。
  const stop=()=>{if(submitted&&!cancellation)cancellation=interruptComfy(host);};
  let reason:'invalid'|'comfy'='invalid';
  try {
    check();progress('checking','检查 ComfyUI 视频与 SeedVR2 节点');
    const availability=await checkSeedvrVideoAvailability({host:options.host,signal});check();
    if(!availability.ok)return {ok:false,reason:'unavailable',message:availability.message,...common()};
    host=availability.host;
    const plan=buildSeedvrVideoWorkflow(availability.objectInfo!,options);notices.push(...plan.notices);
    progress('reading','读取原视频尺寸与时长');
    const source=await readSeedvrVideoMetadata(video,signal);check();
    const estimate=estimateSeedvrVideoResources(source,{...options,resolution:plan.resolution,batchSize:plan.batchSize,ditModel:plan.models.dit});
    if(estimate.longVideo)notices.push(estimate.note);
    progress('uploading',estimate.longVideo?'长视频资源风险较高；上传原视频到 ComfyUI':'上传原视频到 ComfyUI');
    reason='comfy';signal?.addEventListener('abort',stop,{once:true});
    const output=await runComfyTemplate(host,plan.template,{[plan.template.params[0].key]:plan.seed},{
      upstreamVideos:[video],signal,assertCurrent:check,
      beforeSubmit:async()=>{check();attempted=true;},
      onPromptId:id=>{promptId=id;submitted=true;if(signal?.aborted)stop();},
      onProgress:(message,percent)=>{
        if(signal?.aborted)return;
        if(message.startsWith('上传视频'))progress('uploading','上传原视频到 ComfyUI',percent);
        else if(/已加入队列|排队中|等待中/.test(message))progress('queued','SeedVR2 视频放大排队中',percent);
        else if(message.startsWith('回传视频')){submitted=false;progress('downloading','回传视频结果…',percent);}
        else if(message.startsWith('节点 ')) {
          if(message.includes('加载 SeedVR2'))progress('loading','加载 SeedVR2 模型，首次运行较慢',percent);
          else if(/合成视频|保存视频/.test(message))progress('encoding','按原帧率合成并编码视频',percent);
          else progress('processing',message.includes('SeedVR2')?'SeedVR2 编码、放大与解码':'读取视频帧',percent);
        } else if(message==='正在生成…')progress('processing','SeedVR2 正在执行，详细进度暂不可用',percent);
      },
    });
    submitted=false;ownedVideos=output.videos;check();
    if(ownedVideos.length!==1)throw Error('SeedVR2 未返回唯一视频结果，请检查 SaveVideo 输出');
    progress('inspecting','检查下载视频的实际尺寸与时长');
    const result=await readSeedvrVideoMetadata(ownedVideos[0],signal);check();
    if(Math.min(result.width,result.height)!==plan.resolution)notices.push(`实际输出 ${result.width}×${result.height}，与提交短边 ${plan.resolution} 不一致，请核对结果`);
    notices.push(SEEDVR_VIDEO_OUTPUT_NOTICE);
    progress('done','SeedVR2 视频放大完成',100);
    const src=ownedVideos[0];ownedVideos=[];
    return {ok:true,src,width:result.width,height:result.height,durationSec:result.durationSec,fps:source.fps,
      frames:estimate.frames,framesEstimated:true,models:plan.models,batchSize:plan.batchSize,temporalOverlap:plan.temporalOverlap,keepAudio:plan.keepAudio,resolution:plan.resolution,...common()};
  }catch(error) {
    if(signal?.aborted||error instanceof DOMException&&error.name==='AbortError') {
      stop();await cancellation;
      return {ok:false,reason:'cancelled',message:attempted&&!promptId?'提交时已停止，是否受理未确认，请检查 ComfyUI 队列':'已停止视频放大',...common()};
    }
    const message=error instanceof Error?error.message:String(error);
    return {ok:false,reason,message:'SeedVR2 视频放大失败：'+message+(/out of memory|显存不足/i.test(message)?'；显存不足，请降低批大小或目标短边后手动重试':''),...common()};
  }finally {
    signal?.removeEventListener('abort',stop);
    for(const src of ownedVideos)if(src.startsWith('blob:'))URL.revokeObjectURL(src);
  }
}
