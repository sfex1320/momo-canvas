import {useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createSceneLayer,normalizeScene} from '../../src/core/sceneComposite/state';
import {useScenePreview} from '../../src/modules/canvas/sceneComposite/useScenePreview';
const base='/docs/qa/scene-composite/interior-trial/';
const initial=normalizeScene({background:{src:base+'interior.png',label:'背景'},layers:[createSceneLayer({src:base+'wallpaper.png',label:'设计'})],autoAnalyze:false});
function Probe(){
  const [data,setData]=useState(initial),[running,setRunning]=useState(false),[frames,setFrames]=useState(0);
  const active=useRef(false),timer=useRef<ReturnType<typeof setInterval>|undefined>(undefined);
  const preview=useScenePreview(data,{maxEdge:512,delay:20});
  useEffect(()=>{if(preview.src&&active.current)setFrames(v=>v+1);},[preview.src]);
  useEffect(()=>()=>clearInterval(timer.current),[]);
  const start=()=>{setFrames(0);setRunning(true);active.current=true;let count=0;timer.current=setInterval(()=>{count++;setData(d=>({...d,layers:d.layers.map(l=>({...l,opacity:.2+count/90*.8}))}));if(count>=90){clearInterval(timer.current);active.current=false;setRunning(false);}},40);};
  return <main><h1>连续预览节奏验证</h1><p>3.6 秒内每 40ms 修改透明度，直接使用生产预览组件与真实图片。</p><button disabled={running} onClick={start}>开始连续调整</button><output aria-label="预览节奏结果">{running?'调整中':'已停止'} · 调整期间更新 {frames} 帧 · {preview.updating?'渲染中':'已同步'}{preview.error}</output><img alt="实时合成" src={preview.src} style={{maxWidth:720}}/></main>;
}
createRoot(document.getElementById('root')!).render(<Probe/>);
