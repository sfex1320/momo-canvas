import {useEffect,useMemo,useRef,useState, type PointerEvent,type ReactNode} from 'react';
import type {QuickElementItem,QuickElementJob} from '../../../core/types';
import {layerRect} from '../../../core/layerGeometry';
import {partsAssemblyTexts,partTextLayerId} from '../../../core/partsAssembly';
import {Thumb} from '../../../ui/Thumb';
import {PopSelect} from '../../../ui/PopSelect';
import {IcEye,IcEyeOff,IcFit,IcExpand,IcUndo,IcRefresh,IcLock,IcVector,IcLayers,IcChevronD} from '../../../ui/icons';

type Config = NonNullable<QuickElementJob['assembly']>;
type LayerActions={rows:QuickElementItem[];eye:(id:string,alt:boolean)=>void;reorder:(id:string,before:string,after?:boolean)=>void;pointer:(event:PointerEvent<HTMLDivElement>)=>void;finish:(event:PointerEvent<HTMLDivElement>)=>void};
type Drag = {id:string;pointer:number;x:number;y:number;active:boolean;before?:string;after?:boolean};
const fits=[{value:'contain',label:'等比居中',icon:<IcFit size={14}/>},{value:'stretch',label:'拉伸贴合',icon:<IcExpand size={14}/>}];
/** 显示顺序与 PSD 一致：顶部是最上层；更改层序不改构件数组或重绘指纹。 */
export function AssemblyLayers({job,items,size,selectedId,busy,onSelect,onPatchItem,onConfig,onRedraw,onVector,canVector}: {
  job:QuickElementJob;items:QuickElementItem[];size:{width:number;height:number};selectedId:string;busy:boolean;
  onSelect:(id:string)=>void;onPatchItem:(id:string,patch:Partial<QuickElementItem>)=>void;onConfig:(patch:Partial<Config>)=>void;
  onRedraw:(id:string)=>void;onVector:(id:string)=>void;canVector:(id:string)=>boolean;
}) {
  const callbacks=useRef({onSelect,onConfig,onPatchItem,onRedraw,onVector,canVector});callbacks.current={onSelect,onConfig,onPatchItem,onRedraw,onVector,canVector};
  const actions=useRef<LayerActions|null>(null);
  const rowCache=useRef(new Map<string,{key:unknown[];node:ReactNode}>());
  const list=useRef<HTMLDivElement>(null),hold=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),drag=useRef<Drag|null>(null);
  const suppressClick=useRef(false),solo=useRef<{id:string;hidden:string[]}|null>(null);
  const [insert,setInsert]=useState<{id:string;after:boolean}|null>(null),[dragged,setDragged]=useState('');
  const [expanded,setExpanded]=useState<Set<string>>(()=>new Set());
  const rows=[...items].reverse(),hidden=new Set(job.assembly?.hidden??[]);
  const textsById=useMemo(()=>new Map(items.map(item=>[item.id,partsAssemblyTexts(job,item)])),[job,items]);
  const cancel=()=>{clearTimeout(hold.current);hold.current=undefined;drag.current=null;setDragged('');setInsert(null);};
  useEffect(()=>()=>clearTimeout(hold.current),[]);
  useEffect(()=>{const ids=new Set(items.map(i=>i.id));for(const id of rowCache.current.keys())if(!ids.has(id))rowCache.current.delete(id);},[items]);
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&drag.current){e.preventDefault();e.stopPropagation();cancel();}};
    window.addEventListener('keydown',key,true);return()=>window.removeEventListener('keydown',key,true);
  },[]);
  useEffect(()=>{
    const row=Array.from(list.current?.querySelectorAll<HTMLElement>('[data-layer-id],[data-layer-child]')??[]).find(el=>(el.dataset.layerChild??el.dataset.layerId)===selectedId);
    if(!row)return;const viewport=row.closest('.qe-controls'),r=row.getBoundingClientRect(),v=viewport?.getBoundingClientRect();
    if(v&&(r.top<v.top||r.bottom>v.bottom))row.scrollIntoView({block:'nearest',behavior:'instant'});
  },[selectedId]);
  const order=()=>{const ids=job.items.map(i=>i.id),known=new Set(ids);return [...new Set([...(job.assembly?.order??[]).filter(id=>known.has(id)),...ids])];};
  const reorder=(id:string,before:string,after=false)=>{
    if(id===before)return;const display=order().reverse(),next=display.filter(i=>i!==id),index=next.indexOf(before);
    if(index<0)return;next.splice(index+(after?1:0),0,id);callbacks.current.onConfig({order:next.reverse()});
  };
  const pointer=(event:PointerEvent<HTMLDivElement>)=>{
    const d=drag.current;if(!d||d.pointer!==event.pointerId)return;
    if(!d.active){if(Math.hypot(event.clientX-d.x,event.clientY-d.y)>5)cancel();return;}
    event.preventDefault();const candidates=Array.from(list.current?.querySelectorAll<HTMLElement>('[data-layer-id]')??[]);
    const target=candidates.find(row=>{const r=row.getBoundingClientRect();return event.clientY>=r.top&&event.clientY<=r.bottom;})??(event.clientY<(candidates[0]?.getBoundingClientRect().top??0)?candidates[0]:candidates[candidates.length-1]);
    if(!target)return;const r=target.getBoundingClientRect();d.before=target.dataset.layerId;d.after=event.clientY>r.top+r.height/2;
    setInsert(old=>old&&old.id===d.before&&old.after===d.after?old:{id:d.before!,after:!!d.after});
  };
  const finish=(e:PointerEvent<HTMLDivElement>)=>{const d=drag.current;if(!d||e.pointerId!==d.pointer)return;
    if(d.active){suppressClick.current=true;if(d.before)reorder(d.id,d.before,d.after);}cancel();
    if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const eye=(id:string,alt:boolean)=>{
    if(alt){
      const only=(target:string)=>!hidden.has(target)&&job.items.every(i=>i.id===target||hidden.has(i.id));
      if(solo.current?.id===id&&only(id)){callbacks.current.onConfig({hidden:solo.current.hidden});solo.current=null;}
      else{solo.current={id,hidden:solo.current&&only(solo.current.id)?solo.current.hidden:[...hidden]};callbacks.current.onConfig({hidden:[...hidden].filter(v=>!job.items.some(i=>i.id===v)).concat(job.items.filter(i=>i.id!==id).map(i=>i.id))});}
    }else{solo.current=null;callbacks.current.onConfig({hidden:hidden.has(id)?[...hidden].filter(i=>i!==id):[...hidden,id]});}
  };
  actions.current={rows,eye,reorder,pointer,finish};
  return <div className="qe-layers" ref={list} role="list" aria-label="组装部件清单">
    <div className="qe-layers-heading"><span><IcLayers size={14}/>图层 <small>{items.length}</small></span><small>长按拖动 · Alt ↑↓ 调序</small></div>
    {rows.map(item=>{const p=item.placement!,r=item.result!,rect=layerRect(p.box,size.width,size.height),ratio=r.width/rect.width,isHidden=hidden.has(item.id),texts=textsById.get(item.id)!,open=expanded.has(item.id);
      // 选层只更新原/新焦点行；回调通过 ref 读取最新历史入口，避免缓存旧草稿闭包。
      const focus=selectedId===item.id||selectedId.startsWith(item.id+'::text::')?selectedId:'',capable=callbacks.current.canVector(item.id),key=[item.name,r,p,size.width,size.height,busy,focus,open,dragged===item.id,insert?.id===item.id?insert.after:undefined,capable,isHidden,job.assembly?.warnings?.[item.id],...texts.flatMap(layer=>[layer.src,layer.text.id,layer.text.confirmedText,hidden.has(partTextLayerId(item.id,layer.text.id))])],cached=rowCache.current.get(item.id);
      if(cached&&key.length===cached.key.length&&key.every((v,n)=>Object.is(v,cached.key[n])))return cached.node;
      const content=<div key={item.id} role="listitem" tabIndex={0} data-layer-id={item.id} aria-label={`图层：${item.name}`} aria-current={selectedId===item.id?'true':undefined}
        className={`qe-layer${selectedId===item.id?' on':''}${isHidden?' is-hidden':''}${dragged===item.id?' is-dragging':''}${insert?.id===item.id?insert.after?' insert-after':' insert-before':''}`}
        onClick={()=>{if(suppressClick.current){suppressClick.current=false;return;}callbacks.current.onSelect(item.id);}}
        onKeyDown={e=>{if(busy)return;if(e.altKey&&(e.key==='ArrowUp'||e.key==='ArrowDown')){e.preventDefault();e.stopPropagation();const rows=actions.current!.rows,index=rows.findIndex(i=>i.id===item.id),target=rows[index+(e.key==='ArrowUp'?-1:1)];if(target)actions.current!.reorder(item.id,target.id,e.key==='ArrowDown');}
          else if((e.key==='Enter'||e.key===' ')&&e.target===e.currentTarget){e.preventDefault();callbacks.current.onSelect(item.id);}}}>
        <div className="qe-layer-main" onPointerDown={e=>{
          if(busy||e.button!==0||(e.target as Element).closest('[data-layer-control]'))return;
          cancel();suppressClick.current=false;callbacks.current.onSelect(item.id);drag.current={id:item.id,pointer:e.pointerId,x:e.clientX,y:e.clientY,active:false};
          const el=e.currentTarget;el.setPointerCapture(e.pointerId);hold.current=setTimeout(()=>{if(drag.current){drag.current.active=true;setDragged(item.id);}},200);
        }} onPointerMove={e=>actions.current!.pointer(e)} onPointerUp={e=>actions.current!.finish(e)} onPointerCancel={cancel} onLostPointerCapture={()=>{if(drag.current)cancel();}}>
          <button type="button" className="icon-btn qe-layer-eye" data-layer-control disabled={busy} aria-pressed={!isHidden} aria-label={`${isHidden?'显示':'隐藏'}图层：${item.name}`} title="单击切换显示；Alt 单击只看此层，再次恢复" onClick={e=>{e.stopPropagation();actions.current!.eye(item.id,e.altKey);}}>{isHidden?<IcEyeOff size={16}/>:<IcEye size={16}/>}</button>
          {!!texts.length&&<button type="button" className="icon-btn qe-layer-toggle" data-layer-control aria-expanded={open} aria-label={`${open?'收起':'展开'}图层组：${item.name}`} onClick={e=>{e.stopPropagation();setExpanded(old=>{const next=new Set(old);if(next.has(item.id))next.delete(item.id);else next.add(item.id);return next;});}}><IcChevronD size={14}/></button>}
          <Thumb src={r.src} className="qe-layer-thumb" alt={item.name}/>
          <button type="button" className="qe-task-name" title={item.name}>{item.name}</button>
          {p.deviation>.03&&<span className="qe-deviation" title="相对总稿的比例偏差">{(p.deviation*100).toFixed(1)}%</span>}
        </div>
        <div className="qe-layer-tools" onClick={e=>e.stopPropagation()}>
          <PopSelect value={p.fit} options={fits} triggerIcon disabled={busy} aria-label={`贴合方式：${item.name}`} onChange={v=>callbacks.current.onPatchItem(item.id,{placement:{...p,fit:v as 'contain'|'stretch',manual:false}})}/>
          <button type="button" className="icon-btn" disabled={busy} title="重置位置" aria-label={`重置位置：${item.name}`} onClick={()=>callbacks.current.onPatchItem(item.id,{placement:undefined})}><IcUndo size={14}/></button>
          <button type="button" className="icon-btn" disabled={busy} title="重绘本件" aria-label={`重绘本件：${item.name}`} onClick={()=>callbacks.current.onRedraw(item.id)}><IcRefresh size={14}/></button>
          <button type="button" className="icon-btn" disabled={busy||!capable} title="矢量化" aria-label={`矢量化：${item.name}`} onClick={()=>callbacks.current.onVector(item.id)}><IcVector size={14}/></button>
          <small className={ratio<1?'qe-enlarged':''} title={`有效像素比 ${ratio.toFixed(2)}${ratio<1?' · 会被放大':''}${p.manual?' · 已手动微调':''}`}>像素比 {ratio.toFixed(2)}{ratio<1?' ↑':''}</small>
        </div>
        {job.assembly?.warnings?.[item.id]&&<p className="qe-layer-warning qe-hint">{job.assembly.warnings[item.id]}</p>}
        {!!texts.length&&open&&<div className="qe-layer-children" role="group" aria-label={`子层：${item.name}`} onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
          {[...texts].reverse().map(layer=>{const id=partTextLayerId(item.id,layer.text.id),ownHidden=hidden.has(id),label=layer.text.confirmedText;
            return <div key={id} className={`qe-layer-child${selectedId===id?' on':''}${isHidden||ownHidden?' is-hidden':''}`} data-layer-child={id} onClick={()=>callbacks.current.onSelect(id)}>
              <button type="button" className="icon-btn qe-layer-eye" disabled={busy} aria-pressed={!ownHidden} aria-label={`${ownHidden?'显示':'隐藏'}文字：${label}`} title={isHidden?'所属构件已隐藏':'显示或隐藏本条文字'} onClick={e=>{e.stopPropagation();actions.current!.eye(id,false);}}>{ownHidden?<IcEyeOff size={14}/>:<IcEye size={14}/>}</button>
              <Thumb src={layer.src} className="qe-layer-thumb" alt={label}/><button type="button" className="qe-task-name" title={label}>{label}</button>
            </div>;
          })}
          <div className={`qe-layer-child${selectedId===item.id?' on':''}${isHidden?' is-hidden':''}`} data-layer-child={item.id}>
            <span className="qe-child-eye"><IcLock size={14}/></span><Thumb src={r.src} className="qe-layer-thumb" alt="底板"/><button type="button" className="qe-task-name" onClick={()=>callbacks.current.onSelect(item.id)}>底板</button>
          </div>
        </div>}
      </div>;rowCache.current.set(item.id,{key,node:content});return content;
    })}
    <div className="qe-layer qe-layer-background" role="listitem" aria-label="底色（固定）"><IcLock size={14}/><span className="qe-background-thumb" style={{backgroundColor:job.assembly?.background==='transparent'?'transparent':job.assembly?.backgroundColor}}/><span>底色</span><small>{job.assembly?.background==='transparent'?'透明':'取样底色'} · 固定</small></div>
  </div>;
}
