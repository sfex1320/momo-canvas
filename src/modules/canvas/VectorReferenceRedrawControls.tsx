import { useEffect, useMemo, useRef, useState } from "react";
import type { VectorProjectiveRedrawObject, VectorProjectiveRedrawPoint, VectorProjectiveRedrawSurface, VectorRebuildDraft, VectorRebuildReference, VectorRedrawPoint, VectorReferenceRedrawEditor, VectorReferenceRedrawPlan } from "../../core/types";
import { addEditorObjects, copyCandidateToEditor, createRectangleMaster, createReferenceRedrawEditor, editorBindingProblems, hashMasterGeometry, newUnknownSurface, normalizeReferenceRedrawEditor, replaceEditorObject, sameRedrawIdentity } from "../../core/vectorRebuild/referenceRedrawEditor";
import { VectorReferenceRedrawStage } from "./VectorReferenceRedrawStage";
import { InfoTip } from "../../ui/InfoTip";
import { NumberInput } from "../../ui/NumberInput";
import { IcVector } from "../../ui/icons";
import { PopSelect } from "../../ui/PopSelect";
import { snapshotProjectiveRedrawPlan } from "../../core/vectorRebuild/projectiveRedraw";
import { createSourceImageReference } from "../../core/vectorRebuild/reference";
type Props={draft:VectorRebuildDraft;frozen:boolean;onChange?:(editor:VectorReferenceRedrawEditor)=>void;onReference?:(reference:VectorRebuildReference)=>void;onRun:(calibration:unknown)=>void;onPrepare?:()=>void;prepareDisabled?:boolean};
const msg=(e:unknown)=>e instanceof Error?e.message:String(e);
const FACE_LABEL={front:'正面',back:'背面',side:'侧面'},STATUS_LABEL={known:'已知',unknown:'未知'};
const SOURCE_LABEL={measured:'实测',derived:'推导',estimated:'估计',unknown:'未知'},ROLE_LABEL={fit:'拟合',holdout:'留出验证',unused:'未使用'};
type InputBinding=Pick<VectorRebuildDraft,'id'|'source'|'reference'>;
/** 媒体地址用标量比较，避免把内联图片复制进JSON身份键。 */
export function sameReferenceRedrawInputs(a:InputBinding,b:InputBinding):boolean{
  return a.id===b.id&&a.source.src===b.source.src&&sameRedrawIdentity(a.source,b.source,true)&&
    (a.reference===undefined&&b.reference===undefined||!!a.reference&&!!b.reference&&a.reference.src===b.reference.src&&sameRedrawIdentity(a.reference,b.reference));
}
/** 一对坐标不完整时为null，绝不补0。 */
function PointPair({value,label,disabled,onChange}:{value:VectorRedrawPoint|null;label:string;disabled:boolean;onChange:(v:VectorRedrawPoint|null)=>void}){
  const signature=JSON.stringify(value),[fields,setFields]=useState(()=>value?.map(String)??['','']);
  useEffect(()=>setFields(value?.map(String)??['','']),[signature]);
  const commit=()=>{if(disabled)return;if(fields.every(v=>v.trim()!==''&&Number.isFinite(Number(v))&&Math.abs(Number(v))<=1e7))onChange(fields.map(Number) as VectorRedrawPoint);else onChange(null);};
  return <div className="vr-redraw-pair"><span>{label}</span>{fields.map((v,i)=><NumberInput key={i} className="input sm" aria-label={`${label}${i===0?'横':'纵'}坐标`} value={v} disabled={disabled} step="any" onInput={e=>{const value=e.currentTarget.value;setFields(current=>current.map((x,j)=>i===j?value:x));}} onBlur={commit} onKeyDown={e=>{if(e.key==='Enter'){commit();e.currentTarget.blur();}}}/>)}</div>;
}
/** schema2编辑稿独立保存；只有严格编译产出候选，人工声明不批准质量。 */
export function VectorReferenceRedrawControls({draft,frozen,onChange,onReference,onRun,onPrepare,prepareDisabled}:Props){
  const editor=draft.referenceRedrawEditor,selected=draft.candidates.find(c=>c.id===draft.selectedCandidateId)?.referenceRedraw;
  const[legacy,setLegacy]=useState(()=>selected?.calibration.schemaVersion===1?JSON.stringify(selected.calibration,null,2):''),[advanced,setAdvanced]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[width,setWidth]=useState('100'),[height,setHeight]=useState('100'),[replace,setReplace]=useState(false);
  const[geometryCheck,setGeometryCheck]=useState<{key:string;problems:string[]}>({key:'',problems:[]});
  const authority=useRef({draft,editor,frozen});authority.current={draft,editor,frozen};
  const active=useRef(true),operation=useRef<AbortController|null>(null);
  const inputKey=JSON.stringify([draft.id,draft.source.hash,draft.source.width,draft.source.height,draft.source.revision,draft.reference?.hash,draft.reference?.width,draft.reference?.height]);
  useEffect(()=>{active.current=true;return()=>{active.current=false;operation.current?.abort();};},[]);
  useEffect(()=>{operation.current?.abort();},[inputKey,draft.source.src,draft.reference?.src,frozen]);
  const object=editor?.plan.objects.find(o=>o.id===editor.selectedObjectId)??editor?.plan.objects[0];
  const surface=object?.surfaces.find(s=>s.id===editor?.selectedSurfaceId)??object?.surfaces[0];
  const point=surface?.points.find(p=>p.id===editor?.selectedPointId);
  const geometryKey=useMemo(()=>JSON.stringify(editor?.plan.objects.map(o=>[o.id,o.geometry,o.style.fillRule,o.master])),[editor?.plan.objects]);
  useEffect(()=>{let alive=true;if(!editor){setGeometryCheck({key:geometryKey,problems:[]});return;}
    void Promise.all(editor.plan.objects.map(async o=>(await hashMasterGeometry(o.geometry,o.style.fillRule))===o.master.sha256?null:`${o.label??o.id}：实际geometry SHA与母版声明不符`)).then(rows=>{if(alive)setGeometryCheck({key:geometryKey,problems:rows.filter((x):x is string=>!!x)});}).catch(e=>{if(alive)setGeometryCheck({key:geometryKey,problems:[msg(e)]});});return()=>{alive=false;};
  },[geometryKey]);
  const problems=editor?editorBindingProblems(editor,draft.source,draft.reference):[];
  const shapeProblems=geometryCheck.key===geometryKey?geometryCheck.problems:['正在核验实际母版SHA'];
  const runProblems=useMemo(()=>{
    if(!editor)return ['请先建立校准编辑稿'];
    const rows=[...problems,...shapeProblems];
    if(!draft.reference)rows.push('绑定参考不可用');
    if(!editor.plan.objects.some(o=>o.surfaces.some(s=>s.status==='known')))rows.push('全部对象面仍未知，不能生成完成候选');
    for(const o of editor.plan.objects)if(!o.master.shapeConfirmed)rows.push(`${o.label??o.id}：请先确认当前版本母版形状`);
    try{snapshotProjectiveRedrawPlan(editor.plan);}catch(e){rows.push(msg(e));}
    return [...new Set(rows)];
  },[editor,geometryKey,geometryCheck,draft.source,draft.reference]);
  const disabled=frozen||busy||!onChange;
  const emit=(next:VectorReferenceRedrawEditor,content=true)=>{
    if(authority.current.frozen||busy||!onChange)return;
    if(content)next={...next,contentRevision:(editor?.contentRevision??0)+1};
    const normalized=normalizeReferenceRedrawEditor(next);if(!normalized){setError('编辑数据未保存：存在非法或超限字段');return;}onChange(normalized);setError('');
  };
  const editObject=(fn:(o:VectorProjectiveRedrawObject)=>void)=>{if(!editor||!object)return;const next=structuredClone(editor),o=next.plan.objects.find(o=>o.id===object.id)!;fn(o);emit(next);};
  const editSurface=(fn:(s:VectorProjectiveRedrawSurface)=>void)=>editObject(o=>{const s=o.surfaces.find(s=>s.id===surface?.id);if(s)fn(s);});
  const editPoint=(id:string,patch:Partial<VectorProjectiveRedrawPoint>)=>editSurface(s=>{const i=s.points.findIndex(p=>p.id===id);if(i>=0)s.points[i]={...s.points[i],...patch};});
  const asyncAction=async(fn:(signal:AbortSignal,base:VectorReferenceRedrawEditor|undefined)=>Promise<VectorReferenceRedrawEditor>)=>{
    if(disabled)return;const controller=new AbortController();operation.current?.abort();operation.current=controller;
    const current=authority.current.draft,capturedInputs={id:current.id,source:{...current.source},reference:current.reference?{...current.reference}:undefined},capturedEditor=JSON.stringify(authority.current.editor);
    setBusy(true);setError('');
    try{const next=await fn(controller.signal,editor);controller.signal.throwIfAborted();
      if(!active.current||authority.current.frozen||!sameReferenceRedrawInputs(capturedInputs,authority.current.draft)||capturedEditor!==JSON.stringify(authority.current.editor))throw Error('输入或编辑稿已变化，已丢弃迟到导入');
      const normalized=normalizeReferenceRedrawEditor(next);if(!normalized)throw Error('导入结构无效，原编辑稿保留');onChange?.(normalized);
    }catch(e){if(active.current)setError(controller.signal.aborted?'导入已取消或输入已变化，原编辑稿保留':msg(e));}
    finally{if(operation.current===controller){operation.current=null;if(active.current)setBusy(false);}}
  };
  const selectedRef=editor&&sameRedrawIdentity(editor.plan.reference,draft.reference)?draft.reference:undefined;
  const legacyPlan=(()=>{try{return JSON.parse(legacy) as VectorReferenceRedrawPlan;}catch{return undefined;}})();
  const legacyCurrent=!!legacyPlan&&legacyPlan.schemaVersion===1&&sameRedrawIdentity(legacyPlan.source??{} as never,draft.source,true)&&sameRedrawIdentity(legacyPlan.reference??{} as never,draft.reference);
  const newEditor=()=>{try{if(draft.reference)emit(createReferenceRedrawEditor(draft.source,draft.reference));}catch(e){setError(msg(e));}};
  const pick=(id:string)=>{if(editor&&!disabled)emit({...editor,selectedPointId:id},false);};
  const legacyExample=()=>{
    if(!draft.reference)return;const ref=draft.reference;
    const plan:VectorReferenceRedrawPlan={schemaVersion:1,source:{hash:draft.source.hash,width:draft.source.width,height:draft.source.height,revision:draft.source.revision},reference:{hash:ref.hash,width:ref.width,height:ref.height},referenceToSource:[draft.source.width/ref.width,0,0,draft.source.height/ref.height,0,0],maxResidualPx:.5,objects:[]};setLegacy(JSON.stringify(plan,null,2));
  };
  return <div className="vr-redraw-editor" data-vr-reference-redraw="true">
    <details className="vr-pro-step" data-vr-redraw-step="1" open><summary><span>①</span><strong>准备参考</strong><InfoTip>本地母版与人工校准编辑稿独立保存。逐面投影与遮挡生成待复核候选；形状确认不代表质量批准。保护区、色板与OCR设置保留。</InfoTip></summary><div className="vr-pro-content">
          <button type="button" className="btn sm" disabled={frozen||busy||!onReference} onClick={()=>{try{if(!authority.current.frozen)onReference?.(createSourceImageReference(draft.source));}catch(e){setError(msg(e));}}}>用原图作参考（未经增强）</button>
    {draft.reference?.schemaVersion===2?<span className="vr-context-help" data-vr-reference-origin="source-original"><InfoTip label="参数说明">原图参考·未经增强；没有模型或去压缩记录。已有编辑稿保持旧绑定，换参考后请人工核对并明确重新建立或绑定。</InfoTip></span>:null}
    <div className="vr-tool-row"><button type="button" className="btn sm" disabled={disabled||!draft.reference||!!editor} onClick={newEditor}>新建校准编辑稿</button>{selected?<button type="button" className="btn sm" disabled={disabled} onClick={()=>{try{emit(copyCandidateToEditor(selected,draft.source,draft.reference));}catch(e){setError(msg(e));}}}>复制所选候选到编辑稿</button>:null}</div>

      <button className="btn sm" disabled={prepareDisabled || !onPrepare} onClick={onPrepare}>准备高清参考</button>
    </div></details>
    <details className="vr-pro-step" data-vr-redraw-step="2" open={!!editor}><summary><span>②</span><strong>母版</strong><InfoTip>先新建校准编辑稿，再导入SVG或创建矩形。已核对母版形状仅针对当前几何和版本；仍须检查生成质量。</InfoTip></summary><div className="vr-pro-content">
      {editor ? <>      <fieldset disabled={disabled} className="vr-redraw-fields"><legend>母版（全部在本地读取）</legend>
        <label>导入SVG母版<input type="file" accept=".svg,image/svg+xml" disabled={disabled} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;void asyncAction(async(signal,base)=>{if(!base)throw Error('请先建立编辑稿');if(file.size<1||file.size>1048576)throw Error('SVG文件最多1MiB');const bytes=new Uint8Array(await file.arrayBuffer());signal.throwIfAborted();const imported=await(await import('../../core/vectorRebuild/svgMasterImport')).importSvgMaster(bytes,signal);if(replace){if(!object||imported.objects.length!==1)throw Error('替换母版须选择一个对象并导入单元素SVG');return replaceEditorObject(base,object.id,imported.objects[0]);}return addEditorObjects(base,imported.objects);});}}/></label>
        <label className="vr-check"><input type="checkbox" checked={replace} disabled={disabled||!object} onChange={e=>setReplace(e.target.checked)}/>以单元素SVG替换所选母版（保留旧点并标失效）</label>
        <span className="vr-context-help"><InfoTip label="参数说明">支持普通路径、直线、无圆角矩形/多边形。A圆弧、圆、圆角、样式表、引用、文字与裁切会整体拒绝；不补画或上传。</InfoTip></span>
        <div className="vr-redraw-pair"><label>矩形宽<NumberInput className="input sm"  aria-label="矩形宽" value={width} onChange={e=>setWidth(e.target.value)}/></label><label>矩形高<NumberInput className="input sm"  aria-label="矩形高" value={height} onChange={e=>setHeight(e.target.value)}/></label></div>
        <button type="button" className="btn sm" disabled={disabled} onClick={()=>void asyncAction(async(_signal,base)=>{if(!base)throw Error('请先建立编辑稿');return addEditorObjects(base,[await createRectangleMaster(0,0,Number(width),Number(height))]);})}>创建矩形母版</button>
      </fieldset>
{object && surface ? <>        <label>对象<PopSelect disabled={disabled} value={object.id} options={editor.plan.objects.map(o=>({value:o.id,label:o.label??o.id,icon:<IcVector size={14}/>}))} onChange={id=>{const o=editor.plan.objects.find(o=>o.id===id)!;emit({...editor,selectedObjectId:id,selectedSurfaceId:o.surfaces[0].id,selectedPointId:undefined},false);}}/></label>
        <div className="vr-tool-row"><button type="button" className="btn sm" disabled={disabled} onClick={()=>{const next=structuredClone(editor);next.plan.objects=next.plan.objects.filter(o=>o.id!==object.id);delete next.geometryBindings?.[object.id];delete next.selectedObjectId;delete next.selectedSurfaceId;delete next.selectedPointId;emit(next);}}>删除所选对象</button></div>
        <details data-vr-master-details="true"><summary>母版详情</summary>        <label>母版版本<input className="input sm" aria-label="母版版本" disabled={disabled} value={object.master.version} onChange={e=>{if(e.target.value)editObject(o=>{o.master.version=e.target.value;o.master.shapeConfirmed=false;});}}/></label>
        <span className="vr-context-help"><InfoTip label="参数说明">geometry SHA {object.master.sha256}<br/>{object.master.sourceSha256?`原文件 SHA ${object.master.sourceSha256}`:'明确创建的矩形，无导入原文件'}<br/>线宽按最终源图屏幕像素解释，不声明原始非均匀变换描边保真。</InfoTip></span>
</details>
        <label className="vr-check"><input type="checkbox" aria-label="确认当前母版形状" checked={object.master.shapeConfirmed} disabled={disabled||shapeProblems.length>0} onChange={e=>editObject(o=>{o.master.shapeConfirmed=e.target.checked;})}/>已核对母版形状</label>
        <button type="button" className="btn sm" disabled={disabled||shapeProblems.length>0} onClick={()=>{const next=structuredClone(editor);(next.geometryBindings??={})[object.id]={sha256:object.master.sha256,version:object.master.version};emit(next);}}>已核对当前母版与对应点，重新绑定</button>
</> : null}</> : <span className="vr-hint">请先准备参考并新建校准编辑稿。</span>}
    </div></details>
    <details className="vr-pro-step" data-vr-redraw-step="3" open={!!editor}><summary><span>③</span><strong>逐面逐点校准</strong><InfoTip>先选择独立面与对应点，再在母版和参考中取点。背面与侧面独立取点，不从正面或厚度猜测。</InfoTip></summary><div className="vr-pro-content">
      {editor ? <>      <span className="vr-context-help"><InfoTip label="参数说明">编辑稿原图 {editor.plan.source.hash.slice(0,12)} / r{editor.plan.source.revision} / {editor.plan.source.width}×{editor.plan.source.height}；当前 {draft.source.hash.slice(0,12)} / r{draft.source.revision} / {draft.source.width}×{draft.source.height}<br/>绑定参考 {editor.plan.reference.hash.slice(0,12)} / {editor.plan.reference.width}×{editor.plan.reference.height}；当前 {draft.reference?`${draft.reference.hash.slice(0,12)} / ${draft.reference.width}×${draft.reference.height}`:'无'}</InfoTip></span>
      {problems.map((p,i)=><p key={i} className="vr-warn" role="status">已失效：{p}</p>)}{shapeProblems.map((p,i)=><p className="vr-warn" key={i}>{p}</p>)}
      <span className="vr-context-help"><InfoTip label="参数说明">更换原图或参考后，旧点不移动、不缩放。只有已逐点对照当前图片核对后才能重新绑定；背面、深度与未知记录保持原样。</InfoTip></span>
      <button type="button" className="btn sm" disabled={disabled||!draft.reference} onClick={()=>{if(!draft.reference)return;const next=structuredClone(editor);next.plan.source={hash:draft.source.hash,width:draft.source.width,height:draft.source.height,revision:draft.source.revision};next.plan.reference={hash:draft.reference.hash,width:draft.reference.width,height:draft.reference.height};next.plan.referenceToSource=[...draft.reference.referenceToSource] as typeof next.plan.referenceToSource;for(const o of next.plan.objects)o.master.shapeConfirmed=false;emit(next);}}>已逐点核对：绑定当前原图与参考（不移动旧点）</button>
{object && surface ? <>        <label>独立面<PopSelect disabled={disabled} value={surface.id} options={object.surfaces.map(s=>({value:s.id,label:`${FACE_LABEL[s.role]} · ${STATUS_LABEL[s.status]}`,icon:<IcVector size={14}/>}))} onChange={id=>emit({...editor,selectedSurfaceId:id,selectedPointId:undefined},false)}/></label>
        <div className="vr-tool-row">{(['front','back','side'] as const).map(role=><button type="button" className="btn sm" key={role} disabled={disabled||object.surfaces.length>=32} onClick={()=>{const id=`${object.id}-${crypto.randomUUID()}`;const next=structuredClone(editor),o=next.plan.objects.find(o=>o.id===object.id)!;o.surfaces.push(newUnknownSurface(role,id));next.selectedSurfaceId=id;delete next.selectedPointId;emit(next);}}>添加{FACE_LABEL[role]}</button>)}</div>
        <label>面状态<PopSelect disabled={disabled} value={surface.status} options={[{value:'unknown',label:'未知 · 证据不足',icon:<IcVector size={14}/>},{value:'known',label:'已知 · 待严格编译',icon:<IcVector size={14}/>}]} onChange={v=>editSurface(s=>{s.status=v as 'known'|'unknown';if(v==='unknown'){s.supportDepth=null;s.depthSource='unknown';}})}/></label>
        <label>来源/未知原因<input className="input sm" aria-label="面的来源或未知原因" disabled={disabled} value={surface.reason} onChange={e=>editSurface(s=>{s.reason=e.target.value;})}/></label>
        <span className="vr-context-help"><InfoTip label="参数说明">深度平面 {surface.supportDepth?surface.supportDepth.join(', '):'未知'}；深度来源 {SOURCE_LABEL[surface.depthSource]}。背面与侧面独立取点，不从正面或厚度猜测。显式面域/深度可在高级JSON填写，生成前须严格校验。</InfoTip></span>
        <button type="button" className="btn sm" disabled={disabled} onClick={()=>editSurface(s=>{s.status='known';s.reason='用户主动声明共同虚拟图像平面；仅二维线稿，不推断立体或遮挡';s.supportDepth=[0,0,1];s.depthSource='derived';})}>声明此面为源图像素平面线稿（二维）</button>
        <div className="vr-tool-row"><button type="button" className="btn sm" disabled={disabled||surface.points.length>=256} onClick={()=>{const id=`point-${crypto.randomUUID()}`;const next=structuredClone(editor),s=next.plan.objects.find(o=>o.id===object.id)!.surfaces.find(s=>s.id===surface.id)!;s.points.push({id,model:null,reference:null,role:'unused',source:'unknown',uncertaintyPx:null});next.selectedPointId=id;emit(next);}}>添加对应点</button><button type="button" className="btn sm" disabled={disabled||surface.points.length!==0} onClick={()=>editSurface(s=>{s.points=Array.from({length:6},(_,i)=>({id:`point-${crypto.randomUUID()}`,model:null,reference:null,role:i<4?'fit':'holdout',source:'unknown',uncertaintyPx:null}));})}>建立4个拟合＋2个留出空槽</button><span>{surface.points.length} 个对应点 <InfoTip label="对应点要求">至少4个非退化拟合点、2个独立留出验证点才可送严格编译。</InfoTip></span></div>
        <div className="vr-redraw-point-list">{surface.points.map((p,i)=><div className={`vr-redraw-point ${point?.id===p.id?'selected':''}`} key={p.id}><button type="button" className="btn sm" disabled={disabled} onClick={()=>pick(p.id)}>选择对应点 {i+1}</button><span>{ROLE_LABEL[p.role]} / {SOURCE_LABEL[p.source]}{!p.model||!p.reference?' · 未取全点':''}</span><button type="button" className="btn sm" aria-label={`删除对应点 ${i+1}`} disabled={disabled} onClick={()=>editSurface(s=>{s.points=s.points.filter(q=>q.id!==p.id);})}>删除</button></div>)}</div>
        {point?<fieldset className="vr-redraw-fields" disabled={disabled}><legend>对应点 {surface.points.indexOf(point)+1}</legend><PointPair key={point.id+'m'} label="母版" value={point.model} disabled={disabled} onChange={model=>editPoint(point.id,{model})}/><PointPair key={point.id+'r'} label="参考" value={point.reference} disabled={disabled} onChange={reference=>editPoint(point.id,{reference})}/>
          <label>测点来源<PopSelect disabled={disabled} value={point.source} options={(['measured','derived','estimated','unknown'] as const).map(value=>({value,label:SOURCE_LABEL[value],icon:<IcVector size={14}/>}))} onChange={v=>editPoint(point.id,{source:v as VectorProjectiveRedrawPoint['source'],...(['estimated','unknown'].includes(v)?{role:'unused' as const}:{})})}/></label>
          <label>测点用途<PopSelect disabled={disabled} value={point.role} options={(['fit','holdout','unused'] as const).map(value=>({value,label:ROLE_LABEL[value],icon:<IcVector size={14}/>,disabled:value!=='unused'&&!['measured','derived'].includes(point.source)}))} onChange={v=>editPoint(point.id,{role:v as VectorProjectiveRedrawPoint['role']})}/></label>
          <label>来源不确定度px（空=未知）<NumberInput  className="input sm" min="0" step="any" aria-label="测点不确定度" value={point.uncertaintyPx??''} onInput={e=>{const v=e.currentTarget.value;editPoint(point.id,{uncertaintyPx:v===''?null:Number(v)});}}/></label><label>测点说明<input className="input sm" value={point.note??''} onChange={e=>editPoint(point.id,{note:e.target.value})}/></label></fieldset>:null}
        <VectorReferenceRedrawStage object={object} surface={surface} reference={selectedRef} selectedPointId={point?.id} frozen={disabled} onSelect={pick} onPoint={(id,space,p)=>editPoint(id,{[space]:p})}/>
</> : null}      <button type="button" className="btn sm" disabled={disabled||editor.plan.scene.faces.length>0||editor.plan.occlusionPolicies.length>0} title="只在空场景中明确记录未知，不创建面域或深度" onClick={()=>{const next=structuredClone(editor),p=next.plan,id=`unknown-scene-${crypto.randomUUID()}`;p.scene.faces=[{id,objectId:'explicit-unknown-scene',cameraId:p.cameraId,frameId:p.frameId,role:'front',kind:'unknown',source:'unknown',reason:'用户明确本次只重绘二维线稿；没有可核验的立体场景遮挡数据'}];p.occlusionPolicies=[{faceId:id,policy:'non-occluding'}];emit(next);}}>本次只重绘二维线稿，场景遮挡未知</button>
</> : <span className="vr-hint">建立母版后添加对应点。</span>}
    </div></details>
    <details className="vr-pro-step" data-vr-redraw-step="4" open><summary><span>④</span><strong>生成投影重绘候选</strong><InfoTip>所有原有校验和运行门保持有效；严格拟合与独立留出仍会在执行时复验。</InfoTip></summary><div className="vr-pro-content">
      {editor ? <>      {runProblems.filter(p=>!problems.includes(p)&&!shapeProblems.includes(p)).length ? <div className="vr-warn" data-vr-run-problem="true">校准尚未完成<InfoTip label="生成前检查">{runProblems.filter(p=>!problems.includes(p)&&!shapeProblems.includes(p)).join("；")}</InfoTip></div> : null}
      <button type="button" className="btn primary vr-run" disabled={disabled||runProblems.length>0} title={runProblems.join('；')||'严格拟合与独立留出仍会在执行时复验'} onClick={()=>{try{if(runProblems.length)throw Error(runProblems.join('；'));onRun(snapshotProjectiveRedrawPlan(editor.plan));}catch(e){setError(msg(e));}}}>生成投影重绘候选</button>
</> : <button className="btn primary vr-run" disabled>生成投影重绘候选</button>}
    </div></details>
        {busy?<div className="vr-tool-row"><span>正在本地校验母版…</span><button type="button" className="btn sm" onClick={()=>operation.current?.abort()}>取消导入</button></div>:null}

    <details className="vr-more" data-vr-redraw-more="true"><summary>更多 <span>编辑稿与兼容格式</span></summary><div className="vr-more-content">{editor ? <>      <details><summary>高级编辑稿JSON <InfoTip label="高级编辑稿JSON说明">可填写显式面域/深度/mesh。导入只保存候选数据，清除形状确认；旧几何绑定不自动改为新值。</InfoTip></summary><button type="button" className="btn sm" disabled={disabled} onClick={()=>setAdvanced(JSON.stringify(editor,null,2))}>导出编辑稿JSON到下方</button><textarea className="input" aria-label="投影编辑稿JSON" rows={8} disabled={disabled} value={advanced} onChange={e=>setAdvanced(e.target.value)}/><button type="button" className="btn sm" disabled={disabled||!advanced.trim()} onClick={()=>{try{if(advanced.length>1_000_000)throw Error('编辑稿JSON超过1MB');const parsed=JSON.parse(advanced),n=normalizeReferenceRedrawEditor(parsed.schemaVersion===2?{schemaVersion:1,plan:parsed}:parsed);if(!n)throw Error('编辑稿结构无效');for(const o of n.plan.objects)o.master.shapeConfirmed=false;emit(n);}catch(e){setError(msg(e));}}}>导入为待校正编辑稿</button></details>
</> : null}    <details><summary>旧schema1校准JSON（仿射） <InfoTip label="旧schema1校准JSON（仿射）说明">旧候选保留原样；每面至少3对非共线点，六数仿射。旧路线不自动升级或重跑。保护框、锁定色板、OCR开启时仍由原执行门拒绝。</InfoTip></summary><div className="vr-tool-row"><button type="button" className="btn sm" disabled={frozen||!draft.reference} onClick={legacyExample}>建立绑定当前输入的旧格式空稿</button>{selected?.calibration.schemaVersion===1?<button type="button" className="btn sm" disabled={frozen} onClick={()=>setLegacy(JSON.stringify(selected.calibration,null,2))}>读取所选候选校准</button>:null}</div><textarea className="input" aria-label="参考重绘校准JSON" rows={8} value={legacy} disabled={frozen} onChange={e=>setLegacy(e.target.value)}/>{legacy.trim()&&!legacyCurrent?<p className="vr-warn">旧JSON缺失、格式不符或原图/参考身份已变化，运行已阻止。</p>:null}<button type="button" className="btn sm" disabled={frozen||busy||!legacyCurrent} onClick={()=>{try{if(legacy.length>1_000_000)throw Error('校准JSON超过1MB预算');if(!legacyCurrent)throw Error('旧校准绑定已失效');onRun(JSON.parse(legacy));}catch(e){setError(msg(e));}}}>按旧校准生成待复核候选</button></details>
</div></details>
    {error ? <div className="vr-warn" role="alert"><span>{error.split(/[。\n]/)[0]}</span><InfoTip label="校准错误详情">{error}</InfoTip></div> : null}
  </div>;
}
