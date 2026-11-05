import type {ElementAlphaCheck,QuickElementItem} from './types';
import {alphaBounds, type PixelBounds, type SheetBackground} from './partsAssemble';
import {samplePartEdgeColor} from './partsClean';
export const FULL_BLEED_COLOR_DELTA = 24;
export const FULL_BLEED_EDGE_FRACTION = .5;

/** 只检查真实像素 Alpha；不把棋盘格或全图半透明当作抠除背景。 */
export function inspectElementPixels(data: Uint8ClampedArray, width: number, height: number,
  color?: {edgeColor: number[] | null; edgeFraction?: number; hasTransparency?: boolean}): ElementAlphaCheck {
  const count = width * height;
  if (!count || data.length !== count * 4) throw Error('无法读取元素像素');
  let visible = 0, transparent = 0, soft = 0, nearEdge = 0, hasTransparency = false;
  for (let p = 3; p < data.length; p += 4) {
    if (data[p] >= 16) visible++;
    if (data[p] <= 8) transparent++;
    if (data[p] < 240) soft++;
    if (color) {
      if (data[p] < 255) hasTransparency = true;
      const edge = color.edgeColor;
      if (edge && (data[p-3]-edge[0])**2+(data[p-2]-edge[1])**2+(data[p-1]-edge[2])**2 <= FULL_BLEED_COLOR_DELTA**2) nearEdge++;
    }
  }
  const minimum = Math.max(4, Math.ceil(count * .0001));
  const kind = visible < minimum ? 'empty' : transparent >= minimum ? 'transparent' :
    soft ? 'soft-only' : 'opaque';
  const messages = {empty: '空层或前景过少，请重新提取', opaque: '没有透明底，请抠图后检查',
    'soft-only': '只有半透明像素，未检测到透明底', transparent: '检测到真实透明底，仍需检查边缘和元素完整性'};
  if (color) {color.edgeFraction = nearEdge / count; color.hasTransparency = hasTransparency;}
  return {kind, transparentFraction: transparent / count, visibleFraction: visible / count, message: messages[kind]};
}

type Pixels = {data: Uint8ClampedArray; width: number; height: number};
type Mask = NonNullable<QuickElementItem['mask']>;
/** 不抠底时按原 Alpha 合成到底色；不透明前景逐字节保留，不改输入。 */
export function fillPartPixels(image: Pixels, color: [number,number,number]): Pixels & {notice?:string;fillColor?:string} {
  const {data:original,width,height}=image;
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||original.length!==width*height*4)throw Error('蒙版像素或尺寸无效');
  const data=original.slice();let filled=false;
  for(let p=0;p<data.length;p+=4){
    if(original[p+3]===255)continue;
    const alpha=original[p+3]/255;
    for(let c=0;c<3;c++)data[p+c]=Math.round(original[p+c]*alpha+color[c]*(1-alpha));
    data[p+3]=255;filled=true;
  }
  const fillColor=filled?'#'+color.map(v=>v.toString(16).padStart(2,'0')).join(''):undefined;
  return {data,width,height,fillColor,notice:fillColor?`已用底色 ${fillColor} 补满透明区域`:undefined};
}
export const partMaskNames = {auto:'自动轮廓',none:'不抠底',rect:'矩形',roundRect:'圆角矩形',ellipse:'椭圆',circle:'正圆'} as const;
export const partMaskHint = '自动抠底可能误删，建议选择不抠底或形状蒙版';
export function normalizePartMask(mask?: Mask): Required<Mask> {
  const clamp = (v: number | undefined, max: number, fallback: number) => Math.max(0,Math.min(max,Number.isFinite(v) ? v! : fallback));
  return {mode:mask?.mode ?? 'auto',inset:clamp(mask?.inset,20,0),radius:clamp(mask?.radius,50,12),feather:clamp(mask?.feather,8,1)};
}
export const isShapeMask = (mode: Mask['mode']) => mode !== 'auto' && mode !== 'none';
/** 预览与像素处理共用几何；bounds 是原始素材的 Alpha 半开外框。 */
export function shapeMaskFrame(size: {width:number;height:number}, options: Mask, bounds?: PixelBounds | null): PixelBounds {
  const mask=normalizePartMask(options),b=bounds ?? {x:0,y:0,w:size.width,h:size.height},inset=Math.min(b.w,b.h)*mask.inset/100;
  let {x,y,w,h}={x:b.x+inset,y:b.y+inset,w:b.w-inset*2,h:b.h-inset*2};
  if(mask.mode==='circle'){const d=Math.min(w,h);x+=(w-d)/2;y+=(h-d)/2;w=h=d;}
  return {x,y,w,h};
}
/** 椭圆内侧的欧氏距离；深处用保守下界短路，边带二分求最近法线点。 */
function ellipseDistance(u:number,v:number,rx:number,ry:number,edge:number) {
  const q=Math.hypot(u/rx,v/ry),lower=(1-q)*Math.min(rx,ry);
  if(q>=1||lower>=edge)return lower;
  if(rx<ry){[rx,ry]=[ry,rx];[u,v]=[v,u];}
  if(v===0){const delta=rx*rx-ry*ry,x=delta>0?rx*rx*u/delta:rx;if(x<rx)return Math.hypot(x-u,ry*Math.sqrt(1-(x/rx)**2));return rx-u;}
  let lo=-ry*ry,hi=0;
  for(let n=0;n<28;n++){const t=(lo+hi)/2;if((rx*u/(t+rx*rx))**2+(ry*v/(t+ry*ry))**2>1)lo=t;else hi=t;}
  const t=(lo+hi)/2;return Math.hypot(rx*rx*u/(t+rx*rx)-u,ry*ry*v/(t+ry*ry)-v);
}
/** 纯像素函数；羽化向形状内过渡，形外恒为零，保留原 RGB 与内部 Alpha。 */
export function shapeMaskPixels(image: Pixels, options: Mask, bounds?: PixelBounds | null): Pixels {
  const {data:original,width,height}=image;
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||original.length!==width*height*4)throw Error('蒙版像素或尺寸无效');
  const mask=normalizePartMask(options),data=original.slice();
  if(!isShapeMask(mask.mode))return {data,width,height};
  const b=shapeMaskFrame(image,mask,bounds ?? alphaBounds(original,width,height)),rx=b.w/2,ry=b.h/2,cx=b.x+rx,cy=b.y+ry;
  const radius=mask.mode==='roundRect'?Math.min(b.w,b.h)*mask.radius/100:0,edge=Math.max(1,mask.feather);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const u=Math.abs(x+.5-cx),v=Math.abs(y+.5-cy);let distance:number;
    if(mask.mode==='ellipse'||mask.mode==='circle'){
      distance=mask.mode==='circle'?rx-Math.hypot(u,v):ellipseDistance(u,v,rx,ry,edge);
    }else{
      const dx=u-rx+radius,dy=v-ry+radius;
      distance=radius-Math.hypot(Math.max(dx,0),Math.max(dy,0))-Math.min(Math.max(dx,dy),0);
    }
    const p=(y*width+x)*4;data[p+3]=Math.round(original[p+3]*Math.max(0,Math.min(1,distance/edge)));
  }
  return {data,width,height};
}
/** 边缘少量采样后，将近色占比与透明判断并入原有的一次全像素扫描。 */
export function inspectPartPixels(image: Pixels, background?: SheetBackground) {
  const edgeColor=samplePartEdgeColor(image),scan:{edgeColor:number[]|null;edgeFraction?:number;hasTransparency?:boolean}={edgeColor};
  const alpha=inspectElementPixels(image.data,image.width,image.height,scan);
  const backgroundMatch=!!edgeColor&&Array.isArray(background)&&edgeColor.every((v,i)=>Math.abs(v-background[i])<=FULL_BLEED_COLOR_DELTA);
  const maskHint=!scan.hasTransparency&&(backgroundMatch||scan.edgeFraction!>=FULL_BLEED_EDGE_FRACTION)?'full-bleed' as const:undefined;
  return {alpha,maskHint,metrics:{edgeColor,backgroundMatch,edgeFraction:scan.edgeFraction!,hasTransparency:scan.hasTransparency!}};
}
