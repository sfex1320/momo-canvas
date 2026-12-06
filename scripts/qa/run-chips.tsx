/** 真实画布和运行窗口；侧栏只挂载同尺寸表面，避免助手自动初始化。 */
import {createRoot} from 'react-dom/client';
import {ReactFlowProvider} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {SmartCanvas} from '../../src/modules/canvas/SmartCanvas';
import {Workspace} from '../../src/ui/Workspace';
import {RunningNodes} from '../../src/modules/shell/Titlebar';
import {Toasts} from '../../src/ui/Toasts';
import {useBoard} from '../../src/core/stores/boardStore';
import {useUi} from '../../src/core/stores/uiStore';
import {useSettings} from '../../src/core/stores/settingsStore';
import {DEFAULT_SETTINGS,type AppNode} from '../../src/core/types';
import * as run from '../../src/core/runControl';
import * as quick from '../../src/core/quickElements';
import {quickElementFingerprint} from '../../src/core/quickElementRules';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/shell/shell.css';
import '../../src/modules/canvas/canvas.css';
import '../../src/modules/agent/agent.css';
if(!import.meta.env.DEV)throw Error('仅开发验收');
const canvas=document.createElement('canvas');canvas.width=256;canvas.height=128;
const ctx=canvas.getContext('2d')!;ctx.fillStyle='#fff';ctx.fillRect(0,0,256,128);ctx.fillStyle='#23866d';ctx.fillRect(24,16,60,96);ctx.fillRect(160,16,60,96);
const source=canvas.toDataURL();
const nodes:AppNode[]=Array.from({length:5},(_,i)=>({id:`n${i+1}`,type:'image',position:{x:i*320,y:100},data:{src:source,name:i===0?'主视觉海报的很长很长的节点名称':`处理节点 ${i+1}`,status:'done'}}));
nodes.push({id:'gen',type:'imageGen',position:{x:0,y:450},data:{prompt:'隔离生成栏',status:'idle',n:1,parallel:1}} as AppNode);
const remote:AppNode={id:'remote',type:'image',position:{x:200,y:100},data:{src:source,name:'其他画布的矢量重建',status:'done'}};
const boardId='chips-A',other='chips-B';
useSettings.setState({settings:{...DEFAULT_SETTINGS,theme:'light',save:{...DEFAULT_SETTINGS.save,autoSave:false},models:{providers:[],defaults:{}}}});
useBoard.setState({loaded:true,activeId:boardId,nodes,edges:[],archived:{},order:[boardId,other],boards:{[boardId]:{meta:{id:boardId,name:'小窗验收',createdAt:0,updatedAt:0},nodes,edges:[]},[other]:{meta:{id:other,name:'其他画布',createdAt:0,updatedAt:0},nodes:[remote],edges:[]}}});
function Surfaces(){const agent=useUi(s=>s.agentOpen),gallery=useUi(s=>s.galleryOpen);return <>{agent&&<aside className="agent-panel" aria-label="助手占位面板"/>}{gallery&&<aside className="gallery-dock glass" aria-label="记录占位面板"/>}</>;}
const root=createRoot(document.getElementById('root')!);
root.render(<ReactFlowProvider><div className="titlebar"><RunningNodes/></div><Workspace><SmartCanvas/><Surfaces/></Workspace><Toasts/></ReactFlowProvider>);
function reset(){for(const [id] of Object.entries(run.useRunTasks.getState().tasks)){run.abortNode(id);run.endTask(id);}run.flushRunNotifications();run.useRunTasks.setState({recent:[]});useUi.setState({toasts:[],vectorRebuildNodeId:null,layerEditorNodeId:null,runNavigation:null,zen:false,agentOpen:false,galleryOpen:false});useBoard.getState().switchBoard(boardId);}
function seed(count:number,percent=true){reset();for(let i=0;i<count;i++)run.beginTask(`chips:${i}`,'vectorRebuild',{nodeId:`n${i+1}`,boardId,editor:'vector',percent:percent?20+i:undefined,progress:`处理阶段 ${i+1}`});}
Object.assign(window,{chipsQA:{run,quick,useBoard,useUi,source,boardId,other,seed,reset,quickElementFingerprint}});
import.meta.hot?.dispose(()=>root.unmount());
