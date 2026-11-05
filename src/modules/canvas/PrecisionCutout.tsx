import { useEffect } from "react";
import {useBackgroundSession} from "../../core/backgroundSession";
import {beginTask,endTask,type RunEditor} from "../../core/runControl";
import {useBoard} from "../../core/stores/boardStore";
import {nodeMainImage} from "../../core/nodeImages";
import {pushError,useUi} from "../../core/stores/uiStore";
import { cropByRect, loadImg } from "../../core/maskCanvas";
import type { ElementItem } from "../../core/elementSplit";
import { productionRun } from "../../core/productionTools";
import { errMsg } from "../../core/utils";
import { createManualAlpha, paintManualAlpha } from "../../core/manualAlpha";
import {ErrorNotice} from '../../ui/ErrorNotice';

async function imagePixels(src: string, width?: number, height?: number): Promise<ImageData> {
  const image = await loadImg(src), canvas = document.createElement('canvas');
  canvas.width = width ?? image.naturalWidth; canvas.height = height ?? image.naturalHeight;
  const context = canvas.getContext('2d')!;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

/** 人工前景/背景标记与像素蒙版预览，确认后才用于图层导出。 */
export function PrecisionCutout({src,item,onSave,onClose,manualOnly=false,nodeId,editor,onReopen,reopenMode='refine'}:{nodeId?:string;editor?:RunEditor;onReopen?:()=>void;reopenMode?:'refine'|'extract';src:string;item:ElementItem;onSave:(png:string)=>void;onClose:()=>void;manualOnly?:boolean}) {
  const {useState,useRef,sessionId}=useBackgroundSession(`precision:${nodeId??"qa"}:${item.id}:${src}`);
  const [crop,setCrop]=useState(""),[result,setResult]=useState(item.cutout??""),[keep,setKeep]=useState(true),[brush,setBrush]=useState(18),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const [manual,setManual]=useState(manualOnly),[manualReady,setManualReady]=useState(false);
  const canvas=useRef<HTMLCanvasElement>(null),ctrl=useRef<AbortController|null>(null),last=useRef<[number,number]|null>(null);
  const preview=useRef<HTMLCanvasElement>(null),manualPixels=useRef<{source:ImageData;target:ImageData;initial:Uint8ClampedArray}|null>(null);
  useEffect(()=>{let live=true;last.current=null;void cropByRect(src,{x:item.box[0],y:item.box[1],w:item.box[2],h:item.box[3]}).then(c=>{if(live){setCrop(c.dataUrl);const el=canvas.current;if(el){el.width=c.w;el.height=c.h;}}}).catch(e=>{if(live)setError(errMsg(e));});return()=>{live=false;};},[src,item.id,item.cutout,manualOnly]);
  useEffect(()=>{
    if(!manual||!crop)return;
    let live=true;setManualReady(false);manualPixels.current=null;
    void (async()=>{
      const source=await imagePixels(crop),current=result?await imagePixels(result,source.width,source.height):undefined;
      if(!live)return;
      const edited=createManualAlpha(source,current),target=new ImageData(edited.width,edited.height);
      target.data.set(edited.data);manualPixels.current={source,target,initial:new Uint8ClampedArray(target.data)};
      const el=preview.current;if(!el)return;el.width=source.width;el.height=source.height;el.getContext('2d')!.putImageData(target,0,0);setManualReady(true);
    })().catch(error=>{if(live)setError(errMsg(error));});
    return()=>{live=false;manualPixels.current=null;last.current=null;};
  },[manual,crop,result]);
  const changeMode=(next:boolean)=>{if(busy||manual===next||manualOnly&&!next)return;if(manual&&manualReady&&preview.current)setResult(preview.current.toDataURL('image/png'));canvas.current?.getContext('2d')?.clearRect(0,0,canvas.current.width,canvas.current.height);setError('');setManual(next);last.current=null;};
  const clear=()=>{const el=canvas.current;el?.getContext('2d')?.clearRect(0,0,el.width,el.height);const pixels=manualPixels.current;if(manual&&pixels){pixels.target.data.set(pixels.initial);preview.current?.getContext('2d')?.putImageData(pixels.target,0,0);}};
  const draw=(event:React.PointerEvent<HTMLCanvasElement>)=>{if(!last.current||busy||(manual&&!manualReady))return;const el=event.currentTarget,r=el.getBoundingClientRect(),p:[number,number]=[(event.clientX-r.left)*el.width/r.width,(event.clientY-r.top)*el.height/r.height],ctx=el.getContext("2d")!;ctx.strokeStyle=keep?"#00ff00":"#ff0000";ctx.lineWidth=brush*el.width/r.width;ctx.lineCap="round";ctx.beginPath();ctx.moveTo(...last.current);ctx.lineTo(...p);ctx.stroke();if(manual&&manualPixels.current){const {source,target}=manualPixels.current;paintManualAlpha(target,source,last.current,p,ctx.lineWidth/2,keep);preview.current?.getContext('2d')?.putImageData(target,0,0);}last.current=p;};
  const run=async(op:"segment"|"semantic")=>{if(!crop||ctrl.current)return;const state=useBoard.getState(),boardId=state.activeId,hostSrc=nodeMainImage(state.nodes.find(n=>n.id===nodeId));
    const reopen=nodeId&&(editor==='quick'||editor==='poster')?()=>useUi.setState({precisionNavigation:{nodeId,itemId:item.id,src,mode:reopenMode}}):onReopen;
    const id=`precision:${nodeId??item.id}`,signal=beginTask(id,'精细蒙版',{nodeId,boardId,editor,sessionId,reopen,progress:'精细蒙版计算中'}),c=new AbortController(),stop=()=>c.abort();signal.addEventListener('abort',stop);
    const current=()=>{if(!nodeId)return true;const s=useBoard.getState(),node=(s.activeId===boardId?s.nodes:s.boards[boardId]?.nodes)?.find(n=>n.id===nodeId);if(!node||nodeMainImage(node)!==hostSrc)return false;const data=node.data as {quickElementJob?:{items:{id:string;result?:{src:string}}[]};posterDraft?:{layers:{id:string;src:string}[]}};return editor==="quick"?data.quickElementJob?.items.find(i=>i.id===item.id)?.result?.src===src:editor==="poster"?data.posterDraft?.layers.find(l=>l.id===item.id)?.src===src:true;};const unsubscribe=useBoard.subscribe(()=>{if(!current())c.abort();});ctrl.current=c;setBusy(true);setError("");try{const v=await productionRun<{png:string}>({op,image:crop,initial:result||undefined,marks:canvas.current?.toDataURL()},c.signal);c.signal.throwIfAborted();if(!current())throw new DOMException("图层已变化","AbortError");setResult(v.png);}catch(e){endTask(id,signal,{error:errMsg(e),cancelled:c.signal.aborted});if(!c.signal.aborted){setError(errMsg(e));pushError("精细蒙版",errMsg(e));}}finally{unsubscribe();signal.removeEventListener("abort",stop);endTask(id,signal,{cancelled:c.signal.aborted});ctrl.current=null;setBusy(false);}};
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!document.querySelector(".pop-layer")){e.preventDefault();e.stopPropagation();onClose();}};window.addEventListener("keydown",key,true);return()=>window.removeEventListener("keydown",key,true);},[onClose]);
  return <div onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}} className="design-overlay" style={{zIndex:1500}}><section data-precision-node={nodeId} className="design-dialog" role="dialog" aria-modal="true" aria-label="精细蒙版"><header><b>精细蒙版 · {item.name}</b><button className="btn sm" onClick={onClose}>关闭</button></header>
    <p>{manual?'直接修改透明度，绿色恢复原图可用部分，红色擦为透明。':'绿色涂保留主体，红色涂删除背景；计算后检查右侧。'}保留原始颜色。</p><div style={{display:"flex",gap:8,flexWrap:'wrap',alignItems:'center'}}>{!manualOnly&&<button className={`btn ${!manual?'primary':''}`} disabled={busy} aria-pressed={!manual} onClick={()=>changeMode(false)}>标记精修</button>}<button className={`btn ${manual?'primary':''}`} disabled={busy} aria-pressed={manual} onClick={()=>changeMode(true)}>直接手绘</button><button className={`btn ${keep?"primary":""}`} onClick={()=>setKeep(true)}>保留笔</button><button className={`btn ${!keep?"primary":""}`} onClick={()=>setKeep(false)}>删除笔</button><label>笔刷<input style={{backgroundSize: `${Math.max(0, Math.min(100, (Number(brush) - Number(2)) / (Number(80) - Number(2) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}} type="range" min={2} max={80} value={brush} onChange={e=>setBrush(+e.target.value)}/></label><button className="btn" disabled={busy||(manual&&!manualReady)} onClick={clear}>{manual?'重置手绘':'清除标记'}</button></div>
    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,alignItems:"start"}}><div style={{position:"relative"}}>{crop&&<img src={crop} alt="标记前景和背景" style={{width:"100%",display:"block"}}/>}<canvas ref={canvas} style={{position:"absolute",inset:0,width:"100%",height:"100%",touchAction:"none",cursor:"crosshair"}} onPointerDown={e=>{if(busy||(manual&&!manualReady))return;e.currentTarget.setPointerCapture(e.pointerId);const r=e.currentTarget.getBoundingClientRect();last.current=[(e.clientX-r.left)*e.currentTarget.width/r.width,(e.clientY-r.top)*e.currentTarget.height/r.height];draw(e);}} onPointerMove={draw} onPointerUp={()=>{last.current=null;}} onPointerCancel={()=>{last.current=null;}}/></div><div style={{background:"repeating-conic-gradient(var(--bg-canvas) 0 25%,var(--panel-solid) 0 50%) 0/20px 20px"}}>{manual?<canvas ref={preview} aria-label="手绘透明蒙版预览" style={{width:'100%',display:manualReady?'block':'none'}}/>:result&&<img src={result} alt="透明蒙版预览" style={{width:"100%"}}/>}</div></div>
    {error&&<ErrorNotice className="dialog-error" message={error} onClose={()=>setError('')}/>}<footer>{busy?<button className="btn" onClick={()=>ctrl.current?.abort()}>停止计算</button>:!manual&&!manualOnly&&<><button className="btn" disabled={!crop} onClick={()=>void run("segment")}>按标记精修</button><details><summary>自动初稿</summary><p>可能误删浅色印花。先生成初稿，再用保留笔和删除笔校正。</p><button className="btn" disabled={!crop} title="首次使用下载约 5MB U2NetP；已有结果会被初稿替换" onClick={()=>void run("semantic")}>生成初稿</button></details></>}<button className="btn primary" disabled={busy||(manual?!manualReady:!result)} onClick={()=>{const png=manual?preview.current?.toDataURL('image/png'):result;if(png){onSave(png);onClose();}}}>应用蒙版</button></footer>
  </section></div>;
}
