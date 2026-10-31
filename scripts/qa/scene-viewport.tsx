import automaticRegion from '../../docs/qa/scene-composite/stable-layout-20260928/region.json';
import {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import type {AppNode,SceneCompositeData,SceneRegion} from '../../src/core/types';
import {useBoard} from '../../src/core/stores/boardStore';
import {normalizeScene,createSceneLayer} from '../../src/core/sceneComposite/state';
import {SceneEditor} from '../../src/modules/canvas/sceneComposite/SceneEditor';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
const bg={src:'/测试素材/智能合成-20260927/01-室内场景.png',label:'室内场景',nodeId:'bg',slot:'main'};
const paper={src:'/测试素材/智能合成-20260927/04-墙布.png',label:'绿色织物墙布',nodeId:'paper',slot:'main'};
const automatic=new URLSearchParams(location.search).has('automatic');
function App(){const [open,setOpen]=useState(true);const data=useBoard(s=>s.nodes.find(n=>n.id==='scene')?.data as SceneCompositeData);
 useEffect(()=>{const nodes:AppNode[]=[{id:'bg',type:'image',position:{x:0,y:0},data:{src:bg.src,status:'done'}},{id:'paper',type:'image',position:{x:0,y:400},data:{src:paper.src,status:'done'}},{id:'scene',type:'sceneComposite',position:{x:400,y:0},data:normalizeScene({background:bg,layers:[{...createSceneLayer(paper),manual:true}],autoAnalyze:false,autoPlace:false,inputsBound:true,regions:automatic?[automaticRegion as SceneRegion]:[{id:'wall',name:'主墙（手动验收区域）',semantic:'墙面',manual:true,quad:[[.438,-.3],[1.06,-.6],[1.06,.725],[.438,.49]],polygon:[[.438,0],[1,0],[1,.69],[.945,.67],[.945,.56],[.504,.405],[.454,.423],[.454,.49],[.438,.48]],holes:[]}]})}];useBoard.setState({nodes,edges:[{id:'bg-s',source:'bg',target:'scene'},{id:'w-s',source:'paper',target:'scene'}]});},[]);
 return <main style={{padding:24,color:'var(--text-1)'}}><h2>透视拼贴与画外编辑验收</h2><p>{automatic?'复用真实 SAM 轮廓，由本地结构线自动校准旧矩形；没有手动调整四角。':'复用实际室内图和绿色织物；主墙为人工标定测试区，不作为自动识别准确率证明。'}</p><button className="btn" onClick={()=>setOpen(true)}>打开合成编辑</button><output aria-label="操作结果">{data?.layers.map(l=>`${l.name}：${l.mode} / ${l.fill} / ${l.tilePattern??'normal'} / ${l.repeat.map(v=>v.toFixed(3)).join('×')}`).join('；')}</output>{data?.result&&<figure><img src={data.result} alt="实际拼贴输出" style={{maxWidth:1000}}/></figure>}{open&&data&&<SceneEditor id="scene" data={data} onClose={()=>setOpen(false)}/>}</main>;
}
document.documentElement.dataset.theme='light';const root=createRoot(document.getElementById('root')!);root.render(<App/>);import.meta.hot?.dispose(()=>root.unmount());
