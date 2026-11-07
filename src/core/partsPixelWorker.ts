/** 拆件像素协议及执行器；纯算法仍留在原模块，主线程回退共用同一调度。 */
import {detectSheetParts} from './partsDetect';
import {cleanPartPixels,samplePartEdgeColor} from './partsClean';
import {fillPartPixels,inspectPartPixels,shapeMaskPixels} from './partsMask';
import {alphaBounds,referenceBoundsFor,sheetReferenceBounds,type SheetBackground} from './partsAssemble';
import {partTextHasTransparency,compositePartTextPixels,partTextOnlyPixels,sampleTextColor} from './partsTextColor';
import {checkImageSize,decodeImagePixels,pixelsPng,type ImagePixels,type PixelResource} from './imagePixels';
import type {QuickElementItem,PosterText,PosterOcrCandidate} from './types';
type Item=Pick<QuickElementItem,'box'|'fgBox'>;
export type PixelInspection=ReturnType<typeof inspectPartPixels>&{width:number;height:number};
export type PartsPixelTasks={
  pixels:{image:PixelResource};detect:{sheet:PixelResource};
  inspect:{image:PixelResource;background?:SheetBackground};bounds:{image:PixelResource};
  crop:{sheet:PixelResource;box:QuickElementItem['box']};references:{sheet:PixelResource;items:Item[]};
  mask:{image:PixelResource;sheet?:PixelResource;item?:Item;mask:NonNullable<QuickElementItem['mask']>;background?:SheetBackground;assemblyBackgroundColor?:string;keyColor?:[number,number,number]};
  textScan:{image:PixelResource};textComposite:{image:PixelResource;repaired:PixelResource;maskImage:PixelResource};
  textOnly:{sheet:PixelResource;box:QuickElementItem['box'];texts:PosterText[];ignored?:PosterOcrCandidate[]};
  textColors:{image:PixelResource;texts:PosterText[]};textEmpty:{width:number;height:number};
  textContext:{image:PixelResource;sheet?:PixelResource;box?:QuickElementItem['box'];padding:[number,number]};textCrop:{image:PixelResource;box:QuickElementItem['box']};
};
export type PartsPixelResults={
  pixels:ImagePixels;detect:ReturnType<typeof detectSheetParts>;inspect:PixelInspection;
  bounds:{width:number;height:number;alpha:ReturnType<typeof alphaBounds>};
  crop:{png:string;reference:ReturnType<typeof sheetReferenceBounds>;colors?:[number,number,number][]};
  references:{detection:ReturnType<typeof detectSheetParts>;refs:ReturnType<typeof referenceBoundsFor>[]};
  mask:PixelInspection&{png:string;notice?:string;fillColor?:string};textScan:{transparent:boolean};textComposite:{png:string};
  textOnly:{textOnly:boolean;residualRatio:number};textColors:Array<{id:string}&ReturnType<typeof sampleTextColor>>;textEmpty:{png:string};
  textContext:{png:string};textCrop:{png:string};
};
export type PartsPixelTask={[K in keyof PartsPixelTasks]:{type:K}&PartsPixelTasks[K]}[keyof PartsPixelTasks];
function cropPixels(image:ImagePixels,box:QuickElementItem['box']) {
  if(!box.every(Number.isFinite)||box[2]<=0||box[3]<=0||image.width<1||image.height<1)throw Error('元素范围无效');
  const x=Math.max(0,Math.min(image.width-1,Math.round(box[0]*image.width))),y=Math.max(0,Math.min(image.height-1,Math.round(box[1]*image.height)));
  const width=Math.max(x+1,Math.min(image.width,Math.round((box[0]+box[2])*image.width)))-x,height=Math.max(y+1,Math.min(image.height,Math.round((box[1]+box[3])*image.height)))-y;
  const data=new Uint8ClampedArray(width*height*4);for(let row=0;row<height;row++)data.set(image.data.subarray(((y+row)*image.width+x)*4,((y+row)*image.width+x+width)*4),row*width*4);return {data,width,height};
}
function parseFillColor(value?:string):[number,number,number]|undefined {
  if(!value||!/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value))return;
  const hex=value.length===4?value.slice(1).split('').map(v=>v+v).join(''):value.slice(1);
  return [0,2,4].map(p=>parseInt(hex.slice(p,p+2),16)) as [number,number,number];
}
/** 有界采样裁片主色，排除透明与均匀底色，供重绘键色选择。 */
function cropColors(image:ImagePixels,background:SheetBackground):[number,number,number][] {
  const buckets=new Map<number,{n:number;r:number;g:number;b:number}>(),step=Math.max(1,Math.ceil(image.width*image.height/65_536));
  for(let pixel=0;pixel<image.width*image.height;pixel+=step){
    const p=pixel*4,{data}=image;if(data[p+3]<16)continue;
    if(Array.isArray(background)&&(data[p]-background[0])**2+(data[p+1]-background[1])**2+(data[p+2]-background[2])**2<=24**2)continue;
    const key=(data[p]>>4)*256+(data[p+1]>>4)*16+(data[p+2]>>4),bucket=buckets.get(key)??{n:0,r:0,g:0,b:0};
    bucket.n++;bucket.r+=data[p];bucket.g+=data[p+1];bucket.b+=data[p+2];buckets.set(key,bucket);
  }
  return [...buckets.values()].sort((a,b)=>b.n-a.n).slice(0,8).map(b=>[Math.round(b.r/b.n),Math.round(b.g/b.n),Math.round(b.b/b.n)]);
}
export function createPartsPixelExecutor(decode:(resource:PixelResource)=>Promise<ImagePixels>,capacity=1) {
  const cache=new Map<string,{key:string;image:ImagePixels;detection?:ReturnType<typeof detectSheetParts>}>();let pixelCount=0;
  const read=async(resource:PixelResource)=>{
    const hit=resource.key?cache.get(resource.key):undefined;
    if(hit){checkImageSize(hit.image.width,hit.image.height,resource.sizeError);cache.delete(hit.key);cache.set(hit.key,hit);return hit.image;}
    const image=await decode(resource),pixels=image.width*image.height;
    if(resource.key&&pixels<=60_000_000){while(cache.size>=capacity||pixelCount+pixels>60_000_000){const first=cache.values().next().value!;cache.delete(first.key);pixelCount-=first.image.width*first.image.height;}cache.set(resource.key,{key:resource.key,image});pixelCount+=pixels;}return image;
  };
  const detect=(image:ImagePixels)=>{const cached=[...cache.values()].find(c=>c.image===image);if(cached)return cached.detection??=detectSheetParts(image.data,image.width,image.height);return detectSheetParts(image.data,image.width,image.height);};
  const inspect=(image:ImagePixels,background?:SheetBackground):PixelInspection=>({...inspectPartPixels(image,background),width:image.width,height:image.height});
  return {
    clear(){cache.clear();pixelCount=0;},cache(){const values=[...cache.values()],last=values[values.length-1];return last?{key:last.key,pixels:pixelCount}:undefined;},
    async run(task:PartsPixelTask):Promise<unknown>{
      switch(task.type){
        case 'pixels':{const i=await read(task.image);return {...i,data:i.data.slice()};}
        case 'detect':return detect(await read(task.sheet));
        case 'inspect':return inspect(await read(task.image),task.background);
        case 'bounds':{const i=await read(task.image);return {width:i.width,height:i.height,alpha:alphaBounds(i.data,i.width,i.height)};}
        case 'references':{const i=await read(task.sheet),d=detect(i);return {detection:d,refs:task.items.map(item=>referenceBoundsFor(i.data,i.width,i.height,item,d.uniform?d.background:null))};}
        case 'crop':{const i=await read(task.sheet),d=detect(i),crop=cropPixels(i,task.box),background=d.uniform?d.background:null;return {png:await pixelsPng(crop),reference:sheetReferenceBounds(crop.data,crop.width,crop.height,[0,0,1,1],background),colors:cropColors(crop,background)};}
        case 'mask':{
          const image=await read(task.image);let cleaned:ImagePixels&{notice?:string;fillColor?:string};
          if(task.mask.mode==='auto'){
            const sheet=task.sheet?await read(task.sheet):undefined,reference=sheet&&task.item?{...cropPixels(sheet,task.item.box),background:task.background??null}:undefined;
            cleaned={...image,...cleanPartPixels(image,reference,task.keyColor)};
          }else if(task.mask.mode==='none'){
            let color=Array.isArray(task.background)?task.background:undefined;
            if(!color&&task.sheet&&task.item&&image.data.some((v,i)=>i%4===3&&v<255))color=samplePartEdgeColor(cropPixels(await read(task.sheet),task.item.box))??undefined;
            cleaned=fillPartPixels(image,color??parseFillColor(task.assemblyBackgroundColor)??[255,255,255]);
          }else cleaned=shapeMaskPixels(image,task.mask);
          // Alpha 字节不经插值；检查与 PNG 编码共用本次蒙版结果。
          const png=await pixelsPng(cleaned),inspection=inspect(cleaned,task.background);
          if(task.mask.mode==='none')inspection.maskHint=undefined;
          return {png,notice:cleaned.notice,fillColor:cleaned.fillColor,...inspection};
        }
        case 'textScan':return {transparent:partTextHasTransparency((await read(task.image)).data)};
        case 'textColors':{const i=await read(task.image);return task.texts.map(t=>({id:t.id,...sampleTextColor(i.data,i.width,i.height,{box:t.sourceBox,polygon:t.sourcePolygon})}));}
        case 'textEmpty':{checkImageSize(task.width,task.height);return {png:await pixelsPng({width:task.width,height:task.height,data:new Uint8ClampedArray(task.width*task.height*4)})};}
        case 'textCrop':return {png:await pixelsPng(cropPixels(await read(task.image),task.box))};
        case 'textContext':{
          const image=await read(task.image),sheet=task.sheet&&task.box?await read(task.sheet):image,[px,py]=task.padding;
          if(![px,py].every(n=>Number.isInteger(n)&&n>=0))throw Error('去字上下文边距无效');
          const width=image.width+2*px,height=image.height+2*py;checkImageSize(width,height,'去字上下文超过安全尺寸');
          const data=new Uint8ClampedArray(width*height*4),ox=task.box?Math.round(task.box[0]*sheet.width):0,oy=task.box?Math.round(task.box[1]*sheet.height):0;
          for(let y=0;y<height;y++)for(let x=0;x<width;x++){
            const inside=x>=px&&x<px+image.width&&y>=py&&y<py+image.height;
            const i=inside?image:sheet,sx=inside?x-px:Math.max(0,Math.min(i.width-1,ox+x-px)),sy=inside?y-py:Math.max(0,Math.min(i.height-1,oy+y-py)),k=(sy*i.width+sx)*4;
            data.set(i.data.subarray(k,k+4),(y*width+x)*4);
          }
          return {png:await pixelsPng({data,width,height})};
        }
        case 'textOnly':{
          const i=await read(task.sheet),d=detect(i);if(!d.uniform)return {textOnly:false,residualRatio:1};
          const crop=cropPixels(i,task.box),ox=Math.max(0,Math.min(i.width-1,Math.round(task.box[0]*i.width))),oy=Math.max(0,Math.min(i.height-1,Math.round(task.box[1]*i.height)));
          const texts=task.texts.map(t=>({...t,sourceBox:[t.sourceBox[0]-ox,t.sourceBox[1]-oy,t.sourceBox[2],t.sourceBox[3]] as PosterText['sourceBox'],sourcePolygon:t.sourcePolygon.map(([x,y])=>[x-ox,y-oy] as [number,number])}));
          const ignored=task.ignored?.map(r=>({...r,polygon:r.polygon.map(([x,y])=>[x-ox,y-oy] as [number,number])}));
          // 旧 OCR 可能存了错误字色；判定始终以本次真实像素取色，不改用户的文字颜色。
          const sampled=texts.map((t,n)=>({...t,color:sampleTextColor(i.data,i.width,i.height,{box:task.texts[n].sourceBox,polygon:task.texts[n].sourcePolygon}).color}));
          return partTextOnlyPixels(crop.data,crop.width,crop.height,sampled,d.background,ignored);
        }
        case 'textComposite':{const image=await read(task.image),repaired=await read(task.repaired),mask=await read(task.maskImage);if(image.width!==repaired.width||image.height!==repaired.height)throw Error('去字候选尺寸变化，未采用');return {png:await pixelsPng({...image,data:compositePartTextPixels(image.data,repaired.data,mask.data)})};}
      }
    },
  };
}
// 作为主线程回退模块导入时不注册消息处理器。
if(typeof document==='undefined'&&typeof self!=='undefined'){
  const executor=createPartsPixelExecutor(decodeImagePixels),scope=self as unknown as {onmessage:((e:MessageEvent)=>void)|null;postMessage:(message:unknown,transfer:Transferable[])=>void};
  scope.onmessage=async({data})=>{
    if(data.type==='releaseCache'){executor.clear();return;}
    try {if(typeof OffscreenCanvas==='undefined'||typeof createImageBitmap==='undefined')throw Object.assign(Error('当前环境不支持离屏像素处理'),{workerUnavailable:true});const result=await executor.run(data.task),pixels=(result as {data?:Uint8ClampedArray}).data;scope.postMessage({result,cache:executor.cache()},pixels?[pixels.buffer as ArrayBuffer]:[]);}catch(e){scope.postMessage({error:e instanceof Error?e.message:String(e),unavailable:!!(e as {workerUnavailable?:boolean})?.workerUnavailable},[]);}
  };
}
