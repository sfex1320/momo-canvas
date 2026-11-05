/** 真实画布、面板、Worker 与 HTTP 协议；费用接口仅由 Playwright 隔离响应。 */
import {createRoot} from 'react-dom/client';
import {ReactFlowProvider} from '@xyflow/react';
import {Titlebar} from '../../src/modules/shell/Titlebar';
import {SmartCanvas} from '../../src/modules/canvas/SmartCanvas';
import {VectorRebuildEditor} from '../../src/modules/canvas/VectorRebuildPanel';
import {LayerEditor} from '../../src/modules/canvas/LayerEditor';

import {useBoard} from '../../src/core/stores/boardStore';
import {useUi} from '../../src/core/stores/uiStore';
import {useSettings} from '../../src/core/stores/settingsStore';
import {useAssets} from '../../src/core/stores/assetStore';
import {DEFAULT_SETTINGS,type AppNode} from '../../src/core/types';
import * as vector from '../../src/core/vectorRebuild';
import * as quick from '../../src/core/quickElements';
import * as runControl from '../../src/core/runControl';
import * as nodeEdit from '../../src/core/nodeEdit';
import {runCurrentNode} from '../../src/core/runner';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/shell/shell.css';
import '../../src/modules/canvas/canvas.css';
if(!import.meta.env.DEV)throw Error('仅开发验收');
const NativeWorker=window.Worker,deliveries:Array<()=>void>=[];
let held=false,workerStarts=0;
window.Worker=class extends NativeWorker{
 constructor(url:string|URL,opts?:WorkerOptions){super(url,opts);workerStarts++;this.addEventListener('message',event=>{
  if(!held||!['result','refitResult'].includes(event.data?.type))return;
  event.stopImmediatePropagation();const receiver=this.onmessage;deliveries.push(()=>receiver?.call(this,event));
 });}
};
const canvas=document.createElement('canvas');canvas.width=canvas.height=96;
const ctx=canvas.getContext('2d')!;ctx.fillStyle='#f9d23e';ctx.beginPath();ctx.arc(48,48,35,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#171d29';ctx.lineWidth=3;ctx.stroke();ctx.fillStyle='#171d29';ctx.fillRect(50,26,5,5);
const source=canvas.toDataURL('image/png');
const nodes:AppNode[]=['vector','quick','edit','planar','flow'].map((id,i)=>({id,type:id==='flow'?'imageGen':'image',position:{x:i*370,y:0},data:id==='flow'?{prompt:'隔离生成',modelId:'qa::gpt-image-2',status:'idle',n:1,parallel:1}:{src:source,status:'done',name:({vector:'矢量小黄鸭',quick:'快速拆件',edit:'局部重绘',planar:'平面总稿'} as Record<string,string>)[id]}} as AppNode));
const boardId='background-A',other='background-B';
useSettings.setState({settings:{...DEFAULT_SETTINGS,theme:'light',models:{providers:[{id:'qa',name:'隔离协议',baseUrl:'http://127.0.0.1:1494/v1',apiKey:'qa-only',models:{image:{protocol:'openai',models:['gpt-image-2','gpt-image-2.5']},chat:{protocol:'openai',models:['gpt-4o']}}}],defaults:{image:'qa::gpt-image-2',chat:'qa::gpt-4o'}}}});
useAssets.setState({loaded:false,items:[],folders:[]});
useBoard.setState({activeId:boardId,loaded:true,nodes,edges:[],order:[boardId,other],archived:{},boards:{[boardId]:{meta:{id:boardId,name:'后台任务画布',updatedAt:0,createdAt:0},nodes,edges:[]},[other]:{meta:{id:other,name:'其他画布',updatedAt:0,createdAt:0},nodes:[],edges:[]}}});
function Panels(){const vectorId=useUi(s=>s.vectorRebuildNodeId),layer=useUi(s=>s.layerEditorNodeId);return <>{vectorId&&<VectorRebuildEditor key={vectorId} nodeId={vectorId} partMasks={[]}/ >}{layer&&<LayerEditor/>}</>;}
const root=createRoot(document.getElementById('root')!);
root.render(<ReactFlowProvider><Titlebar/><SmartCanvas/><Panels/></ReactFlowProvider>);
async function prepareVector(){let d=await vector.openVectorRebuild('vector');d=vector.saveVectorRebuild({...d,config:{...d.config,engine:'structured-redraw',tolerance:1}});useUi.getState().setVectorRebuildNodeId('vector');return d;}
function startEdit(){useUi.getState().openMediaEdit('edit','inpaint');const mask=document.createElement('canvas');mask.width=mask.height=96;const c=mask.getContext('2d')!;c.fillStyle='#fff';c.fillRect(20,20,40,40);useUi.getState().patchMediaEdit({mask:mask.toDataURL(),prompt:'变为蓝色',modelId:'qa::gpt-image-2'});return nodeEdit.applyInpaint('edit');}
Object.assign(window,{backgroundQA:{useBoard,useUi,useSettings,runControl,quick,vector,nodeEdit,source,boardId,other,prepareVector,startEdit,runCurrentNode,gate:{hold:()=>{held=true;},waiting:()=>deliveries.length,release:()=>{held=false;deliveries.splice(0).forEach(fn=>fn());},workerStarts:()=>workerStarts}}});
import.meta.hot?.dispose(()=>root.unmount());
