import source from '../../../integrations/qwen21/poster-api.json';
import type {ComfyTemplate,ModelCard} from '../types';
import {runComfyTemplate} from '../services/comfy';
import {cancelPosterPrompt} from './ming';

export const posterQwenCard:ModelCard={id:'poster-qwen21',role:'image',name:'本地 Qwen Image 2.1',model:'qwen-image-2.1',protocol:'custom:poster-qwen21',baseUrl:'',apiKey:''};
/** 每次创建任务私有副本，固定输出节点，不写回本机源工作流。 */
export function qwenPosterTemplate(width:number,height:number,prompt:string,referenceCount:number,transparent:boolean,seed=20260926):ComfyTemplate{
 if(!Number.isFinite(width)||!Number.isFinite(height)||Math.min(width,height)<32||Math.max(width,height)>8192||width*height>24_000_000)throw Error('Qwen 画幅超出安全范围');
 if(referenceCount<0||referenceCount>2)throw Error('本地补齐只接受原图及一张范围标记');
 const workflow=structuredClone(source) as ComfyTemplate['workflow'];
 delete workflow['10'];delete workflow['11'];delete workflow['9'].inputs.image;
 for(const id of ['4','13'])for(const key of Object.keys(workflow[id].inputs))if(key.startsWith('image_'))delete workflow[id].inputs[key];
 workflow['9'].inputs={...workflow['9'].inputs,resolution:'自定义宽高',custom_width:Math.round(width/32)*32,custom_height:Math.round(height/32)*32};
 Object.assign(workflow['13'].inputs,{enabled:false,task:referenceCount>1?'多图编辑':referenceCount?'单图编辑':'文生图',prompt,protected_text:'',canvas_width:['9',0],canvas_height:['9',1]});
 workflow['4'].inputs.transparent=transparent;workflow['6'].inputs.seed=seed;workflow['8'].inputs.filename_prefix='MOMO_Poster_Qwen21';
 for(let i=0;i<referenceCount;i++){const id=String(30+i);workflow[id]={class_type:'LoadImage',inputs:{image:'momo-reference.png'}};workflow['4'].inputs[`image_${i+1}`]=[id,0];workflow['13'].inputs[`image_${i+1}`]=[id,0];}
 return {id:'poster-qwen21',name:'海报 Qwen Image 2.1',workflow,params:[],outputNodeId:'8',createdAt:0};
}
export async function runPosterQwen(host:string,request:{width:number;height:number;prompt:string;references:string[];transparent:boolean;seed?:number},signal:AbortSignal,onProgress:(s:string)=>void){
 signal.throwIfAborted();const template=qwenPosterTemplate(request.width,request.height,request.prompt,request.references.length,request.transparent,request.seed);
 let promptId='';const stop=()=>{if(promptId)void cancelPosterPrompt(host,promptId).catch(()=>onProgress('本任务停止未获确认，迟到结果不会采用'));};signal.addEventListener('abort',stop,{once:true});
 try{
  const result=await runComfyTemplate(host,template,{}, {signal,onProgress,strictImageDownload:true,upstreamImages:request.references,imageSlotMap:Object.fromEntries(request.references.map((src,i)=>[`${30+i}.image`,src])),onPromptId:id=>{promptId=id;if(signal.aborted)stop();}});
  signal.throwIfAborted();if(result.images.length!==1)throw Error('Qwen 未返回唯一图层候选');return result.images[0];
 }finally{signal.removeEventListener('abort',stop);}
}
