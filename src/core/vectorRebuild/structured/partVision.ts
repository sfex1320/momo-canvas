/** 用户显式选择的视觉模型仅提供框选票；颜色连通面仍决定最终边界。 */
import {resolveModelCard,describeModelSelection} from '../../stores/settingsStore';
import {chatCaps} from '../../modelMeta';
import {chatStream} from '../../services/llm';
import {estimateCost} from '../../pricing';
import {budgetGate} from '../../capability/budget';
import {parseJsonLoose} from '../../utils';
import type {PartDetection} from './partDetection';
import type {PartMask,RasterPixels} from './types';

export const PART_VISION_SYSTEM='只返回 JSON：{"parts":[{"label":"部件名","box":[x,y,w,h]}]}。坐标全部归一化到 0..1，x/y 为左上角，w/h 为宽高，框不能越界。最多 48 项。使用用户看得懂的中文名称，例如标题文字、左侧花丛、底板。背景也单列一项。按完整设计部件分组，不强行拆每片叶子或每根鞋带；不要臆造被遮挡内容。框完整包住对应部件，可以重叠。';
type VisionPart={label:string;box:number[]};
const check=(signal?:AbortSignal)=>{if(signal?.aborted)throw new DOMException('部件识别已取消','AbortError');};
export function parseVisionParts(text:string):VisionPart[]{
  const raw=parseJsonLoose<{parts?:unknown[]}>(text);
  if(!Array.isArray(raw?.parts))throw Error('视觉部件识别没有返回有效部件');
  const parts=raw.parts.flatMap(value=>{
    if(!value||typeof value!=='object')return [];
    const {label,box}=value as VisionPart;
    if(typeof label!=='string'||!label.trim()||label.trim().length>200||!Array.isArray(box)||box.length!==4||!box.every(n=>typeof n==='number'&&Number.isFinite(n)))return [];
    const [x,y,w,h]=box;
    if(x<0||y<0||x>=1||y>=1||w<=0||h<=0||w>1||h>1||x+w>1+1e-9||y+h>1+1e-9)return [];
    return [{label:label.trim(),box}];
  }).slice(0,48);
  if(!parts.length)throw Error('视觉部件识别没有返回有效部件，请检查模型结果');
  return parts;
}
export function visionPartMasks(parts:VisionPart[],width:number,height:number,signal?:AbortSignal):PartMask[]{
  check(signal);
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width*height>16_777_216)throw Error('部件识别原图尺寸无效，请缩小图片');
  if(parts.length*width*height>256*1024*1024)throw Error('部件掩码超过 256MB 内存预算，请缩小图片');
  return parts.map(({label,box:[x,y,w,h]},i)=>{
    check(signal);
    const bbox=[Math.floor(x*width),Math.floor(y*height),Math.min(width,Math.ceil((x+w)*width)),Math.min(height,Math.ceil((y+h)*height))],mask=new Uint8Array(width*height);
    for(let y=bbox[1];y<bbox[3];y++)mask.fill(1,y*width+bbox[0],y*width+bbox[2]);
    return {label,score:1,bbox,mask,source:`vision-${i+1}`};
  });
}
function recognitionImage(pixels:RasterPixels):string{
  const source=document.createElement('canvas');source.width=pixels.width;source.height=pixels.height;
  const original=source.getContext('2d');if(!original)throw Error('无法读取部件识别像素');
  original.putImageData(new ImageData(new Uint8ClampedArray(pixels.rgba),pixels.width,pixels.height),0,0);
  const scale=Math.min(1,1024/Math.max(pixels.width,pixels.height)),canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(pixels.width*scale));canvas.height=Math.max(1,Math.round(pixels.height*scale));
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('无法绘制部件识图副本');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(source,0,0,canvas.width,canvas.height);
  return canvas.toDataURL('image/jpeg',.85);
}
export async function detectPartsByVision(pixels:RasterPixels,modelKey?:string,signal?:AbortSignal,onProgress?:(message:string)=>void):Promise<PartDetection>{
  check(signal);
  const card={...resolveModelCard('chat',modelKey)};
  const selection=describeModelSelection('chat',modelKey);
  if(selection.missing||selection.source==='fallback')throw Error('默认或所选部件识图模型已不可用，请重新选择；未改用其他模型');
  if(!chatCaps(card).vision)throw Error('请选择支持识图的对话模型');
  const gate=budgetGate(estimateCost(card.model,{inTok:5000,outTok:2500}),'识别矢量部件',{billing:card.protocol==='codex'?'subscription':undefined});
  if(gate.block)throw Error(gate.block);
  if(gate.confirm&&!window.confirm(gate.confirm))throw new DOMException('部件识别已取消','AbortError');
  if(!Number.isSafeInteger(pixels.width)||!Number.isSafeInteger(pixels.height)||pixels.width<1||pixels.height<1||pixels.width*pixels.height>16_777_216||!(pixels.rgba instanceof Uint8ClampedArray)||pixels.rgba.length!==pixels.width*pixels.height*4)throw Error('部件识别原图像素无效或过大，请缩小图片');
  const ref=recognitionImage(pixels);check(signal);onProgress?.('识别部件 · 视觉模型');
  let abort:(()=>void)|undefined;
  try{
    const canceled=new Promise<never>((_,reject)=>{abort=()=>reject(new DOMException('部件识别已取消','AbortError'));signal?.addEventListener('abort',abort,{once:true});});
    check(signal);
    const response=await Promise.race([chatStream(card,[{role:'user',images:[ref],text:'识别这张平面图的设计部件，返回部件名称和大致框选范围。'}],{signal,system:PART_VISION_SYSTEM}),canceled]);
    check(signal);onProgress?.('识别部件 · 解析框选');
    const masks=visionPartMasks(parseVisionParts(response.text),pixels.width,pixels.height,signal);
    return {available:true,semantic:masks.length>0,masks,modelVersion:`vision:${card.model}`};
  }finally{if(abort)signal?.removeEventListener('abort',abort);}
}
