/** 本机 ComfyUI SeedVR2 增强核心；不启动服务、不安装环境、不自动切换模型或补跑。 */
import {awaitComfyTask,fetchObjectInfo,interruptComfy,normalizeHost,pingComfy,runComfyTemplate} from './services/comfy';
import {readImagePixels,pixelsPng} from './imagePixels';
import {
  buildSeedvrWorkflow,resolveSeedvrTarget,SEEDVR_REQUIRED_NODES,seedvrDefaultModels,seedvrModelChoices,
  type SeedvrObjectInfo,type SeedvrSize,type SeedvrTarget,type SeedvrWorkflowOptions,
} from './enhanceSeedvrWorkflow';
import {detectSeedvrBlank,resizeSeedvrPixels,restoreSeedvrAlpha,seedvrHasAlpha,seedvrLuminance,seedvrRgb} from './enhanceSeedvrPixels';

export type SeedvrAvailability = {
  ok:boolean;
  reason:'ready'|'unconfigured'|'offline'|'object_info'|'missing_nodes'|'missing_models'|'unsupported'|'cancelled';
  message:string;host:string;missingNodes:string[];
  models:{dit:string[];vae:string[]};
  defaults:{dit?:string;vae?:string};
  objectInfo?:SeedvrObjectInfo;
};
export type SeedvrOptions = SeedvrWorkflowOptions & {host?:string};
export type SeedvrProgress = {
  stage:'checking'|'uploading'|'queued'|'loading'|'upscaling'|'decoding'|'aligning'|'done'|'cancelled';
  message:string;percent?:number;elapsedMs:number;suspectedWarmup:boolean;
  /** 插件把编码/推理/解码合并为单节点进度，阶段边界只能按已知权重估计。 */
  estimated?:boolean;detail?:string;
};
export const SEEDVR_WARMUP_THRESHOLD_MS = 120_000;
/** 只看已观察到的执行耗时；没有执行起点时不能用排队时长推断预热。 */
export function seedvrWarmup(executionMs:number|null,firstRun:boolean) {
  return {suspected:firstRun && executionMs!==null && executionMs>=SEEDVR_WARMUP_THRESHOLD_MS,
    firstRun,executionMs,thresholdMs:SEEDVR_WARMUP_THRESHOLD_MS};
}
type CommonResult = {stageTimings:{stage:SeedvrProgress['stage'];ms:number}[];durationMs:number;warmup:ReturnType<typeof seedvrWarmup>;promptId?:string;
  /** 失败/空白也保留已实际提交的模型与尺寸，调用方不按默认值猜测。 */
  models?:{dit:string;vae:string};request?:{resolution:number;maxResolution:number};target?:SeedvrSize;seedvrSize?:SeedvrSize;resized?:boolean};
export type SeedvrResult = CommonResult & ({
  ok:true;src:string;width:number;height:number;seedvrSize:SeedvrSize;resized:boolean;alphaPreserved:boolean;
  models:{dit:string;vae:string};seed:number;request:{resolution:number;maxResolution:number};
  blank:ReturnType<typeof detectSeedvrBlank>;notices:string[];
} | {
  ok:false;reason:'unavailable'|'invalid'|'blank'|'comfy'|'cancelled';message:string;
  blank?:ReturnType<typeof detectSeedvrBlank>;availability?:SeedvrAvailability;
  cancellation?:Awaited<ReturnType<typeof interruptComfy>>;
});
const completedModels = new Set<string>();
const errorText = (error:unknown) => error instanceof Error?error.message:String(error);
async function configuredHost(host?:string) {
  return normalizeHost(host??(await import('./stores/settingsStore')).useSettings.getState().settings.comfy.host);
}

async function probeSeedvrAvailability(options:{host?:string;signal?:AbortSignal;requiredNodes?:readonly string[]}={}):Promise<SeedvrAvailability> {
  const status:SeedvrAvailability={ok:false,reason:'unconfigured',message:'请先在设置中填写 ComfyUI 服务地址',host:'',missingNodes:[],
    models:{dit:[],vae:[]},defaults:{}};
  try {
    options.signal?.throwIfAborted();
    status.host=await awaitComfyTask(configuredHost(options.host),options.signal);
    if(!status.host)return status;
    const online=await awaitComfyTask(pingComfy(status.host),options.signal);
    if(!online.ok)return {...status,reason:'offline',message:'ComfyUI 未启动或已离线，请启动本机 ComfyUI 并检查地址'+(online.err?'：'+online.err:'')};
    const info=await awaitComfyTask(fetchObjectInfo(status.host),options.signal) as SeedvrObjectInfo|null;
    if(!info||typeof info!=='object'||Array.isArray(info))
      return {...status,reason:'object_info',message:'ComfyUI 已连接，但无法读取节点说明 object_info，请检查服务日志'};
    status.objectInfo=info;
    status.missingNodes=(options.requiredNodes??[...SEEDVR_REQUIRED_NODES,'LoadImage','PreviewImage']).filter(type=>!info[type]);
    if(status.missingNodes.length)return {...status,reason:'missing_nodes',message:'ComfyUI 未安装或未加载所需 SeedVR2 节点：'+status.missingNodes.join('、')};
    status.models=seedvrModelChoices(info);status.defaults=seedvrDefaultModels(info);
    const missing=[!status.models.dit.length?'DiT':'',!status.models.vae.length?'VAE':''].filter(Boolean);
    if(missing.length)return {...status,reason:'missing_models',message:'SeedVR2 没有可用的 '+missing.join(' / ')+' 模型，请检查 ComfyUI 的 models/SEEDVR2 目录'};
    return {...status,ok:true,reason:'ready',message:'本机 ComfyUI SeedVR2 已就绪'};
  }catch(error) {
    if(options.signal?.aborted)return {...status,reason:'cancelled',message:'已取消 SeedVR2 可用性检查'};
    return {...status,reason:'unsupported',message:'SeedVR2 节点说明不兼容：'+errorText(error)};
  }
}

/** 仅按用户进入方式/参数面板或运行触发；60 秒复用检查，不后台轮询。 */
const availabilityCache=new Map<string,{expires:number;pending:Promise<SeedvrAvailability>}>();
export async function checkSeedvrAvailability(options:{host?:string;signal?:AbortSignal;refresh?:boolean;requiredNodes?:readonly string[]}={}):Promise<SeedvrAvailability> {
  const host=await awaitComfyTask(configuredHost(options.host),options.signal);
  const key=JSON.stringify([host,options.requiredNodes??null]);
  let cached=availabilityCache.get(key);
  if(options.refresh||!cached||cached.expires<=Date.now()) {
    cached={expires:Date.now()+60_000,pending:probeSeedvrAvailability({host,requiredNodes:options.requiredNodes})};
    availabilityCache.delete(key);availabilityCache.set(key,cached);
    if(availabilityCache.size>32)availabilityCache.delete(availabilityCache.keys().next().value!);
  }
  return await awaitComfyTask(cached.pending,options.signal);
}

export async function runSeedvrUpscale(
  image:string,target:SeedvrTarget,options:SeedvrOptions={},
  callbacks:{signal?:AbortSignal;onProgress?:(progress:SeedvrProgress)=>void}={},
):Promise<SeedvrResult> {
  const started=performance.now(),{signal,onProgress}=callbacks;
  let executionStarted:number|undefined,executionFinished:number|undefined,firstRun=true;
  let submitted=false,host='',promptId:string|undefined,cancellation:Promise<Awaited<ReturnType<typeof interruptComfy>>>|undefined;
  let stage:SeedvrProgress['stage']='checking',lastMessage='检查本机 SeedVR2',lastPercent:number|undefined;
  let failure:'invalid'|'comfy'='invalid',loadingReported=false,heartbeat:ReturnType<typeof setInterval>|undefined;
  const warmup=()=>seedvrWarmup(executionStarted===undefined?null:Math.max(0,(executionFinished??performance.now())-executionStarted),firstRun);
  const stageTimings:CommonResult['stageTimings']=[];let stageStarted=started;
  let requestDetail:Pick<CommonResult,'models'|'request'|'target'|'seedvrSize'|'resized'>={};
  const timing=()=>[...stageTimings,{stage,ms:Math.max(0,performance.now()-stageStarted)}];
  const common=():CommonResult=>({...requestDetail,stageTimings:timing(),durationMs:Math.max(0,Math.round(performance.now()-started)),warmup:warmup(),...(promptId?{promptId}:{})});
  const progress=(next:SeedvrProgress['stage'],message:string,percent?:number,extra?:Pick<SeedvrProgress,'estimated'|'detail'>) => {
    if(next!==stage){stageTimings.push({stage,ms:Math.max(0,performance.now()-stageStarted)});stageStarted=performance.now();}
    stage=next;lastMessage=message;lastPercent=percent;
    onProgress?.({stage,message,percent,elapsedMs:Math.max(0,Math.round(performance.now()-started)),suspectedWarmup:warmup().suspected,...extra});
  };
  const stop=()=>{
    // interruptComfy 是既有的全局中断加清队列；准备阶段或本任务已完成时绝不调用。
    if(submitted&&!cancellation)cancellation=interruptComfy(host);
  };
  try {
    signal?.throwIfAborted();
    progress('checking','检查本机 SeedVR2');
    const availability=await checkSeedvrAvailability({host:options.host,signal});
    signal?.throwIfAborted();
    if(!availability.ok)return {ok:false,reason:'unavailable',message:availability.message,availability,...common()};
    host=availability.host;
    const source=await awaitComfyTask(readImagePixels(image,{signal}),signal);
    // 在任何上传前拒绝无效目标和插件参数，避免留下无意义的 ComfyUI 任务。
    resolveSeedvrTarget(source,target);
    const plan=buildSeedvrWorkflow(availability.objectInfo!,source,target,options);
    requestDetail={models:plan.models,request:plan.request,target:plan.target};
    if(seedvrLuminance(source).samples===0)throw Error('原图完全透明，没有可见内容可增强');
    const modelKey=JSON.stringify([host,plan.models.dit,plan.models.vae]);
    firstRun=!completedModels.has(modelKey);
    const alphaPreserved=seedvrHasAlpha(source);
    progress('uploading',alphaPreserved?'准备 RGB 图片，Alpha 将在本地放大后合回':'准备上传原图');
    const rgb=alphaPreserved?await awaitComfyTask(pixelsPng(seedvrRgb(source)),signal):image;
    signal?.throwIfAborted();
    failure='comfy';
    signal?.addEventListener('abort',stop,{once:true});
    heartbeat=setInterval(()=>{
      if(!loadingReported&&stage==='loading'&&performance.now()-stageStarted>=60_000) {
        loadingReported=true;progress(stage,lastMessage+'；正在加载模型，首次较慢',lastPercent,{estimated:true});
      }
    },1000);
    const serviceProgress=(message:string,percent?:number)=>{
      if(signal?.aborted)return;
      if(message.startsWith('上传图片')){progress('uploading','上传 RGB 图片到 ComfyUI',percent,{detail:message});return;}
      if(/已加入队列|排队中|等待中/.test(message)) {
        if(executionStarted===undefined)progress('queued','SeedVR2 排队中',percent,{detail:message});
        return;
      }
      if(message.startsWith('节点 ')) {
        executionStarted??=performance.now();
        if(/加载 SeedVR2/.test(message))progress('loading','加载 SeedVR2 模型',percent,{detail:message});
        else if(message.includes('SeedVR2 放大')) {
          const match=message.match(/(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?) 步/),fraction=match?Number(match[1])/Number(match[2]):undefined;
          // 参考当前插件 progress_callback：编码 0–20%，放大 20–45%，解码 45–95%。
          // 新版插件可能改权重，必须对外标记为估计，不能把它冒充精确模型事件。
          if(fraction!==undefined&&Number.isFinite(fraction))
            progress(fraction>=0.45?'decoding':fraction>=0.2?'upscaling':'loading',
              fraction>=0.45?'SeedVR2 解码（按插件进度估计）':fraction>=0.2?'SeedVR2 放大（按插件进度估计）':'SeedVR2 编码与准备（按插件进度估计）',
              percent,{estimated:true,detail:message});
          else progress('loading','加载模型与初始化 SeedVR2',percent,{detail:message});
        } else if(message.includes('预览 SeedVR2'))progress('decoding','准备 SeedVR2 临时结果',percent,{detail:message});
        return;
      }
      if(message==='正在生成…')progress('upscaling','SeedVR2 正在执行，详细进度暂不可用',percent,{estimated:true,detail:message});
      else if(/^回传(图片|生成结果)/.test(message))progress('decoding','回传并解码 SeedVR2 结果',percent,{detail:message});
    };
    const result=await runComfyTemplate(host,plan.template,{['4.'+plan.bindings.seed]:plan.seed},{
      upstreamImages:[rgb],signal,strictImageDownload:true,onProgress:serviceProgress,
      // history 已确认生成，媒体下载与本地解码不算模型预热；此后取消也不再中断别的任务。
      onGeneratedImages:()=>{submitted=false;executionFinished??=performance.now();},
      beforeSubmit:async()=>{signal?.throwIfAborted();submitted=true;},
      onPromptId:id=>{promptId=id;if(signal?.aborted)stop();},
    });
    submitted=false;executionFinished??=performance.now();
    if(heartbeat){clearInterval(heartbeat);heartbeat=undefined;}
    signal?.throwIfAborted();
    if(result.images.length!==1)throw Error('SeedVR2 未返回唯一图片结果，请检查 ComfyUI 输出');
    progress('decoding','解码并检查 SeedVR2 结果');
    const output=await awaitComfyTask(readImagePixels(result.images[0],{signal}),signal);
    const blank=detectSeedvrBlank(source,output);
    const seedvrSize={width:output.width,height:output.height},resized=output.width!==plan.target.width||output.height!==plan.target.height;
    requestDetail={...requestDetail,seedvrSize,resized};
    signal?.throwIfAborted();
    if(blank.blank)return {ok:false,reason:'blank',message:'SeedVR2 输出近乎纯白或纯黑空白，已拒绝该结果；请退回本地放大',blank,...common()};
    const notices:string[]=[];
    if(resized)notices.push('SeedVR2 输出 '+output.width+'×'+output.height+'，已用无振铃缩放对齐目标 '+plan.target.width+'×'+plan.target.height);
    if(alphaPreserved)notices.push('RGB 经本机 SeedVR2；Alpha 使用原图在本地无振铃放大后合回');
    if(warmup().suspected)notices.push('疑似首次模型预热；仅由本次执行耗时推断，未包含排队等待');
    if(resized||alphaPreserved)progress('aligning',alphaPreserved?'对齐目标尺寸并合回原图 Alpha':'对齐目标尺寸');
    let aligned=resized?await resizeSeedvrPixels(output,plan.target,signal):output;
    if(alphaPreserved)aligned=await restoreSeedvrAlpha(aligned,source,signal);
    const src=resized||alphaPreserved?await awaitComfyTask(pixelsPng(aligned),signal):result.images[0];
    signal?.throwIfAborted();
    completedModels.delete(modelKey);completedModels.add(modelKey);
    if(completedModels.size>32)completedModels.delete(completedModels.values().next().value!);
    progress('done','SeedVR2 增强完成',100);
    return {ok:true,src,width:plan.target.width,height:plan.target.height,seedvrSize,resized,alphaPreserved,
      models:plan.models,seed:plan.seed,request:plan.request,blank,notices,...common()};
  }catch(error) {
    if(signal?.aborted) {
      stop();
      const receipt=cancellation?await cancellation:undefined;
      progress('cancelled','已取消 SeedVR2 增强');
      return {ok:false,reason:'cancelled',message:'已取消 SeedVR2 增强',...(receipt?{cancellation:receipt}:{}),...common()};
    }
    return {ok:false,reason:failure,message:'SeedVR2 增强失败：'+errorText(error),...common()};
  }finally {
    if(heartbeat)clearInterval(heartbeat);
    signal?.removeEventListener('abort',stop);
  }
}

