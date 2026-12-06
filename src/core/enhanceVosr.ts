/** VOSR 放大协议层：复用内置模板，不读取 store，不启动服务，不重试或切换模型。 */
import {awaitComfyTask,comboOptionsFor,fetchObjectInfo,normalizeHost,pingComfy,runComfyTemplate} from './services/comfy';
import {assertVosr2LocalHost,assertVosr2OutputSize,createVosr2Template,selectVosrScale,VOSR2_UPSCALE_PARAM,VOSR2_MAX_OUTPUT_PIXELS,VOSR2_MAX_OUTPUT_SIDE} from './comfyVosr2';
import {readImagePixels,pixelsPng} from './imagePixels';
import {resizeSeedvrPixels,restoreSeedvrAlpha,seedvrHasAlpha} from './enhanceSeedvrPixels';
import {resolveSeedvrTarget,type SeedvrSize,type SeedvrTarget} from './enhanceSeedvrWorkflow';
import {comfyWidgetMeta} from './comfyWidgetMeta';
export {selectVosrScale} from './comfyVosr2';

export type VosrAvailability = {
  ok:boolean;reason:'ready'|'unconfigured'|'non_local'|'offline'|'object_info'|'missing_nodes'|'missing_models'|'cancelled';
  message:string;host:string;missingNodes:string[];objectInfo?:Record<string,any>;
};
export type VosrProgress = {stage:'checking'|'preparing'|'uploading'|'queued'|'upscaling'|'decoding'|'aligning'|'done';message:string;percent?:number};
type VosrCommon = {durationMs:number;stageTimings:{stage:VosrProgress['stage'];ms:number}[]};
export type VosrResult = VosrCommon & ({ok:true;src:string;width:number;height:number;modelScale:number;modelSize:SeedvrSize;
  resampled:boolean;transparent:boolean;notices:string[];} | {ok:false;reason:'unavailable'|'invalid'|'comfy'|'cancelled';message:string;});
const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);

/** 只在进入面板或执行时检查；节点说明复用 ComfyUI 已有的短期缓存。 */
export async function checkVosrAvailability(options:{host?:string;signal?:AbortSignal;refresh?:boolean}={}):Promise<VosrAvailability> {
  let status:VosrAvailability={ok:false,reason:'unconfigured',message:'请先在设置中填写本机 ComfyUI 服务地址',host:'',missingNodes:[]};
  try {
    options.signal?.throwIfAborted();
    if(!options.host?.trim())return status;
    try {assertVosr2LocalHost(options.host);}catch(error){return {...status,reason:'non_local',message:messageOf(error)};}
    status.host=normalizeHost(options.host);
    const online=await awaitComfyTask(pingComfy(status.host),options.signal);
    if(!online.ok)return {...status,reason:'offline',message:'ComfyUI 未启动或已离线，请启动本机服务并检查地址'+(online.err?'：'+online.err:'')};
    const info=await awaitComfyTask(fetchObjectInfo(status.host,options.refresh),options.signal);
    if(!info||typeof info!=='object'||Array.isArray(info))return {...status,reason:'object_info',message:'ComfyUI 已连接，但无法读取节点说明 object_info，请检查服务日志'};
    const template=createVosr2Template();
    status={...status,objectInfo:info,missingNodes:[...new Set(Object.values(template.workflow).map(n=>n.class_type))].filter(type=>!info[type])};
    if(status.missingNodes.length)return {...status,reason:'missing_nodes',message:'ComfyUI 缺少 VOSR 超分 所需节点：'+status.missingNodes.join('、')+'；请安装或加载 VOSR 插件'};
    const models=comboOptionsFor(info,'VOSR2ModelLoader','model');
    if(comfyWidgetMeta(info,'VOSR2ModelLoader','model')?.widget==='combo'&&!(models??[]).includes(String(template.workflow['2'].inputs.model)))
      return {...status,reason:'missing_models',message:'VOSR 超分 缺少 VOSR2 权重，请按插件说明安装权重并重启 ComfyUI'};
    return {...status,ok:true,reason:'ready',message:'本机 ComfyUI VOSR 超分 已就绪'};
  }catch(error){
    if(options.signal?.aborted)return {...status,reason:'cancelled',message:'已取消 VOSR 超分 可用性检查'};
    return {...status,reason:'object_info',message:'无法读取 VOSR 超分 节点说明：'+messageOf(error)};
  }
}

export async function runVosrUpscale(image:string,target:SeedvrTarget,options:{host?:string}={},
  ctl:{signal?:AbortSignal;assertCurrent?:()=>void;onProgress?:(progress:VosrProgress)=>void}={}):Promise<VosrResult> {
  const started=performance.now(),controller=new AbortController(),signal=controller.signal;
  const abort=()=>controller.abort(ctl.signal?.reason);
  if(ctl.signal?.aborted)abort();else ctl.signal?.addEventListener('abort',abort,{once:true});
  let stage:VosrProgress['stage']='checking',stageStarted=started,failure:'invalid'|'comfy'='invalid';
  const stageTimings:VosrCommon['stageTimings']=[];
  const common=():VosrCommon=>({durationMs:Math.max(0,performance.now()-started),stageTimings:[...stageTimings,{stage,ms:Math.max(0,performance.now()-stageStarted)}]});
  const guard=()=>{
    signal.throwIfAborted();
    try{ctl.assertCurrent?.();}catch(error){controller.abort(error);throw error;}
  };
  const progress=(next:VosrProgress['stage'],message:string,percent?:number)=>{
    guard();
    if(stage!==next){stageTimings.push({stage,ms:Math.max(0,performance.now()-stageStarted)});stageStarted=performance.now();stage=next;}
    ctl.onProgress?.({stage,message,percent});guard();
  };
  try {
    guard();progress('checking','检查本机 VOSR 超分');
    const ready=await checkVosrAvailability({host:options.host,signal});guard();
    if(!ready.ok)return {ok:false,reason:'unavailable',message:ready.message,...common()};
    const source=await awaitComfyTask(readImagePixels(image,{signal}),signal);guard();
    const finalSize=resolveSeedvrTarget(source,target),modelScale=selectVosrScale(source,finalSize);
    if(Math.max(finalSize.width,finalSize.height)>VOSR2_MAX_OUTPUT_SIDE||finalSize.width*finalSize.height>VOSR2_MAX_OUTPUT_PIXELS)
      throw Error('VOSR 超分 目标尺寸超出安全上限（2.68 亿像素 / 32768 边长），请降低目标尺寸');
    assertVosr2OutputSize(source.width,source.height,modelScale);
    const transparent=seedvrHasAlpha(source);
    progress('preparing','准备 VOSR 超分 原图与透明通道');
    // 全透明 RGB 不应参与模型推理；旧模板也会按蒙版再次清除，双重保持边缘输入语义。
    for(let i=0;i<source.data.length;i+=4)if(source.data[i+3]===0)source.data.fill(0,i,i+3);
    const upload=transparent?await awaitComfyTask(pixelsPng(source),signal):image;guard();
    failure='comfy';
    const result=await runComfyTemplate(ready.host,createVosr2Template(),{[VOSR2_UPSCALE_PARAM]:modelScale},{
      upstreamImages:[upload],signal,assertCurrent:guard,cancelOnAbort:true,strictImageDownload:true,
      beforeSubmit:async()=>guard(),
      onProgress:(message,percent)=>{
        if(/上传图片/.test(message))progress('uploading','上传原图到本机 ComfyUI',percent);
        else if(/已加入队列|排队中|等待中/.test(message))progress('queued','VOSR 超分 排队中',percent);
        else if(/^回传/.test(message))progress('decoding','回传 VOSR 超分 结果',percent);
        else progress('upscaling','VOSR 超分 · '+message,percent);
      },
    });guard();
    if(result.images.length!==1)throw Error('VOSR 超分 未返回唯一图片结果，请检查 ComfyUI 输出');
    progress('decoding','解码 VOSR 超分 结果');
    const output=await awaitComfyTask(readImagePixels(result.images[0],{signal}),signal);guard();
    const modelSize={width:output.width,height:output.height},resampled=output.width!==finalSize.width||output.height!==finalSize.height;
    const notices:string[]=[];
    if(resampled)notices.push(Math.max(finalSize.width/source.width,finalSize.height/source.height)>4
      ?`模型 4× 后重采样到目标 ${finalSize.width}×${finalSize.height}`
      :`模型输出 ${modelSize.width}×${modelSize.height}，已重采样对齐目标 ${finalSize.width}×${finalSize.height}`);
    progress('aligning',transparent?'对齐目标尺寸并合回原图 Alpha':'对齐目标尺寸并保持不透明');
    let aligned=resampled?await resizeSeedvrPixels(output,finalSize,signal,transparent):output;guard();
    if(transparent)aligned=await restoreSeedvrAlpha(aligned,source,signal);
    else for(let i=3;i<aligned.data.length;i+=4)aligned.data[i]=255;
    for(let i=0;i<aligned.data.length;i+=4)if(aligned.data[i+3]===0)aligned.data.fill(0,i,i+3);
    guard();const src=await awaitComfyTask(pixelsPng(aligned),signal);guard();
    notices.push(transparent?'Alpha 使用原图缩放合回，全透明像素 RGB 已清零':'原图不透明，输出保持全不透明');
    progress('done','VOSR 超分完成',100);
    return {ok:true,src,width:finalSize.width,height:finalSize.height,modelScale,modelSize,resampled,transparent,notices,...common()};
  }catch(error){
    return {ok:false,reason:signal.aborted?'cancelled':failure,message:signal.aborted?'已停止 VOSR 超分':'VOSR 超分失败：'+messageOf(error),...common()};
  }finally{ctl.signal?.removeEventListener('abort',abort);}
}
