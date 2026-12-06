import {guardPageRoutes,installBrowserCleanup} from './test-lifecycle.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]??=process.cwd()+'/work/build-cache/qa/ui-fixes/tmp';
const out=process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/ui-fixes',url=process.env.MOMO_QA_URL??'http://[::1]:1430';await fs.mkdir(out,{recursive:true});
installBrowserCleanup({browser:()=>browser});
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:1000}}),checks=[],layouts=[],contrasts=[],errors=[];
page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
await guardPageRoutes(page).route('**/__qa_comfy/**',r=>r.fulfill({json:{}}));
const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const mode=async name=>{await page.evaluate(name=>window.uiFixes.setMode(name),name);await settle();await page.evaluate(async()=>{await Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});await settle();};
const bounds=locator=>locator.evaluate(el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};});
try{
 // 修前对比使用留存的真实 CSS，通过 Vite 原生样式加载器加载，不改生产文件。
 const before=await browser.newPage({viewport:{width:1280,height:1000}});
 for(const name of ['src/styles/base.css','src/modules/canvas/canvas.css'])await guardPageRoutes(before).route(`**/${name}*`,async route=>{
   const response=await route.fetch(),body=await response.text(),css=await fs.readFile(`work/build-cache/ui-fixes-20261103/baseline/${name}`,'utf8');
   assert.match(body,/const __vite__css = /);await route.fulfill({response,body:body.replace(/const __vite__css = [^\n]+/,()=>`const __vite__css = ${JSON.stringify(css)}`)});
 });
 await before.goto(url+'/scripts/qa/ui-fixes.html', { timeout: 120000 });await before.waitForFunction(()=>window.uiFixes);
 for(const theme of ['light','dark','black']){await before.evaluate(t=>document.documentElement.dataset.theme=t,theme);await before.screenshot({path:`${out}/sliders-before-${theme}.png`,fullPage:true});}
 await before.close();
 await page.goto(url+'/scripts/qa/ui-fixes.html', { timeout: 120000 });await page.waitForFunction(()=>window.uiFixes);
 assert.equal(await page.evaluate(()=>window.uiFixes.getSystemStats()),null);assert.equal(await page.locator('.sysmon-wrap').count(),1);checks.push('浏览器监控服务返回 null，真实 SysMonitor 不挂载；独立 CSS 夹具只用于按钮位置');
 const closed=await bounds(page.getByRole('button',{name:'隔离监控展开'}));await page.getByRole('button',{name:'隔离监控展开'}).click();const opened=await bounds(page.getByRole('button',{name:'隔离监控展开'}));assert.deepEqual(opened,closed);checks.push('监控面板开/关按钮矩形完全相同');await page.getByRole('button',{name:'隔离监控展开'}).click();
 for(const theme of ['light','dark','black'])for(const width of [1024,1280,1440]){
   await page.setViewportSize({width,height:1000});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
   // 每组的悬停通过 :hover 实际交互，focus 使用 DOM focus；截图保留一个真实聚焦状态。
   await page.keyboard.press('Tab');await page.getByRole('slider',{name:'多角度 / 打光 .range 聚焦',exact:true}).focus();
   const styles=await page.locator('input[type=range]').evaluateAll(els=>els.map(el=>{
     const color=v=>{const c=document.createElement('canvas');c.width=c.height=1;const ctx=c.getContext('2d');ctx.fillStyle=v;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3).map(n=>n/255);};
     const lum=rgb=>rgb.map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
     const contrast=(a,b)=>{const x=lum(a),y=lum(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
     const css=getComputedStyle(el),bg=color(css.getPropertyValue('--panel-solid')),track=color(css.getPropertyValue('--range-track')),fill=color(css.getPropertyValue('--range-fill')),thumb=color(css.getPropertyValue('--range-thumb'));
     const pseudo=getComputedStyle(el,'::-webkit-slider-thumb');
     return{label:el.getAttribute('aria-label'),track:contrast(track,bg),fill:contrast(fill,bg),thumb:contrast(thumb,bg),appearance:css.appearance,fillSize:css.backgroundSize,outline:css.outlineStyle,disabled:el.disabled,opacity:css.opacity,thumbWidth:pseudo.width};
   }));
   for(const s of styles){assert.equal(s.appearance,'none',s.label);for(const part of ['track','fill','thumb'])assert.ok(s[part]>=3,JSON.stringify(s));assert.match(s.fillSize,/48%/);assert.equal(s.opacity,'1');}
   contrasts.push({theme,width,styles});
   const arrows=await page.locator('.qa-select-grid .pop-trigger').evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect(),a=el.querySelector('.pt-chevron').getBoundingClientRect();return{rightGap:r.right-a.right,width:r.width,scope:el.closest('section').className};}));for(const a of arrows)assert.ok(a.rightGap>=5&&a.rightGap<=14,JSON.stringify(a));layouts.push({theme,width,arrows});
   await page.screenshot({path:`${out}/sliders-after-${theme}-${width}.png`,fullPage:true});
 }
 checks.push('8 组滑杆 × 正常/聚焦/禁用，三主题三宽度：轨道/填充/滑块对背景均 >= 3:1；8 个全宽选择器箭头靠右');
 for(const theme of ['light','dark','black']){
   await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
   for(const slider of await page.getByRole('slider',{name:/悬停$/}).all()){await slider.hover();assert.equal(await slider.evaluate(e=>e.matches(':hover')),true);}
   for(const slider of await page.getByRole('slider',{name:/聚焦$/}).all()){await page.keyboard.press('Tab');await slider.focus();assert.equal(await slider.evaluate(e=>e.matches(':focus-visible')&&getComputedStyle(e).outlineStyle==='solid'),true);}
   await page.getByRole('slider',{name:'多角度 / 打光 .range 悬停',exact:true}).hover();
   assert.equal(await page.getByRole('slider',{name:'多角度 / 打光 .range 悬停',exact:true}).evaluate(e=>e.matches(':hover')),true);await page.screenshot({path:`${out}/sliders-hover-${theme}.png`,fullPage:true});
 }
 // 真实编辑菜单：四个选项均为一行、同高；扩图使用真实 ModelPicker。
 for(const theme of ['light','dark','black'])for(const width of [1024,1280,1440]){
   await page.setViewportSize({width,height:1000});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await mode('edit');
   await page.locator('.mnode-toolbar .nt-btn').click();await page.locator('.ne-tools').getByRole('button',{name:/^高清/}).click();await page.getByRole('button',{name:/^模型重绘/}).click();
   const opts=await page.locator('.ne-enhance-options button').evaluateAll(els=>els.map(e=>({text:e.textContent,height:e.getBoundingClientRect().height,client:e.clientWidth,scroll:e.scrollWidth,nowrap:getComputedStyle(e).whiteSpace})));
   assert.equal(opts.length,4);assert.equal(opts[0].text,'平面拆件');assert.equal(new Set(opts.map(e=>e.height)).size,1);for(const o of opts){assert.equal(o.nowrap,'nowrap');assert.ok(o.scroll<=o.client+1);}
   await page.screenshot({path:`${out}/enhance-${theme}-${width}.png`});await page.keyboard.press('Escape');
   await page.locator('.mnode-toolbar .nt-btn').click();await page.locator('.ne-tools').getByRole('button',{name:/^扩图/}).click();
   const picker=page.locator('.ne-outpaint .model-picker .pop-trigger'),r=await picker.evaluate(el=>{const box=el.getBoundingClientRect(),arrow=el.querySelector('.pt-chevron').getBoundingClientRect();return{gap:box.right-arrow.right,width:box.width};});assert.ok(r.gap<=14,r.gap+'');await page.screenshot({path:`${out}/outpaint-${theme}-${width}.png`});await page.keyboard.press('Escape');
 }
 checks.push('真实高清/扩图：三主题 1024/1280/1440，4 选项单行等高且不溢出；模型箭头固定右端');
 // 真参数面板：按相同最矮相邻列算法独立重建预期几何，不读取实现函数。
 for(const width of [1024,1280,1440,620])for(const count of [5,13,27])for(const columns of [undefined,2,3,4,5,6]){
   await page.setViewportSize({width,height:1000});await mode('comfy');await page.evaluate(({count,columns})=>{window.uiFixes.seedComfy(count);window.uiFixes.columns(columns);},{count,columns});await settle();
   const result=await page.locator('.cf-masonry').evaluate(el=>{const box=el.getBoundingClientRect(),css=getComputedStyle(el);return{width:el.clientWidth,height:el.clientHeight,columns:Number(el.dataset.columns),gap:parseFloat(css.columnGap),cards:[...el.children].map(card=>{const b=card.getBoundingClientRect();return{key:card.dataset.paramKey,x:b.x-box.x,y:b.y-box.y,width:b.width,height:b.height,long:card.classList.contains('cf-param-long')};})};});
   const n=Math.max(1,Math.min(columns??6,Math.floor((result.width+result.gap)/((columns?180:245)+result.gap)))),w=(result.width-result.gap*(n-1))/n,previous=[];assert.equal(result.columns,n);
   for(const c of result.cards){const span=c.long?Math.min(2,n):1,cw=w*span+result.gap*(span-1),ys=[0,...previous.map(p=>p.y+p.height+result.gap)].sort((a,b)=>a-b);let expected;
     // 穷举此前卡片下缘：任意更早、放得下的空位都不允许留空，独立检查跨列后的回填。
     for(const y of ys){for(let col=0;col<=n-span;col++){const x=col*(w+result.gap);if(previous.every(p=>x+cw<=p.x+1||p.x+p.width<=x+1||y+c.height+result.gap<=p.y+1||p.y+p.height+result.gap<=y+1)){expected={x,y};break;}}if(expected)break;}
     assert.ok(expected&&Math.abs(c.x-expected.x)<1&&Math.abs(c.y-expected.y)<1,JSON.stringify({width,count,columns,c,expected}));assert.ok(Math.abs(c.width-cw)<1);assert.ok(c.x+c.width<=result.width+1);previous.push(c);
   }
   layouts.push({width,count,requested:columns??'auto',...result});
   if(count===13&&columns===4&&width>=1024)for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.screenshot({path:`${out}/comfy-${theme}-${width}.png`});}
 }
 checks.push('72 组真实 ComfyUI 几何：5/13/27 参数、自动/2–6列、620/1024/1280/1440；短卡填最矮列，长卡跨两列，无行高空洞');
 await mode('history');await page.evaluate(()=>window.uiFixes.seedHistory(25));await settle();
 const active=await page.evaluate(()=>JSON.stringify({id:window.uiFixes.board.getState().activeId,nodes:window.uiFixes.board.getState().nodes,board:window.uiFixes.board.getState().boards.active}));
 await page.getByRole('button',{name:'第 3 页',exact:true}).click();assert.equal(await page.locator('.bcard').count(),1);
 await page.getByRole('button',{name:'删除本页',exact:true}).click();assert.match(await page.getByRole('alertdialog').innerText(),/删除 1 张历史画布/);await page.getByRole('button',{name:'取消',exact:true}).click();assert.equal(await page.evaluate(()=>Object.keys(window.uiFixes.board.getState().archived).length),25);
 await page.getByRole('button',{name:'删除本页',exact:true}).click();await page.getByRole('button',{name:'确认删除 1 张',exact:true}).click();await page.getByRole('alertdialog').waitFor({state:'detached'});await settle();assert.equal(await page.evaluate(()=>Object.keys(window.uiFixes.board.getState().archived).length),24);assert.equal(await page.locator('.bp-pnum').innerText(),'2 / 2');
 await page.getByRole('button',{name:'删除本页',exact:true}).click();assert.match(await page.getByRole('alertdialog').innerText(),/删除 12 张历史画布/);await page.getByRole('button',{name:'确认删除 12 张',exact:true}).click();await page.getByRole('alertdialog').waitFor({state:'detached'});assert.equal(await page.evaluate(()=>Object.keys(window.uiFixes.board.getState().archived).length),12);
 await page.getByRole('button',{name:'一键清空',exact:true}).click();assert.match(await page.getByRole('alertdialog').innerText(),/删除 12 张历史画布/);await page.getByRole('button',{name:'取消',exact:true}).click();assert.equal(await page.evaluate(()=>Object.keys(window.uiFixes.board.getState().archived).length),12);
 for(const theme of ['light','dark','black'])for(const width of [1024,1280,1440]){await page.setViewportSize({width,height:1000});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);const a=await bounds(page.locator('.bp-actions').first()),b=await bounds(page.locator('.bp-grid'));assert.ok(Math.abs(a.right-b.right)<1);await page.getByRole('button',{name:'一键清空',exact:true}).click();await page.screenshot({path:`${out}/history-${theme}-${width}.png`});await page.getByRole('button',{name:'取消',exact:true}).click();}
 await page.getByRole('button',{name:'一键清空',exact:true}).click();await page.getByRole('button',{name:'确认删除 12 张',exact:true}).click();await page.getByRole('alertdialog').waitFor({state:'detached'});assert.match(await page.locator('.brow').innerText(),/暂无历史画布/);assert.equal(await page.evaluate(()=>window.uiFixes.purged.length),25);assert.equal(await page.evaluate(()=>JSON.stringify({id:window.uiFixes.board.getState().activeId,nodes:window.uiFixes.board.getState().nodes,board:window.uiFixes.board.getState().boards.active})),active);
 assert.equal(await page.getByRole('button',{name:'一键清空',exact:true}).isDisabled(),true);await page.evaluate(async()=>{await window.uiFixes.board.getState().purgeBoard('active');});assert.equal(await page.evaluate(()=>window.uiFixes.board.getState().activeId),'active');checks.push('批量历史：取消零删除，末页1张/整页12张/清空12张数量准确，页码收敛，25次复用真实 purge，空态与打开画布保护通过');
 await page.evaluate(()=>window.uiFixes.seedHistory(3));await page.getByRole('button',{name:'一键清空',exact:true}).click();assert.match(await page.getByRole('alertdialog').innerText(),/删除 3 张历史画布/);
 await page.evaluate(()=>window.uiFixes.board.getState().restoreBoard('0'));await page.getByRole('button',{name:'确认删除 2 张',exact:true}).click();await page.getByRole('alertdialog').waitFor({state:'detached'});assert.equal(await page.evaluate(()=>window.uiFixes.board.getState().activeId),'0');assert.ok(await page.evaluate(()=>!!window.uiFixes.board.getState().boards['0']));assert.equal(await page.evaluate(()=>window.uiFixes.purged.length),27);checks.push('确认期间恢复其中一张：数量从3降到2，只清理仍在历史的快照，恢复画布保留');
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/browser-results.json',JSON.stringify({checks,layouts,contrasts,errors,boundary:'独立浏览器页面、真实组件和 store；监控按钮使用真实 CSS 夹具，非原生 Tauri GUI'},null,2));console.log(checks.map(c=>'PASS '+c).join('\n'));
}catch(e){await page.screenshot({path:out+'/failure.png'});await fs.writeFile(out+'/failure.txt',String(e)+'\n'+await page.locator('body').innerText());throw e;}finally{await browser.close();}
