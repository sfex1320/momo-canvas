/** SeedVR2 API 工作流：只提交当前 object_info 声明的输入和选项。 */
import {comfyWidgetMeta} from './comfyWidgetMeta';
import type {ComfyTemplate, ComfyWfNode} from './types';

export const SEEDVR_REQUIRED_NODES = ['SeedVR2LoadDiTModel','SeedVR2LoadVAEModel','SeedVR2VideoUpscaler'] as const;
export type SeedvrSize = {width:number;height:number};
export type SeedvrTarget = number | SeedvrSize;
export type SeedvrWorkflowOptions = {ditModel?:string;vaeModel?:string;seed?:number};
export type SeedvrNodeInfo = {
  input?:{required?:Record<string,unknown>;optional?:Record<string,unknown>};
  output?:string[];
};
export type SeedvrObjectInfo = Record<string,SeedvrNodeInfo>;
type Input = {
  name:string;type:unknown;config:Record<string,unknown>;required:boolean;
  meta:NonNullable<ReturnType<typeof comfyWidgetMeta>>;
};
const record = (value:unknown):Record<string,unknown> =>
  value && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown> : {};
const finite = (value:unknown):value is number => typeof value==='number' && Number.isFinite(value);

function inputs(info:SeedvrObjectInfo, classType:string):Input[] {
  const schema=info[classType]?.input;
  if(!schema)throw Error('ComfyUI 缺少节点或输入说明：'+classType);
  const required=schema.required??{};
  return Object.entries({...schema.optional,...required}).map(([name,definition])=>{
    const obj=record(definition),type=Array.isArray(definition)?definition[0]:obj.type;
    const config=record(Array.isArray(definition)?definition[1]:obj.options);
    return {name,type,config,required:Object.prototype.hasOwnProperty.call(required,name),meta:comfyWidgetMeta(info,classType,name)??{}};
  });
}
function field(list:Input[], role:string, names:string[], pattern?:RegExp, optional=false):Input|undefined {
  const exact=names.map(name=>list.find(input=>input.name===name)).find(Boolean);
  if(exact)return exact;
  const matches=pattern?list.filter(input=>pattern.test([input.meta.displayName,input.meta.tooltip].filter(Boolean).join(' '))):[];
  if(matches.length===1)return matches[0];
  if(optional && !matches.length)return undefined;
  throw Error('SeedVR2 输入说明无法唯一确定「'+role+'」，请检查插件版本');
}
function typed(list:Input[], type:string):Input {
  const matches=list.filter(input=>input.type===type);
  if(matches.length!==1)throw Error('SeedVR2 无法唯一确定 '+type+' 输入');
  return matches[0];
}
function modelField(info:SeedvrObjectInfo, type:string) {
  return field(inputs(info,type),'模型',['model','model_name','dit_model','vae_model','weight_file'],/模型|model (file|name)|weights? file/i)!;
}
function choices(input:Input):string[] {
  return [...new Set((input.meta.options??[]).filter((value):value is string=>typeof value==='string' && !!value.trim() &&
    !/^(none|null|undefined|no .*models?.*|未找到.*模型|没有.*模型)$/i.test(value.trim())))];
}
export function seedvrModelChoices(info:SeedvrObjectInfo) {
  return {dit:choices(modelField(info,'SeedVR2LoadDiTModel')),vae:choices(modelField(info,'SeedVR2LoadVAEModel'))};
}
export function seedvrDefaultModels(info:SeedvrObjectInfo) {
  const models=seedvrModelChoices(info);
  const declared= modelField(info,'SeedVR2LoadVAEModel').config.default;
  return {
    dit:models.dit.find(name=>/3b.*q4_k_m\.gguf$/i.test(name))??models.dit.find(name=>/3b.*q4/i.test(name))??models.dit[0],
    vae:typeof declared==='string'&&models.vae.includes(declared)?declared:models.vae[0],
  };
}
function validate(input:Input, value:unknown):unknown {
  const options=input.meta.options;
  // LoadImage 的选项是上传前快照，上传后的文件名不在旧列表中。
  if(options && !input.config.image_upload && !input.config.video_upload && !options.some(option=>Object.is(option,value)))
    throw Error('SeedVR2 参数「'+input.name+'」不在 ComfyUI 的可用选项中');
  if(input.type==='INT'||input.type==='FLOAT') {
    if(!finite(value)||input.type==='INT'&&!Number.isSafeInteger(value))throw Error('SeedVR2 数字参数无效：'+input.name);
    if(finite(input.config.min)&&value<input.config.min || finite(input.config.max)&&value>input.config.max)
      throw Error('SeedVR2 参数超出插件范围：'+input.name);
  } else if(input.type==='BOOLEAN'&&typeof value!=='boolean')throw Error('SeedVR2 布尔参数无效：'+input.name);
  return value;
}
function complete(list:Input[], overrides:Record<string,unknown>):Record<string,unknown> {
  const result:Record<string,unknown>={};
  for(const input of list) {
    if(Object.prototype.hasOwnProperty.call(overrides,input.name)) {
      const value=overrides[input.name];
      result[input.name]=Array.isArray(value)?value:validate(input,value);
      continue;
    }
    if(!input.required)continue;
    const options=input.meta.options;
    const value=options?.length
      ? options.find(option=>Object.is(option,input.config.default))??options[0]
      : input.config.default;
    if(value===undefined)throw Error('SeedVR2 必填输入「'+input.name+'」没有来源或默认值');
    result[input.name]=validate(input,value);
  }
  return result;
}
function outputIndex(info:SeedvrObjectInfo,classType:string,type:string):number {
  const index=info[classType]?.output?.indexOf(type)??-1;
  if(index<0)throw Error('ComfyUI 节点 '+classType+' 未声明 '+type+' 输出');
  return index;
}
function validSize(size:SeedvrSize) {
  if(!size || !Number.isSafeInteger(size.width)||!Number.isSafeInteger(size.height)||size.width<1||size.height<1)
    throw Error('目标或原图尺寸无效，宽高必须为正整数');
}
export function resolveSeedvrTarget(source:SeedvrSize,target:SeedvrTarget):SeedvrSize {
  validSize(source);
  if(typeof target!=='number'){validSize(target);return {...target};}
  if(!Number.isSafeInteger(target)||target<1)throw Error('目标长边无效，必须为正整数');
  const scale=target/Math.max(source.width,source.height);
  const result={width:Math.max(1,Math.round(source.width*scale)),height:Math.max(1,Math.round(source.height*scale))};
  validSize(result);return result;
}
function dimension(input:Input,value:number) {
  if(input.type!=='INT')throw Error('SeedVR2 尺寸输入不是整数：'+input.name);
  const min=finite(input.config.min)?input.config.min:0;
  const max=finite(input.config.max)?input.config.max:Number.MAX_SAFE_INTEGER;
  const step=finite(input.config.step)&&input.config.step>0?input.config.step:1;
  // 向上对齐，避免奇数目标先被插件缩小；最终像素尺寸由本地非负权重缩放保证。
  let result=min+Math.ceil((Math.max(min,value)-min)/step)*step;
  if(result>max && value<=max)result=min+Math.floor((max-min)/step)*step;
  if(result<value||result>max)throw Error('目标尺寸超出 SeedVR2 插件范围：'+input.name+' ≤ '+max);
  return validate(input,result) as number;
}
function cachedLoader(info:SeedvrObjectInfo,classType:string,model:string) {
  const list=inputs(info,classType),modelInput=modelField(info,classType);
  const cache=field(list,'模型缓存',['cache_model','keep_loaded'],/cache.*model|model.*cach|缓存模型/i)!;
  const offload=field(list,'卸载设备',['offload_device','storage_device'],/offload device|卸载设备/i)!;
  if(cache.type!=='BOOLEAN')throw Error('SeedVR2 插件缺少可用的模型缓存开关');
  const devices=choices(offload).filter(name=>name.toLowerCase()!=='none');
  const storage=devices.find(name=>name==='cpu')??devices[0];
  if(!storage)throw Error('SeedVR2 模型缓存需要有效的卸载设备，当前只有 none 或空选项');
  const overrides:Record<string,unknown>={[modelInput.name]:model,[cache.name]:true,[offload.name]:storage};
  // 插件提供分块开关时启用，块尺寸仍取插件自身默认值，避免高分辨率解码挤满显存。
  for(const name of ['encode_tiled','decode_tiled']) {
    const tile=list.find(input=>input.name===name&&input.type==='BOOLEAN');
    if(tile)overrides[tile.name]=true;
  }
  return complete(list,overrides);
}

export function buildSeedvrWorkflow(info:SeedvrObjectInfo,source:SeedvrSize,target:SeedvrTarget,options:SeedvrWorkflowOptions={}) {
  const size=resolveSeedvrTarget(source,target),models=seedvrModelChoices(info),defaults=seedvrDefaultModels(info);
  const ditModel=options.ditModel??defaults.dit,vaeModel=options.vaeModel??defaults.vae;
  if(!ditModel||!models.dit.includes(ditModel))throw Error('所选 SeedVR2 DiT 模型不可用，请重新选择已安装模型');
  if(!vaeModel||!models.vae.includes(vaeModel))throw Error('所选 SeedVR2 VAE 模型不可用，请重新选择已安装模型');
  const load=inputs(info,'LoadImage'),upscale=inputs(info,'SeedVR2VideoUpscaler'),save=inputs(info,'PreviewImage');
  const imageInput=load.find(input=>input.config.image_upload)??field(load,'上传图片',['image','source_file']);
  if(!imageInput)throw Error('ComfyUI LoadImage 缺少图片上传输入');
  const seedInput=field(upscale,'固定种子',['seed','noise_seed','fixed_seed'],/随机种子|random seed/i)!;
  const short=field(upscale,'短边目标',['resolution','short_side','target_resolution'],/shortest edge|short (side|edge)|短边/i)!;
  const long=field(upscale,'长边上限',['max_resolution','edge_cap'],/maximum resolution|longest edge|长边.*上限/i)!;
  const requestedLong=Math.max(size.width,size.height);
  const resolution=dimension(short,requestedLong*Math.min(source.width,source.height)/Math.max(source.width,source.height));
  const maxResolution=dimension(long,requestedLong);
  const seed=options.seed??(finite(seedInput.config.min)?Math.max(seedInput.config.min,42):42);
  validate(seedInput,seed);
  const values:Record<string,unknown>={
    [typed(upscale,'IMAGE').name]:['1',outputIndex(info,'LoadImage','IMAGE')],
    [typed(upscale,'SEEDVR2_DIT').name]:['2',outputIndex(info,'SeedVR2LoadDiTModel','SEEDVR2_DIT')],
    [typed(upscale,'SEEDVR2_VAE').name]:['3',outputIndex(info,'SeedVR2LoadVAEModel','SEEDVR2_VAE')],
    [seedInput.name]:seed,[short.name]:resolution,[long.name]:maxResolution,
  };
  const batch=upscale.find(input=>input.name==='batch_size');
  if(batch)values[batch.name]=validate(batch,1);
  const workflow:Record<string,ComfyWfNode>={
    '1':{class_type:'LoadImage',inputs:complete(load,{[imageInput.name]:'momo_seedvr_input.png'}),_meta:{title:'读取 SeedVR2 图片'}},
    '2':{class_type:'SeedVR2LoadDiTModel',inputs:cachedLoader(info,'SeedVR2LoadDiTModel',ditModel),_meta:{title:'加载 SeedVR2 DiT 模型'}},
    '3':{class_type:'SeedVR2LoadVAEModel',inputs:cachedLoader(info,'SeedVR2LoadVAEModel',vaeModel),_meta:{title:'加载 SeedVR2 VAE 模型'}},
    '4':{class_type:'SeedVR2VideoUpscaler',inputs:complete(upscale,values),_meta:{title:'SeedVR2 放大'}},
    '5':{class_type:'PreviewImage',inputs:complete(save,{[typed(save,'IMAGE').name]:['4',outputIndex(info,'SeedVR2VideoUpscaler','IMAGE')]}),_meta:{title:'预览 SeedVR2 结果'}},
  };
  const template:ComfyTemplate={
    id:'momo-seedvr2-enhance',name:'SeedVR2 增强',workflow,createdAt:0,outputNodeId:'5',
    params:[
      {key:'1.'+imageInput.name,nodeId:'1',input:imageInput.name,label:'原图',kind:'image',value:''},
      {key:'4.'+seedInput.name,nodeId:'4',input:seedInput.name,label:'固定种子',kind:'seed',value:seed},
    ],
  };
  return {workflow,template,target:size,request:{resolution,maxResolution},models:{dit:ditModel,vae:vaeModel},seed,
    bindings:{image:imageInput.name,seed:seedInput.name,resolution:short.name,maxResolution:long.name}};
}


/** 图片/视频共用同一套 schema 解析、必填参数与模型缓存设置。 */
export { inputs as seedvrInputs, field as seedvrField, typed as seedvrTyped, complete as seedvrComplete, outputIndex as seedvrOutputIndex, cachedLoader as seedvrCachedLoader };
