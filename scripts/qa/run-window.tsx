/** 复用 R1 真实画布、面板与 Worker，扩充 R2 的终态和其它长任务入口。 */
import './background-run.tsx';
import {createRoot} from 'react-dom/client';
import {Toasts} from '../../src/ui/Toasts';
import {useBoard} from '../../src/core/stores/boardStore';
import {useUi} from '../../src/core/stores/uiStore';
import {useSettings} from '../../src/core/stores/settingsStore';
import {useComfy} from '../../src/core/stores/comfyStore';
import {newPoster} from '../../src/core/poster/pipeline';
import {createSceneLayer,normalizeScene} from '../../src/core/sceneComposite/state';
import {runAllFlows} from '../../src/core/runner';
import {useJobCenter} from '../../src/core/studio/jobCenter';
const q=(window as any).backgroundQA,source=q.source;
const OriginalWorker=window.Worker;let vectorStarts=0;
window.Worker=class extends OriginalWorker{constructor(url:string|URL,options?:WorkerOptions){super(url,options);if(String(url).includes('structuredWorker'))vectorStarts++;}};
const extra=[
 {id:'poster',type:'image',position:{x:0,y:500},data:{src:source,name:'海报精修',status:'done'}},
 {id:'scene',type:'sceneComposite',position:{x:400,y:500},data:{...normalizeScene({background:{src:source,label:'背景'},layers:[createSceneLayer({src:source,label:'素材'},1,1)],autoAnalyze:false,autoPlace:false}),name:'智能合成'}},
 {id:'angle',type:'multiAngle',position:{x:800,y:500},data:{preset:'custom',yaw:30,pitch:10,shot:2,status:'idle',outMode:'image',modelId:'qa::gpt-image-2',name:'多角度'}},
 {id:'light',type:'relight',position:{x:1200,y:500},data:{azimuth:60,elevation:10,brightness:50,color:'',smart:false,rim:false,status:'idle',outMode:'image',modelId:'qa::gpt-image-2',name:'打光'}},
 {id:'comfy',type:'comfy',position:{x:1600,y:500},data:{templateId:'qa-comfy',params:{},status:'idle',name:'ComfyUI'}},
];
useBoard.setState(s=>({nodes:[...s.nodes,...extra] as any,edges:[...s.edges,...['angle','light'].map(id=>({id:'ref-'+id,source:'planar',target:id}))]}));
useSettings.setState(s=>({settings:{...s.settings,save:{...s.settings.save,autoSave:false},comfy:{...s.settings.comfy,host:location.origin+'/__qa_comfy'}}}));
useComfy.setState({loaded:true,online:'ok',templates:[{id:'qa-comfy',name:'隔离工作流',createdAt:0,workflow:{'1':{class_type:'SaveImage',inputs:{filename_prefix:'qa'}}},params:[],outputNodeId:'1'}]});
async function openPoster(){await newPoster('poster',source);useUi.setState({layerEditorMode:'poster'});useUi.getState().setLayerEditorNodeId('poster');}
Object.assign(q,{openPoster,runAllFlows,useJobCenter,vectorStarts:()=>vectorStarts,extraIds:extra.map(n=>n.id)});
q.checkOwnership=(calls:{code:string;file:string;line:number;details:string}[])=>{
 const boardId=q.boardId,id='planar',directorId='coverage-director',projectId='coverage-project';
 useBoard.setState(s=>({nodes:[...s.nodes,{id:directorId,type:'director',position:{x:-1000,y:0},data:{projectId,status:'idle'}}] as any}));
 const results=calls.map((site,index)=>{
  let key='',signal:AbortSignal|undefined;
  const sample={nodeId:id,sourceNodeId:id,boardId,projectId,label:'覆盖检查',segmentId:'segment',cancellable:true,cancelRun:()=>{}};
  const taskId=Object.assign(()=>`coverage:${index}`,{toString:()=>`coverage:${index}`});
  const ctx={beginTask:(raw:string,kind:string,details:any)=>{key=typeof raw==='string'?raw:`coverage:${index}`;signal=q.runControl.beginTask(key,kind,details);},
   useBoard,useUi,id,nodeId:id,srcNodeId:id,selId:id,ownerId:id,boardId,nodeBoard:boardId,origin:boardId,originBoard:boardId,
   s:useBoard.getState(),policy:{boardId},taskId,batchId:`coverage-batch:${index}`,key:`coverage-key:${index}`,label:'覆盖检查',kind:'imageGen',
   details:{nodeId:id,boardId},job:sample,target:{...sample,nodeId:undefined,boardId:undefined},input:sample,draft:sample,current:sample,authRef:{current:sample},props:sample,
   all:[id],ids:[id],mode:'inpaint',view:'enhance',editor:'quick',sessionId:0,reopen:()=>{},onReopen:()=>{},openVectorPartsSettings:()=>{}};
  new Function('ctx',`with(ctx){${site.code}}`)(ctx);
  const task=q.runControl.useRunTasks.getState().tasks[key];if(!task)throw Error(site.file+':'+site.line+' 未登记');
  if(!/scope\s*:\s*['"]global/.test(site.details)&&(!task.nodeId||task.boardId!==boardId))throw Error(site.file+':'+site.line+' 归属不能解析');
  if(!task.kind||!task.title)throw Error('缺少类型或标题');
  q.runControl.abortNode(key);q.runControl.endTask(key,signal);
  return {file:site.file,line:site.line,nodeId:task.nodeId,boardId:task.boardId,scope:task.scope,editor:task.editor,title:task.title,pass:true};
 });
 useBoard.setState(s=>({nodes:s.nodes.filter(n=>n.id!==directorId)}));return results;
};
const host=document.createElement('div');document.body.append(host);const root=createRoot(host);root.render(<Toasts/>);import.meta.hot?.dispose(()=>{root.unmount();host.remove();});
