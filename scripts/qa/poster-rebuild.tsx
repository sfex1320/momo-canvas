import {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import type {PosterJob} from '../../src/core/types';
import {buildPosterPsd,renderPosterComposite,type PosterRenderer} from '../../src/core/poster/export';
import {PosterRebuildPanel} from '../../src/modules/canvas/PosterRebuildPanel';
import {Thumb} from '../../src/ui/Thumb';
import {ImageResultNotice} from '../../src/ui/ImageResultNotice';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';
import '../../src/modules/canvas/designTools.css';

if(location.hostname!=='[::1]')throw Error('只能使用独立验收来源');
document.documentElement.dataset.theme='light';
const renderer:PosterRenderer={
 createCanvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c;},
 loadImage(src){return new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('夹具图像读取失败'));i.src=src;});},
 // 本机已通过Photoshop字体表核实；此清单仅供夹具，不能复制到产品判断字体安装情况。
 hasFont:name=>name==='MicrosoftYaHei',
};
const cases=[['正常','review_text',''],['识别中','analyzing','示例：正在 CPU 识别'],['缺OCR','failed','本地海报环境未安装，可人工录入'],['缺字体','review_text','缺少或尚未确认字体'],['MING离线','failed','ComfyUI 服务离线，已有结果保留'],['显存不足','failed','MING 显存不足，请降低拆层档位'],['残字','repairing','需精修旧文字遮罩'],['文字溢出','review_text','文字超过原框，可换行或调整字号'],['部分失败','failed','第4层下载失败，前3层已保留'],['导出完成','completed','已完成示例，不对应真实文件'],['元素验收','repairing','示例：主体、辅助元素需分别检查'],['产品联动','repairing','示例：产品与花饰、阴影保持独立图层并联动'],['连续补齐','repairing','示例：历史候选和当前层独立，不调用模型']] as const;
function Preview(){
 const [selected,setSelected]=useState<number|null>(null);
 const [job,setJob]=useState<PosterJob>(),[src,setSrc]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{void fetch('/docs/qa/poster-rebuild/artifacts/fixture.json').then(r=>r.json()).then((j:PosterJob)=>setJob({...j,layers:j.layers.map(l=>({...l,src:l.src?`/docs/qa/poster-rebuild/artifacts/${l.src}`:''}))})).catch(e=>setError(String(e)));},[]);
 useEffect(()=>{if(!job)return;let active=true;void renderPosterComposite(job,renderer).then(c=>{if(active){setSrc(c.toDataURL('image/png'));setError('');}}).catch(e=>{if(active)setError(String(e));});return()=>{active=false;};},[job]);
 const exportPsd=async()=>{if(!job)return;setBusy(true);try{const data=await buildPosterPsd(job,src,300,renderer),url=URL.createObjectURL(new Blob([new Uint8Array(data)],{type:'image/vnd.adobe.photoshop'})),a=document.createElement('a');a.href=url;a.download='MOMO阶段A文字夹具.psd';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setError(String(e));}finally{setBusy(false);}};
 if(selected!==null&&job){const c=cases[selected],j:PosterJob={...job,sourceSrc:src,sourceNodeId:'fixture-only',stage:c[1],texts:job.texts.map((t,i)=>({...t,fontConfirmed:selected!==3,confirmed:selected!==0||i!==0,...(selected===7&&i===0?{confirmedText:'这是一条需要人工调整换行和字号的超长海报标题'}:{})})),originalTextCleared:selected!==6};if(selected===10){const c=document.createElement('canvas');c.width=2048;c.height=2048;const ctx=c.getContext('2d')!;ctx.fillStyle='#3c8061';ctx.fillRect(800,700,300,600);j.separationReviewRequired=true;j.layers=[...j.layers,{id:'leaf-qa',name:'叶子测试',role:'decoration',src:c.toDataURL(),box:[0,0,1,1],zIndex:2,visible:true,origin:'original',sourceHash:j.sourceHash,inferred:false,adopted:false}];}if(selected===11){const c=document.createElement('canvas');c.width=64;c.height=64;const ctx=c.getContext('2d')!;ctx.fillStyle='#3c8061';ctx.fillRect(16,12,24,40);const src=c.toDataURL();j.layers=[...j.layers.filter(l=>!l.textId),...([{id:'product-qa',name:'香水产品',role:'subject'},{id:'ribbon-qa',name:'产品彩带',role:'decoration',productId:'product-qa'},{id:'shadow-qa',name:'产品阴影',role:'decoration',productId:'product-qa'}] as const).map((l,i)=>({...l,src,box:[0,0,1,1] as [number,number,number,number],zIndex:i+1,visible:true,origin:'original' as const,sourceHash:j.sourceHash,inferred:false,adopted:false}))];}if(selected===12){const image=(size:number,color:string)=>{const c=document.createElement('canvas');c.width=c.height=size;const x=c.getContext('2d')!;x.fillStyle=color;x.fillRect(size/4,size/4,size/2,size/2);return c.toDataURL();};const initial=image(64,'green'),candidate=image(128,'purple');j.layers=[{id:'version-layer',name:'连续补齐测试',role:'subject',src:initial,box:[0,0,1,1],zIndex:1,visible:true,origin:'original',sourceHash:j.sourceHash,inferred:false,adopted:false}];const config={method:'model' as const,operation:'replace' as const,base:'candidate' as const,prompt:'补齐瓶底',resolution:'original' as const,quality:'auto'};j.layerRepairConfigs={'version-layer':config};const v={src:candidate,maskSrc:'',method:'model',baseSrc:initial,inputSrc:initial,model:'测试模型',config};j.repairCandidates={'version-layer':v};j.repairVersions={'version-layer':[{src:initial,maskSrc:'',method:'original'},v]};}return <PosterRebuildPanel key={selected} nodeId="fixture-only" fixture={{job:j,fonts:[{postScriptName:'MicrosoftYaHei',family:'Microsoft YaHei',label:'微软雅黑'}],error:c[2]}} onClose={()=>setSelected(null)} onBack={()=>setSelected(null)}/>;}
 return <main style={{maxWidth:900,padding:20,margin:'auto',color:'var(--text-1)'}}><h2>海报可编辑重建 · 独立验收夹具</h2><p>十种状态使用真实面板；示例按钮不调用模型、不写入画布。下面的 PSD 夹具可独立导出。字体来自本机已核实的微软雅黑。</p><div style={{display:'flex',gap:8,flexWrap:'wrap'}}>{['light','dark','black'].map(theme=><button className="btn sm" key={theme} onClick={()=>document.documentElement.dataset.theme=theme}>{theme}</button>)}</div>
 <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:16}}>{cases.map((c,i)=><button className="btn" disabled={!job||!src} key={c[0]} onClick={()=>setSelected(i)}>{c[0]}示例</button>)}</div>
 <label style={{display:'block',margin:'16px 0'}}>中文标题<input className="input" value={job?.texts[0].confirmedText??''} onChange={e=>job&&setJob({...job,texts:job.texts.map((t,i)=>i===0?{...t,confirmedText:e.target.value}:t)})}/></label>
 <button className="btn" disabled={busy||!job} onClick={()=>void exportPsd()}>导出文字 PSD 夹具</button>
 <button className="btn" disabled={!job} onClick={()=>job&&setJob({...job,texts:job.texts.map((t,i)=>i===0?{...t,fontPostScriptName:t.fontPostScriptName==='MicrosoftYaHei'?'MOMO_Fake_Font_Absent':'MicrosoftYaHei'}:t)})}>切换缺字体案例</button>
 {error&&<p role="alert">{error}</p>}{src&&<Thumb src={src} alt="2048海报文字预览" style={{maxWidth:'100%',width:540,marginTop:16}}/>}
 <h3>生成结果诊断夹具</h3><ImageResultNotice report={{requestedSize:'2160x3840',actual:{w:941,h:1672},notice:'请求 2160×3840，实际 941×1672。已保留原图；可更换通道或使用高清工具。'}}/>
 </main>;
}
const root=createRoot(document.getElementById('root')!);root.render(<Preview/>);import.meta.hot?.dispose(()=>root.unmount());
