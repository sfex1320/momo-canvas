/** 只挂载真实预览与节点；不启动 App、不初始化原生服务、不读取用户持久化。 */
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ReactFlowProvider,ReactFlow,useReactFlow} from '@xyflow/react';
import {Lightbox} from '../../src/App';
import {AssetLibrary} from '../../src/modules/assets/AssetLibrary';
import {ImageGenNode} from '../../src/modules/canvas/nodes/ImageGenNode';
import {VideoGenNode} from '../../src/modules/canvas/nodes/VideoGenNode';
import {ComfyNode} from '../../src/modules/canvas/nodes/ComfyNode';
import {defaultData,useBoard} from '../../src/core/stores/boardStore';
import {useAssets} from '../../src/core/stores/assetStore';
import {useUi} from '../../src/core/stores/uiStore';
import {useSettings} from '../../src/core/stores/settingsStore';
import type {AssetItem,NodeKind} from '../../src/core/types';
import '@xyflow/react/dist/style.css';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/shell/shell.css';
import '../../src/modules/canvas/canvas.css';
if(location.hostname!=='[::1]')throw Error('只允许隔离测试来源');
const svg=(n:number,w=1600,h=1000)=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 1600 1000"><defs><linearGradient id="g"><stop stop-color="${['#3a6383','#83714c','#476857'][n%3]}"/><stop offset="1" stop-color="#182a35"/></linearGradient></defs><rect width="1600" height="1000" fill="url(#g)"/><circle cx="1150" cy="270" r="160" fill="#d7d2b1"/><path d="M0 840 420 300 850 810 1180 490 1600 950V1000H0Z" fill="#263e45"/><path d="M0 940 520 670 880 1000H0" fill="#67817e"/><text x="100" y="160" font-family="Segoe UI" font-size="76" fill="#f2eee2">MOMO · ${n+1 < 10?'0':''}${n+1}</text><text x="100" y="225" font-family="Segoe UI" font-size="28" fill="#d7d2b1">PREVIEW / LANDSCAPE STUDIES</text></svg>`);
const asset=(id:string,name:string,n:number,extra:Partial<AssetItem>={}):AssetItem=>({id,name,kind:'image',path:svg(n),thumb:svg(n,160,100),mime:'image/svg+xml',width:1600,height:1000,size:24000,source:'canvas',createdAt:10+n,boardId:'p9d',folderId:null,tags:[],...extra});
const group=()=>[
 asset('g2','山野 · 第二张',1,{groupId:'series',groupLabel:'山野系列',groupSlot:'image:2'}),
 asset('outside','组外图片',6),
 asset('g3','山野 · 最终图',2,{groupId:'series',groupLabel:'山野系列',groupSlot:'final'}),
 asset('g1','山野 · 第一张',0,{groupId:'series',groupLabel:'山野系列',groupSlot:'image:1'}),
];
useBoard.setState({activeId:'p9d',nodes:[],edges:[]});
useAssets.setState({loaded:false,open:true,items:[asset('solo','原图预览',0)],folders:[],trash:[]});
useSettings.setState(s=>({settings:{...s.settings,eagle:{...s.settings.eagle,enabled:false}}}));
const nodeTypes={imageGen:ImageGenNode,videoGen:VideoGenNode,comfy:ComfyNode};
let mode:(m:string)=>void;
let assetVersion=0;
let flow:ReturnType<typeof useReactFlow>|undefined;
function FlowBridge(){flow=useReactFlow();return null;}
const videoCache=new Map<string,string>();
async function video(shape:string){
 if(videoCache.has(shape))return videoCache.get(shape)!;
 const c=document.createElement('canvas');[c.width,c.height]=shape==='narrow'?[400,1600]:shape==='wide'?[1600,800]:[800,800];
 const x=c.getContext('2d')!;x.fillStyle='#31536b';x.fillRect(0,0,c.width,c.height);x.fillStyle='#d7d2b1';x.fillRect(c.width/4,c.height/4,c.width/2,c.height/2);
 const stream=c.captureStream(10),recorder=new MediaRecorder(stream,{mimeType:'video/webm'}),chunks:BlobPart[]=[];
 recorder.ondataavailable=e=>chunks.push(e.data);const finished=new Promise<string>(resolve=>recorder.onstop=()=>resolve(URL.createObjectURL(new Blob(chunks,{type:'video/webm'}))));
 recorder.start();await new Promise(r=>setTimeout(r,220));recorder.stop();const src=await finished;stream.getTracks().forEach(t=>t.stop());videoCache.set(shape,src);return src;
}
const qa={
 assets(grouped=false,vector=false){mode('assets-'+ ++assetVersion);useUi.getState().setLightbox(null);useAssets.setState({open:true,items:grouped?group():[asset('solo','原图预览',0,vector?{kind:'vector'}:{})],trash:[]});},
 lightbox(n=0,before=false){mode('lightbox');useAssets.setState({open:false});useUi.getState().setLightbox(svg(n),before?svg(n+1):undefined);},
 async node(kind:NodeKind='imageGen',count=12,shape='square',mixed=false){mode('nodes');useAssets.setState({open:false});useUi.getState().setLightbox(null);const [w,h]=shape==='narrow'?[400,1600]:shape==='wide'?[1600,800]:[800,800];const isVideo=kind==='videoGen'||mixed;const src=isVideo?await video(shape):'';const results=Array.from({length:count},(_,n)=>isVideo?src+'#'+n:svg(n,w,h));
  const data={...defaultData(kind),status:'done',picked:0,...(kind==='videoGen'?{resultUrl:results[0],resultUrls:results}:kind==='comfy'&&isVideo?{results:[],videoResults:results}:{results})};
  useBoard.setState({nodes:[{id:'result',type:kind,position:{x:180,y:140},selected:true,data}],edges:[]});
 },
 picked:()=>useBoard.getState().nodes[0]?.data,
 zoom:(zoom:number)=>flow?.setViewport({x:0,y:0,zoom}),
 stores:{useAssets,useBoard,useUi},svg,
};
(window as any).p9d=qa;
function Fixture(){const [view,setView]=useState('assets');mode=setView;const nodes=useBoard(s=>s.nodes);return <ReactFlowProvider><FlowBridge/><main style={{height:'100vh',background:'var(--bg-canvas)'}}>{view==='nodes'?<ReactFlow nodes={nodes} edges={[]} nodeTypes={nodeTypes} defaultViewport={{x:0,y:0,zoom:1}} proOptions={{hideAttribution:true}}/>:null}<AssetLibrary key={view}/><Lightbox/></main></ReactFlowProvider>;}
createRoot(document.getElementById('root')!).render(<Fixture/>);
