import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { AppNode, SceneCompositeData, ScenePoint, SceneQuad } from '../../src/core/types';
import { createSceneLayer, normalizeScene } from '../../src/core/sceneComposite/state';
import { useBoard } from '../../src/core/stores/boardStore';
import { SceneEditor } from '../../src/modules/canvas/sceneComposite/SceneEditor';
import { runSceneComposite } from '../../src/core/sceneComposite/runtime';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';

// 本次生成的真实感照片与独立墙纸。轮廓由人工校准，明确不冒充模型自动分割结果。
const rootPath = '/docs/qa/scene-composite/interior-trial/';
const bg = { src: rootPath+'interior.png', label: '室内照片（背景）', nodeId: 'trial-bg', slot: 'main' };
const material = { src: rootPath+'wallpaper.png', label: '植物纹墙布（素材）', nodeId: 'trial-wallpaper', slot: 'main' };
const xy = (p: number[]): ScenePoint => [p[0]/1536,p[1]/1024];
const quad = [[255,66],[1358,59],[1358,714],[255,701]].map(xy) as SceneQuad;
// 沿沙发、灯具的可见轮廓裁剪；植物细边仍留给精修或下游真实感模型。
const polygon = [[255,66],[1358,59],[1358,704],[1324,692],[1321,650],[1293,625],[1250,624],[1262,571],
  [1215,566],[1210,554],[985,556],[979,565],[970,557],[728,557],[720,565],[712,558],[592,562],[586,558],
  [493,554],[466,554],[455,566],[383,568],[400,621],[377,627],[357,627],[348,618],[338,614],
  [348,603],[351,584],[346,568],[333,554],[333,544],[377,542],[370,473],[281,473],[271,543],[313,546],
  [313,554],[299,565],[295,576],[306,591],[300,611],[280,625],[255,626]].map(xy);
const layer = { ...createSceneLayer(material,1,1.5), id: 'trial-layer', name:'植物纹墙布', manual:true, preserveArtwork:true,
  mode:'plane' as const, quad, regionId:'wall', fill:'contain' as const, repeat:[2.4,1.45] as ScenePoint,
  blend:'multiply' as const, brightness:1.04, feather:1 };
const scene = normalizeScene({background:bg,layers:[layer],regions:[{id:'wall',name:'主墙',surfaceGroup:'客厅墙面',manual:true,semantic:'墙面',polygon,holes:[],quad},...([{id:'column-front',name:'门柱正面',q:[[1358,59],[1425,6],[1425,736],[1358,708]]},{id:'column-side',name:'门洞侧面',q:[[1425,124],[1472,127],[1472,710],[1425,736]]},{id:'table',name:'咖啡桌上表面',q:[[470,762],[899,766],[954,845],[387,840]]}]).map(r=>({id:r.id,name:r.name,surfaceGroup:r.id==='table'?'咖啡桌':'右侧门柱',manual:true,semantic:r.name,quad:r.q.map(xy) as SceneQuad,polygon:r.q.map(xy),holes:[]}))],
  autoAnalyze:false,inputsBound:true,promptExtra:'仅将植物纹墙布铺在沙发后方墙面，保留家具、灯具、窗帘、右侧门洞与原有光照。'});
const nodes: AppNode[] = [
  {id:'trial-bg',type:'image',position:{x:0,y:0},data:{status:'done',src:bg.src,name:bg.label}},
  {id:'trial-wallpaper',type:'image',position:{x:0,y:360},data:{status:'done',src:material.src,name:material.label}},
  {id:'trial-scene',type:'sceneComposite',position:{x:500,y:120},data:scene},
];
function App(){
  const [ready,setReady]=useState(false),[editing,setEditing]=useState(true),[real,setReal]=useState(false);
  const [dragEvents,setDragEvents]=useState<string[]>([]);
  const data=useBoard(s=>s.nodes.find(n=>n.id==='trial-scene')?.data as SceneCompositeData|undefined);
  useEffect(()=>{useBoard.setState({nodes,edges:[{id:'trial-edge-bg',source:'trial-bg',target:'trial-scene'},{id:'trial-edge-material',source:'trial-wallpaper',target:'trial-scene'}]});setReady(true);},[]);
  useEffect(()=>{const record=(e:DragEvent)=>setDragEvents(v=>[...v.slice(-9),`${e.type} ${e.clientX},${e.clientY} ${Array.from(e.dataTransfer?.types??[]).join(',')}`]);
    for(const type of ['dragstart','drop','dragend'])document.addEventListener(type,record,true);
    return()=>{for(const type of ['dragstart','drop','dragend'])document.removeEventListener(type,record,true);};},[]);
  return <main style={{maxWidth:1180,margin:'auto',padding:24,color:'var(--text-1)'}}>
    <h1>{real?"真实模型分面回归（MiniMax-M3 + SAM 2.1）":"选面贴合交互验证（人工标定面）"}</h1><p>{real?"真实配置识别后由本地 SAM 2.1 细化，坐标未人工修改；仍需检查细面和遮挡质量。":"验证缩略图、整稿保护、主墙与门柱窄侧面独立贴合；这些面是测试标定，不代表模型自动识别验收。"}</p>
    <div style={{display:'flex',gap:16,flexWrap:'wrap'}}>{[bg,material].map(s=><figure key={s.nodeId} style={{margin:0,flex:1,minWidth:220}}>
      <img src={s.src} alt={s.label} style={{width:'100%',height:220,objectFit:'contain'}}/><figcaption>{s.label}</figcaption></figure>)}</div>
    <p><button className="btn" onClick={async()=>{const regions=await (await fetch('/docs/qa/scene-composite/refinement/regions.json')).json();useBoard.getState().updateData('trial-scene',{regions,layers:scene.layers.map(l=>({...l,regionId:regions[0]?.id,quad:regions[0]?.quad??l.quad,fill:'stretch',preserveArtwork:false})),analysis:{summary:'真实配置 MiniMax-M3 识别、SAM 2.1 CPU 像素分割；未人工改坐标',regions,warnings:[]}}, {result:true});setReal(true);setEditing(true);}}>载入真实识别结果</button><button className="btn primary" disabled={!ready||data?.status==='running'} onClick={()=>void runSceneComposite('trial-scene')}>运行节点合成</button> <button className="btn" onClick={()=>setEditing(!editing)}>编辑墙面区域</button></p>
    <p role="status">{data?.status==='done'?'本地合成完成':data?.progress||data?.error||'准备完成'}</p>
    <output aria-label="拖拽事件记录">{dragEvents.join('\n')}</output>
    {data?.result&&<><a className="btn" download="local-composite.png" href={data.result}>下载本地合成 PNG</a><img src={data.result} alt="节点本地贴合结果" style={{width:'100%',marginTop:16}}/></>}

    {editing&&data&&<SceneEditor id="trial-scene" data={data} onClose={()=>setEditing(false)}/>}
  </main>;
}
document.documentElement.dataset.theme='light';
const root=createRoot(document.getElementById('root')!); root.render(<App/>); import.meta.hot?.dispose(()=>root.unmount());
