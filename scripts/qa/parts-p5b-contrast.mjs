import {createRequire} from 'node:module';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const require=createRequire(import.meta.url);
const {createCanvas,loadImage}=require(join(process.env.MOMO_QA_NODE_MODULES,'@napi-rs/canvas'));
const lum=c=>c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
/** 颜色均读截图像素；计算样式仅用于寻找文字中心的完整覆盖像素。 */
export async function measureModes(page,buffer,{theme,width,after}){
 const geometry=await page.evaluate(()=>{
  const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};};
  const h=document.querySelector('.qe-dialog .poster-head'),buttons=[...h.querySelectorAll('nav button')],step=document.querySelector('.qe-steps [aria-current] button');
  return {head:rect(h),buttons:buttons.map(e=>({rect:rect(e),color:getComputedStyle(e).color.match(/[\d.]+/g).slice(0,3).map(Number),selected:e.getAttribute('aria-pressed')==='true'})),step:step&&{rect:rect(step),color:getComputedStyle(step).color.match(/[\d.]+/g).slice(0,3).map(Number)}};
 });
 const img=await loadImage(buffer),c=createCanvas(img.width,img.height),ctx=c.getContext('2d');ctx.drawImage(img,0,0);const d=ctx.getImageData(0,0,img.width,img.height).data;
 const pixel=(x,y)=>Array.from(d.slice((Math.floor(y)*img.width+Math.floor(x))*4,(Math.floor(y)*img.width+Math.floor(x))*4+3));
 const textPixel=({rect:r,color})=>{let best=null,error=Infinity;for(let y=Math.ceil(r.y+5);y<r.y+r.h-5;y++)for(let x=Math.ceil(r.x+6);x<r.x+r.w-6;x++){const p=pixel(x,y),delta=p.reduce((s,v,i)=>s+Math.abs(v-color[i]),0);if(delta<error){best=p;error=delta;}}assert.ok(error<6,'截图中必须找到完整文字像素');return best;};
 const background=b=>pixel(b.rect.x+8,b.rect.y+6),head=pixel(geometry.head.x+geometry.head.w-65,geometry.head.y+5);
 const selected=geometry.buttons.find(b=>b.selected),idle=geometry.buttons.find(b=>!b.selected),bg=background(selected),text=textPixel(selected),unselectedText=textPixel(idle),idleBg=background(idle);
 // 选中项顶部实线/旧按钮边缘，采中间像素避开圆角。
 const border=pixel(selected.rect.x+selected.rect.w/2,selected.rect.y+1);
 const stepBg=geometry.step&&background(geometry.step),stepText=geometry.step&&textPixel(geometry.step);
 const row={theme,width,head,selectedBackground:bg,selectedText:text,unselectedBackground:idleBg,unselectedText,border,backgroundContrast:contrast(bg,head),indicatorContrast:contrast(border,head),textContrast:contrast(text,bg),unselectedTextContrast:contrast(unselectedText,idleBg),stepTextContrast:stepText&&contrast(stepText,stepBg),stepBackgroundContrast:stepBg&&contrast(stepBg,head)};
 if(after){assert.ok(Math.max(row.backgroundContrast,row.indicatorContrast)>=3,JSON.stringify(row));assert.ok(row.textContrast>=4.5,JSON.stringify(row));assert.ok(row.unselectedTextContrast>=4.5,JSON.stringify(row));
  const baseline=JSON.parse(await readFile('docs/qa/parts-workflow-20261104/p5b/before/contrast-runtime/contrast.json','utf8')).find(r=>r.theme===theme&&r.width===width);
  assert.ok(baseline,'必须存在同主题/宽度的原截图基线');
  assert.ok(Math.max(row.backgroundContrast,row.indicatorContrast)>=Math.max(baseline.backgroundContrast,baseline.indicatorContrast),'选中辨识对比度不能比基线降低');
  assert.ok(row.textContrast>=baseline.textContrast,'选中文字不能比基线降低');assert.ok(row.unselectedTextContrast>=baseline.unselectedTextContrast,'未选中文字不能比基线降低');
 }
 return row;
}
