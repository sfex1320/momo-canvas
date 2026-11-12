import { createRoot } from 'react-dom/client';
import { ReactFlow, ReactFlowProvider, Background, type ReactFlowInstance } from '@xyflow/react';
import { ImageEditNode } from '../../src/modules/canvas/nodes/ImageEditNode';
import { VideoEnhanceNode } from '../../src/modules/canvas/nodes/VideoEnhanceNode';
import { VideoNode } from '../../src/modules/canvas/nodes/VideoNode';
import { ImageNode } from '../../src/modules/canvas/nodes/ImageNode';
import { useBoard } from '../../src/core/stores/boardStore';
import { useSettings } from '../../src/core/stores/settingsStore';
import { makeVideoPoster } from '../../src/ui/VideoThumb';
import { runAgentImageGeometry } from '../../src/core/agentRuntime/derivedImageGeometry';
import type { AppNode } from '../../src/core/types';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';
import '@xyflow/react/dist/style.css';

// 仅内存与浏览器本地像素夹具；不初始化用户数据或任何模型连接。
const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 200;
const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#efeddf'; ctx.fillRect(0,0,320,200); ctx.fillStyle = '#d95236'; ctx.fillRect(28,20,130,160); ctx.fillStyle = '#263d43'; ctx.beginPath(); ctx.arc(230,100,58,0,Math.PI*2); ctx.fill(); ctx.fillStyle = '#f4c564'; ctx.fillRect(70,70,150,60);
const source = canvas.toDataURL('image/png');
const crop = await runAgentImageGeometry(source,{operation:'crop',aspect:'16:9',anchor:'center'});
const grid = await runAgentImageGeometry(source,{operation:'gridSplit',rows:2,cols:3});
const transparent = document.createElement('canvas'); transparent.width=320; transparent.height=200; const tc=transparent.getContext('2d')!; tc.beginPath(); tc.arc(230,100,58,0,Math.PI*2); tc.clip(); tc.drawImage(canvas,0,0); const cutout=transparent.toDataURL('image/png');
const video = new URL('../fixtures/agent-retained-video.mp4', import.meta.url).href;
const videoPoster=video?await makeVideoPoster(video):null;
const nodes: AppNode[] = [
  {id:'source',type:'image',position:{x:-500,y:40},data:{src:source,status:'done',name:'原图 · 始终保留'}},
  {id:'video-source',type:'video',position:{x:-500,y:390},data:{src:video,status:'done',name:'原视频 · 始终保留'}},
  {id:'crop',type:'imageEdit',position:{x:0,y:15},data:{operation:'crop',results:crop.outputs.map(o=>o.src),status:'done',productionReady:true,agentSummary:'Agent 裁剪 · 16:9居中',reportDetail:'按16:9居中裁剪到新节点。实际尺寸320×180，逐像素对应原图区域；原图保留。'}},
  {id:'grid',type:'imageEdit',position:{x:480,y:15},data:{operation:'gridSplit',results:grid.outputs.map(o=>o.src),status:'done',productionReady:true,agentSummary:'Agent 切图 · 2行3列',reportDetail:'6张切片保留在同一结果节点，可逐张查看和保存；份数、切线、尺寸与原图像素已核对。'}},
  {id:'cutout',type:'imageEdit',position:{x:0,y:370},data:{operation:'cutout',results:[cutout],status:'done',productionReady:false,agentSummary:'Agent 抠图 · 需要检查',reportDetail:'此处为离线界面夹具。展示透明结果及待检查状态；本轮未运行真实识图模型或SAM。'}},
  {id:'video',type:'videoEnhance',position:{x:480,y:370},data:{status:'done',resultUrl:video,resultW:1280,resultH:720,elapsedMs:1800,agentSummary:'Agent 视频放大 · 已核对',reportDetail:'离线界面夹具；视频来自工作区已有离线MP4夹具，真实SeedVR2验证另列待补跑。'}},
];
const edges = ['crop','grid','cutout','video'].map(target=>({id:'source-'+target,source:target==='video'?'video-source':'source',target,sourceHandle:'out',targetHandle:'in'}));
useBoard.setState({loaded:true,activeId:'p19-ui',nodes,edges,boards:{'p19-ui':{meta:{id:'p19-ui',name:'本地编辑离线验收'},nodes,edges}}} as never);
useSettings.setState(s=>({settings:{...s.settings,theme:'light'}}));
let flow: ReactFlowInstance;
Object.assign(window,{p19DerivedUI:{ready:false,videoFixture:!!video,videoPoster:!!videoPoster?.poster,nodes,source,setTheme:(theme:string)=>{document.documentElement.dataset.theme=theme;},fit:()=>flow.fitView({padding:.1,maxZoom:1}),focusNarrow:()=>flow.setViewport({x:20,y:58,zoom:.75})}});
const style=document.createElement('style');style.textContent='html,body,#root{height:100%;width:100%;margin:0;overflow:hidden}body{background:var(--bg-app);color:var(--text-1)}.p19-ui{height:100%;width:100%;position:relative}.p19-caption{position:absolute;top:12px;left:16px;z-index:5;color:var(--text-3);font-size:12px;pointer-events:none}';document.head.append(style);
createRoot(document.getElementById('root')!).render(<ReactFlowProvider><main className="p19-ui"><p className="p19-caption">创作助手 · 本地编辑结果（离线验收夹具）</p><ReactFlow nodes={nodes} edges={edges} nodeTypes={{image:ImageNode,video:VideoNode,imageEdit:ImageEditNode,videoEnhance:VideoEnhanceNode}} fitView fitViewOptions={{padding:.1,maxZoom:1}} onInit={instance=>{flow=instance;Object.assign((window as any).p19DerivedUI,{ready:true});}}><Background/></ReactFlow></main></ReactFlowProvider>);
