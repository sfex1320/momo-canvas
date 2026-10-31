import {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import type {PosterJob,PosterPlanLayer} from '../../src/core/types';
import {useSettings} from '../../src/core/stores/settingsStore';
import {PosterRebuildPanel} from '../../src/modules/canvas/PosterRebuildPanel';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';
if(location.hostname!=='[::1]')throw Error('仅允许独立验收来源');
document.documentElement.dataset.theme='light';
const s=useSettings.getState().settings;
useSettings.setState({settings:{...s,models:{...s.models,defaults:{...s.models.defaults,chat:'qa-a::MiniMax-M3'},providers:[{id:'qa-a',name:'测试 MiniMax',baseUrl:'https://example.invalid',apiKey:'',models:{chat:{protocol:'openai',models:['MiniMax-M3']}}},{id:'qa-b',name:'测试 Kimi',baseUrl:'https://example.invalid',apiKey:'',models:{chat:{protocol:'openai',models:['k3']}}}]}}});
function App(){
 const [job,setJob]=useState<PosterJob>();
 useEffect(()=>{void fetch('/docs/qa/poster-rebuild/artifacts/fixture.json').then(r=>r.json()).then((j:PosterJob)=>{
  const plan:PosterPlanLayer[]=[{id:'text',name:'海报文字',role:'text',description:'Original lettering.',text:j.texts.map(t=>t.confirmedText).join('\n'),box:[0,0,1,1]},{id:'product',name:'产品',role:'subject',attachments:['彩带','花饰'],description:'Product including attached ribbon and flower.',box:[.2,.3,.5,.6]},{id:'effect',name:'产品光晕',role:'decoration',effect:'glow',productId:'product',description:'External soft halo only.',box:[.1,.2,.8,.7]},{id:'bg',name:'背景',role:'background',description:'Clean background.',box:[0,0,1,1]}];
  setJob({...j,sourceSrc:'/docs/qa/poster-rebuild/vision-five-20260926/35/original-preview.jpg',sourceNodeId:'fixture',plan,texts:j.texts.map(t=>({...t,confirmed:true})),layers:j.layers.map(l=>({...l,src:l.src?`/docs/qa/poster-rebuild/artifacts/${l.src}`:''})),recognitionConfig:{modelId:'qa-a::MiniMax-M3'},recognition:{fingerprint:'fixture',candidates:[{key:'qa-a',label:'MiniMax 示例',layers:plan},{key:'qa-b',label:'Kimi 示例',layers:plan.map(l=>l.role==='subject'?{...l,attachments:['彩带']}:l)}],notes:['Kimi 示例：「产品」的附属品识别不同']}});
 });},[]);
 return job?<PosterRebuildPanel nodeId="fixture" fixture={{job,fonts:[]}} onClose={()=>{}}/>:<p>正在准备隔离夹具…</p>;
}
const root=createRoot(document.getElementById('root')!);root.render(<App/>);import.meta.hot?.dispose(()=>root.unmount());
