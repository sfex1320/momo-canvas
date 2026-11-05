import { createRoot } from 'react-dom/client';
import { NodeEditMenu } from '../../src/modules/canvas/NodeEditMenu';
import { EditSurface } from '../../src/modules/canvas/EditSurface';
import { useBoard } from '../../src/core/stores/boardStore';
import { useUi } from '../../src/core/stores/uiStore';
import { composeInpaint, composeOutpaint, loadImg } from '../../src/core/maskCanvas';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';

if (!(globalThis as typeof globalThis & { __editQAIsolated?: boolean }).__editQAIsolated) throw new Error('请运行 node scripts/qa/edit-resolution.mjs，界面依赖必须隔离');
document.documentElement.dataset.theme = 'light';

// 两张本地合成测试图；页面本身不接触任何模型服务。
const image = (w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void) => {
  const c = document.createElement('canvas');c.width = w;c.height = h;paint(c.getContext('2d')!);return c.toDataURL('image/png');
};
const source = image(320, 180, ctx => { ctx.fillStyle = '#26485e';ctx.fillRect(0,0,320,180);ctx.fillStyle = '#f6bd60';ctx.fillRect(120,50,80,80); });
const output = image(80,45,ctx=>{ctx.fillStyle='#8e657e';ctx.fillRect(0,0,80,45);});
const mask = image(320,180,ctx=>{ctx.fillStyle='#fff';ctx.beginPath();ctx.ellipse(160,90,60,40,0,0,Math.PI*2);ctx.fill();});
async function pixels(src: string) {
  const img = await loadImg(src), c = document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;
  const ctx=c.getContext('2d')!;ctx.drawImage(img,0,0);return { w:c.width,h:c.height,data:ctx.getImageData(0,0,c.width,c.height).data };
}
async function composeChecks() {
  const combined = await composeInpaint(source,output,mask), original = await pixels(source), result = await pixels(combined), selection = await pixels(mask);
  let outside=0,changed=0;
  for(let i=0;i<original.data.length;i+=4){if(!selection.data[i+3]){for(let c=0;c<4;c++)if(original.data[i+c]!==result.data[i+c])outside++;}else if(original.data[i]!==result.data[i])changed++;}
  const wide=image(120,45,ctx=>{ctx.fillStyle='#8e657e';ctx.fillRect(0,0,120,45);});
  const extended = await composeOutpaint(source,wide,{left:.25,right:.25,up:0,down:0}), expanded=await pixels(extended);
  let interior=0;
  for(let y=0;y<180;y++)for(let x=2;x<318;x++)for(let c=0;c<4;c++)if(original.data[(y*320+x)*4+c]!==expanded.data[(y*480+x+80)*4+c])interior++;
  const pass=outside===0&&changed>0&&result.w===320&&result.h===180&&expanded.w===480&&expanded.h===180&&interior===0;
  const record={pass,outside,changed,interior,inpaint:{w:result.w,h:result.h},outpaint:{w:expanded.w,h:expanded.h}};
  document.getElementById('checks')!.textContent=JSON.stringify(record);
  for(const src of [source,combined,extended]){const img=document.createElement('img');img.src=src;img.style.maxWidth='30%';document.getElementById('samples')!.append(img);}
  return record;
}
function App(){return <><div style={{padding:16}}><h3>图片编辑隔离验收</h3><output id="checks"/><div id="samples"/></div><div className="mnode sel" style={{position:'relative',margin:'140px auto 20px',width:320}}><div className="mnode-toolbar nodrag nowheel"><NodeEditMenu id="qa-image"/></div><EditSurface id="qa-image" src={source}><img src={source} style={{display:'block',width:320,height:180}}/></EditSurface></div></>;}
const root=createRoot(document.getElementById('root')!);root.render(<App/>);
Object.assign(window,{__editQA:{ui:useUi,board:useBoard,source,mask,composeChecks,pixels}});
