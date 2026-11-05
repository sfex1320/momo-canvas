import {imageDims} from '../../../core/imageInfo';
import {transformSceneLayer} from '../../../core/sceneComposite/transform';
import {useSceneViewport} from './useSceneViewport';
import {validSceneContour,validSceneHoles} from '../../../core/sceneComposite/analysis';
// @refresh reset
import {useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {SceneCompositeData,SceneInput,SceneLayer,ScenePoint,SceneQuad,SceneRegion,SceneStroke} from '../../../core/types';
import {useBoard} from '../../../core/stores/boardStore';
import {useAssets} from '../../../core/stores/assetStore';
import {toast} from '../../../core/stores/uiStore';
import {assetUrl} from '../../../core/services/assetFiles';
import {IcEye,IcEyeOff} from '../../../ui/icons';
import {ModelPicker} from '../../../ui/ModelPicker';
import {NumberInput} from '../../../ui/NumberInput';
import {getNativeDragAsset} from '../../assets/dragState';
import {createSceneLayer,normalizeScene,sceneSignature} from '../../../core/sceneComposite/state';
import {sceneInputKey} from '../../../core/sceneComposite/bindings';
import {placeSceneLayer,deleteSceneRegion,pointOnSceneRegion} from '../../../core/sceneComposite/editing';
import {mapQuad,samplePath,validateMesh} from '../../../core/sceneComposite/geometry';
import {upgradeScenePerspective,analyzeScene,refineSceneSurface,importSceneFile,patchScene,runSceneComposite,saveSceneOutput,spawnSceneGeneration,stopScene,disconnectSceneInput} from '../../../core/sceneComposite/runtime';
import {backgroundLayout,effectiveBackgroundSrc,backgroundSourceKey,sceneBackgrounds} from '../../../core/sceneComposite/background';
import {fitFreeSceneLayer,tileScenePlane,fitScenePlane} from '../../../core/sceneComposite/surface';
import {sharedSceneEdges,updateSceneSurface,wrapSceneArtwork} from '../../../core/sceneComposite/continuity';
import {useResolvedScene,useScenePreview,sceneUiError} from './useScenePreview';
import {useSceneOrder} from './useSceneOrder';
import {SceneSurfaces,ScenePlanePicker,SCENE_LAYER_DRAG} from './SceneSurfaces';
import {SceneGeometry} from './SceneGeometry';
import {SceneBrush} from './SceneBrush';
import './sceneComposite.css';

type Tool='move'|'transform'|'surface'|'region'|'brush';
function Field({label,value,min,max,step=.01,onChange}:{label:string;value:number;min:number;max:number;step?:number;onChange:(v:number,done:boolean)=>void}){
  const [pending,setPending]=useState<number>();
  return <label className="sc-field"><span>{label}</span><NumberInput className="input sm" value={pending??value} min={min} max={max} step={step}
    onChange={e=>{const v=Number(e.target.value);if(e.target.value!==''&&Number.isFinite(v)){setPending(v);if(v>=min&&v<=max)onChange(v,false);}}}
    onBlur={()=>{if(pending!==undefined)onChange(Math.max(min,Math.min(max,pending)),true);setPending(undefined);}}/></label>;
}
const Choice=({label,value,items,onChange}:{label:string;value:string;items:[string,string][];onChange:(v:string)=>void})=><div className="sc-field sc-choice"><span>{label}</span><div className="sc-segments" role="group" aria-label={label}>{items.map(([v,t])=><button key={v} aria-pressed={v===value} className={v===value?'on':''} onClick={()=>onChange(v)}>{t}</button>)}</div></div>;
function editableMesh(layer:SceneLayer,aspect:number){
  const curved=layer.mode==='path',cols=4,rows=curved?9:4,points:ScenePoint[]=[],uv:ScenePoint[]=[];
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){const u=x/(cols-1),v=y/(rows-1);
    if(curved){const s=samplePath(layer.path,v,aspect);points.push([s.left[0]*(1-u)+s.right[0]*u,s.left[1]*(1-u)+s.right[1]*u]);}
    else points.push(mapQuad(layer.quad,u,v));uv.push([u,v]);}
  const mesh={cols,rows,points,uv};validateMesh(mesh);return mesh;
}

export function SceneEditor({id,data,onClose}:{id:string;data:SceneCompositeData;onClose:()=>void}){
  const live=useResolvedScene(id,data),[draft,setDraft]=useState<{base:SceneCompositeData;value:SceneCompositeData}>();
  const current=draft?.base===live?draft.value:live;
  const [selectionTarget,setSelectionTarget]=useState<'layer'|'region'>();
  const [selectedId,setSelectedId]=useState<string>(),[regionId,setRegionId]=useState<string>(),[backgroundSelected,setBackgroundSelected]=useState<string>();
  const [tool,setTool]=useState<Tool>('move'),[marking,setMarking]=useState<string>(),[menu,setMenu]=useState<{x:number;y:number}>();
  const [panel,setPanel]=useState<'layer'|'region'|'output'>();
  const [viewportSize,setViewportSize]=useState({width:600,height:400});
  const [brushErase,setBrushErase]=useState(true),[brushSize,setBrushSize]=useState(30);
  const [sourceAspect,setSourceAspect]=useState(1),[holeIndex,setHoleIndex]=useState<number|null>(null);
  const editorRef=useRef<HTMLDivElement>(null),stageRef=useRef<HTMLDivElement>(null),viewportRef=useRef<HTMLDivElement>(null);
  const viewport=useSceneViewport(viewportRef);
  useEffect(()=>{void upgradeScenePerspective(id);},[id]);
  const canUndo=useBoard(s=>s.canUndo),canRedo=useBoard(s=>s.canRedo);
  const selected=current.layers.find(l=>l.id===selectedId),region=current.regions.find(r=>r.id===regionId);
  const preview=useScenePreview(current,{maxEdge:draft?512:1200,delay:draft?16:80}),aspect=preview.aspect;
  const paintingSource=tool==='brush'&&!!selected;
  const sourceData=useMemo(()=>normalizeScene({background:paintingSource?selected?.source:undefined,layers:[],regions:[],
    backgroundStrokes:paintingSource?selected?.strokes.filter(s=>s.space==='source'):[]}),[paintingSource,selected?.source,selected?.strokes]);
  const sourcePreview=useScenePreview(sourceData,{maxEdge:draft?512:1200,delay:40});
  const backgrounds=sceneBackgrounds(current);
  const draftPending=useRef(false);
  const commit=(patch:Partial<SceneCompositeData>)=>{draftPending.current=false;setDraft(undefined);patchScene(id,patch);};
  useEffect(()=>{const el=viewportRef.current;if(!el)return;const observer=new ResizeObserver(()=>setViewportSize({width:Math.max(1,el.clientWidth-48),height:Math.max(1,el.clientHeight-48)}));observer.observe(el);return()=>observer.disconnect();},[]);
  const clear=()=>{setPanel(undefined);if(tool==='transform')return;setSelectionTarget(undefined);setSelectedId(undefined);setRegionId(undefined);setBackgroundSelected(undefined);setMenu(undefined);setMarking(undefined);setTool('move');};
  const chooseLayer=(l:SceneLayer)=>{if(tool==='transform')return;setPanel('layer');setSelectionTarget('layer');setSelectedId(l.id);setRegionId(undefined);setBackgroundSelected(undefined);setTool('move');setMenu(undefined);};
  const chooseRegion=(r?:SceneRegion)=>{setPanel(undefined);if(tool==='transform')return;setSelectionTarget(r?'region':undefined);setRegionId(r?.id);setHoleIndex(null);setBackgroundSelected(undefined);setMenu(undefined);};
  const layerUpdate=(l:SceneLayer,done:boolean)=>{const layers=current.layers.map(v=>v.id===l.id?l:v);if(done)commit({layers});else {draftPending.current=true;setDraft({base:live,value:{...current,layers}});}};
  const updateSelected=(patch:Partial<SceneLayer>,done=true)=>{if(selected)layerUpdate({...selected,...patch},done);};
  const beginTransform=(layer:SceneLayer)=>{if(tool==='transform')return;chooseLayer(layer);if(layer.mode==='free')layerUpdate({...layer,mode:'plane'},true);setTool('transform');setPanel(undefined);};
  const extract=(layer:SceneLayer)=>{chooseLayer(layer);layerUpdate({...layer,regionId:undefined,surfacePatches:undefined,manual:true},true);setTool('transform');};
  const finishEdit=()=>{if(draft&&draftPending.current)commit({layers:current.layers,regions:current.regions});setTool('move');setMenu(undefined);};
  const history=(redo=false)=>{draftPending.current=false;setDraft(undefined);setMenu(undefined);setMarking(undefined);useBoard.getState()[redo?'redo':'undo']();};
  const numericTransform=(values:Parameters<typeof transformSceneLayer>[3],done=true)=>{if(!selected)return;try{layerUpdate(transformSceneLayer(selected,current.regions.find(r=>r.id===selected.regionId),aspect,values),done);}catch(e){toast(sceneUiError(e),'err');}};
  const regionUpdate=(next:SceneRegion,done:boolean)=>{setSelectionTarget('region');try{if(!validSceneContour(next.polygon,true)||!validSceneHoles(next.holes,next.polygon,true))throw Error('轮廓不能交叉，孔洞须保持在区域内');const patch=updateSceneSurface(live.regions,live.layers,{...next,manual:true});
    if(done)commit(patch);else setDraft({base:live,value:{...current,...patch}});}catch(e){if(done)toast(sceneUiError(e),'err');}};
  useEffect(()=>{const src=selected?.source.src;if(!src)return;const img=new Image();img.onload=()=>setSourceAspect(img.naturalWidth/img.naturalHeight);img.src=src;return()=>{img.onload=null;};},[selected?.source.src]);
  useEffect(()=>{if(draft||!current.background)return;let cancelled=false;
    const candidates=current.layers.filter(l=>l.mode==='free'&&l.fill==='contain'&&!l.regionId);
    const effective=effectiveBackgroundSrc(current),sources=effective?[effective]:sceneBackgrounds(current).map(s=>s.src);
    if(candidates.length)void Promise.all([Promise.all(sources.map(imageDims)),Promise.all(candidates.map(l=>imageDims(l.source.src)))]).then(([backgrounds,sizes])=>{
      if(cancelled||backgrounds.some(d=>!d))return;const bg=backgroundLayout(backgrounds.map(d=>({width:d!.w,height:d!.h})),current.backgroundLayout);const fitted=new Map(candidates.map((l,i)=>[l.id,sizes[i]?fitFreeSceneLayer(l,sizes[i]!.w/sizes[i]!.h,bg.width/bg.height):l]));
      if(candidates.some(l=>fitted.get(l.id)!==l))commit({layers:current.layers.map(l=>fitted.get(l.id)??l)});
    });return()=>{cancelled=true;};
  },[current.layers,current.background?.src,current.fusedBackground?.src,current.extraBackgrounds,current.backgroundLayout,!!draft]);
  const changeFit=(mode:'contain'|'stretch'|'repeat',width?:number,done=true)=>{if(!selected)return;
    if(mode==='repeat'&&width!==undefined&&selected.fill==='repeat'){
      const scaleX=width*selected.repeat[0]/100;
      numericTransform({scaleX,...(selected.lockScale!==false?{scaleY:(selected.editScale?.[1]??1)*scaleX/(selected.editScale?.[0]??1)}:{})},done);return;
    }
    const target=region??current.regions.find(r=>r.id===selected.regionId);
    if(!target?.quad){if(mode==='repeat')toast('请先选择或划分要铺满的平面','err');else updateSelected({...fitFreeSceneLayer({...selected,fill:'contain'},sourceAspect,aspect),surfaceFit:mode});return;}
    const next=mode==='repeat'?tileScenePlane(selected,target,sourceAspect,aspect,width):fitScenePlane({...selected,preserveArtwork:mode==='contain',fill:'stretch'},target,sourceAspect,aspect);
    layerUpdate({...next,surfaceFit:mode},true);
  };
  const read=()=>{const n=useBoard.getState().nodes.find(n=>n.id===id);if(!n)throw Error('合成节点已关闭');return normalizeScene(n.data as SceneCompositeData);};
  const setBackgrounds=(items:SceneInput[])=>commit({background:items[0],extraBackgrounds:items.slice(1)});
  const dropPoint=(x:number,y:number):ScenePoint|undefined=>{const r=stageRef.current?.getBoundingClientRect();if(!r||x<r.left||x>r.right||y<r.top||y>r.bottom)return;return[(x-r.left)/r.width,(y-r.top)/r.height];};
  const place=(l:SceneLayer,p:ScenePoint)=>{if(region&&pointOnSceneRegion(region,p)){setSelectedId(l.id);applyToSurface(region,l.id);return;}layerUpdate(placeSceneLayer(l,p),true);chooseLayer(l);};
  const addLayers=async(sources:SceneInput[],p:ScenePoint=[.5,.5])=>{
    const board=useBoard.getState().activeId,key=backgroundSourceKey(read()),target=region&&pointOnSceneRegion(region,p)?region:undefined;
    const prepared=await Promise.all(sources.map(async(s,i)=>{const ratio=await new Promise<number>(resolve=>{const img=new Image();img.onload=()=>resolve(img.naturalWidth/img.naturalHeight);img.onerror=()=>resolve(1);img.src=s.src;});
      const layer=createSceneLayer(s,ratio,aspect);return target?.quad?fitScenePlane(layer,target,ratio,aspect):target?.path?{...layer,mode:'path' as const,path:target.path,regionId:target.id,manual:true}:placeSceneLayer(layer,[Math.min(.9,p[0]+i*.025),Math.min(.9,p[1]+i*.025)]);}));
    if(useBoard.getState().activeId!==board||backgroundSourceKey(read())!==key)return;
    const now=read();commit({layers:[...now.layers,...prepared]});if(prepared.length){setSelectionTarget('layer');setSelectedId(prepared[prepared.length-1].id);if(target){setRegionId(target.id);setTool('surface');}else chooseLayer(prepared[prepared.length-1]);}
  };
  const drop=async(transfer:DataTransfer,role:'layer'|'background',p?:ScenePoint)=>{
    if(tool==='transform')return;
    const layerId=transfer.getData(SCENE_LAYER_DRAG),existing=current.layers.find(l=>l.id===layerId);
    if(existing){if(p)place(existing,p);return;}
    const ids=(transfer.getData('momo/asset-id')||getNativeDragAsset()||'').split(',').filter(Boolean);
    const board=useBoard.getState().activeId;
    try{const sources=ids.length?ids.flatMap(key=>{const a=useAssets.getState().items.find(v=>v.id===key&&v.kind==='image');return a?[{src:assetUrl(a.path),label:a.name}]:[];}):
      await Promise.all(Array.from(transfer.files).filter(f=>f.type.startsWith('image/')).map(importSceneFile));
      if(useBoard.getState().activeId!==board||!sources.length)return;
      if(role==='background')setBackgrounds([...sceneBackgrounds(read()),...sources]);else await addLayers(sources,p);
    }catch(e){toast(sceneUiError(e),'err');}
  };
  const backgroundOrder=useSceneOrder(backgrounds,s=>s.src,setBackgrounds,'background');
  const layerOrder=useSceneOrder([...current.layers].reverse(),l=>l.id,ls=>commit({layers:[...ls].reverse()}),'layer',
    (l,t)=>{t.setData(SCENE_LAYER_DRAG,l.id);setSelectionTarget('layer');setSelectedId(l.id);setBackgroundSelected(undefined);},undefined,(l,x,y)=>{const p=dropPoint(x,y);if(!p)return false;place(l,p);return true;});
  const applyToSurface=(r:SceneRegion,lid=selectedId)=>{
    const l=current.layers.find(l=>l.id===lid);if(!l)return;
    if(!r.quad){if(r.path)layerUpdate({...l,mode:'path',path:r.path,regionId:r.id,manual:true},true);else toast('该区域还没有透视面，请先标四角','err');return;}
    const img=new Image(),board=useBoard.getState().activeId,key=backgroundSourceKey(read());
    img.onload=()=>{if(useBoard.getState().activeId!==board)return;const now=read(),fresh=now.layers.find(v=>v.id===lid),target=now.regions.find(v=>v.id===r.id);
      if(!fresh||!target||fresh.source.src!==l.source.src||backgroundSourceKey(now)!==key)return;
      commit({layers:now.layers.map(v=>v.id===lid?fitScenePlane(fresh,target,img.naturalWidth/img.naturalHeight,aspect):v)});setRegionId(r.id);setTool('surface');};
    img.onerror=()=>toast('素材读取失败','err');img.src=l.source.src;
  };
  const wrap=()=>{if(!selected||!region)return;const links=sharedSceneEdges(current.regions),ids=new Set([region.id]);let size=0;
    while(size!==ids.size){size=ids.size;for(const e of links)if((e.ai===1&&e.bi===3)||(e.ai===3&&e.bi===1)){if(ids.has(e.a))ids.add(e.b);if(ids.has(e.b))ids.add(e.a);}}
    try{layerUpdate(wrapSceneArtwork(selected,current.regions.filter(r=>ids.has(r.id)),sourceAspect,aspect),true);}catch(e){toast(sceneUiError(e),'err');}};
  const removeSelection=(preferLayer=false)=>{
    if(tool==='transform')return;
    if(region&&!preferLayer&&selectionTarget!=='layer'){commit(deleteSceneRegion(current,region.id));setRegionId(undefined);return;}
    if(selected?.source.nodeId){disconnectSceneInput(id,selected.source);clear();return;}
    if(backgroundSelected){const src=backgrounds.find(s=>s.src===backgroundSelected);if(src?.nodeId){disconnectSceneInput(id,src);clear();return;}}
    if(selected){commit({layers:current.layers.filter(l=>l.id!==selected.id),excludedInputs:[...(current.excludedInputs??[]),sceneInputKey(selected.source)]});setSelectedId(undefined);}
    else if(backgroundSelected){const removed=backgrounds.find(s=>s.src===backgroundSelected),keep=backgrounds.filter(s=>s.src!==backgroundSelected);if(removed)commit({background:keep[0],extraBackgrounds:keep.slice(1),excludedInputs:[...(current.excludedInputs??[]),sceneInputKey(removed)]});setBackgroundSelected(undefined);}
  };
  const beginPlane=()=>{if(tool==='transform')return;setMarking('new');setTool('surface');};
  const finishPlane=(quad:SceneQuad)=>{const old=current.regions.find(r=>r.id===marking);
    if(marking==='hole'&&region){regionUpdate({...region,holes:[...region.holes,quad]},true);setHoleIndex(region.holes.length);setTool('region');}
    else if(old)regionUpdate({...old,quad,polygon:quad,holes:[],visibilityMask:undefined},true);else {const r:SceneRegion={id:crypto.randomUUID(),name:'新平面',semantic:'平面',quad,polygon:quad,holes:[],manual:true};commit({regions:[...current.regions,r]});setRegionId(r.id);}
    setMarking(undefined);};
  const transform=(mode:SceneLayer['mode'])=>{if(!selected)return;
    updateSelected({mode,...(mode==='mesh'?{mesh:editableMesh(selected,aspect)}:{})});setTool('transform');setRegionId(undefined);setMenu(undefined);};
  const brushChange=(strokes:SceneStroke[],done:boolean)=>{
    if(selected){layerUpdate({...selected,strokes:[...selected.strokes.filter(s=>s.space!=='source'),...strokes.map(s=>({...s,space:'source' as const}))]},done);}
    else {if(done)commit({backgroundStrokes:strokes});else setDraft({base:live,value:{...current,backgroundStrokes:strokes}});}
  };
  useEffect(()=>{const outside=(e:PointerEvent)=>{const target=e.target;if(tool!=='transform'&&e.button===0&&target instanceof Element&&!editorRef.current?.contains(target)&&!target.closest('.pop-layer,.pop-mask,.react-flow__node,.asset-card,[draggable="true"]'))onClose();};
    document.addEventListener('pointerdown',outside,true);return()=>document.removeEventListener('pointerdown',outside,true);},[onClose,tool]);
  useEffect(()=>{if(panel==='layer'&&draft&&draftPending.current)commit({layers:current.layers});setPanel(undefined);},[viewport.hand,viewport.view.x,viewport.view.y,viewport.view.zoom]);
  const latest=data.outputKey===sceneSignature(data),display=paintingSource?sourcePreview:preview,displayAspect=paintingSource?sourceAspect:aspect;
  return <div ref={editorRef} tabIndex={-1} role="dialog" aria-label="智能合成编辑" className="sc-editor sc-simple sc-stable nodrag nowheel"
    onDragStartCapture={e=>{if(tool==='transform'){e.preventDefault();e.stopPropagation();}}}
    onPointerDownCapture={e=>{if(!(e.target as Element).closest('.sc-floating-panel,[data-sc-panel]')){const active=document.activeElement;if(active instanceof HTMLElement&&active.closest('.sc-floating-panel'))active.blur();setPanel(undefined);}}}
    onPointerDown={e=>{e.stopPropagation();if(!(e.target as Element).closest('input,textarea,button,select,[contenteditable]'))editorRef.current?.focus();}}
    onWheel={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==='Enter'&&tool==='transform'&&!(e.target as Element).closest('textarea,[contenteditable="true"]')){e.preventDefault();e.stopPropagation();finishEdit();return;}if((e.target as Element).closest('input,textarea,select,[contenteditable="true"]'))return;
      if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();e.stopPropagation();history(e.key.toLowerCase()==='y'||e.shiftKey);return;}
      if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();e.stopPropagation();removeSelection(!!(e.target as Element).closest('.sc-materials'));}
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();clear();}}}>
    <header className="sc-header"><strong>智能合成</strong><span>{(data.status==='running'||data.analysisStatus==='running')?data.progress:data.result?(latest?'已输出':'待更新'):'实时预览'}</span><button className="btn sm" disabled={!canUndo} onClick={()=>history()} title="Ctrl + Z">↶ 撤销</button><button className="btn sm" disabled={!canRedo} onClick={()=>history(true)} title="Ctrl + Y">↷ 重做</button><button className="btn sm" disabled={tool==='transform'} title={tool==='transform'?'请先按回车完成编辑':undefined} onClick={onClose}>收起</button></header>
    <div className="sc-body"><aside className="sc-sidebar">
      <section data-sc-drop-id={id} data-sc-drop-role="background" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();e.stopPropagation();void drop(e.dataTransfer,'background');}}>
        <h4>场景背景</h4><p className="sc-hint">拖动排序 · 多图可融合</p>
        {backgroundOrder.items.map((s,i)=><div key={s.src} {...backgroundOrder.bind(s)}><div className={'sc-background-card '+(backgroundSelected===s.src?'on':'')} onClick={()=>{if(tool==='transform')return;setSelectedId(undefined);setRegionId(undefined);setBackgroundSelected(s.src);setTool('move');}}>
          <img src={s.src} alt={s.label} draggable={false}/><strong title={s.label}>{i===0?'主背景 · ':''}{s.label}</strong>
          {i===0&&<button disabled={tool==='transform'} className="btn sm" onClick={e=>{e.stopPropagation();setSelectedId(undefined);setRegionId(undefined);setBackgroundSelected(s.src);setTool('brush');}}>蒙版</button>}</div></div>)}
        {!backgrounds.length&&<p className="sc-hint">连接图片节点或拖入背景</p>}
        {backgrounds.length>1&&<Choice label="背景组合" value={current.backgroundMode??'fusion'} items={[['fusion','连续融合'],['layout','排布']]} onChange={v=>commit({backgroundMode:v as 'fusion'|'layout'})}/>}
        <button className="btn sm" disabled={!current.background||data.analysisStatus==='running'} onClick={()=>void analyzeScene(id,true)}>{data.analysisStatus==='running'?'正在识别…':'识别区域'}</button>
        <details className="sc-candidates"><summary>识别设置</summary><ModelPicker role="chat" value={current.modelId} onChange={v=>commit({modelId:v})}/>
          <p className="sc-hint">第二视觉模型校准（可选，同一区域交叉检查）</p><ModelPicker role="chat" value={current.calibrationModelId} onChange={v=>commit({calibrationModelId:v})}/>
          {current.calibrationModelId?<button className="btn sm" onClick={()=>commit({calibrationModelId:undefined})}>关闭交叉校准</button>:<p className="sc-hint">未启用 · 选择一个不同模型后启用，会增加一次识别请求。</p>}
          <label className="sc-check"><input type="checkbox" checked={current.autoAnalyze} onChange={e=>commit({autoAnalyze:e.target.checked})}/>背景变化时识别</label>
          {backgrounds.length>1&&<ModelPicker role="image" value={current.fusionModelId} onChange={v=>commit({fusionModelId:v})}/>}</details>
        {(data.analysisError||data.fusionError)&&<p role="alert" className="sc-error">{sceneUiError(data.analysisError||data.fusionError)}</p>}
      </section>
      <section><h4>区域 <small>选中后按 Delete 移除</small></h4><div className="sc-region-chips">{current.regions.map(r=><button disabled={tool==='transform'} key={r.id} className={'btn sm '+(regionId===r.id?'on':'')} onClick={()=>{chooseRegion(r);setTool('surface');}}>{r.name}</button>)}</div>
        <button className="btn sm" onClick={beginPlane}>＋ 划分区域</button>
        {!!data.analysis?.warnings.length&&<details className="sc-candidates" open><summary>识别检查 · {data.analysis.warnings.length} 项待处理</summary>{data.analysis.warnings.map((w,i)=><p className="sc-hint" key={i}>{w}</p>)}</details>}
      </section>
    </aside>
    <main className="sc-main" onPointerDown={e=>{if(e.target===e.currentTarget)clear();}}>
      <div className="sc-stage-toolbar">
        {([['move','选择'],['transform','自由编辑'],['surface','区域']] as [Tool,string][]).map(([v,t])=><button key={v} className={'btn sm '+(tool===v?'primary':'')} disabled={(v==='transform'&&!selected)||(tool==='transform'&&v!=='transform')} onClick={()=>{if(v==='transform'&&selected)beginTransform(selected);else setTool(v);setMenu(undefined);setMarking(undefined);if(v!=='surface')setRegionId(undefined);}}>{t}</button>)}
        <button className={'btn sm '+(tool==='brush'?'primary':'')} disabled={!current.background||tool==='transform'} onClick={()=>{setTool('brush');setRegionId(undefined);}}>蒙版画笔</button>
        {tool==='transform'&&selected&&<><span className="sc-hint">{selected.regionId?'区域内编辑 · ':''}回车完成 · 四角外侧拖动旋转</span><button className="btn sm" onClick={finishEdit}>完成编辑</button></>}
        {tool==='brush'&&<><Choice label="画笔" value={brushErase?'erase':'keep'} items={[['erase','去除'],['keep','保留']]} onChange={v=>setBrushErase(v==='erase')}/>
          <label className="sc-brush-size">大小<input style={{backgroundSize: `${Math.max(0, Math.min(100, (Number(brushSize) - Number("4")) / (Number("120") - Number("4") || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}} aria-label="画笔大小" type="range" min="4" max="120" value={brushSize} onChange={e=>setBrushSize(Number(e.target.value))}/></label><span className="sc-hint">{selected?selected.name:'主背景'}</span></>}
        <div className="sc-zoom-tools"><button className="btn sm" aria-label="缩小画面" onClick={()=>viewport.zoom(1/1.2)}>−</button><button className="btn sm" title="重置视图 · 滚轮缩放，空格拖动" onClick={viewport.reset}>{Math.round(viewport.view.zoom*100)}%</button><button className="btn sm" aria-label="放大画面" onClick={()=>viewport.zoom(1.2)}>＋</button></div>
      </div>
      <div ref={viewportRef} className="sc-stage-surround sc-viewport" data-hand={viewport.hand||undefined} data-dragging={viewport.dragging||undefined} {...viewport.bind} onPointerDown={e=>{if(e.target===e.currentTarget&&!marking)clear();}}>
      <div ref={stageRef} className="sc-stage" data-sc-drop-id={id} data-sc-drop-role="layer" data-sc-drop-region={region?.id} style={{transform:`translate(${viewport.view.x}px, ${viewport.view.y}px) scale(${viewport.view.zoom})`,aspectRatio:String(displayAspect),width:Math.min(viewportSize.width,viewportSize.height*displayAspect)}}
        onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();e.stopPropagation();void drop(e.dataTransfer,'layer',dropPoint(e.clientX,e.clientY));}}
        onContextMenu={e=>{if(!selected)return;e.preventDefault();setMenu({x:e.clientX,y:e.clientY});}}>
        {(display.src??current.background?.src)?<img src={display.src??current.background?.src} alt="合成预览"/>:<div className="sc-empty">连接背景与素材图片</div>}
        {(tool==='move'||tool==='transform')&&<svg className="sc-object-hits" viewBox="0 0 1000 1000" preserveAspectRatio="none" onPointerDown={e=>{if(e.target===e.currentTarget)clear();}}>
          {current.layers.filter(l=>!l.hidden).map(l=><polygon key={l.id} data-layer-id={l.id} points={l.quad.map(p=>p.map(n=>n*1000).join(',')).join(' ')} role="button" aria-label={'选择素材 '+l.name} tabIndex={0}
            onPointerDown={e=>{e.stopPropagation();chooseLayer(l);}} onContextMenu={e=>{e.preventDefault();e.stopPropagation();if(tool==='transform'&&selectedId!==l.id)return;setSelectedId(l.id);setMenu({x:e.clientX,y:e.clientY});}}/>)}</svg>}
        {(tool==='move'||tool==='transform'||tool==='region')&&<SceneGeometry zoom={viewport.view.zoom} layer={selected} region={tool==='region'?region:current.regions.find(r=>r.id===selected?.regionId)} holeIndex={holeIndex} aspect={aspect} tool={tool} onLayer={layerUpdate} onRegion={regionUpdate}/>}
        {tool==='surface'&&!marking&&<SceneSurfaces zoom={viewport.view.zoom} id={id} regions={current.regions} selected={region} layer={selected} onSelect={chooseRegion} onApply={applyToSurface} onDrop={(t,_r,p)=>void drop(t,'layer',p)} onRegion={regionUpdate} onLayer={layerUpdate}/>}
        {marking&&<ScenePlanePicker zoom={viewport.view.zoom} viewportRef={viewportRef} space={viewport.space} onComplete={finishPlane}/>}
        {tool==='brush'&&<SceneBrush strokes={selected?selected.strokes.filter(s=>s.space==='source'):current.backgroundStrokes??[]} radius={brushSize/1000} erase={brushErase} aspect={displayAspect} onChange={brushChange}/>}
        <span className="sc-preview-badge" role="status" title={display.error}>{display.error?'预览失败：'+display.error:display.updating?'更新预览…':'实时合成预览'}</span>
      </div></div>
      {menu&&selected&&createPortal(<div className="sc-transform-menu pop-layer" role="menu" aria-label="对象变换" style={{left:Math.min(menu.x,window.innerWidth-180),top:Math.min(menu.y,window.innerHeight-275)}} onPointerDown={e=>e.stopPropagation()}>
        {([['free','缩放'],['plane','透视'],['mesh','扭曲网格'],['path','贝塞尔曲线']] as [SceneLayer['mode'],string][]).map(([v,t])=><button key={v} role="menuitem" onClick={()=>transform(v)}>{t}</button>)}
        <button role="menuitem" onClick={()=>{updateSelected({flipX:!selected.flipX});setMenu(undefined);}}>左右翻转</button><button role="menuitem" onClick={()=>{updateSelected({flipY:!selected.flipY});setMenu(undefined);}}>上下翻转</button>
        <button role="menuitem" onClick={()=>setMenu(undefined)}>关闭菜单</button></div>,document.body)}
      <div className="sc-selection-slot">{(tool==='surface'||tool==='region')&&region&&<div className="sc-selection-bar"><strong>{region.name}</strong>
        <button className="btn sm primary" disabled={!selected} onClick={()=>applyToSurface(region)}>贴入所选素材</button>
        <button className="btn sm" disabled={data.analysisStatus==='running'} onClick={()=>void refineSceneSurface(id,region.id).catch(e=>toast(sceneUiError(e),'err'))}>智能校准</button>
        <button className={'btn sm '+(tool==='surface'?'on':'')} onClick={()=>{setTool('surface');setMarking(undefined);}}>调四角</button>
        <button className="btn sm" onClick={()=>{setTool('region');setHoleIndex(null);}}>调轮廓</button>
        <button className="btn sm" onClick={()=>setMarking('hole')}>＋ 镂空</button>
        <button className="btn sm" data-sc-panel="region" aria-expanded={panel==='region'} onClick={()=>setPanel(panel==='region'?undefined:'region')}>区域设置</button>
        {panel==='region'&&<div className="sc-floating-panel sc-region-panel" role="dialog" aria-label="区域设置"><header><strong>{region.name}</strong><button className="btn sm" onClick={()=>setPanel(undefined)}>收起</button></header><div className="sc-panel-content">
        {region.refinement&&<p className="sc-hint">{region.refinement}</p>}{tool==='region'&&<><span className="sc-hint">拖动顶点 · 双击边缘加点 · Alt＋点选减点</span><button className="btn sm" onClick={()=>setHoleIndex(null)} aria-pressed={holeIndex===null}>外轮廓</button>{region.holes.map((_,i)=><button className="btn sm" key={i} aria-pressed={holeIndex===i} onClick={()=>setHoleIndex(i)}>孔洞 {i+1}</button>)}{holeIndex!==null&&<button className="btn sm" onClick={()=>{regionUpdate({...region,holes:region.holes.filter((_,i)=>i!==holeIndex)},true);setHoleIndex(null);}}>移除孔洞</button>}</>}<button className="btn sm" onClick={()=>setMarking(region.id)}>重画四角与边界</button><button className="btn sm" disabled={!region.quad} onClick={()=>regionUpdate({...region,polygon:region.quad!,holes:[],visibilityMask:undefined},true)}>边界与四角对齐</button><button className="btn sm" onClick={()=>void refineSceneSurface(id,region.id,true).catch(e=>toast(sceneUiError(e),'err'))}>精修边缘</button><button className="btn sm" disabled={!selected} onClick={wrap}>连续跨面</button>
          <label>宽 cm<input className="input sm" aria-label="平面宽厘米" type="number" min=".1" value={region.sizeCm?.[0]??''} onChange={e=>{const n=Number(e.target.value);if(n>0)regionUpdate({...region,sizeCm:[n,region.sizeCm?.[1]??n]},true);}}/></label>
          <label>高 cm<input className="input sm" aria-label="平面高厘米" type="number" min=".1" value={region.sizeCm?.[1]??''} onChange={e=>{const n=Number(e.target.value);if(n>0)regionUpdate({...region,sizeCm:[region.sizeCm?.[0]??n,n]},true);}}/></label></div></div>}</div>}</div>
      {selected&&panel==='layer'&&<div key={selected.id} className="sc-controls sc-floating-panel sc-layer-panel" role="dialog" aria-label="图层参数"><header><strong title={selected.name}>图层参数 · {selected.name}</strong><button className="btn sm" onClick={()=>setPanel(undefined)}>收起</button></header><div className="sc-panel-content"><div className="sc-grid">
        <Field label="横向缩放 %" value={Math.round((selected.editScale?.[0]??1)*10000)/100} min={1} max={2000} step={1} onChange={(v,done)=>numericTransform({scaleX:v/100,...(selected.lockScale!==false?{scaleY:(selected.editScale?.[1]??1)*v/100/(selected.editScale?.[0]??1)}:{})},done)}/>
        <Field label="纵向缩放 %" value={Math.round((selected.editScale?.[1]??1)*10000)/100} min={1} max={2000} step={1} onChange={(v,done)=>numericTransform({scaleY:v/100,...(selected.lockScale!==false?{scaleX:(selected.editScale?.[0]??1)*v/100/(selected.editScale?.[1]??1)}:{})},done)}/>
        <label className="sc-check"><input type="checkbox" checked={selected.lockScale!==false} onChange={e=>updateSelected({lockScale:e.target.checked})}/>锁定长宽缩放</label>
        <Field label="旋转 °" value={Math.round((selected.editRotation??0)*100)/100} min={-360} max={360} step={1} onChange={(v,done)=>numericTransform({rotation:v},done)}/>
        <Choice label="贴合方式" value={selected.surfaceFit??(selected.fill==='repeat'?'repeat':'contain')} items={[['contain','完整适配'],['stretch','整面透视'],['repeat','无缝拼贴']]} onChange={v=>changeFit(v as 'contain'|'stretch'|'repeat')}/>
        <div className="sc-field"><span>反转</span><div className="sc-segments"><button aria-pressed={selected.flipX} onClick={()=>updateSelected({flipX:!selected.flipX})}>左右翻转</button><button aria-pressed={selected.flipY} onClick={()=>updateSelected({flipY:!selected.flipY})}>上下翻转</button></div></div>
        <Choice label="混合" value={selected.blend} items={[['normal','正常'],['multiply','正片叠底'],['screen','滤色']]} onChange={v=>updateSelected({blend:v as SceneLayer['blend']})}/>
        <Field label="透明度" value={selected.opacity} min={0} max={1} onChange={(v,done)=>updateSelected({opacity:v},done)}/><Field label="亮度" value={selected.brightness} min={0} max={3} onChange={(v,done)=>updateSelected({brightness:v},done)}/>
        <Field label="羽化" value={selected.feather} min={0} max={100} step={1} onChange={(v,done)=>updateSelected({feather:v},done)}/>
        {selected.fill==='repeat'&&<><Field label="单片宽度（平面 %）" value={Math.round(10000*(selected.editScale?.[0]??1)/selected.repeat[0])/100} min={2} max={200} step={1} onChange={(v,done)=>changeFit('repeat',v,done)}/><Choice label="拼贴方向" value={selected.tilePattern??'normal'} items={[['normal','全正'],['mirror','全反'],['alternate','正反交替']]} onChange={v=>updateSelected({tilePattern:v as SceneLayer['tilePattern']})}/></>}
      </div></div></div>}
      <div className="sc-output"><div className="sc-actions"><button className="btn primary" disabled={!current.background||data.status==='running'||tool==='transform'} onClick={()=>void runSceneComposite(id)}>输出图片</button><button className="btn" disabled={!data.result||tool==='transform'} onClick={()=>void saveSceneOutput(id)}>保存 PNG</button><button className="btn" disabled={tool==='transform'} onClick={()=>void spawnSceneGeneration(id)}>连接生图</button>
        {(data.status==='running'||data.analysisStatus==='running')&&<button className="btn" onClick={()=>stopScene(id)}>停止</button>}</div>
        <button className="btn sm sc-output-info" data-sc-panel="output" aria-expanded={panel==='output'} onClick={()=>setPanel(panel==='output'?undefined:'output')}>{data.error||display.error?'查看错误':data.outputDescriptionWarning?'融合说明 · 待检查':'融合说明'}</button>
        {panel==='output'&&<div className="sc-floating-panel sc-output-panel" role="dialog" aria-label="融合说明"><header><strong>随图片自动输出融合提示词</strong><button className="btn sm" onClick={()=>setPanel(undefined)}>收起</button></header><div className="sc-panel-content">
          <Choice label="原场景辅助参考" value={current.backgroundReferenceMode??'auto'} items={[['auto','自动'],['always','始终附带'],['never','不附带']]} onChange={v=>commit({backgroundReferenceMode:v as SceneCompositeData['backgroundReferenceMode']})}/><p className="sc-hint">合成稿决定构图；原场景只辅助光照与遮挡结构，不能覆盖新摆放。</p><p className="sc-hint">输出时读取当前合成画面，描述主体位置、背景与融合要求，并与图片一起传给生图节点。</p>
          {data.outputPrompt?<textarea className="textarea" aria-label="输出融合提示词" readOnly rows={7} value={data.outputPrompt}/>:<p className="sc-hint">输出图片后在这里查看自动生成的提示词。</p>}
          {current.promptExtra&&<p className="sc-hint">此旧稿保存的补充要求：{current.promptExtra}<button className="btn sm" onClick={()=>commit({promptExtra:''})}>清除补充</button></p>}
          {data.outputDescriptionWarning&&<p className="sc-hint">{data.outputDescriptionWarning}</p>}
          {(data.error||display.error)&&<p role="alert" className="sc-error">{sceneUiError(data.error||display.error)}</p>}
        </div></div>}</div>
    </main>
    <aside className="sc-sidebar sc-materials"><section data-sc-drop-id={id} data-sc-drop-role="layer" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();e.stopPropagation();void drop(e.dataTransfer,'layer');}}>
      <h4>素材图层</h4><p className="sc-hint">选面后拖入自动贴合 · 空白自由摆放</p>
      {layerOrder.items.map(l=><div key={l.id} {...layerOrder.bind(l)}><div className={'sc-material-card '+(selectedId===l.id?'on':'')}>
        <button disabled={tool==='transform'} className="sc-product-card" data-sc-panel="layer" onClick={e=>{e.currentTarget.focus();setSelectionTarget('layer');if(region){setSelectedId(l.id);setPanel('layer');applyToSurface(region,l.id);}else chooseLayer(l);}} title={l.source.label}><img src={l.source.src} alt={l.name} draggable={false}/><span><strong>{l.name}</strong></span></button>
        <div className="sc-card-tools" data-sc-panel="layer"><button className="btn sm" aria-label={'调整 '+l.name} aria-expanded={panel==='layer'&&selectedId===l.id} onClick={()=>{if(tool==='transform'&&selectedId!==l.id)return;if(selectedId===l.id&&panel==='layer')setPanel(undefined);else {setSelectedId(l.id);setSelectionTarget('layer');setPanel('layer');}}}>调整</button><button className="btn sm" aria-pressed={selectedId===l.id&&tool==='transform'} onClick={()=>beginTransform(l)}>自由编辑</button>
          {l.regionId&&<button className="btn sm" title="解除区域绑定，保留当前位置" disabled={tool==='transform'} onClick={()=>extract(l)}>提取</button>}
          <button className="btn sm" disabled={tool==='transform'} onClick={()=>{chooseLayer(l);setTool('brush');}}>蒙版</button><button className="btn sm" aria-label={(l.hidden?'显示':'隐藏')+l.name} onClick={()=>layerUpdate({...l,hidden:!l.hidden},true)}>{l.hidden?<IcEyeOff/>:<IcEye/>}</button></div>
      </div></div>)}
      {!current.layers.length&&<p className="sc-hint">连接图片节点，或将多选图片拖到这里。</p>}
      <p className="sc-hint">Delete 移除素材并断开对应连线。</p>
    </section></aside></div>
  </div>;
}
