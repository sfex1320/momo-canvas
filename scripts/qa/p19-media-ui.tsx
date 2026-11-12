import { createRoot } from 'react-dom/client';
import { Background, ReactFlow, ReactFlowProvider, type ReactFlowInstance } from '@xyflow/react';
import { AudioGenNode } from '../../src/modules/canvas/nodes/AudioGenNode';
import { VideoDubNode } from '../../src/modules/canvas/nodes/VideoDubNode';
import { SceneCompositeNode } from '../../src/modules/canvas/nodes/SceneCompositeNode';
import { ImageEditNode } from '../../src/modules/canvas/nodes/ImageEditNode';
import { AgentRunFeed } from '../../src/modules/agent/AgentRunFeed';
import { AgentRunMedia } from '../../src/modules/agent/AgentRunMedia';
import { useBoard } from '../../src/core/stores/boardStore';
import { useSettings } from '../../src/core/stores/settingsStore';
import { useAgent } from '../../src/core/stores/agentStore';
import { loadAgentRuns, useAgentRuns } from '../../src/core/agentRuntime/store';
import { createAgentGoalState } from '../../src/core/agentRuntime/goalPlan';
import { DEFAULT_AGENT_LIMITS } from '../../src/core/agentRuntime/plan';
import { createSceneLayer, normalizeScene } from '../../src/core/sceneComposite/state';
import type { AgentRuntimeRun, AppNode } from '../../src/core/types';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';
import '../../src/modules/canvas/sceneComposite/sceneComposite.css';
import '@xyflow/react/dist/style.css';

// 内存夹具不加载用户配置，不发模型、网络或原生请求。
const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 200;
const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#eae6dd'; ctx.fillRect(0,0,320,200);
ctx.fillStyle = '#254e58'; ctx.fillRect(70,40,180,125); const image = canvas.toDataURL();
const layer = createSceneLayer({src:image,label:'海报素材'},1.6,1.6);
const audioBytes = new Uint8Array(44 + 9600); const view = new DataView(audioBytes.buffer);
for (const [at,text] of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']] as const) [...text].forEach((c,i)=>audioBytes[at+i]=c.charCodeAt(0));
view.setUint32(4,audioBytes.length-8,true); view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true); view.setUint32(24,24000,true); view.setUint32(28,48000,true); view.setUint16(32,2,true); view.setUint16(34,16,true); view.setUint32(40,9600,true);
const audio = URL.createObjectURL(new Blob([audioBytes],{type:'audio/wav'}));
const nodes: AppNode[] = [
  {id:'audio-empty',type:'audioGen',position:{x:0,y:0},data:{status:'idle',text:'欢迎来到周末市集。'}},
  {id:'audio-result',type:'audioGen',position:{x:360,y:0},data:{status:'done',text:'欢迎来到周末市集。',resultUrl:audio,productionReady:true,agentSummary:'Agent 已生成音频',mediaFacts:{audioFacts:{decoded:true,durationSec:.2,format:'wav'}},reportDetail:'离线界面夹具：实际音频播放器可解码，本轮未调用真实音频模型。'}},
  {id:'dub',type:'videoDub',position:{x:0,y:290},data:{status:'idle',mode:'replace',agentManualMedia:{kind:'videoDub',status:'waiting'},agentSummary:'Agent 已连接视频和音频 · 等待选择音轨方式'}},
  {id:'scene',type:'sceneComposite',position:{x:360,y:290},data:{...normalizeScene({status:'idle',background:{src:image,label:'背景'},layers:[layer],inputsBound:true,autoAnalyze:false,autoPlace:false}),agentManualMedia:{kind:'sceneComposite',status:'waiting'},agentSummary:'Agent 已接好背景和素材 · 等待你放置'}},
  {id:'mark',type:'imageEdit',position:{x:780,y:0},data:{status:'idle',operation:'mark',result:image,results:[image],productionReady:false,agentManualMedia:{kind:'mark',status:'waiting'},agentSummary:'Agent 已准备标记入口 · 等待你绘制'}},
];
useBoard.setState({loaded:true,activeId:'media-ui',nodes,edges:[],boards:{'media-ui':{nodes,edges:[],meta:{id:'media-ui',name:'媒体界面验证'}}}} as never);
useSettings.setState(s=>({settings:{...s.settings,theme:'light',models:{...s.settings.models,providers:[]}}}));
useAgent.setState({conversationId:'media-ui',running:false});
const goal='把视频配上这段旁白，请先让我选择音轨方式。';
const run: AgentRuntimeRun = {schemaVersion:1,id:'media-ui',boardId:'media-ui',conversationId:'media-ui',revision:1,goal,mode:'autonomous',status:'waiting_approval',applied:true,modelsSignature:'offline',summary:'请选择配音方式',assumptions:[],questions:[],events:[],createdAt:1,updatedAt:1,planningCalls:0,limits:{...DEFAULT_AGENT_LIMITS},tasks:[{id:'dub',nodeId:'dub',kind:'videoDub',goal:'为视频添加旁白',data:{},dependsOn:[],inputs:[],agent:'production',skills:[],status:'waiting_approval',attempts:[],outputAssetIds:[],quality:[]}],goalSupervisor:{...createAgentGoalState(goal,'offline::chat','offline'),phase:'waiting_user',question:{id:'choice',text:'这段视频的配音要怎样处理原音轨？原视频会保留。',options:['替换原音轨','与原音轨混音','取消'],requirementChange:false}}};
await loadAgentRuns();
useBoard.setState({loaded:true,activeId:'media-ui',nodes,edges:[],boards:{'media-ui':{nodes,edges:[],meta:{id:'media-ui',name:'媒体界面验证'}}}} as never);
useAgentRuns.setState({loaded:true,runs:[run]});
let flow: ReactFlowInstance;
Object.assign(window,{p19MediaUI:{ready:false,state:()=>({board:useBoard.getState().activeId,runs:useAgentRuns.getState()}),setTheme:(theme:string)=>{document.documentElement.dataset.theme=theme;},fit:()=>flow.fitView({padding:.09,maxZoom:.95}),narrow:()=>flow.setViewport({x:14,y:45,zoom:.94})}});
const style=document.createElement('style');style.textContent='html,body,#root{height:100%;margin:0}body{background:var(--bg-app);color:var(--text-1)}.p19-media-ui{height:100%;display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:var(--sp-3);padding:var(--sp-3);box-sizing:border-box}.p19-media-canvas{min-width:0;height:100%;border:1px solid var(--panel-border);border-radius:var(--r-md)}.p19-media-side{min-width:0;overflow:auto}.p19-media-side>p{color:var(--text-3);font-size:var(--fs-sm)}@media(max-width:800px){.p19-media-ui{height:auto;grid-template-columns:minmax(0,1fr)}.p19-media-canvas{height:620px}.p19-media-side{overflow:visible}.p19-media-ui .ag-run-feed{max-width:100%}}';document.head.append(style);
createRoot(document.getElementById('root')!).render(<ReactFlowProvider><main className="p19-media-ui"><div className="p19-media-canvas"><ReactFlow nodes={nodes} edges={[]} nodeTypes={{audioGen:AudioGenNode,videoDub:VideoDubNode,sceneComposite:SceneCompositeNode,imageEdit:ImageEditNode}} onInit={instance=>{flow=instance;Object.assign((window as any).p19MediaUI,{ready:true});}}><Background/></ReactFlow></div><aside className="p19-media-side"><p>音频与人工编辑 · 离线界面验证</p><AgentRunFeed runId="media-ui"/><AgentRunMedia result={{id:'audio',kind:'derived',title:'生成的音频',nodeId:'audio-result',previewSrc:audio,previewKind:'audio',available:true,review:'文件可解码',locationNote:'定位现有音频'}} locate={()=>{flow.setCenter(510,120,{zoom:1});}}/></aside></main></ReactFlowProvider>);
