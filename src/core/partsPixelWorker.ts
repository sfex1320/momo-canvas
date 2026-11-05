/** 拆件像素协议及执行器；纯算法仍留在原模块，主线程回退共用同一调度。 */
import {detectSheetParts} from './partsDetect';
import {cleanPartPixels} from './partsClean';
import {inspectPartPixels,shapeMaskPixels} from './partsMask';
import {alphaBounds,referenceBoundsFor,sheetReferenceBounds,type SheetBackground} from './partsAssemble';
import {partTextHasTransparency,compositePartTextPixels} from './partsTextColor';
import {checkImageSize,decodeImagePixels,pixelsPng,type ImagePixels,type PixelResource} from './imagePixels';
import type {QuickElementItem} from './types';
type Item=Pick<QuickElementItem,'box'|'fgBox'>;
export type PixelInspection=ReturnType<typeof inspectPartPixels>&{width:number;height:number};
export type PartsPixelTasks={
  pixels:{image:PixelResource};detect:{sheet:PixelResource};
  inspect:{image:PixelResource;background?:SheetBackground};bounds:{image:PixelResource};
  crop:{sheet:PixelResource;box:QuickElementItem['box']};references:{sheet:PixelResource;items:Item[]};
  mask:{image:PixelResource;sheet?:PixelResource;item?:Item;mask:NonNullable<QuickElementItem['mask']>;background?:SheetBackground};
  textScan:{image:PixelResource};textComposite:{image:PixelResource;repaired:PixelResource;maskImage:PixelResource};
};
export type PartsPixelResults={
  pixels:ImagePixels;detect:ReturnType<typeof detectSheetParts>;inspect:PixelInspection;
  bounds:{width:number;height:number;alpha:ReturnType<typeof alphaBounds>};
  crop:{png:string;reference:ReturnType<typeof sheetReferenceBounds>};
  references:{detection:ReturnType<typeof detectSheetParts>;refs:ReturnType<typeof referenceBoundsFor>[]};
  mask:PixelInspection&{png:string;notice?:string};textScan:{transparent:boolean};textComposite:{png:string};
};
export type PartsPixelTask={[K in keyof PartsPixelTasks]:{type:K}&PartsPixelTasks[K]}[keyof PartsPixelTasks];
function cropPixels(image:ImagePixels,box:QuickElementItem['box']) {
  if(!box.every(Number.isFinite)||box[2]<=0||box[3]<=0||image.width<1||image.height<1)throw Error('元素范围无效');
  const x=Math.max(0,Math.min(image.width-1,Math.round(box[0]*image.width))),y=Math.max(0,Math.min(image.height-1,Math.round(box[1]*image.height)));
  const width=Math.max(x+1,Math.min(image.width,Math.round((box[0]+box[2])*image.width)))-x,height=Math.max(y+1,Math.min(image.height,Math.round((box[1]+box[3])*image.height)))-y;
  const data=new Uint8ClampedArray(width*height*4);for(let row=0;row<height;row++)data.set(image.data.subarray(((y+row)*image.width+x)*4,((y+row)*image.width+x+width)*4),row*width*4);return {data,width,height};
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
        case 'crop':{const i=await read(task.sheet),d=detect(i),crop=cropPixels(i,task.box);return {png:await pixelsPng(crop),reference:sheetReferenceBounds(crop.data,crop.width,crop.height,[0,0,1,1],d.uniform?d.background:null)};}
        case 'mask':{
          const image=await read(task.image);let cleaned:ImagePixels&{notice?:string};
          if(task.mask.mode==='auto'){
            const sheet=task.sheet?await read(task.sheet):undefined,reference=sheet&&task.item?{...cropPixels(sheet,task.item.box),background:task.background??null}:undefined;
            cleaned={...image,...cleanPartPixels(image,reference)};
          }else cleaned=shapeMaskPixels(image,task.mask);
          // Alpha 字节不经插值；检查与 PNG 编码共用本次蒙版结果。
          const png=await pixelsPng(cleaned);return {png,notice:cleaned.notice,...inspect(cleaned,task.background)};
        }
        case 'textScan':return {transparent:partTextHasTransparency((await read(task.image)).data)};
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
