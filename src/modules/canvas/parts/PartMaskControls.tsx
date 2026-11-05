import {useEffect,useState} from 'react';
import type {QuickElementItem,QuickElementResult} from '../../../core/types';
import {normalizePartMask,isShapeMask,partMaskNames,shapeMaskFrame} from '../../../core/partsMask';
import {alphaBounds,type PixelBounds} from '../../../core/partsAssemble';
import {loadImg} from '../../../core/maskCanvas';
import {PopSelect} from '../../../ui/PopSelect';
import {NumberInput} from '../../../ui/NumberInput';
import {IcMaskAuto,IcMaskNone,IcMaskRect,IcMaskRoundRect,IcMaskEllipse,IcMaskCircle} from '../../../ui/icons';

type Mask=NonNullable<QuickElementItem['mask']>;
const icons={auto:IcMaskAuto,none:IcMaskNone,rect:IcMaskRect,roundRect:IcMaskRoundRect,ellipse:IcMaskEllipse,circle:IcMaskCircle};
const options=(Object.keys(partMaskNames) as Mask['mode'][]).map(mode=>{const Icon=icons[mode];return {value:mode,label:partMaskNames[mode],icon:<Icon size={16}/>};});
export function PartMaskControls({value,onChange,label='蒙版方式'}:{value?:Mask;onChange:(mask:Mask)=>void;label?:string}) {
  const mask=normalizePartMask(value),shape=isShapeMask(mask.mode);
  return <div className="qe-mask-controls"><label>{label}<PopSelect triggerIcon size="sm" value={mask.mode} options={options} onChange={mode=>onChange({...mask,mode:mode as Mask['mode']})}/></label>
    {shape&&<div className="qe-mask-params">{([['inset','内缩（%）',20],...(mask.mode==='roundRect'?[['radius','圆角（%）',50]]:[]),['feather','羽化（像素）',8]] as Array<['inset'|'radius'|'feather',string,number]>).map(([key,text,max])=><label key={key}>{text}<NumberInput className="input sm" aria-label={text} min={0} max={max} step={1} value={mask[key]} onChange={e=>onChange(normalizePartMask({...mask,[key]:Number(e.target.value)}))}/></label>)}</div>}
  </div>;
}
/** 只解码原始素材以取得外框；参数变化仅更新 SVG，不重算蒙版像素。 */
export function PartMaskPreview({result,value}:{result:QuickElementResult;value?:Mask}) {
  const [loaded,setLoaded]=useState<{src:string;bounds:PixelBounds|null}>(),mask=normalizePartMask(value),shape=isShapeMask(mask.mode);
  useEffect(()=>{if(!shape)return;let cancelled=false;void loadImg(result.rawSrc).then(image=>{
    if(cancelled)return;const c=document.createElement('canvas');c.width=image.naturalWidth;c.height=image.naturalHeight;const x=c.getContext('2d')!;x.drawImage(image,0,0);
    const bounds=alphaBounds(x.getImageData(0,0,c.width,c.height).data,c.width,c.height);if(!cancelled)setLoaded({src:result.rawSrc,bounds});
  }).catch(()=>{if(!cancelled)setLoaded(undefined);});return()=>{cancelled=true;};},[result.rawSrc,shape]);
  if(!shape)return null;
  const b=shapeMaskFrame(result,mask,loaded?.src===result.rawSrc?loaded.bounds:undefined),radius=mask.mode==='roundRect'?Math.min(b.w,b.h)*mask.radius/100:0;
  return <figure className="qe-mask-preview"><svg viewBox={`0 0 ${result.width} ${result.height}`} role="img" aria-label="形状蒙版轮廓预览">
    <image href={result.rawSrc} width={result.width} height={result.height}/>
    <g className="qe-mask-outline">{mask.mode==='ellipse'||mask.mode==='circle'?<ellipse cx={b.x+b.w/2} cy={b.y+b.h/2} rx={b.w/2} ry={b.h/2}/>:<rect x={b.x} y={b.y} width={b.w} height={b.h} rx={radius}/>}</g>
  </svg><figcaption>原始素材 · 虚线为待应用外框</figcaption></figure>;
}
