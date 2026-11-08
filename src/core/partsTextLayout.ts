import type {PosterJob, PosterText, PosterFont, PosterMatrix, QuickElementJob, QuickElementItem} from './types';
import {imageCanvas,canvasPng} from './imagePixels';
import {fontRenderer} from './poster/textLayout';
import {ensurePartTextFont} from './partsFontMatch';
import {renderText} from './poster/export';
import {multiplyPosterMatrices} from './poster/geometry';
import {quickElementTextOnly,quickElementPixelBox} from './quickElementRules';
import {sheetTextToOutput} from './partsTextSheet';
import {visibleBox,type PixelBounds} from './partsAssemble';

type TextConversion=NonNullable<QuickElementItem['textConversion']>;
const renderedCache=new Map<object,{layers:NonNullable<TextConversion['rendered']>;chars:number}>();
let renderedChars=0;
/** 派生 PNG 仅存 32M 字符/128 项 LRU。非枚举读口兼容现有调用，JSON/展开/撤销快照均不携带 PNG。 */
export function cachePartTextRendered(conversion:TextConversion,layers:TextConversion['rendered']):TextConversion {
  const copy={...conversion};delete copy.rendered;
  if(!layers)return copy;
  const key={},chars=layers.reduce((n,l)=>n+l.src.length,0);
  if(chars<=32*1024*1024){renderedCache.set(key,{layers,chars});renderedChars+=chars;
    while(renderedChars>32*1024*1024||renderedCache.size>128){const [old,entry]=renderedCache.entries().next().value!;renderedChars-=entry.chars;renderedCache.delete(old);}
  }
  Object.defineProperty(copy,'rendered',{enumerable:false,configurable:true,get(){const entry=renderedCache.get(key);if(entry){renderedCache.delete(key);renderedCache.set(key,entry);}return entry?.layers;}});
  return copy;
}

/** placement 已经包含 contain/stretch 的最终整件画板，不能再做一次居中。 */
export function partTextTransform(box: number[], local: {width:number;height:number}, output: {width:number;height:number}): PosterMatrix {
  if (![...box,local.width,local.height,output.width,output.height].every(Number.isFinite) || Math.min(local.width,local.height,output.width,output.height,box[2],box[3])<=0) throw Error('文字放置尺寸无效');
  return [box[2]*output.width/local.width,0,0,box[3]*output.height/local.height,box[0]*output.width,box[1]*output.height];
}
/** 仅给旧排字/蒙版函数提供件内的恒等空间，不改变海报作业。 */
export function partTextJob(item: QuickElementItem): PosterJob {
  const c=item.textConversion,r=item.result!,sheet=c?.source==='sheet',size=sheet?c.sourceSize!:{width:r.width,height:r.height},src=sheet?c.baseSrc:r.src;
  return {schemaVersion:1,id:item.id,boardId:'',sourceNodeId:'',sourceHash:src,inputRevision:0,revision:0,stage:'review_text',sourceSrc:src,
    sourceSize:size,inferenceSize:size,outputSize:size,sourceToInference:[1,0,0,1,0,0],inferenceToOutput:[1,0,0,1,0,0],layers:[],texts:item.textConversion?.texts??[],issues:[],completedStages:{}};
}
export const partTextState=(item:QuickElementItem)=>item.textConversion?.source==='sheet'?
  (item.textMode==='editable'&&JSON.stringify(item.textConversion.sheetBox)===JSON.stringify(item.box)?item.textConversion:undefined):
  item.textConversion?.baseSrc===item.result?.src?item.textConversion:undefined;
export const partTextActive=(item:QuickElementItem)=>{const c=partTextState(item);return c?.mode==='editable'&&(c.source==='sheet'||!!c.candidate?.adopted);};
export function partBitmapSrc(item:QuickElementItem) {
  const c=partTextState(item);return c?.mode==='editable'&&c.candidate?.adopted?c.candidate.src:item.result!.src;
}
/** 文字语义与缓存同用输出空间；框用实际字形缓存边界。 */
export async function preparePartText(item:QuickElementItem,output:{width:number;height:number},fonts:PosterFont[],reference?:PixelBounds,sheet?:Pick<QuickElementJob,'sourceSrc'|'sourceSize'>) {
  const c=partTextState(item);if(item.textMode==='editable'&&!c)throw Error('文字来源或范围已变化，请重新识别总稿裁片');if(!partTextActive(item))return item;
  const matrix=partTextTransform(item.placement!.box,item.result!,output),renderer=fontRenderer(fonts),rendered=[];
  if(!fonts.length&&c!.texts.length)throw Error('本机字体清单不可用：'+c!.texts.map(t=>t.fontFamily||t.fontPostScriptName).join('、'));
  const texts=c!.texts.map(t=>ensurePartTextFont(t,fonts));
  for(const original of texts){
    const toOutput=(t:PosterText):PosterText=>{
      if(c!.source==='sheet'){
        const only=quickElementTextOnly(item),ref=only?quickElementPixelBox(item.box,c!.sourceSize!):reference;if(!ref)throw Error('缺少总稿文字紧框');
        const b=only?item.placement!.box:visibleBox(item.placement!.box,item.placement!.alpha);
        return sheetTextToOutput(t,ref,{x:b[0]*output.width,y:b[1]*output.height,w:b[2]*output.width,h:b[3]*output.height},output);
      }
      return {...t,transform:multiplyPosterMatrices(matrix,t.transform),mode:'editable'};
    };
    let text=original,layer:ReturnType<typeof renderText>|undefined;
    try{text=toOutput(original);layer=renderText(text,renderer);}catch{
      // 单行先强制使用已安装兜底字体重试，不影响其他原生文字。
      try{text=toOutput(ensurePartTextFont({...original,fontFamily:'',fontPostScriptName:''},fonts));layer=renderText(text,renderer);}catch{}
    }
    if(layer){rendered.push({src:layer.canvas.toDataURL('image/png'),text,box:[layer.left/output.width,layer.top/output.height,layer.canvas.width/output.width,layer.canvas.height/output.height] as [number,number,number,number]});continue;}
    const [x,y,w,h]=original.sourceBox,crop=document.createElement('canvas');
    let sample=original.sourceBox,src=c!.baseSrc;
    if(c!.source!=='sheet'&&sheet){const b=item.box,s=sheet.sourceSize;src=sheet.sourceSrc;sample=[b[0]*s.width+x*b[2]*s.width/item.result!.width,b[1]*s.height+y*b[3]*s.height/item.result!.height,w*b[2]*s.width/item.result!.width,h*b[3]*s.height/item.result!.height];}
    const source=await imageCanvas(src,{sizeError:'文字处理图片超过安全尺寸'});crop.width=Math.max(1,Math.ceil(sample[2]));crop.height=Math.max(1,Math.ceil(sample[3]));
    crop.getContext('2d')!.drawImage(source,...sample,0,0,crop.width,crop.height);
    let b:QuickElementItem['box'];
    if(c!.source==='sheet'){
      const v=quickElementTextOnly(item)?item.placement!.box:visibleBox(item.placement!.box,item.placement!.alpha),r=quickElementTextOnly(item)?quickElementPixelBox(item.box,c!.sourceSize!):reference!;
      b=[v[0]+(x-r.x)*v[2]/r.w,v[1]+(y-r.y)*v[3]/r.h,w*v[2]/r.w,h*v[3]/r.h];
    }else {const p=item.placement!.box;b=[p[0]+x*p[2]/item.result!.width,p[1]+y*p[3]/item.result!.height,w*p[2]/item.result!.width,h*p[3]/item.result!.height];}
    rendered.push({src:await canvasPng(crop),text:original,box:b,bitmapFallback:true});
  }
  return {...item,textConversion:cachePartTextRendered({...c!,texts},rendered)};
}

