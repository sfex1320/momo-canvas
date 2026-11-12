/** 隔离挂载真实界面；执行边界由测试服务器替换，不初始化 App。 */
import {createRoot} from 'react-dom/client';
import {NodeEditMenu} from '../../src/modules/canvas/NodeEditMenu';
import {ModelCatalogTools} from '../../src/modules/settings/ModelCatalogTools';
import {useBoard} from '../../src/core/stores/boardStore';
import {useUi} from '../../src/core/stores/uiStore';
import {useSettings} from '../../src/core/stores/settingsStore';
import type {ProviderCard} from '../../src/core/types';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';
import '../../src/modules/settings/settings.css';

const provider=(id:string,protocol='openai'):ProviderCard=>({id,name:id==='qa'?'测试绘画服务':'测试其他协议',baseUrl:'https://offline.invalid',apiKey:'offline',enabled:true,models:{image:{protocol:protocol as any,models:['gpt-image-2.6-flare','gpt-image-2.6-sunburst','gpt-image-2.5-flare','gpt-image-1','nano-banana']}}});
useSettings.setState(s=>({settings:{...s.settings,theme:'light',codexChatEnabled:false,codexImageEnabled:false,models:{providers:[provider('qa'),provider('custom','custom:test')],defaults:{image:'qa::gpt-image-2.6-flare'}}}}));
const src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#cbd9cf"/><circle cx="460" cy="125" r="60" fill="#698b84"/><path d="M0 360 200 130 395 360" fill="#426c64"/><text x="35" y="70" font-family="sans-serif" font-size="28" fill="#264a44">标注要修改的位置</text></svg>');
useBoard.setState({activeId:'g26-edit',nodes:[{id:'qa-image',type:'image',position:{x:0,y:0},data:{src,status:'idle'}}],edges:[]});
useUi.getState().openMediaEdit('qa-image','inpaint');
useUi.getState().patchMediaEdit({modelId:'qa::gpt-image-2.6-flare',prompt:'把圈出的树改成一束鲜花',mask:src});
(window as any).g26Edit={
  model:(model:string,protocol=false)=>useUi.getState().patchMediaEdit({modelId:(protocol?'custom':'qa')+'::'+model}),
  channel:(channel:string)=>useUi.getState().patchMediaEdit({channel:channel as any}),
  current:()=>useUi.getState().mediaEdit,
  theme:(theme:string)=>{document.documentElement.dataset.theme=theme;},
  settings:()=>useSettings.getState().settings.models,
  pickerMode:(grouped:boolean)=>useSettings.setState(s=>({settings:{...s.settings,modelPickerMode:grouped?'provider':'flat'}})),
  defaultModel:(model:string)=>useSettings.setState(s=>({settings:{...s.settings,models:{...s.settings.models,defaults:{...s.settings.models.defaults,image:'qa::'+model}}}})),
};
function Fixture(){return <main style={{padding:'32px',minHeight:'100vh',background:'var(--bg)',color:'var(--text-1)'}}>
  <h2 style={{fontSize:'var(--fs-18)',margin:'0 0 24px'}}>局部重绘 · 标注引导</h2>
  <section style={{maxWidth:'880px',margin:'0 auto'}}>
    <div className="mnode-toolbar" style={{position:'relative',inset:'auto',transform:'none',maxWidth:'100%',width:'fit-content',opacity:1,pointerEvents:'auto'}}><NodeEditMenu id="qa-image"/></div>
    <img src={src} alt="测试原图" style={{display:'block',width:'min(640px, 100%)',margin:'20px 0',borderRadius:'var(--r-lg)'}}/>
    <section className="set-page" style={{padding:0,maxWidth:'760px',marginTop:'28px'}}><ModelCatalogTools/></section>
  </section>
</main>;}
createRoot(document.getElementById('root')!).render(<Fixture/>);
