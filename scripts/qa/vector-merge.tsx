import React from 'react';
import {createRoot} from 'react-dom/client';
import {NodeEditMenu} from '../../src/modules/canvas/NodeEditMenu';
import {VectorRebuildEditor} from '../../src/modules/canvas/VectorRebuildPanel';
import {VectorizeConfigPanel} from '../../src/modules/canvas/EditPanels';
import {useBoard,flushBoards} from '../../src/core/stores/boardStore';
import {saveJSON} from '../../src/core/persist';
import {useSettings} from '../../src/core/stores/settingsStore';
import {useUi} from '../../src/core/stores/uiStore';
import {collectUpstream,flowRunNodeIds} from '../../src/core/runner';
import {migrateLegacyVectorize} from '../../src/core/vectorRebuild/legacy';
import {openVectorRebuild,saveVectorRebuild,runVectorRebuild,applyVectorRebuild} from '../../src/core/vectorRebuild';
import {NODE_CATALOG} from '../../src/modules/canvas/nodeCatalog';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';
const id='vector-merge-isolated';
const root=createRoot(document.getElementById('root')!);let mounts=0;
const canvas=document.createElement('canvas');canvas.width=canvas.height=64;const ctx=canvas.getContext('2d')!;ctx.fillStyle='#fff';ctx.fillRect(8,8,48,48);const src=canvas.toDataURL('image/png');
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><path d="M8 8H56V56H8Z" fill="#fff"/></svg>';
const fixture={meta:{id,name:'旧vectorize画布',updatedAt:0},nodes:[{id:'source',type:'image',position:{x:0,y:0},data:{src,status:'done'}},{id:'legacy',type:'vectorize',selected:true,position:{x:400,y:0},data:{status:'done',preset:'comic',colorMode:'binary',hierarchical:'cutout',colorPrecision:8,filterSpeckle:3,pathPrecision:4,geometry:true,quality:'few-nodes',flatColors:18,exportWidthMm:320,exportScale:8,svg,result:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg),resultW:64,resultH:64,pathCount:1,report:'历史报告',reportDetail:'历史评分',productionReady:true,qualityScore:.1,assetId:'legacy-svg-asset'}},{id:'downstream',type:'enhanceLocal',position:{x:800,y:0},data:{status:'idle'}}],edges:[{id:'input-edge',source:'source',target:'legacy',sourceHandle:'out',targetHandle:'in'},{id:'output-edge',source:'legacy',target:'downstream',sourceHandle:'out',targetHandle:'in'}]};
async function load(){await saveJSON('boards.json','v1',{order:[id],activeId:id,boards:{[id]:fixture},archived:{}},{throwOnError:true});await useBoard.getState().init();}
function menu(node='source'){root.render(<div key={++mounts} style={{position:'fixed',right:24,bottom:40}}><NodeEditMenu id={node}/></div>);}
function editor(node:string){root.render(<VectorRebuildEditor key={++mounts} nodeId={node} partMasks={[]}/>);}
function legacy(){root.render(<VectorizeConfigPanel key={++mounts}/>);}
Object.assign(window,{vectorMergeQA:{load,menu,editor,legacy,fixture,src,svg,board:useBoard,settings:useSettings,ui:useUi,collectUpstream,flowRunNodeIds,migrate:migrateLegacyVectorize,open:openVectorRebuild,save:saveVectorRebuild,run:runVectorRebuild,apply:applyVectorRebuild,flush:flushBoards,catalog:NODE_CATALOG,unmount:()=>root.render(null)}});
if (location.search.includes('restore')) await useBoard.getState().init(); else await load();
menu();
