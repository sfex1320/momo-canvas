/** 视频 SeedVR2 工作流；与图片版共享 schema、缓存加载器与必填参数构造。 */
import {
  SEEDVR_REQUIRED_NODES,seedvrModelChoices,seedvrDefaultModels,
  seedvrInputs,seedvrField,seedvrTyped,seedvrComplete,seedvrOutputIndex,seedvrCachedLoader,
  type SeedvrObjectInfo,
} from './enhanceSeedvrWorkflow';
import type {ComfyTemplate,ComfyWfNode} from './types';

export const SEEDVR_VIDEO_REQUIRED_NODES=[...SEEDVR_REQUIRED_NODES,'LoadVideo','GetVideoComponents','CreateVideo','SaveVideo'] as const;
export const SEEDVR_VIDEO_OUTPUT_NOTICE='ComfyUI output/momo_tmp 下留有本次结果，可手动清理';
export type SeedvrVideoOptions={host?:string;resolution?:number;ditModel?:string;vaeModel?:string;batchSize?:number;keepAudio?:boolean};
export type SeedvrVideoMetadata={width:number;height:number;durationSec:number;fps?:number};
type Input=ReturnType<typeof seedvrInputs>[number];
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const record=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};

/** 所有数字取值都落在本次 object_info 的 min/max/step 上。 */
function clampNumber(input:Input,value:number) {
  if(!finite(value))throw Error('SeedVR2 数字参数无效：'+input.name);
  const min=finite(input.config.min)?input.config.min:0,max=finite(input.config.max)?input.config.max:Number.MAX_SAFE_INTEGER;
  const step=finite(input.config.step)&&input.config.step>0?input.config.step:1;
  const highest=min+Math.floor((max-min)/step)*step;
  if(highest<min)throw Error('SeedVR2 参数范围无效：'+input.name);
  const result=Math.min(highest,Math.max(min,min+Math.floor((value-min)/step)*step));
  if(input.type==='INT'&&!Number.isSafeInteger(result))throw Error('SeedVR2 整数参数说明不兼容：'+input.name);
  return result;
}

/** 向下取 4n+1，较小批量减少显存；同时满足插件自己的步长和上下界。 */
export function normalizeSeedvrVideoBatch(info:SeedvrObjectInfo,value?:number) {
  const input=seedvrField(seedvrInputs(info,'SeedVR2VideoUpscaler'),'批大小',['batch_size'])!;
  const requested=value??input.config.default;
  if(!finite(requested))throw Error('SeedVR2 视频批大小无效');
  const min=Math.max(1,finite(input.config.min)?input.config.min:1),max=finite(input.config.max)?input.config.max:16384;
  const step=finite(input.config.step)?input.config.step:4;
  if(!Number.isSafeInteger(step)||step<1)throw Error('SeedVR2 批大小步长不兼容');
  const gcd=(a:number,b:number):number=>b?gcd(b,a%b):a;
  const stride=4*step/gcd(4,step);
  let first=1+4*Math.ceil((min-1)/4);
  const limit=Math.min(max,first+stride);
  while(first<=limit&&Math.abs((first-min)/step-Math.round((first-min)/step))>1e-8)first+=4;
  if(first>limit)throw Error('SeedVR2 批大小范围不包含合法的 4n+1 值');
  const last=first+Math.floor((max-first)/stride)*stride;
  return Math.max(first,Math.min(last,first+Math.floor((requested-first)/stride)*stride));
}

/** SaveVideo 新版动态枚举使用扁平路径 format.codec；旧版普通枚举仍兼容。 */
function outputInputs(info:SeedvrObjectInfo) {
  const list=seedvrInputs(info,'SaveVideo'),format=seedvrField(list,'视频格式',['format'])!;
  const values:Record<string,unknown>={video:['6',seedvrOutputIndex(info,'CreateVideo','VIDEO')],filename_prefix:'momo_tmp/seedvr2_video'};
  if(typeof format.type==='string'&&format.type.startsWith('COMFY_DYNAMICCOMBO')) {
    const options=Array.isArray(format.config.options)?format.config.options:[];
    const mp4=options.map(record).find(o=>o.key==='mp4');
    const codec=record(record(mp4?.inputs).required).codec;
    const codecOptions=record(Array.isArray(codec)?codec[1]:undefined).options;
    if(!mp4||!Array.isArray(codecOptions)||!codecOptions.map(record).some(o=>o.key==='h264'))
      throw Error('ComfyUI SaveVideo 缺少 MP4 / H.264 输出选项');
    values[format.name]='mp4';
    return {...seedvrComplete(list,values),[format.name+'.codec']:'h264'};
  }
  if(!format.meta.options?.includes('mp4'))throw Error('ComfyUI SaveVideo 缺少 MP4 输出选项');
  values[format.name]='mp4';
  const codec=list.find(i=>i.name==='codec');
  if(codec?.meta.options?.includes('h264'))values[codec.name]='h264';
  return seedvrComplete(list,values);
}

export function buildSeedvrVideoWorkflow(info:SeedvrObjectInfo,options:SeedvrVideoOptions={}) {
  const missing=SEEDVR_VIDEO_REQUIRED_NODES.filter(type=>!info[type]);
  if(missing.length)throw Error('ComfyUI 缺少视频放大节点：'+missing.join('、')+'；请安装并加载 SeedVR2 插件及内置视频节点');
  const models=seedvrModelChoices(info),defaults=seedvrDefaultModels(info);
  const dit=options.ditModel??defaults.dit,vae=options.vaeModel??defaults.vae;
  if(!dit||!models.dit.includes(dit))throw Error('所选 SeedVR2 DiT 模型不可用，请重新选择');
  if(!vae||!models.vae.includes(vae))throw Error('所选 SeedVR2 VAE 模型不可用，请检查 ComfyUI');
  const load=seedvrInputs(info,'LoadVideo'),split=seedvrInputs(info,'GetVideoComponents');
  const upscale=seedvrInputs(info,'SeedVR2VideoUpscaler'),create=seedvrInputs(info,'CreateVideo');
  const file=load.find(i=>i.config.video_upload)??seedvrField(load,'视频文件',['file','video','video_path']);
  if(!file)throw Error('ComfyUI LoadVideo 缺少视频上传输入');
  const short=seedvrField(upscale,'短边目标',['resolution','short_side','target_resolution'])!;
  const seed=seedvrField(upscale,'固定种子',['seed','noise_seed','fixed_seed'])!;
  const overlap=seedvrField(upscale,'跨批平滑 temporal_overlap',['temporal_overlap'])!;
  const requested=options.resolution??1080;
  if(![720,1080,1440,2160].includes(requested))throw Error('视频目标短边仅支持 720 / 1080 / 1440 / 2160');
  const resolution=clampNumber(short,requested),batchSize=normalizeSeedvrVideoBatch(info,options.batchSize);
  // 旧插件默认 0 会关闭跨批平滑；视频批量>1 时至少尝试 4 帧，并按声明范围/批大小钳制。
  const temporalOverlap=batchSize===1?clampNumber(overlap,0):clampNumber(overlap,Math.min(batchSize-1,finite(overlap.config.default)&&overlap.config.default>0?overlap.config.default:4));
  if(temporalOverlap>=batchSize)throw Error('SeedVR2 temporal_overlap 必须小于视频批大小');
  const seedValue=clampNumber(seed,42),notices:string[]=[];
  if(resolution!==requested)notices.push(`插件范围限制：请求短边 ${requested}，实际提交 ${resolution}`);
  if(options.batchSize!==undefined&&batchSize!==options.batchSize)notices.push(`批大小已按 4n+1 与插件范围调整为 ${batchSize}`);
  if(batchSize>1&&temporalOverlap===0)notices.push('当前插件范围无法启用跨批平滑');
  const values:Record<string,unknown>={
    [seedvrTyped(upscale,'IMAGE').name]:['2',seedvrOutputIndex(info,'GetVideoComponents','IMAGE')],
    [seedvrTyped(upscale,'SEEDVR2_DIT').name]:['3',seedvrOutputIndex(info,'SeedVR2LoadDiTModel','SEEDVR2_DIT')],
    [seedvrTyped(upscale,'SEEDVR2_VAE').name]:['4',seedvrOutputIndex(info,'SeedVR2LoadVAEModel','SEEDVR2_VAE')],
    [seed.name]:seedValue,[short.name]:resolution,batch_size:batchSize,[overlap.name]:temporalOverlap,
  };
  const createValues:Record<string,unknown>={
    [seedvrTyped(create,'IMAGE').name]:['5',seedvrOutputIndex(info,'SeedVR2VideoUpscaler','IMAGE')],
    [seedvrField(create,'原帧率',['fps','frame_rate'])!.name]:['2',seedvrOutputIndex(info,'GetVideoComponents','FLOAT')],
  };
  if(options.keepAudio!==false)createValues[seedvrTyped(create,'AUDIO').name]=['2',seedvrOutputIndex(info,'GetVideoComponents','AUDIO')];
  const workflow:Record<string,ComfyWfNode>={
    '1':{class_type:'LoadVideo',inputs:seedvrComplete(load,{[file.name]:'momo_seedvr_video.mp4'}),_meta:{title:'读取原视频'}},
    '2':{class_type:'GetVideoComponents',inputs:seedvrComplete(split,{[seedvrTyped(split,'VIDEO').name]:['1',seedvrOutputIndex(info,'LoadVideo','VIDEO')]}),_meta:{title:'拆出帧、原音轨与帧率'}},
    '3':{class_type:'SeedVR2LoadDiTModel',inputs:seedvrCachedLoader(info,'SeedVR2LoadDiTModel',dit),_meta:{title:'加载 SeedVR2 DiT'}},
    '4':{class_type:'SeedVR2LoadVAEModel',inputs:seedvrCachedLoader(info,'SeedVR2LoadVAEModel',vae),_meta:{title:'加载 SeedVR2 VAE'}},
    '5':{class_type:'SeedVR2VideoUpscaler',inputs:seedvrComplete(upscale,values),_meta:{title:'SeedVR2 视频放大'}},
    '6':{class_type:'CreateVideo',inputs:seedvrComplete(create,createValues),_meta:{title:'合成视频与原音轨'}},
    '7':{class_type:'SaveVideo',inputs:outputInputs(info),_meta:{title:'保存视频到 momo_tmp'}},
  };
  const template:ComfyTemplate={id:'momo-seedvr2-video',name:'SeedVR2 视频放大',workflow,createdAt:0,outputNodeId:'7',
    params:[{key:'5.'+seed.name,nodeId:'5',input:seed.name,label:'固定种子',kind:'seed',value:seedValue}]};
  return {workflow,template,resolution,batchSize,temporalOverlap,models:{dit,vae},keepAudio:options.keepAudio!==false,seed:seedValue,notices};
}

/** 保守排期，与图片版同样按分辨率/批量估算；非驱动读数、非实测速度。 */
export function estimateSeedvrVideoResources(source:SeedvrVideoMetadata,options:SeedvrVideoOptions={}) {
  const short=options.resolution??1080,scale=short/Math.max(1,Math.min(source.width,source.height));
  const width=Math.max(2,Math.round(source.width*scale/2)*2),height=Math.max(2,Math.round(source.height*scale/2)*2);
  const fps=source.fps&&source.fps>0?source.fps:30,frames=Math.max(1,Math.ceil(source.durationSec*fps));
  const batch=Math.max(1,options.batchSize??5),mp=width*height/1_000_000,model=options.ditModel??'3b-Q4',is7b=/7b/i.test(model);
  // 权重与 VAE/运行时也占常驻内存；CPU offload 不能把小视频的内存估算变成 0。
  const bytesPerParameter=/q4/i.test(model)?0.625:/q8|fp8/i.test(model)?1.1:2;
  const residentMb=Math.ceil((is7b?7:3)*1_000_000_000*bytesPerParameter/1048576+1500);
  const vramMb=Math.ceil(residentMb+mp*batch*(is7b?650:400));
  // GetVideoComponents 会解码完整帧；批大小仅约束推理批次，无法消除整片内存占用。
  const ramMb=Math.ceil(residentMb+(source.width*source.height+width*height)*frames*3*4/1048576);
  const secondsLow=Math.ceil(Math.max(3,frames*mp*.15)),secondsHigh=Math.ceil(Math.max(10,frames*mp*1.2+60));
  const longVideo=source.durationSec>10||frames>300;
  return {width,height,frames,fps,fpsEstimated:!source.fps,vramMb,ramMb,secondsLow,secondsHigh,longVideo,
    note:`预计 ${frames} 帧${source.fps?'（时长×fps）':'（暂按 30fps）'}，显存约 ${(vramMb/1024).toFixed(1)}GB，内存约 ${(ramMb/1024).toFixed(1)}GB，约 ${secondsLow}–${secondsHigh} 秒；仅估算，首次加载另计。${longVideo?'长视频显存/内存风险较高，建议先用短片、较小批量。':''}`};
}
