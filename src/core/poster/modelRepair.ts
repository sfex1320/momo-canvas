import type {ImageResultDiagnostic,ModelCard,PosterRepairConfig,PosterLayer} from '../types';
import type {ImageGenReq} from '../services/imageGen';
import type {PosterRenderer} from './export';
import {gptSize,grsaiGptRoute,nearestAspect} from '../modelMeta';
import {repairOwnership} from './semantics';

/** 模型只负责候选，最终按本地白色蒙版合回；黑色区域逐字节保留。 */
export function mergeRepairPixels(original:Uint8ClampedArray,generated:Uint8ClampedArray,mask:Uint8ClampedArray){
 if(original.length!==generated.length||original.length!==mask.length)throw Error('修补像素尺寸不一致');
 const out=new Uint8ClampedArray(original);
 for(let i=0;i<out.length;i+=4){const amount=mask[i]/255*(mask[i+3]/255);if(!amount)continue;
  const a0=original[i+3]/255,a1=generated[i+3]/255,alpha=a0*(1-amount)+a1*amount;
  for(let c=0;c<3;c++)out[i+c]=alpha?(original[i+c]*a0*(1-amount)+generated[i+c]*a1*amount)/alpha:0;
  out[i+3]=alpha*255;
 }return out;
}

export async function modelRepair(src:string,maskSrc:string,card:ModelCard,config:PosterRepairConfig,signal:AbortSignal,onProgress:(s:string)=>void,renderer:PosterRenderer,generate:(card:ModelCard,req:ImageGenReq)=>Promise<string[]>,onGenerated?:(src:string)=>Promise<void>,target?:Pick<PosterLayer,'name'|'role'|'effect'|'attachments'|'productId'> & {description?:string;excluded?:string[]}){
 signal.throwIfAborted();card=grsaiGptRoute(card);
 const regenerate=config.operation==='regenerate',replace=config.operation==='replace'||regenerate;
 if(replace&&!config.prompt.trim())throw Error('整层替换请填写新元素或背景的要求');
 const original=await renderer.loadImage(src) as HTMLImageElement,w=original.naturalWidth||original.width,h=original.naturalHeight||original.height;
 signal.throwIfAborted();
 if(!w||!h||w*h>24_000_000||Math.max(w,h)>8192)throw Error('图层尺寸超出局部修补范围');
 const canvas=renderer.createCanvas(w,h),ctx=canvas.getContext('2d')!;ctx.drawImage(original,0,0,w,h);
 const source=ctx.getImageData(0,0,w,h),maskCanvas=renderer.createCanvas(w,h),mc=maskCanvas.getContext('2d')!;
 const maskImage=await renderer.loadImage(maskSrc) as HTMLImageElement;
 signal.throwIfAborted();
 if((maskImage.naturalWidth||maskImage.width)!==w||(maskImage.naturalHeight||maskImage.height)!==h)throw Error('修补蒙版必须与图层同尺寸');
 mc.drawImage(maskImage,0,0,w,h);const mask=mc.getImageData(0,0,w,h);let coverage=0;
 const apiMask=mc.createImageData(w,h),annotated=ctx.createImageData(w,h);annotated.data.set(source.data);
 for(let i=0;i<mask.data.length;i+=4){const amount=mask.data[i]/255*mask.data[i+3]/255;coverage+=amount;
  apiMask.data[i+3]=Math.round(255*(1-amount));
  if(amount){annotated.data[i]=255;annotated.data[i+1]=Math.round(source.data[i+1]*(1-amount*.7));annotated.data[i+2]=Math.round(source.data[i+2]*(1-amount*.7));annotated.data[i+3]=255;}
 }
 if(!replace&&(coverage<1||coverage>w*h*.9))throw Error('请绘制有效局部蒙版，不能覆盖整张图');
 const input=canvas.toDataURL('image/png');mc.putImageData(apiMask,0,0);const openAiMask=maskCanvas.toDataURL('image/png');
 ctx.putImageData(annotated,0,0);const marked=canvas.toDataURL('image/png');
 const size=config.resolution==='original'?'auto':(()=>{const v=gptSize(`${w}:${h}`,config.resolution);if(!v)throw Error('该画幅不支持此分辨率档，请使用跟随原图');return `${v.w}x${v.h}`;})();
 const nativeMask=card.protocol==='openai';
 const ownership=regenerate&&!target?.effect?(target?.role==='background'?'重新设计背景，排除产品实体和海报文字。':'重新设计一件独立元素，物件种类、外形、材质及附属品以用户要求为准；参考图只提供摆放位置、朝向和构图范围，不要求复制旧物体。外部真实透明，排除其他物件、海报文字和独立投影光晕。'):repairOwnership(target);
 const prompt=replace?`${ownership}替换整层，保持完整画布、物体大致位置、透视与原构图关系。不要新增无关元素。用户要求：${config.prompt.trim()}`:`${nativeMask?'只修补蒙版允许区域。':'第一张图的红色区域是修补范围；红色仅为标记，不得出现在结果中。第二张是原图。'}${ownership}保持画布、透视、构图、未遮挡主体和光照一致。补齐区域内缺失结构与纹理，不添加文字或水印。${config.prompt.trim()}`;
 let sent:Pick<ImageResultDiagnostic,'requestedSize'|'requestedResolution'>={};
 signal.throwIfAborted();
 onProgress(`正在使用 ${card.model} 生成局部修补候选…`);
 const result=await generate(card,{operation:'edit',prompt,refImages:replace||nativeMask?[input]:[marked,input],mask:!replace&&nativeMask?openAiMask:undefined,background:target&&target.role!=='background'?'transparent':undefined,size,aspect:config.resolution==='original'?'auto':card.protocol==='gemini'?nearestAspect(w/h):`${w}:${h}`,resolution:config.resolution==='original'?undefined:config.resolution,quality:config.quality,n:1,newConversation:true,signal,onProgress,onRequestSpec:s=>{sent=s;}});
 if(!result[0])throw Error('模型未返回修补图');await onGenerated?.(result[0]);signal.throwIfAborted();
 const image=await renderer.loadImage(result[0]) as HTMLImageElement,actual={w:image.naturalWidth||image.width,h:image.naturalHeight||image.height};
 if(Math.abs((actual.w/actual.h)/(w/h)-1)>.015)throw Error(`模型返回 ${actual.w}×${actual.h}，画幅与原图不符，未替换图层`);
 if(actual.w*actual.h>24_000_000||Math.max(actual.w,actual.h)>8192)throw Error('模型原始候选已保留，但尺寸超过图层处理上限');
 if(replace){canvas.width=actual.w;canvas.height=actual.h;}
 ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);const generated=ctx.getImageData(0,0,canvas.width,canvas.height);
 if(!replace)generated.data.set(mergeRepairPixels(source.data,generated.data,mask.data));
 if(target&&target.role!=='background'){
  let visible=0,transparent=0;for(let i=3;i<generated.data.length;i+=4){if(generated.data[i]>=16)visible++;if(generated.data[i]<240)transparent++;}
  if(visible<4||transparent<Math.max(4,canvas.width*canvas.height*.0001))throw Error('前景候选没有有效透明内容，原始结果已保留；请精修蒙版或更换支持透明输出的模型');
 }
 ctx.putImageData(generated,0,0);
 const actualSize=`${actual.w}x${actual.h}`;
 const mismatch=(sent.requestedSize&&sent.requestedSize!=='auto'&&sent.requestedSize!==actualSize)||(sent.requestedResolution==='4K'&&Math.max(actual.w,actual.h)<3840);
 const notice=mismatch?`请求 ${sent.requestedSize??sent.requestedResolution}，模型实际返回 ${actualSize}；${replace?'整层候选保留返回分辨率':`仅将蒙版区域合回 ${w}×${h} 图层`}，未自动补跑。`:!sent.requestedSize&&!sent.requestedResolution?'此通道未报告实际发送尺寸；请核对模型返回像素。':undefined;
 signal.throwIfAborted();return {src:canvas.toDataURL('image/png'),method:'model',model:card.model,diagnostic:{...sent,actual,notice}};
}
