import { createRoot } from "react-dom/client";
import { CURSOR_STYLES, cursorAsset } from "../../src/core/cursorTheme";
import "../../src/styles/theme.css";
import "../../src/styles/base.css";
if(location.hostname!=="[::1]") throw Error("仅用于独立来源的鼠标设计验收");
document.documentElement.dataset.theme="light";
const kinds=["default","pointer","grab","grabbing","zoom-in"] as const;
const names=["箭头","点击","张手","握住","放大"];
const root=createRoot(document.getElementById('root')!);
root.render(<main style={{padding:32,maxWidth:1000,margin:'auto'}}>
  <h2 style={{fontSize:22,marginBottom:8}}>抓手与放大镜 · 官方素材实装</h2>
  <p style={{color:'var(--text-2)',marginBottom:24}}>2 倍细节对照；软件实际指针保持 32px。每列为同一操作，逐行对比外形。</p>
  <div style={{display:'grid',gridTemplateColumns:'150px repeat(5,1fr)',alignItems:'center',gap:'16px 12px'}}>
    <span/>{names.map(name=><span key={name} style={{textAlign:'center',color:'var(--text-2)'}}>{name}</span>)}
    {CURSOR_STYLES.filter(style=>style.value!=='system').map(style=><div key={style.value} style={{display:'contents'}}><b>{style.label}</b>{kinds.map(kind=><div key={kind} style={{display:'grid',placeItems:'center',padding:12,background:'var(--panel)',borderRadius:12}}><img width={64} height={64} src={cursorAsset(style.value as Exclude<typeof style.value,'system'>,kind,'light').url} alt={`${style.label} ${names[kinds.indexOf(kind)]}`}/></div>)}</div>)}
  </div>
  <p style={{marginTop:24,color:'var(--text-2)',fontSize:12}}>叠纸手型与镜框：Tabler（MIT）；琉璃手型与镜框：Phosphor（MIT）；精致线条抓手：Lucide（ISC）。</p>
</main>);
import.meta.hot?.dispose(()=>root.unmount());
