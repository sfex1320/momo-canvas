/** 开发版测试服务商：挂载真实设置、画布、节点、模板、运行器和报错中心。 */
import {useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {ReactFlowProvider,useReactFlow} from '@xyflow/react';
import {SmartCanvas} from '../../src/modules/canvas/SmartCanvas';
import {Titlebar} from '../../src/modules/shell/Titlebar';
import {AssetLibrary} from '../../src/modules/assets/AssetLibrary';
import '../../src/modules/assets/assets.css';
import {SettingsDialog} from '../../src/modules/settings/SettingsDialog';
import {Toasts} from '../../src/ui/Toasts';
import {useBoard} from '../../src/core/stores/boardStore';
import {useSettings,providersOfRole,resolveModelCard} from '../../src/core/stores/settingsStore';
import {useAssets} from '../../src/core/stores/assetStore';
import {useUsage} from '../../src/core/stores/usageStore';
import {useUi} from '../../src/core/stores/uiStore';
import {getMockPreferences,updateMockPreferences} from '../../src/core/dev/mockPreferences';
import type {AppNode} from '../../src/core/types';
import {generateImage as imageService,type ImageGenReq} from '../../src/core/services/imageGen';
import {generateVideo as videoService,type VideoGenReq} from '../../src/core/services/videoGen';
import {splitStickerImage} from '../../src/core/stickerPixelClient';
import {readImagePixels} from '../../src/core/imagePixels';
import {sanitizeSvg} from '../../src/core/sanitizeSvg';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/shell/shell.css';
import '../../src/modules/settings/settings.css';

// 先完成真实初始化，避免首次运行的账本加载用旧快照覆盖刚刚选好的模型。
await useBoard.getState().init();
await useAssets.getState().init();
// 只准备本测试浏览器的空状态；不启动软件、不使用用户的本机配置。
updateMockPreferences({enabled:false,delaySeconds:2,failureMode:'none',seed:1});
useSettings.setState(state=>({loaded:true,settings:{...state.settings,theme:'light',sound:{...state.settings.sound,enabled:false,speak:false},models:{providers:[],defaults:{}},save:{...state.settings.save,autoSave:false},retry:{...state.settings.retry,submitMax:0,fallbackImage:'',fallbackVideo:'',fallbackAudio:''}}}));
useAssets.setState({loaded:true,items:[],trash:[],folders:[]});
useUsage.setState({loaded:true,rows:{}});
const transitions:any[]=[];
useBoard.subscribe((state,previous)=>{const node=state.nodes.find(n=>n.id==='mock-image'),old=previous.nodes.find(n=>n.id==='mock-image');if(node?.data.modelId!==old?.data.modelId||node?.data.status!==old?.data.status)transitions.push({model:node?.data.modelId,status:node?.data.status,oldModel:old?.data.modelId,oldStatus:old?.data.status,stack:new Error().stack});});
let serial=0;
let fit: (id?:string)=>void=()=>{};
function photo(){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
  const ctx=canvas.getContext('2d')!;ctx.fillStyle='#dce3f1';ctx.fillRect(0,0,256,256);ctx.fillStyle='#f1bd65';ctx.beginPath();ctx.arc(128,128,74,0,Math.PI*2);ctx.fill();ctx.fillStyle='#354466';ctx.beginPath();ctx.arc(104,112,6,0,Math.PI*2);ctx.arc(152,112,6,0,Math.PI*2);ctx.fill();ctx.lineWidth=5;ctx.beginPath();ctx.arc(128,135,31,0,Math.PI);ctx.stroke();return canvas.toDataURL('image/png');
}
function reset(nodes:AppNode[],edges: any[]=[]){
  const activeId='mock-provider-ui-'+(++serial);
  useUi.getState().closeMediaEdit();useUi.setState({nodeEditNavigation:null,errlogOpen:false,settingsOpen:false});
  useBoard.setState({activeId,nodes,edges,boards:{[activeId]:{nodes,edges,meta:{id:activeId,name:'测试服务商免费流程',createdAt:Date.now(),updatedAt:Date.now()}} as any},order:[activeId],archived:{},loaded:true} as any);
  requestAnimationFrame(()=>fit(nodes.find(node=>node.selected)?.id));
  return nodes[0].id;
}
function image(patch:Record<string,unknown>={}){
  return reset([{id:'mock-image',type:'imageGen',selected:true,position:{x:0,y:0},data:{status:'idle',prompt:'一只戴围巾的快乐小猫，柔和色块',size:'512x512',width:512,height:512,count:1,parallel:1,lang:'zh',results:[],picked:0,...patch}} as AppNode]);
}
function video(){
  return reset([{id:'mock-video',type:'videoGen',selected:true,position:{x:0,y:0},data:{status:'idle',prompt:'彩色的小球轻轻弹跳',duration:'2',aspect:'16:9',resolution:'480p',parallel:1,lang:'zh'}}]);
}
function source(){return reset([{id:'mock-source',type:'image',selected:true,position:{x:0,y:0},data:{status:'done',src:photo(),name:'表情包参考形象'}}]);}
function show(id:string){
  useBoard.getState().onNodesChange(useBoard.getState().nodes.map(node=>({type:'select' as const,id:node.id,selected:node.id===id})));
  useUi.getState().closeMediaEdit();requestAnimationFrame(()=>fit(id));
}
function snapshot(){
  const state=useBoard.getState();return {transitions,activeId:state.activeId,nodes:state.nodes.map(node=>({id:node.id,type:node.type,parentId:node.parentId,position:node.position,data:node.data})),edges:state.edges,assets:useAssets.getState().items,usage:useUsage.getState().rows,todayCost:useUsage.getState().todayCost(),errors:useUi.getState().errlog,preferences:getMockPreferences(),providers:providersOfRole('image')};
}
image();
(window as any).mockUi={
  image,video,source,show,snapshot,
  addReferenceAsset:()=>useAssets.getState().collect({src:photo(),kind:"image",name:"本地参考"}),
  imageService:(request:ImageGenReq,model='测试生图')=>imageService(resolveModelCard('image','momo-test::'+model),request),
  videoService:(request:VideoGenReq)=>videoService(resolveModelCard('video','momo-test::测试视频'),request),
  splitStickerImage,readImagePixels,sanitizeSvg,
  theme:(theme:'light'|'dark'|'black')=>{document.documentElement.dataset.theme=theme;useSettings.setState(state=>({settings:{...state.settings,theme}}));},
  prefs:()=>getMockPreferences(),setPrefs:updateMockPreferences,
  openSettings:()=>useUi.getState().openSettings('about'),
  openTemplates:()=>{show('mock-source');useUi.setState({nodeEditNavigation:{nodeId:'mock-source',view:'gridAI'}});},
  splitSession:(id:string)=>{show(id);useUi.getState().openMediaEdit(id,'gridsplit');},
  group:()=>useBoard.getState().nodes.find(node=>node.type==='group'&&node.data.stickerPack),
  card:(role:'image'|'video',key?:string)=>resolveModelCard(role,key),
  overBudget:()=>{const now=new Date(),day=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;useUsage.setState({rows:{[`${day}|qa-paid|already-spent`]:{calls:1,fails:0,images:1,videoSec:0,audioSec:0,inTok:0,outTok:0,estCost:10,durs:[]}}});useSettings.setState(state=>({settings:{...state.settings,budget:{dailyCap:1,perRunCap:.01,confirmOverCost:.01}}}));},
};
function ViewControls(){
  const rf=useReactFlow();
  useEffect(()=>{fit=id=>{void rf.fitView({nodes:id?[{id}]:undefined,padding:.75,maxZoom:1,duration:0});};},[rf]);
  return <div style={{display:'flex',gap:8,padding:'10px 16px',flexWrap:'wrap',borderBottom:'1px solid var(--border)',background:'var(--panel-solid)'}}>
    <button className="btn sm" onClick={()=>image()}>准备生图节点</button>
    <button className="btn sm" onClick={()=>video()}>准备视频节点</button>
    <button className="btn sm" onClick={()=>source()}>准备表情参考图</button>
    <button className="btn sm" onClick={()=>useUi.getState().openSettings('about')}>开发者设置</button>
    <span className="hint" style={{alignSelf:'center'}}>本页使用真实画布、生成与拆分流程</span>
  </div>;
}
function Fixture(){return <main style={{height:'100vh',paddingTop:'var(--tb-h)',boxSizing:'border-box',display:'flex',flexDirection:'column',background:'var(--bg)',color:'var(--text-1)'}}><Titlebar/><ReactFlowProvider><ViewControls/><div style={{position:'relative',flex:1,minHeight:0}}><SmartCanvas/></div><AssetLibrary/></ReactFlowProvider><SettingsDialog/><Toasts/></main>;}
createRoot(document.getElementById('root')!).render(<Fixture/>);

