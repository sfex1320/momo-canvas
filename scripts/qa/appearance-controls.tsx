import { createRoot } from "react-dom/client";
import { CursorStylePicker } from "../../src/modules/settings/CursorStylePicker";
import { PixelCalculator } from "../../src/modules/canvas/PixelCalculator";
import { ImageResultNotice } from "../../src/ui/ImageResultNotice";
import { applyCursorStyle } from "../../src/core/cursorTheme";
import { useSettings } from "../../src/core/stores/settingsStore";
import type { ComfyExposedParam } from "../../src/core/types";
import "../../src/styles/theme.css";
import "../../src/styles/base.css";
import "../../src/modules/settings/settings.css";
import "../../src/modules/canvas/canvas.css";
if(location.hostname!=="[::1]")throw Error("只能使用独立验收来源");
// 独立来源 + 内存更新，不读写用户的主题与模型配置，不调用服务。
useSettings.setState({update:(key,value)=>{useSettings.setState(s=>({settings:{...s.settings,[key]:value}}));if(key==='theme')document.documentElement.dataset.theme=String(value);if(key==='theme'||key==='cursorStyle')applyCursorStyle(useSettings.getState().settings.cursorStyle);}});
useSettings.getState().update("theme","light");
const params:ComfyExposedParam[] = ['width','height'].map(input=>({key:`7.${input}`,nodeId:'7',input,label:`输出 2048×2048；length 这是一个很长的工作流输出节点参数 ${input}`,kind:'number',value:2048}));
function Preview(){return <main style={{padding:24,maxWidth:860,margin:'auto'}}>
  <div className="row">{(['light','dark','black'] as const).map(theme=><button key={theme} className="btn" onClick={()=>useSettings.getState().update("theme",theme)}>{theme}</button>)}</div>
  <CursorStylePicker/>
  <div style={{width:360,maxWidth:'100%',marginTop:20}}><ImageResultNotice compact report={{requestedSize:'auto',actual:{w:1672,h:941}}}/></div>
  <div style={{marginTop:30}}><PixelCalculator params={params} values={{}} onApply={patch=>{document.getElementById('applied')!.textContent=JSON.stringify(patch);}}/><output id="applied"/></div>
  <input className="input" aria-label="光标输入测试" placeholder="文字输入光标"/>
  <div className="btn" style={{cursor:'grab',marginTop:12}}>抓手预览</div>
</main>}
const root=createRoot(document.getElementById('root')!);root.render(<Preview/>);
import.meta.hot?.dispose(()=>root.unmount());
