import { createRoot } from 'react-dom/client';
import { ReactFlow, ReactFlowProvider, Background, type ReactFlowInstance } from '@xyflow/react';
import { ImageEditNode } from '../../src/modules/canvas/nodes/ImageEditNode';
import { EnhanceLocalNode } from '../../src/modules/canvas/nodes/EnhanceLocalNode';
import { RelightNode } from '../../src/modules/canvas/nodes/RelightNode';
import { MultiAngleNode } from '../../src/modules/canvas/nodes/MultiAngleNode';
import { ImageNode } from '../../src/modules/canvas/nodes/ImageNode';
import { useBoard, defaultData } from '../../src/core/stores/boardStore';
import { useSettings } from '../../src/core/stores/settingsStore';
import type { AppNode } from '../../src/core/types';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';
import '@xyflow/react/dist/style.css';

// 仅内存UI夹具，不加载用户配置、不触发任何运行入口。
const canvas=document.createElement('canvas');canvas.width=320;canvas.height=200;
const ctx=canvas.getContext('2d')!;ctx.fillStyle='#e8e1cf';ctx.fillRect(0,0,320,200);ctx.fillStyle='#2d5956';ctx.fillRect(20,20,170,160);ctx.fillStyle='#efb25b';ctx.beginPath();ctx.arc(230,110,54,0,2*Math.PI);ctx.fill();ctx.fillStyle='#ffffff';ctx.font='bold 28px sans-serif';ctx.fillText('AUTUMN',36,108);
const image=canvas.toDataURL('image/png');
const make=(id:string,type:string,x:number,y:number,data:Record<string,unknown>):AppNode=>({id,type:type as any,position:{x,y},data:{...defaultData(type as any),...data}});
const nodes:AppNode[]=[
  make('source','image',-500,0,{status:'done',src:image,name:'原图 · 保留'}),
  make('outpaint','imageEdit',0,0,{operation:'outpaint',status:'done',results:[image],productionReady:true,agentSummary:'Agent 扩图 · 640×200',reportDetail:'向右延伸320像素。整个原图区域逐像素保留；原始模型图和扩图结果分别保存。'}),
  make('inpaint','imageEdit',420,0,{operation:'inpaint',status:'done',results:[image],productionReady:true,agentSummary:'Agent 局部重绘 · 修改右侧装饰',reportDetail:'按指定区域重绘，修改范围占原图12%；区域外逐像素保留。'}),
  make('textEdit','imageEdit',840,0,{operation:'textEdit',status:'done',results:[image],productionReady:false,agentSummary:'Agent 改字 · 结果需要检查',reportDetail:'将“春日”改为“秋日”。修改范围外保真检查未通过，结果已保留，请检查后继续。'}),
  make('enhance','enhanceLocal',0,700,{status:'done',engine:'model',imageModelId:'offline::image',target:'4k',result:image,resultW:3840,resultH:2400,resultEngine:'model',modelLocalUsed:true,productionReady:true,qualityGate:'passed',agentSummary:'Agent 模型重绘 → 本地放大 · 3840×2400',report:'模型重绘→本地 · 已完成目标尺寸',reportDetail:'使用已选绘画模型生成一次，超出模型上限后接续本地放大；源图保留。'}),
  make('relight','relight',420,700,{status:'done',results:[image],picked:0,agentSummary:'Agent 打光 · 已生成1张新图',reportDetail:'从左侧加入暖光，原图和来源连线保留；实际数量和尺寸已核对。',productionReady:true}),
  make('multiAngle','multiAngle',840,700,{status:'done',results:[image],picked:0,yaw:45,agentSummary:'Agent 多角度 · 已生成1张新图',reportDetail:'环绕45°生成新视角，原图和来源连线保留；实际数量和尺寸已核对。',productionReady:true}),
];
const edges=nodes.filter(n=>n.id!=='source').map(n=>({id:'source-'+n.id,source:'source',target:n.id,sourceHandle:'out',targetHandle:'in'}));
useBoard.setState({loaded:true,activeId:'p19-paid-ui',nodes,edges,boards:{'p19-paid-ui':{meta:{id:'p19-paid-ui',name:'付费图片离线UI'},nodes,edges}}} as never);
useSettings.setState(s=>({settings:{...s.settings,theme:'light'}}));
let flow:ReactFlowInstance;
Object.assign(window,{p19PaidUI:{ready:false,setTheme:(theme:string)=>{document.documentElement.dataset.theme=theme;},focus:(id:string)=>{const n=nodes.find(n=>n.id===id)!;return flow.setViewport({x:20-n.position.x*.82,y:20-n.position.y*.82,zoom:.82});},edits:()=>flow.setViewport({x:60,y:35,zoom:1}),models:()=>flow.setViewport({x:60,y:-665,zoom:1})}});
const style=document.createElement('style');style.textContent='html,body,#root{height:100%;width:100%;margin:0;overflow:hidden}body{background:var(--bg-app);color:var(--text-1)}.paid-ui{height:100%;width:100%}';document.head.append(style);
createRoot(document.getElementById('root')!).render(<ReactFlowProvider><main className="paid-ui"><ReactFlow nodes={nodes} edges={edges} nodeTypes={{image:ImageNode,imageEdit:ImageEditNode,enhanceLocal:EnhanceLocalNode,relight:RelightNode,multiAngle:MultiAngleNode}} onInit={instance=>{flow=instance;Object.assign((window as any).p19PaidUI,{ready:true});}}><Background/></ReactFlow></main></ReactFlowProvider>);
