/** A1 可重复抽查：真实组件、三主题三宽度、截图、几何与对比度。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]='G:/Project/momo智能画布/work/build-cache/tmp';
const phase=process.env.AUDIT_PHASE??'after',out=`${process.env.AUDIT_ROOT??'docs/qa/ux-audit-20261103'}/${phase}`;await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1024,height:900}}),errors=[],results=[];
const origin=process.env.MOMO_QA_URL??'http://[::1]:1430';
page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
// 禁止外网和真实模型提交；保留同源 Vite 模块与素材读取。
await page.route('**/*',route=>{const url=route.request().url();return url.startsWith(origin+'/')||url.startsWith('data:')?route.continue():route.fulfill({status:503,json:{error:'A1 隔离：禁止外部请求'}});});
// 仅补拍修改前保留的导演台：旧样式与原 AudioSetup 源码副本，不回写生产文件。
if(phase==='before'&&process.env.AUDIT_REPLAY==='1'){
 for(const file of ['src/styles/theme.css','src/modules/shell/shell.css','src/modules/canvas/canvas.css'])await page.route(`**/${file}*`,async route=>{const response=await route.fetch(),body=await response.text(),css=await fs.readFile(`work/build-cache/ux-audit-20261103/baseline/${file}`,'utf8');await route.fulfill({response,body:body.replace(/const __vite__css = [^\n]+/,()=>`const __vite__css = ${JSON.stringify(css)}`)});});
 await page.route('**/src/modules/studio/post/AudioSetup.tsx*',async route=>{const response=await route.fetch({url:'http://[::1]:1430/work/build-cache/ux-audit-20261103/baseline-audio.tsx'});await route.fulfill({response});});
}
const settle=()=>page.evaluate(async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));await Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});
try{
 await page.goto(origin+'/scripts/qa/ux-audit.html', { timeout: 120000 });await page.waitForFunction(()=>window.uxAudit);await settle();
 const states=await page.evaluate(()=>['canvas-empty',...window.uxAudit.settings.map(v=>'settings-'+v),...window.uxAudit.stations.map(v=>'director-'+v),...['image','note','prompt','imageGen','videoGen','comfy','multiAngle','relight','sceneComposite'].map(v=>'node-'+v+'-idle'),...['running','done','error'].map(v=>'node-imageGen-'+v),'node-relight-running','node-multiAngle-error',...['menu','quality','enhance','outpaint','resize','gridAI','cutout'].map(v=>'edit-'+v),'assistant-empty','assistant-messages','assistant-running','assets-empty','assets-populated','history','errors','runlog','sync','templates','vector','elements','poster','composite','add-menu','error-dialog','dialog']);
 states.push('params-size','params-input','params-more','comfy-params','media-crop','media-inpaint','media-mark','media-gridsplit','confirm-card','node-video-idle','node-audio-idle');
 const selected=process.env.AUDIT_ONLY?states.filter(s=>process.env.AUDIT_ONLY.split(',').includes(s)):states;
 const themes=process.env.AUDIT_PROBE?['dark']:['light','dark','black'],widths=process.env.AUDIT_PROBE?[1024]:[1024,1280,1440];
 for(const theme of themes)for(const width of widths){
  await page.setViewportSize({width,height:900});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
  for(const state of selected){
   const start=errors.length;await page.evaluate(s=>window.uxAudit.change(s),state);await settle();
   if(state.startsWith('director-')){await page.locator('.st-content').waitFor();await page.getByText(/正在加载工位/).waitFor({state:'hidden'});await settle();assert.equal(await page.locator('.st-content .st-loading').count(),0);}
   if(state.startsWith('params-')){const label=state==='params-size'?'自动尺寸':state==='params-input'?'生成输入':'更多';await page.locator('.gen-panel').getByRole('button',{name:new RegExp(label)}).click();await page.locator('.pop-layer').waitFor();await settle();}
   if(state==='edit-menu' && !await page.locator('.ne-tools').count()){await page.locator('.mnode-toolbar').getByRole('button',{name:/编辑/}).click();await page.locator('.ne-tools').waitFor();await settle();}
   if(state.includes('multiAngle')||state.includes('relight')){await page.locator('.cl-details').evaluateAll(els=>els.forEach(e=>e.open=true));await settle();}
   if(state.startsWith('node-')){await page.evaluate(()=>window.uxAuditFlow.fitView({padding:.22,maxZoom:.85}));await settle();}
   if(state.startsWith('node-'))assert.equal(await page.evaluate(()=>window.uxAudit.board.getState().nodes[0]?.data.status),state.split('-')[2],state+' 夹具状态必须真实呈现');
   const geometry=await page.evaluate(()=>{
    const rect=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom};};
    const visible=e=>!!e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
    const brand=document.querySelector('.brand > span');
    const surfaces=[...document.querySelectorAll('.modal, .pop-layer, .director-studio, .sc-editor, .vr-dialog, .poster-dialog')].filter(visible).map(e=>({class:e.className,...rect(e),client:e.clientWidth,scroll:e.scrollWidth}));
    const color=v=>{const c=document.createElement('canvas');c.width=c.height=1;const x=c.getContext('2d');x.fillStyle=v;x.fillRect(0,0,1,1);return [...x.getImageData(0,0,1,1).data].slice(0,3).map(n=>n/255);};
    const lum=a=>a.map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
    const css=getComputedStyle(document.documentElement),bg=lum(color(css.getPropertyValue('--panel-solid'))),contrast=key=>{const x=lum(color(css.getPropertyValue(key)));return(Math.max(x,bg)+.05)/(Math.min(x,bg)+.05);};
    const vc=document.querySelector('.view-ctrl'),vr=vc?rect(vc):null;
    const canvas=vc?rect(vc.parentElement):null;
    const controlsBottomLeft=!vr||vr.x<=canvas.x+20&&Math.abs(canvas.bottom-vr.bottom-16)<=1;
    const overlaps=vr?[...document.querySelectorAll('.dock, .gen-panel')].filter(visible).map(el=>({class:el.className,r:rect(el)})).filter(({r})=>Math.min(r.right,vr.right)>Math.max(r.x,vr.x)&&Math.min(r.bottom,vr.bottom)>Math.max(r.y,vr.y)):[];
    return{brand:brand?{...rect(brand),line:parseFloat(getComputedStyle(brand).lineHeight)||19}:null,surfaces,overlaps,controlsBottomLeft,documentOverflow:document.documentElement.scrollWidth>innerWidth,selects:[...document.querySelectorAll('select')].filter(visible).length,contrast:{primary:contrast('--text-1'),secondary:contrast('--text-2'),muted:contrast('--text-3')},text:document.body.innerText.slice(0,160)};
   });
   const shot=`${state}-${theme}-${width}.png`;await page.screenshot({path:`${out}/${shot}`});results.push({state,theme,width,shot,geometry,errors:errors.slice(start)});
  }
  console.log(`${phase} ${theme} ${width}: ${selected.length} 个状态`);
  if(!process.env.AUDIT_ONLY)await fs.writeFile(`${out}/results.json`,JSON.stringify({states,results,errors},null,2));
 }
 if(process.env.AUDIT_ONLY){const old=JSON.parse(await fs.readFile(`${out}/results.json`,'utf8').catch(()=>'{"results":[]}'));results.unshift(...old.results.filter(r=>!selected.includes(r.state)));}
 await fs.writeFile(`${out}/results.json`,JSON.stringify({states,results,errors},null,2));
 if(phase!=='before'&&!process.env.AUDIT_PROBE){
  assert.equal(states.length>=40,true);
  for(const r of results){assert.equal(r.errors.length,0,`${r.state}: ${r.errors}`);assert.equal(r.geometry.documentOverflow,false,r.state);for(const ratio of Object.values(r.geometry.contrast))assert.ok(ratio>=4.5,JSON.stringify(r));assert.equal(r.geometry.controlsBottomLeft,true,`${r.state} 视图条须在左下`);assert.equal(r.geometry.overlaps.length,0,r.state);assert.equal(r.geometry.selects,0,r.state);if(r.geometry.brand)assert.ok(r.geometry.brand.h<=r.geometry.brand.line*1.5,`${r.state} 品牌换行`);for(const s of r.geometry.surfaces)assert.ok(s.x>=-1&&s.right<=r.width+1&&s.y>=-1&&s.bottom<=901,JSON.stringify({state:r.state,width:r.width,s}));}
 }
 console.log(JSON.stringify({states:states.length,screenshots:results.length,pageErrors:errors.length}));
}catch(error){await page.screenshot({path:`${out}/failure.png`});await fs.writeFile(`${out}/failure.txt`,String(error)+'\n'+await page.locator('body').innerText());throw error;}finally{await browser.close();}

