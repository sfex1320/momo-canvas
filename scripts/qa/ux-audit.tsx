/** 真实组件隔离装载：不启动应用初始化、原生服务、模型或用户持久化。 */
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ReactFlowProvider,useReactFlow} from '@xyflow/react';
import {Titlebar, BoardHistoryPop} from '../../src/modules/shell/Titlebar';
import {SmartCanvas} from '../../src/modules/canvas/SmartCanvas';
import {SettingsDialog} from '../../src/modules/settings/SettingsDialog';
import {AgentPanel} from '../../src/modules/agent/AgentPanel';
import {GalleryDock} from '../../src/modules/shell/GalleryDock';
import {Workspace} from '../../src/ui/Workspace';
import {AssetLibrary} from '../../src/modules/assets/AssetLibrary';
import {SyncCenter} from '../../src/modules/comfySync/SyncCenter';
import {TemplateManager} from '../../src/modules/comfy/TemplateManager';
import {DirectorStudio} from '../../src/modules/director/DirectorStudio';
import {LayerEditor} from '../../src/modules/canvas/LayerEditor';
import {VectorRebuildPanel} from '../../src/modules/canvas/VectorRebuildPanel';

import {PosterRebuildPanel} from '../../src/modules/canvas/PosterRebuildPanel';
import {ErrorDialog} from '../../src/ui/ErrorNotice';
import {AskCard} from '../../src/modules/director/AskCard';
import {Modal} from '../../src/ui/kit';
import {PopSelect} from '../../src/ui/PopSelect';
import {IcSun,IcMoon} from '../../src/ui/icons';
import {useBoard,defaultData} from '../../src/core/stores/boardStore';
import {useSettings} from '../../src/core/stores/settingsStore';
import {useUi} from '../../src/core/stores/uiStore';
import {useAssets} from '../../src/core/stores/assetStore';
import {useDirector} from '../../src/core/stores/directorStore';
import {useComfy} from '../../src/core/stores/comfyStore';
import {useComfySync} from '../../src/core/stores/comfySyncStore';
import {useAgent} from '../../src/core/stores/agentStore';
import {useRunLog} from '../../src/core/stores/logStore';
import type {NodeKind} from '../../src/core/types';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/shell/shell.css';
import '../../src/modules/settings/settings.css';
if(!import.meta.env.DEV || location.hostname!=='[::1]')throw Error('只允许本机开发验收');
const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;
const ctx=canvas.getContext('2d')!;ctx.fillStyle='#7895ac';ctx.fillRect(0,0,640,360);ctx.fillStyle='#ece0c8';ctx.fillRect(220,80,200,220);const image=canvas.toDataURL();
const posterFixture=await fetch('/docs/qa/poster-rebuild/artifacts/fixture.json').then(r=>r.json());
const node=(kind:NodeKind='image',status='idle')=>({id:'sample',type:kind,position:{x:110,y:100},selected:true,data:{...defaultData(kind),status,...(kind==='image'?{src:image}:{}),...(status==='done'?{results:[image]}:{}),...(status==='error'?{error:'隔离验收：网络连接失败，请检查网络后重试。'}:{})}});
const record={meta:{id:'audit',name:'界面抽查 · 隔离画布',createdAt:1,updatedAt:1,viewport:{x:0,y:0,zoom:1}},nodes:[],edges:[]};
// 隔离画布已由本夹具装载；助手读取任务记录时不再重新从空存储初始化画布。
useBoard.setState({loaded:true,init:async()=>{},activeId:'audit',boards:{audit:record},order:['audit'],archived:{},nodes:[],edges:[]});
useAssets.setState({loaded:true,items:[],folders:[]});useComfy.setState({loaded:true,templates:[]});useComfySync.setState({loaded:true});
useDirector.setState({loaded:true});
const project=useDirector.getState().createProject('director','audit','隔离验收短片');
// 后续进入工位的 init 只读取这个已装载的隔离项目。
useDirector.setState({init:async()=>{}});
useRunLog.setState({loaded:true,init:async()=>{}});
useSettings.setState(s=>({loaded:true,settings:{...s.settings,comfy:{...s.settings.comfy,host:''},models:{providers:[],defaults:{}},save:{...s.settings.save,autoSave:false}}}));
const settings=['providers','agent','request','search','budget','localModels','asr','enhanceModels','vectorParts','codex','comfy','mcp','eagle','skills','appearance','hotkeys','sound','save','network','usageStats','about'];
const stations=['scripts','characters','director','image','h3','mv','post'];
function AuditViewport(){const flow=useReactFlow();Object.assign(window,{uxAuditFlow:flow});return null;}
function Audit(){
 const planarId=useUi(s=>s.layerEditorNodeId),agentOpen=useUi(s=>s.agentOpen),zen=useUi(s=>s.zen);
 const [mode,setMode]=useState('canvas-empty'),[modalAsk,setModalAsk]=useState(false);
 const change=(next:string)=>{
  useUi.setState({settingsOpen:false,agentOpen:false,galleryOpen:false,comfySyncOpen:false,templateMgrOpen:false,directorOpen:false,layerEditorNodeId:null,layerEditorMode:null,vectorRebuildNodeId:null,sceneEditorNodeId:null,errlogOpen:false,runLogOpen:false,mediaEdit:null,addMenu:null,spotlightOpen:false,searchOpen:false,toasts:[]});
  useUi.setState({planarSheetNodeId:null});
  useAssets.setState({open:false,items:[]});useAgent.setState({running:false,messages:[]});
  useBoard.setState({nodes:[],edges:[]});
  if(next.startsWith('settings-'))useUi.getState().openSettings(next.slice(9));
  else if(next.startsWith('director-')){
   useDirector.getState().updateProject(project.id,{studioUi:{station:next.slice(9) as any}});
   useUi.setState({directorOpen:true,directorProjectId:project.id,directorNodeId:'director'});
  }else if(next.startsWith('node-')){
   const [,kind,status]=next.split('-');let n={...node(kind as NodeKind,status),id:next};
   if(kind==='multiAngle')Object.assign(n.data,{foregroundOcclusion:'slight',foregroundObject:'树叶'});
   if(kind==='sceneComposite')Object.assign(n.data,{autoAnalyze:false,autoPlace:false});
   useBoard.setState({nodes:[n]});
  }else if(next.startsWith('params-')||next==='comfy-params'){
   if(next==='comfy-params'){
    useComfy.setState({templates:[{id:'audit-workflow',name:'隔离参数工作流',createdAt:1,workflow:{'1':{class_type:'QA',inputs:{}}},params:[{key:'1.prompt',nodeId:'1',input:'prompt',kind:'text',label:'提示词',value:'隔离验收提示词',multiline:true},{key:'1.steps',nodeId:'1',input:'steps',kind:'number',label:'步数',value:20},{key:'1.seed',nodeId:'1',input:'seed',kind:'number',label:'种子',value:1}]}]});
    useBoard.setState({nodes:[{...node('comfy'),id:next,data:{...defaultData('comfy'),templateId:'audit-workflow'}}]});
   }else useBoard.setState({nodes:[{...node('imageGen'),id:next}]});
  }else if(next.startsWith('edit-') || next.startsWith('media-') || ['elements','poster','vector','composite'].includes(next)){
   useBoard.setState({nodes:[node()]});
   if(next.startsWith('edit-'))useUi.setState({nodeEditNavigation:{nodeId:'sample',view:next.slice(5)}});
   if(next.startsWith('media-'))useUi.getState().openMediaEdit('sample',next.slice(6) as any);
   if(next==='elements'||next==='poster')useUi.setState({layerEditorNodeId:'sample',layerEditorMode:next==='poster'?'poster':'quick'});
   if(next==='vector')useUi.setState({vectorRebuildNodeId:'sample'});
   if(next==='composite')useBoard.setState({nodes:[{...node('sceneComposite'),data:{...defaultData('sceneComposite'),autoAnalyze:false,autoPlace:false,background:{src:image,width:640,height:360},layers:[]}}]});
   if(next==='composite')useUi.setState({sceneEditorNodeId:'sample'});
  }else if(next.startsWith('planar')){
   useBoard.setState({nodes:[node(),...(next==='planar-result'?[{...node(),id:'sheet',data:{src:image,planarSheet:{sourceNodeId:'sample',prompt:'隔离总稿',width:2048,height:1536}}}]:[])]});
   useUi.getState().setPlanarSheetNodeId(next==='planar-result'?'sheet':'sample');
  }else if(next.startsWith('assistant')){
   useUi.getState().setAgentOpen(true);
   if(next==='assistant-messages')useAgent.setState({messages:[{id:'u',role:'user',text:'请帮我整理图片创意。',time:1},{id:'a',role:'assistant',kind:'chat',text:'可以从主体、构图和光线三个方面整理。',time:2}]});
   if(next==='assistant-running')useAgent.setState({running:true});
  }else if(next.startsWith('assets')){
   useAssets.setState({open:true,items:next==='assets-empty'?[]:Array.from({length:12},(_,i)=>({id:`a${i}`,kind:'image' as const,path:image,thumb:image,name:`测试素材 ${i+1}`,prompt:'隔离素材',createdAt:1,boardId:'audit'}))});
  }else if(next==='sync')useUi.setState({comfySyncOpen:true});
  else if(next==='templates')useUi.setState({templateMgrOpen:true});
  else if(next==='errors')useUi.setState({errlogOpen:true,errlog:[{id:'err',time:1,source:'生图',message:'隔离验收错误：网络连接失败，任务已停止。'}]});
  else if(next==='runlog'){
   useRunLog.setState({entries:[{id:'log',ts:1,method:'POST',url:'https://example.invalid/v1/images/generations',status:400,ok:false,durMs:250,count:1,reqBody:'{"prompt":"隔离请求"}',respBody:'{"error":"隔离错误"}'}]});useUi.setState({runLogOpen:true});
  }else if(next==='add-menu')useUi.setState({addMenu:{flowX:0,flowY:0,screenX:300,screenY:130}});
  setMode(next);
  setModalAsk(false);
 };
 Object.assign(window,{uxAudit:{change,settings,stations,board:useBoard,ui:useUi,assets:useAssets,agent:useAgent,settingsStore:useSettings,image}});
 return <ReactFlowProvider><AuditViewport/><Titlebar/><Workspace><SmartCanvas/>{agentOpen&&!zen&&<AgentPanel/>}<GalleryDock/></Workspace>
  {mode.startsWith('settings-')&&<SettingsDialog/>}
  <AssetLibrary/>
  {mode.startsWith('director-')&&<DirectorStudio/>}
  {mode==='sync'&&<SyncCenter/>}{mode==='templates'&&<TemplateManager/>}
  {mode==='elements'&&<LayerEditor/>}{mode==='vector'&&<VectorRebuildPanel/>}
  {mode==='poster'&&<PosterRebuildPanel nodeId="sample" onClose={()=>change('canvas-empty')} fixture={{job:{...posterFixture,sourceNodeId:'sample',boardId:'audit',sourceSrc:image,stage:'review_text',layers:posterFixture.layers.map((l:any)=>({...l,src:image}))},fonts:[]}}/>}
  {mode.startsWith('planar')&&planarId&&<LayerEditor/>}
  {mode==='history'&&<div style={{position:'fixed',left:12,top:60,zIndex:200}}><BoardHistoryPop list={Array.from({length:15},(_,i)=>({...record,meta:{...record.meta,id:`h${i}`,name:`历史画布 ${i+1}`}}))} onPick={()=>{}} onPurge={()=>{}}/></div>}
  {mode==='error-dialog'&&<ErrorDialog message="隔离错误：任务已停止，请检查网络。" onClose={()=>change('canvas-empty')}/>}
  {mode==='confirm-card'&&<AskCard text="确认删除这份隔离草稿？此操作不可撤销。" danger okText="确认删除" onConfirm={()=>change('canvas-empty')} onCancel={()=>change('canvas-empty')}/>}
  {(mode==='dialog'||mode==='dialog-nested')&&<Modal title="隔离确认对话框" onClose={()=>change('canvas-empty')} footer={<button className="btn" onClick={()=>change('canvas-empty')}>取消</button>}>保留当前画布，返回后可继续编辑。{mode==='dialog-nested'&&<><PopSelect aria-label="隔离下拉" triggerIcon value="day" onChange={()=>{}} options={[{value:'day',label:'白天',icon:<IcSun/>},{value:'night',label:'夜晚',icon:<IcMoon/>}]}/><button className="btn" onClick={()=>setModalAsk(true)}>打开嵌套确认</button></>}</Modal>}
  {mode==='dialog-nested'&&modalAsk&&<AskCard text="仅关闭这张嵌套卡" onConfirm={()=>setModalAsk(false)} onCancel={()=>setModalAsk(false)}/>}
 </ReactFlowProvider>;
}
const root=createRoot(document.getElementById('root')!);root.render(<Audit/>);import.meta.hot?.dispose(()=>root.unmount());
