/** P9e 真实面板宿主；原生文件/字体桥由运行器隔离，绝不启动 MOMO。 */
import {createRoot} from 'react-dom/client';
import {LayerEditor} from '../../src/modules/canvas/LayerEditor';
import {useBoard} from '../../src/core/stores/boardStore';
import {useUi} from '../../src/core/stores/uiStore';
import {useSettings} from '../../src/core/stores/settingsStore';
import {useComfy} from '../../src/core/stores/comfyStore';
import {useAssets} from '../../src/core/stores/assetStore';
import {DEFAULT_SETTINGS,type PosterJob,type QuickElementItem} from '../../src/core/types';
import * as masks from '../../src/core/poster/maskSplit';

const root=createRoot(document.getElementById('root')!);let version=0;
const canvas=document.createElement('canvas');canvas.width=3840;canvas.height=2160;
const ctx=canvas.getContext('2d')!;ctx.fillStyle='#f3ede0';ctx.fillRect(0,0,3840,2160);
ctx.fillStyle='#164d43';ctx.fillRect(220,240,1940,1600);ctx.fillStyle='#efb65b';ctx.fillRect(2300,240,1320,1600);
ctx.fillStyle='#f3ede0';ctx.font='bold 140px sans-serif';ctx.fillText('MOMO DESIGN',320,480);ctx.font='80px sans-serif';ctx.fillText('3840 × 2160',320,640);
ctx.fillStyle='#164d43';ctx.font='bold 96px sans-serif';ctx.fillText('清晰 · 原图预览',2420,490);ctx.font='58px sans-serif';ctx.fillText('独立模式 / 本地预检',2420,620);
const detail=ctx.createImageData(1280,640);let seed=25;for(let p=0;p<detail.data.length;p+=4){seed=(seed*1664525+1013904223)>>>0;detail.data[p]=30+(seed&31);detail.data[p+1]=90+((seed>>>8)&63);detail.data[p+2]=85+((seed>>>16)&63);detail.data[p+3]=255;}ctx.putImageData(detail,360,920);
const source=canvas.toDataURL('image/png');
const font={postScriptName:'MicrosoftYaHei',family:'Microsoft YaHei',label:'微软雅黑'};
const items:QuickElementItem[]=[
 {id:'product',name:'主展板',role:'subject',description:'保持主展板完整',box:[.05,.1,.48,.7],selected:true,status:'idle'},
 {id:'leaf',name:'装饰叶片',role:'decoration',description:'绿色装饰叶片',spec:{appearance:'完整叶形',colors:'墨绿',shape:'单叶',material:'纸张',text:'',completion:'保留叶尖',extra:'',source:'ai'},box:[.64,.42,.12,.22],selected:true,status:'idle'},
 {id:'logo',name:'品牌标志',role:'logo',description:'保留标志',box:[.64,.12,.2,.12],selected:true,status:'idle'},
 {id:'copy',name:'主标题',role:'text',description:'文字原像素',text:'设计展',box:[.09,.14,.36,.14],selected:true,status:'idle'},
];
function reset(options:any={}){
 const nodeId='p9e-'+(++version),size={width:3840,height:2160};
 (window as any).p9eEnv={ocr:true,lama:true,fonts:[font],reads:[],...options.env};
 const job:PosterJob={schemaVersion:1,id:'poster-'+version,boardId:'qa',sourceNodeId:nodeId,sourceHash:'hash-'+version,sourceSrc:source,inputRevision:0,revision:0,stage:'draft',sourceSize:size,outputSize:size,inferenceSize:{width:1024,height:1024},sourceToInference:[1,0,0,1,0,0],inferenceToOutput:[1,0,0,1,0,0],splitEngine:'sam2',layers:[],texts:[],issues:[],completedStages:{},...options.job};
 const quickElementJob={version:1,id:'quick-'+version,boardId:'qa',sourceNodeId:nodeId,sourceSrc:source,sourceSize:size,revision:0,requirements:'',config:{resolution:'original',view:'original',quality:'auto'},items:structuredClone(options.items??items)};
 const nodes:any[]=[{id:nodeId,type:'image',position:{x:0,y:0},data:{name:'P9e 原分辨率海报',src:source,status:'done',posterDraft:job,quickElementJob}}];
 useBoard.setState({activeId:'qa',loaded:false,nodes,edges:[],boards:{qa:{meta:{id:'qa',name:'P9e 隔离验收',createdAt:1,updatedAt:1},nodes,edges:[]}},archived:{}});
 const provider={id:'qa',name:'隔离视觉模型',baseUrl:'http://127.0.0.1:1',apiKey:'local-fixture',models:{chat:{protocol:'openai' as const,models:['gpt-4o']},image:{protocol:'openai' as const,models:['gpt-image-2.5']}}};
 useSettings.setState({settings:{...DEFAULT_SETTINGS,models:{providers:[provider],defaults:{chat:'qa::gpt-4o',image:'qa::gpt-image-2.5'}}}});
 useComfy.setState({online:options.comfy??'ok'});useAssets.setState({items:[],folders:[],loaded:false});
 useUi.setState({layerEditorNodeId:nodeId,layerEditorMode:'poster',quickElementStep:null,errlog:[],toasts:[]});
 root.render(<LayerEditor key={version}/>);
}
const job=()=>((useBoard.getState().nodes[0].data as any).posterDraft as PosterJob);
const getItems=()=>structuredClone(items);
Object.assign(window,{p9eQA:{reset,job,getItems,source,font,masks,useUi,useBoard,useComfy}});reset();
