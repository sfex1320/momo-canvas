import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {prepareVisionMessages} from '../../src/core/services/llm';
import {toDataUrl} from '../../src/core/utils';
import {SCENE_ANALYSIS_SYSTEM,SCENE_PIXEL_HINTS} from '../../src/core/sceneComposite/analysis';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
const inputs=[{label:'室内背景',src:'/docs/qa/scene-composite/interior-trial/interior.png'},{label:'人物素材',src:'/docs/qa/scene-composite/editing-20260927/portrait.jpg'}];
const dimensions=(src:string)=>new Promise<string>((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(`${image.naturalWidth}×${image.naturalHeight}`);image.onerror=reject;image.src=src;});
function App(){
 const [images,setImages]=useState<{src:string;label:string;size:string}[]>([]),[status,setStatus]=useState('等待检查'),[request,setRequest]=useState('');
 const run=async()=>{try{
   setStatus('通过生产视觉预处理转换真实图片…');
   const original=await Promise.all(inputs.map(i=>toDataUrl(i.src,fetch,'image')));
   const messages=await prepareVisionMessages([{role:'user',text:'图1是背景、图2是人物',images:original}]);
   const images=await Promise.all(messages[0].images!.map(async(src,i)=>({src,label:inputs[i].label,size:await dimensions(src)})));
   setImages(images);setStatus(`通过：按原顺序发送 ${images.map(i=>`${i.label} ${i.size}`).join('、')}`);
   setRequest(JSON.stringify({image:'background.png',system:SCENE_ANALYSIS_SYSTEM+SCENE_PIXEL_HINTS,prompt:'识别整个背景中的独立可贴合平面、连续弯曲道路和前景遮挡；只描述真实可见的区域。不同墙面独立标识，轮廓沿家具与物件边缘避让。'}));
 }catch(e){setStatus(String(e));}};
 return <main style={{maxWidth:1100,margin:'24px auto',padding:20}}><h2>Codex 视觉附件 · 真实像素验收</h2><p>运行与 Codex 对话入口相同的生产图片预处理，不在浏览器模拟模型识别。</p><button className="btn primary" onClick={()=>void run()}>检查背景与人物附件</button><p role="status">{status}</p><div style={{display:'flex',gap:24}}>{images.map(i=><figure key={i.label} style={{margin:0}}><figcaption>{i.label} · 发送尺寸 {i.size}</figcaption><img alt={`${i.label}发送附件`} src={i.src} style={{height:360,maxWidth:660,objectFit:'contain'}}/></figure>)}</div>{request&&<details><summary>真实识别请求</summary><textarea aria-label="真实识别请求" readOnly value={request}/></details>}</main>;
}
document.documentElement.dataset.theme='light';createRoot(document.getElementById('root')!).render(<App/>);
