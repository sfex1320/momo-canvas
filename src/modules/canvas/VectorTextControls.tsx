import { InfoTip } from "../../ui/InfoTip";
/** 现有矢量面板的按需文字校对；独立字形蒙版与原字框分开确认。 */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PosterFont, PosterText, VectorRebuildDraft, VectorTextPlan } from "../../core/types";
import { patchVectorTextItem } from "../../core/vectorRebuild/textPlan";
import { vectorGlyphMaskFromPng } from "../../core/vectorRebuild/textMask";
import { loadImg } from "../../core/maskCanvas";
import { errMsg, uid } from "../../core/utils";
import { IcVector } from "../../ui/icons";
import { NumberInput } from "../../ui/NumberInput";
import { PopSelect } from "../../ui/PopSelect";
import { ErrorNotice } from "../../ui/ErrorNotice";
type MaskEdit={id:string;cutout:string;box:[number,number,number,number];sourceHash:string;plan:VectorTextPlan};
const PrecisionCutout=lazy(()=>import("./PrecisionCutout").then(v=>({default:v.PrecisionCutout})));
type Props={draft:VectorRebuildDraft;frozen:boolean;onChange:(plan:VectorTextPlan)=>void;onAnalyze:()=>void;loadFonts:(signal:AbortSignal)=>Promise<PosterFont[]>;onLocate:(box:{x:number;y:number;width:number;height:number})=>void};
export function VectorTextControls({draft,frozen,onChange,onAnalyze,loadFonts,onLocate}:Props){
 const plan=draft.textRecovery,source=draft.source;
 const [selected,setSelected]=useState(""),[fonts,setFonts]=useState<PosterFont[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(false),[editing,setEditing]=useState<MaskEdit|null>(null);
 const [backgroundEdit,setBackgroundEdit]=useState<{id:string;value:string}|null>(null);
 const ctrl=useRef<AbortController|null>(null),live=useRef(true),input=useRef<HTMLInputElement>(null),authority=useRef(plan);
 authority.current=plan;
 useEffect(()=>{live.current=true;return()=>{live.current=false;ctrl.current?.abort();};},[]);
 const item=plan?.items.find(i=>i.text.id===selected)??plan?.items[0];
 const backgroundDraft=backgroundEdit&&backgroundEdit.id===item?.text.id?backgroundEdit.value:null;
 const commitBackground=()=>{
   if(backgroundDraft===null)return;
   if(!/^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(backgroundDraft)){setError("背景色未提交：请输入HEX #RRGGBB 或 #RRGGBBAA");return;}
   change({background:backgroundDraft});setBackgroundEdit(null);setError("");
 };
 const change=(patch:Parameters<typeof patchVectorTextItem>[2])=>{if(!plan||!item||frozen)return;onChange(patchVectorTextItem(plan,item.text.id,patch));};
 const action=async(fn:()=>Promise<void>)=>{if(busy||frozen)return;setBusy(true);setError("");try{await fn();}catch(e){if(live.current)setError(errMsg(e));}finally{if(live.current)setBusy(false);}};
 const add=()=>{const w=Math.max(1,Math.min(200,source.width)),h=Math.max(1,Math.min(48,source.height));const id=`text-${uid(8)}`;const t:PosterText={id,rawText:"",confirmedText:"",confirmed:false,sourceBox:[0,0,w,h],sourcePolygon:[[0,0],[w,0],[w,h],[0,h]],confidence:null,fontPostScriptName:"",fontSizePx:Math.max(1,Math.min(32,h)),lineHeightPx:Math.max(1,Math.min(40,h)),letterSpacingPx:0,color:"#181818",align:"left",rotationDeg:0,baselinePx:Math.max(1,Math.min(32,h)),transform:[1,0,0,1,0,0],mode:"raster-preserved",fontConfirmed:false};onChange({...plan??{schemaVersion:1,sourceHash:source.hash,enabled:false,items:[]},items:[...plan?.items??[],{text:t,maskConfirmed:false,background:"#ffffff",backgroundConfirmed:false,fontLicenseConfirmed:false}]});setSelected(id);};
 const openMask=()=>void action(async()=>{
   if(!item||!plan)return;const frozenPlan=plan;const id=item.text.id;const box=[...item.text.sourceBox] as [number,number,number,number];const [x,y,w,h]=box;
   if(![x,y,w,h].every(Number.isInteger)||w<8||h<8||x+w>source.width||y+h>source.height)throw Error("手绘字形框须为原图内整数像素且至少8×8；小字可导入全尺寸二值蒙版");
   const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;
   if(item.glyphMask){const mask=await loadImg(item.glyphMask.src);if(mask.naturalWidth!==source.width||mask.naturalHeight!==source.height)throw Error("蒙版尺寸不符");const ctx=canvas.getContext("2d")!;ctx.drawImage(mask,-x,-y);const pix=ctx.getImageData(0,0,w,h);for(let i=0;i<pix.data.length;i+=4)pix.data[i+3]=pix.data[i];ctx.putImageData(pix,0,0);}
   if(!live.current||authority.current!==frozenPlan)throw Error("文字草稿已变化，已丢弃迟到蒙版");
   setEditing({id,box,sourceHash:source.hash,plan:frozenPlan,cutout:canvas.toDataURL("image/png")});
 });
 const saveMask=async(src:string,crop:[number,number,number,number])=>{
   const frozenPlan=editing?.plan??authority.current,id=editing?.id??item?.text.id;if(!frozenPlan||!id)return;
   if(editing&&(editing.sourceHash!==source.hash||JSON.stringify(frozenPlan.items.find(i=>i.text.id===id)?.text.sourceBox)!==JSON.stringify(editing.box)))throw Error("字形蒙版的来源或原字框已变化");
   const img=await loadImg(src);const canvas=document.createElement("canvas");canvas.width=source.width;canvas.height=source.height;const ctx=canvas.getContext("2d")!;
   const out=ctx.createImageData(source.width,source.height);for(let i=3;i<out.data.length;i+=4)out.data[i]=255;
   {const [x,y,w,h]=crop;if(img.naturalWidth!==w||img.naturalHeight!==h)throw Error("手绘裁片尺寸变化，已拒绝");const small=document.createElement("canvas");small.width=w;small.height=h;const c=small.getContext("2d")!;c.drawImage(img,0,0);const pixels=c.getImageData(0,0,w,h).data;for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++){const v=pixels[(yy*w+xx)*4+3]>0?255:0,offset=((yy+y)*source.width+xx+x)*4;out.data[offset]=out.data[offset+1]=out.data[offset+2]=v;}}
   ctx.putImageData(out,0,0);const png=canvas.toDataURL("image/png"),bytes=Uint8Array.from(atob(png.split(",")[1]!),c=>c.charCodeAt(0));if(bytes.length>4*1024*1024)throw Error("字形蒙版超过4MiB预算");const glyphMask=await vectorGlyphMaskFromPng(bytes,source);
   if(!live.current||authority.current!==frozenPlan)throw Error("文字草稿已变化，迟到蒙版已丢弃");onChange(patchVectorTextItem(frozenPlan,id,{glyphMask}));
 };
 return <details className="vr-advanced vr-text"><summary>文字恢复（海报） <InfoTip label="文字恢复（海报）说明">先校对正文和本机字体，再用独立字形蒙版移除旧字。只支持可确认的纯色字底；艺术字、复杂底图及透视文字保留原像素。 本区修改在下次整图重建时采用；局部重算沿用所选候选的文字。</InfoTip></summary>
 <div className="vr-tool-row"><button className="btn sm" disabled={frozen||busy||!!editing||!!plan?.items.length} onClick={onAnalyze}>识别原图文字</button><button className="btn sm" disabled={frozen||busy||!!editing||(plan?.items.length??0)>=24} onClick={add}>手动添加文字</button></div>
 {plan&&<><label className="vr-check"><input type="checkbox" checked={plan.enabled} disabled={frozen||busy||!!editing} onChange={e=>onChange({...plan,enabled:e.target.checked})}/>整图重建时恢复已确认文字</label>
 {plan.items.length>0&&<PopSelect title="选择文字" disabled={frozen||busy||!!editing} value={item?.text.id??""} options={plan.items.map(i=>({value:i.text.id,label:i.text.confirmedText||i.text.id,icon:<IcVector size={14}/>}))} onChange={setSelected}/>}</>}
 {item&&plan&&<fieldset disabled={frozen||busy||!!editing}>
 <div className="vr-tool-row"><button className="btn sm" onClick={()=>{const [x,y,width,height]=item.text.sourceBox;onLocate({x,y,width,height});}}>定位原字</button><button className="btn sm" onClick={()=>onChange({...plan,items:plan.items.filter(i=>i.text.id!==item.text.id)})}>删除条目</button></div>
 <label className="vr-check"><input type="checkbox" checked={item.text.mode==="editable"} onChange={e=>change({text:{mode:e.target.checked?"editable":"raster-preserved"}})}/>恢复为可编辑文字</label>
 <label>正文<textarea className="input sm" aria-label="恢复文字正文" value={item.text.confirmedText} maxLength={4096} onChange={e=>change({text:{confirmedText:e.target.value}})}/></label>
 <label className="vr-check"><input type="checkbox" checked={item.text.confirmed} onChange={e=>change({text:{confirmed:e.target.checked}})}/>已逐字校对正文</label>
 <button className="btn sm" onClick={()=>void action(async()=>{const c=new AbortController();ctrl.current=c;try{const v=await loadFonts(c.signal);c.signal.throwIfAborted();if(live.current)setFonts(v);}finally{if(ctrl.current===c)ctrl.current=null;}})}>读取本机字体</button>
 <PopSelect title="文字字体" value={item.text.fontPostScriptName} options={fonts.map(f=>({value:f.postScriptName,label:f.label||f.family,icon:<IcVector size={14}/>}))} onChange={v=>change({text:{fontPostScriptName:v,fontFamily:fonts.find(f=>f.postScriptName===v)?.family}})}/>
 <span className="vr-context-help"><InfoTip label="参数说明">{item.text.fontPostScriptName||"尚未选择本机字体"}{item.fontHash?" · 已保存字体内容指纹":""}</InfoTip></span>
 <label className="vr-check"><input type="checkbox" checked={item.text.fontConfirmed&&item.fontLicenseConfirmed} onChange={e=>change({text:{fontConfirmed:e.target.checked},fontLicenseConfirmed:e.target.checked})}/>已检查字体效果并确认本次用途有使用权限</label>
 <div className="vr-tool-row"><button className="btn sm" onClick={openMask}>手绘字形蒙版</button><button className="btn sm" onClick={()=>input.current?.click()}>导入字形蒙版</button></div>
 <input ref={input} hidden type="file" accept="image/png" aria-label="导入字形蒙版PNG" onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(!file)return;void action(async()=>{if(file.size>4*1024*1024)throw Error("蒙版超过4MiB");const frozenPlan=authority.current,id=item.text.id;if(!frozenPlan)return;const glyphMask=await vectorGlyphMaskFromPng(new Uint8Array(await file.arrayBuffer()),source);if(!live.current||authority.current!==frozenPlan)throw Error("文字草稿已变化，迟到导入已丢弃");onChange(patchVectorTextItem(frozenPlan,id,{glyphMask}));});}}/>
 {item.glyphMask&&<img className="vr-text-mask-preview" src={item.glyphMask.src} alt="独立字形蒙版：白色移除旧字，黑色保留"/>}
 <label className="vr-check"><input type="checkbox" checked={item.maskConfirmed} disabled={!item.glyphMask} onChange={e=>change({maskConfirmed:e.target.checked})}/>蒙版只覆盖原字形，未夹带图形或装饰</label>
 <label>原字下方背景<input className="input sm" aria-label="原字背景色" value={backgroundDraft??item.background} onChange={e=>{setBackgroundEdit({id:item.text.id,value:e.target.value});if(item.backgroundConfirmed)change({backgroundConfirmed:false});}} onBlur={commitBackground} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}/></label>
 <label className="vr-check"><input type="checkbox" checked={item.backgroundConfirmed} disabled={backgroundDraft!==null} onChange={e=>change({backgroundConfirmed:e.target.checked})}/>已确认字形下是此纯色背景（原生侧复核）</label>
 <details><summary>字框与排字参数（原图像素） <InfoTip label="字框与排字参数（原图像素）说明">修改原字框会清除字形蒙版。排字矩阵仅改变新文字；保留原字与蒙版定位。</InfoTip></summary>
 {(["x","y","宽","高"] as const).map((name,index)=><label key={name}>原字框{name}<NumberInput className="input sm" aria-label={`原字框${name}`} value={item.text.sourceBox[index]} min={0} max={index%2===0?source.width:source.height} onChange={e=>{const box=[...item.text.sourceBox] as [number,number,number,number];box[index]=Number(e.target.value);if(box[2]<1||box[3]<1||box[0]+box[2]>source.width||box[1]+box[3]>source.height)return;const [x,y,w,h]=box;change({text:{sourceBox:box,sourcePolygon:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]}});}}/></label>)}
 {(["fontSizePx","lineHeightPx","letterSpacingPx","baselinePx"] as const).map(key=><label key={key}>{{fontSizePx:"字号",lineHeightPx:"行高",letterSpacingPx:"字距",baselinePx:"基线"}[key]}<NumberInput className="input sm" aria-label={key} value={item.text[key]} onChange={e=>{const v=Number(e.target.value);if((key==="fontSizePx"||key==="lineHeightPx")&&v<=0)return;change({text:{[key]:v}});}}/></label>)}
 <label>文字颜色<input type="color" aria-label="文字颜色" value={item.text.color} onChange={e=>change({text:{color:e.target.value}})}/></label>
 <PopSelect title="文字对齐" value={item.text.align} options={[{value:"left",label:"左对齐",icon:<IcVector size={14}/>},{value:"center",label:"居中",icon:<IcVector size={14}/>},{value:"right",label:"右对齐",icon:<IcVector size={14}/>}]} onChange={v=>change({text:{align:v as PosterText["align"]}})}/>
 {item.text.transform.map((v,index)=><label key={index}>排字矩阵{["a","b","c","d","横移","纵移"][index]}<NumberInput className="input sm" aria-label={`排字矩阵${index}`} value={v} step={0.1} onChange={e=>{const matrix=[...item.text.transform] as PosterText["transform"];matrix[index]=Number(e.target.value);if(Math.abs(matrix[0]*matrix[3]-matrix[1]*matrix[2])<1e-6)return;change({text:{transform:matrix}});}}/></label>)}
 </details></fieldset>}
 {busy&&<button className="btn sm" onClick={()=>ctrl.current?.abort()}>取消字体读取</button>}
 {error&&<ErrorNotice message={error} onClose={()=>setError("")}/>}
 {editing&&item&&createPortal(<div className="vr-text-mask-dialog"><Suspense fallback={<p>加载字形编辑器…</p>}><PrecisionCutout manualOnly src={source.src} item={{id:editing.id,name:"独立字形（白色移除旧字）",role:"text",box:[editing.box[0]/source.width,editing.box[1]/source.height,editing.box[2]/source.width,editing.box[3]/source.height],cutout:editing.cutout}} onClose={()=>setEditing(null)} onSave={png=>void action(()=>saveMask(png,editing.box))}/></Suspense></div>,document.body)}
 </details>;
}
