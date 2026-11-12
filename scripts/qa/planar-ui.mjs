/** U2 真实组件布局与下拉测试；浏览器隔离，禁止外部模型请求。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve,relative,isAbsolute,sep} from 'node:path';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
// 沿本次任务的临时目录启动浏览器，不写主仓或其他工作区。
const taskTemp=resolve(process.env.TEMP??process.env.MOMO_QA_CACHE??'work/build-cache/qa/planar-ui'),tempRelative=relative(resolve('.'),taskTemp);
assert(/^G:[\\/]/i.test(taskTemp)&&tempRelative!=='..'&&!tempRelative.startsWith('..'+sep)&&!isAbsolute(tempRelative),'浏览器临时目录必须在当前G盘工作区');
await fs.mkdir(taskTemp,{recursive:true});
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=taskTemp;
const phase=process.env.U2_PHASE??'after',out=process.env.MOMO_QA_EVIDENCE??`docs/qa/dock-center-20261104/r2/${phase}`,url=`http://[::1]:${process.env.MOMO_QA_PORT??1430}`;
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1024,height:900}}),checks=[],layouts=[],errors=[];
page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',r=>r.request().url().startsWith(url)||r.request().url().startsWith('data:')?r.continue():r.abort());
const settle=()=>page.waitForTimeout(300);
const mode=async m=>{await page.evaluate(m=>window.uxAudit.change(m),m);await settle();};
const check=async(name,fn)=>{try{await fn();checks.push({name,pass:true});}catch(e){checks.push({name,pass:false,error:e.message});}console.log(JSON.stringify(checks.at(-1)));};
try{
 const source=await fs.readFile('src/modules/canvas/SmartCanvas.tsx','utf8');
 await check('性能结构：坞测量不使用全文档 MutationObserver',()=>{
  const start=source.indexOf('// 按可见画布居中'),end=source.indexOf('// 点击节点内的交互控件',start);
  assert.ok(start>=0&&end>start,'必须找到完整坞测量 effect');const effect=source.slice(start,end);
  assert.ok(!effect.includes('MutationObserver'),'坞测量不监听全文档属性或子树');
 });
 // 仅在隔离浏览器响应内计数，生产代码不添加调试状态。
 await page.route('**/src/modules/canvas/SmartCanvas.tsx*',async route=>{
  const response=await route.fetch(),body=await response.text();
  assert.match(body,/const measure = \(\) => \{/);
  await route.fulfill({response,body:body.replace('const measure = () => {','const measure = () => { window.__dockMeasures = (window.__dockMeasures ?? 0) + 1;')});
 });
 // U2 回放使用上一轮留存的完整样式；小地图与组件仍使用真实实现。
 if(process.env.U2_MINIMAP_BASELINE)await page.route('**/src/modules/canvas/canvas.css*',async route=>{
  const response=await route.fetch(),body=await response.text(),css=await fs.readFile('docs/qa/dock-center-20261104/r2/baseline-source/canvas-u2.css','utf8');
  assert.match(body,/const __vite__css = /);
  await route.fulfill({response,body:body.replace(/const __vite__css = [^\n]+/,()=>`const __vite__css = ${JSON.stringify(css)}`)});
 });
 // 在现有隔离页挂载真实生成记录坞，不改夹具或生产入口。
 await page.route('**/scripts/qa/ux-audit.tsx*',async route=>{
  const response=await route.fetch(),body=await response.text();
  await route.fulfill({response,body:body+'\nimport {GalleryDock as QaGalleryDock} from "/src/modules/shell/GalleryDock.tsx";\nconst galleryHost=document.createElement("div");document.body.append(galleryHost);createRoot(galleryHost).render(jsxDEV(ReactFlowProvider,{children:jsxDEV(QaGalleryDock,{})}));\n'});
 });
 await page.goto(url+'/scripts/qa/ux-audit.html',{timeout:180000});await page.waitForFunction(()=>window.uxAudit,null,{timeout:180000});
 await page.evaluate(()=>window.uxAudit.settingsStore.setState(s=>({settings:{...s.settings,models:{providers:[{id:'u2',name:'隔离模型',baseUrl:'https://example.invalid',apiKey:'qa',models:{image:{protocol:'openai',models:['模型甲','模型乙']},chat:{protocol:'openai',models:['对话模型']}}}],defaults:{image:'u2::模型甲',chat:'u2::对话模型'}}}})));
 if(!process.env.U2_DROPDOWNS_ONLY)for(const theme of (process.env.U2_MINIMAP_BASELINE?['dark']:['light','dark','black']))for(const width of (process.env.U2_MINIMAP_BASELINE?[1024,1280,1440]:[1024,1280,1440,1920])){
  await page.setViewportSize({width,height:900});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
  for(const state of (process.env.U2_MINIMAP_BASELINE?[]:['canvas-empty','params-more','planar','planar-result'])){
   await mode(state);await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect?.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
   const geometry=await page.evaluate(()=>{
    const rect=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:r.width,h:r.height};};
    const vc=document.querySelector('.view-ctrl'),dock=document.querySelector('.dock'),panel=document.querySelector('.qe-dialog'),canvas=document.querySelector('.canvas-wrap'),gen=document.querySelector('.gen-panel');
    const previews=[...document.querySelectorAll('.planar-previews figure')].map(rect);
    const items=[...document.querySelectorAll('.dock-item')].map(rect);
    const dockClickable=[...document.querySelectorAll('.dock-item')].every(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
    return{vc:vc&&rect(vc),dock:dock&&rect(dock),gen:gen&&rect(gen),canvas:canvas&&rect(canvas),panel:panel&&{...rect(panel),client:panel.clientWidth,scroll:panel.scrollWidth},items,dockClickable,previews,controlHeights:[...document.querySelectorAll('.planar-settings .pop-trigger,.planar-settings input')].map(e=>e.getBoundingClientRect().height),imageContain:[...document.querySelectorAll('.planar-preview img')].every(e=>getComputedStyle(e).objectFit==='contain'),viewport:innerWidth,steps:[...document.querySelectorAll('.qe-steps li')].map(e=>({text:e.textContent,current:e.getAttribute('aria-current')}))};
   });layouts.push({state,theme,width,...geometry});
   await page.screenshot({path:`${out}/${state}-${theme}-${width}.png`});
   await check(`${state} ${theme} ${width} 布局`,()=>{
    if(state.startsWith('planar')){assert.ok(geometry.panel.scroll<=geometry.panel.client+1);assert.equal(geometry.previews[0].h,geometry.previews[1].h);assert.equal(geometry.steps.filter(s=>s.current==='step').length,1);assert.ok(geometry.controlHeights.every(h=>h===30));assert.equal(geometry.imageContain,true);}
    else{const {vc,dock,gen}=geometry;assert.ok(vc.y>600,'视图条应位于左下');assert.ok(vc.right<=dock.x||vc.x>=dock.right||vc.bottom<=dock.y||vc.y>=dock.bottom,'视图条不与添加坞相交');assert.ok(geometry.items.every(r=>r.x>=dock.x&&r.right<=dock.right+1),'全部添加入口在坞内可见');assert.equal(geometry.dockClickable,true,'全部入口中心可命中');if(gen)assert.ok(gen.bottom<=dock.y||gen.right<=dock.x||gen.x>=dock.right,'展开生成栏不遮添加坞');}
   });
  }
  for(const panels of ['关闭','助手','图库','同时打开'])for(const expanded of [false,true]){
   await mode(expanded?'params-more':'canvas-empty');
   // 夹具按 mode 挂载助手；保留本轮生成节点，展开的生成栏也须验收。
   if(panels==='助手'||panels==='同时打开'){
    const nodes=await page.evaluate(()=>window.uxAudit.board.getState().nodes);
    await mode('assistant-empty');
    await page.evaluate(nodes=>window.uxAudit.board.setState({nodes}),nodes);
   }
   await page.evaluate(open=>window.uxAudit.ui.setState({galleryOpen:open}),panels==='图库'||panels==='同时打开');
   // 四个真实便签触发原生 MiniMap；保留生成节点的选中状态。
   await page.evaluate(()=>window.uxAudit.board.setState(s=>({nodes:[...s.nodes,...Array.from({length:4},(_,i)=>({id:`mini-${i}`,type:'note',position:{x:100+i*100,y:100},selected:false,data:{kind:'note',text:'小地图验收'}}))]})));
   await settle();
   const geometry=await page.evaluate(async()=>{
    const rect=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:r.width,h:r.height};};
    const canvas=rect(document.querySelector('.canvas-wrap')),dockEl=document.querySelector('.dock'),dock=rect(dockEl),vc=rect(document.querySelector('.view-ctrl'));
    const visiblePanels=[...document.querySelectorAll('.agent-panel,.gallery-dock')].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden').map(rect);
    const visibleRight=Math.min(canvas.right,...visiblePanels.filter(r=>r.right>canvas.x&&r.x<canvas.right&&r.bottom>canvas.y&&r.y<canvas.bottom).map(r=>Math.max(canvas.x,r.x)));
    const css=getComputedStyle(dockEl),gap=parseFloat(css.getPropertyValue('--sp-3')),edge=parseFloat(css.getPropertyValue('--sp-4'));
    const center=(canvas.x+visibleRight)/2,idealLeft=center-dock.w/2,expectedLeft=idealLeft;
    const overlapsHorizontally=idealLeft<vc.right+gap&&idealLeft+dock.w>vc.x-gap;
    const bottomGap=parseFloat(css.getPropertyValue('--sp-2')),bottom=canvas.bottom-dock.bottom;
    const expectedBottom=overlapsHorizontally?canvas.bottom-vc.y+bottomGap:18;
    const minimap=rect(document.querySelector('.react-flow__minimap'));
    const minimapOverlap=dock.x<minimap.right&&dock.right>minimap.x&&dock.y<minimap.bottom&&dock.bottom>minimap.y;
    const hits=[];
    // 横向滚动兜底时逐项滚入，依然逐个检查真实中心命中。
    for(const item of document.querySelectorAll('.dock-item')){
     const r=item.getBoundingClientRect(),cx=r.x+r.width/2;
     if(cx<dock.x+1||cx>dock.right-1){dockEl.scrollLeft+=cx-(dock.x+dock.w/2);await new Promise(resolve=>requestAnimationFrame(resolve));}
     const current=item.getBoundingClientRect();hits.push({label:item.textContent,hit:item.contains(document.elementFromPoint(current.x+current.width/2,current.y+current.height/2))});
    }
    dockEl.scrollLeft=0;
    const gen=document.querySelector('.gen-panel');
    return{canvas,dock,vc,visiblePanels,visibleRight,gap,edge,center,idealLeft,expectedLeft,positionMode:overlapsHorizontally?'上抬':'同排',bottom,expectedBottom,bottomGap,minimap,minimapOverlap,centerDeviation:dock.x+dock.w/2-center,positionDeviation:dock.x-expectedLeft,hits,gen:gen&&rect(gen),scrollWidth:dockEl.scrollWidth,clientWidth:dockEl.clientWidth};
   });
   layouts.push({state:'dock-center',theme,width,panels,expanded,...geometry});
   if(!process.env.U2_MINIMAP_BASELINE&&[1024,1280,1440].includes(width)){
    const baseline=JSON.parse(await fs.readFile('docs/qa/dock-center-20261104/r2/u2-baseline/results.json','utf8')).layouts.find(r=>r.state==='dock-center'&&r.width===width&&r.panels===panels&&r.expanded===expanded);
    geometry.minimapBeforeU2=baseline?.minimapOverlap;
   }
   await check(`添加坞 ${theme} ${width} ${panels} 生成栏${expanded?'展开':'关闭'} ${geometry.positionMode} 中心偏差=${geometry.centerDeviation.toFixed(3)}px`,()=>{
    if(!process.env.U2_MINIMAP_BASELINE&&[1024,1280,1440].includes(width)){assert.equal(typeof geometry.minimapBeforeU2,'boolean','必须有 U2 小地图基线');assert.ok(!geometry.minimapOverlap||geometry.minimapBeforeU2,'小地图相交不得比 U2 更差');}
    assert.equal(geometry.visiblePanels.length,panels==='关闭'?0:panels==='同时打开'?2:1,'实际覆盖面板必须挂载');
    assert.equal(!!geometry.gen,expanded,'生成栏展开状态必须真实呈现');
    assert.ok(Math.abs(geometry.centerDeviation)<=1,`可见画布中心偏差 ${geometry.centerDeviation}px`);
    assert.ok(Math.abs(geometry.bottom-geometry.expectedBottom)<=1,`底边距 ${geometry.bottom}，期望 ${geometry.expectedBottom}`);
    assert.ok(geometry.dock.x>=geometry.canvas.x+geometry.edge-1,'左缘须在可见画布内留边');
    assert.ok(geometry.dock.right<=geometry.visibleRight-geometry.edge+1,'右缘须在可见画布内留边');
    assert.ok(geometry.vc.right<=geometry.dock.x||geometry.vc.x>=geometry.dock.right||geometry.vc.bottom<=geometry.dock.y||geometry.vc.y>=geometry.dock.bottom,'视图条不与坞相交');
    assert.equal(geometry.vc.x,geometry.canvas.x+14,'视图条左侧位置不动');
    assert.equal(geometry.canvas.bottom-geometry.vc.bottom,16,'视图条底部位置不动');
    assert.ok(geometry.hits.every(h=>h.hit),JSON.stringify(geometry.hits.filter(h=>!h.hit)));
    const {gen,dock}=geometry;if(gen)assert.ok(gen.bottom<=dock.y||gen.right<=dock.x||gen.x>=dock.right,'展开生成栏不遮添加坞');
   });
   if(!expanded&&[1024,1280,1440,1920].includes(width))await page.screenshot({path:`${out}/dock-${theme}-${width}-${panels}.png`});
  }
  await page.evaluate(()=>window.uxAudit.ui.setState({galleryOpen:false}));
 }
 if(!process.env.U2_DROPDOWNS_ONLY&&!process.env.U2_MINIMAP_BASELINE){
  await page.setViewportSize({width:1920,height:900});await mode('canvas-empty');
  const measureChange=async(name,change)=>check(name,async()=>{
   await page.evaluate(change);await settle();
   const geometry=await page.evaluate(()=>{
    const canvas=document.querySelector('.canvas-wrap').getBoundingClientRect(),dockEl=document.querySelector('.dock'),dock=dockEl.getBoundingClientRect(),vc=document.querySelector('.view-ctrl').getBoundingClientRect(),css=getComputedStyle(dockEl);
    const panels=[...document.querySelectorAll('.agent-panel,.gallery-dock')].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden').map(e=>e.getBoundingClientRect());
    const right=Math.min(canvas.right,...panels.filter(r=>r.right>canvas.left&&r.left<canvas.right&&r.bottom>canvas.top&&r.top<canvas.bottom).map(r=>Math.max(canvas.left,r.left))),center=(canvas.left+right)/2,gap=parseFloat(css.getPropertyValue('--sp-3')),edge=parseFloat(css.getPropertyValue('--sp-4'));
    const left=center-dock.width/2,overlap=left<vc.right+gap&&left+dock.width>vc.left-gap,expectedBottom=overlap?canvas.bottom-vc.top+parseFloat(css.getPropertyValue('--sp-2')):18;
    return{centerDeviation:dock.left+dock.width/2-center,positionDeviation:dock.left-left,rightGap:right-dock.right,edge,bottom:canvas.bottom-dock.bottom,expectedBottom};
   });layouts.push({state:'dock-measurement',name,...geometry});
   assert.ok(Math.abs(geometry.positionDeviation)<=1,JSON.stringify(geometry));assert.ok(geometry.rightGap>=geometry.edge-1,JSON.stringify(geometry));assert.ok(Math.abs(geometry.bottom-geometry.expectedBottom)<=1,JSON.stringify(geometry));
  });
  await measureChange('ResizeObserver：添加坞自身宽度变化',()=>document.querySelector('.dock').style.paddingRight='calc(var(--sp-4) * 2)');
  await measureChange('ResizeObserver：视图条右缘变化',()=>document.querySelector('.view-ctrl').style.paddingRight='calc(var(--sp-4) * 6)');
  await measureChange('ResizeObserver：画布自身宽度变化',()=>document.querySelector('.canvas-wrap').style.width='calc(100% - var(--sp-4) * 3)');
  await page.evaluate(()=>{document.querySelector('.dock').style.removeProperty('padding-right');document.querySelector('.view-ctrl').style.removeProperty('padding-right');document.querySelector('.canvas-wrap').style.removeProperty('width');});
  await mode('assistant-empty');await page.evaluate(()=>window.uxAudit.ui.setState({galleryOpen:true}));await settle();
  await measureChange('ResizeObserver：助手实际宽度变化',()=>document.querySelector('.agent-panel').style.width='calc(var(--sp-4) * 32)');
  await measureChange('ResizeObserver：同时打开取更宽图库',()=>document.querySelector('.gallery-dock').style.width='calc(var(--sp-4) * 40)');
  await measureChange('实际可见：状态开启但图库 display:none',()=>document.querySelector('.gallery-dock').style.display='none');
  await measureChange('实际可见：助手 visibility:hidden，面板 transitionend 后复测',()=>{document.querySelector('.agent-panel').style.visibility='hidden';document.querySelector('.agent-panel').dispatchEvent(new Event('transitionend',{bubbles:true}));});
  await page.evaluate(()=>{window.uxAudit.ui.setState({galleryOpen:false});document.querySelector('.agent-panel').style.removeProperty('width');document.querySelector('.agent-panel').style.removeProperty('visibility');});
  await check('zen 模式不渲染添加坞，退出后恢复',async()=>{
   await page.evaluate(()=>window.uxAudit.ui.setState({zen:true}));await settle();assert.equal(await page.locator('.dock').count(),0);
   await page.evaluate(()=>window.uxAudit.ui.setState({zen:false}));await settle();assert.equal(await page.locator('.dock').count(),1);
  });
  await page.setViewportSize({width:1280,height:900});
  await check('延迟挂载：120ms 后插入真实助手，帧重查恢复居中',async()=>{
   await page.evaluate(()=>window.uxAudit.ui.setState({zen:true}));await settle();
   await page.evaluate(()=>{
    const panel=document.querySelector('.agent-panel'),parent=panel.parentNode;
    panel.remove();window.uxAudit.ui.setState({zen:false});
    setTimeout(()=>parent.append(panel),120);
   });await settle();
   const geometry=await page.evaluate(()=>{
    const canvas=document.querySelector('.canvas-wrap').getBoundingClientRect(),panel=document.querySelector('.agent-panel').getBoundingClientRect(),dock=document.querySelector('.dock').getBoundingClientRect();
    return{centerDeviation:(dock.left+dock.right-canvas.left-panel.left)/2};
   });layouts.push({state:'dock-delayed-panel',...geometry});assert.ok(Math.abs(geometry.centerDeviation)<=1,JSON.stringify(geometry));
  });
  await measureChange('ResizeObserver：视图条增高后按实测高度继续上抬',()=>document.querySelector('.view-ctrl').style.paddingTop='calc(var(--sp-4) * 2)');
  await page.evaluate(()=>document.querySelector('.view-ctrl').style.removeProperty('padding-top'));

 }
 await check('编辑入口收敛为拆件重绘，更多工具无平面稿，增强无平面拆件',async()=>{
  await mode('edit-menu');if(!await page.locator('.ne-tools').count())await page.locator('.mnode-toolbar').getByRole('button',{name:/编辑/}).click();
  await page.locator('.ne-tools').waitFor();assert.equal(await page.locator('.ne-tools').getByRole('button',{name:/拆件重绘/}).count(),1);assert.equal(await page.locator('.ne-tools').getByRole('button',{name:/^元素 /}).count(),0);
  await page.locator('.ne-more summary').click();assert.equal(await page.locator('.ne-more').getByText('平面稿',{exact:true}).count(),0);
  await mode('edit-enhance');assert.equal(await page.locator('.ne-enhance-options').getByRole('button',{name:'平面拆件',exact:true}).count(),0);assert.equal(await page.locator('.ne-enhance-options').getByRole('button',{name:'细节纹理',exact:true}).getAttribute('class'),'on');
 });
 if(!process.env.U2_MINIMAP_BASELINE)await check('性能运行：连续平移与节点拖动均不触发坞测量',async()=>{
  await mode('node-note-idle');await page.evaluate(()=>window.uxAuditFlow.setViewport({x:0,y:0,zoom:1}));await page.waitForTimeout(650);
  const before=await page.evaluate(()=>({count:window.__dockMeasures,viewport:window.uxAuditFlow.getViewport(),node:window.uxAudit.board.getState().nodes[0].position}));
  await page.mouse.move(650,250);await page.mouse.down({button:'middle'});await page.mouse.move(850,350,{steps:30});await page.mouse.up({button:'middle'});
  const box=await page.locator('.react-flow__node').first().boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+20);await page.mouse.down();await page.mouse.move(box.x+box.width/2+80,box.y+100,{steps:30});await page.mouse.up();await settle();
  const after=await page.evaluate(()=>({count:window.__dockMeasures,viewport:window.uxAuditFlow.getViewport(),node:window.uxAudit.board.getState().nodes[0].position}));
  layouts.push({state:'dock-performance',before,after});
  assert.notDeepEqual(before.viewport,after.viewport,'必须真正平移画布');assert.notDeepEqual(before.node,after.node,'必须真正拖动节点');
  assert.equal(after.count,before.count,'平移和拖动期间测量次数必须为零');
 });
 if(!process.env.U2_MINIMAP_BASELINE){
 await mode('planar');
 for(const z of [1800,10000])await check(`祖先层级 ${z} 与二级模型菜单`,async()=>{
  await page.evaluate(z=>{document.querySelector('.le-overlay').style.zIndex=z;window.uxAudit.settingsStore.setState(s=>({settings:{...s.settings,modelPickerMode:'provider'}}));},z);
  const trigger=page.locator('.planar-settings .model-picker .pop-trigger');await trigger.click();
  const parent=page.locator('body > .pop-layer').first();assert.equal(await parent.evaluate(e=>Number(getComputedStyle(e).zIndex)),z+1);
  await parent.getByRole('button',{name:'隔离模型 2 个模型',exact:true}).hover();await page.waitForFunction(()=>document.querySelectorAll('body > .pop-layer').length===2);
  const child=page.locator('body > .pop-layer').last();assert.equal(await child.evaluate(e=>Number(getComputedStyle(e).zIndex)),z+2);
  await child.getByText('模型乙',{exact:true}).click();assert.match(await trigger.innerText(),/模型乙/);
  await trigger.click();await parent.getByRole('button',{name:'隔离模型 2 个模型',exact:true}).hover();await page.waitForFunction(()=>document.querySelectorAll('body > .pop-layer').length===2);
  await page.keyboard.press('Escape');assert.equal(await page.locator('body > .pop-layer').count(),1);await page.keyboard.press('Escape');assert.equal(await page.locator('body > .pop-layer').count(),0);assert.equal(await page.locator('.qe-dialog').count(),1);
 });
 await page.evaluate(()=>window.uxAudit.settingsStore.setState(s=>({settings:{...s.settings,modelPickerMode:'flat'}})));
 await page.setViewportSize({width:1280,height:900});
 for(const state of ['planar','elements','poster','vector']){
  await mode(state);await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect?.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
  if(state==='poster')await page.locator('.poster-step-heading').nth(1).click();
  await page.locator('details').evaluateAll(els=>els.forEach(e=>e.open=true));await settle();
  await check(`${state} 下拉位于顶层、切换、Esc、外部关闭`,async()=>{
   const trigger=page.locator(state==='planar'?'.planar-settings .pop-trigger':'.le-overlay .pop-trigger').filter({visible:true}).first();
   await trigger.scrollIntoViewIfNeeded();await trigger.click();const layer=page.locator('body > .pop-layer').last();await layer.waitFor();
   assert.equal(await layer.evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+Math.min(45,r.height/2)));}),true,'浮层被覆盖');
   await page.screenshot({path:`${out}/dropdown-${state}.png`});
   if(state==='planar'){await layer.getByText('模型乙',{exact:true}).click();assert.match(await trigger.innerText(),/模型乙/);await trigger.click();}
   else{const option=layer.locator('.pop-item:not(:disabled)').last();await option.click();await trigger.click();}
   await page.keyboard.press('Escape');assert.equal(await page.locator('body > .pop-layer').count(),0);assert.equal(await page.locator(state==='planar'?'.qe-dialog':'.le-overlay').count(),1,'Esc 不关闭外层面板');
   await trigger.click();await page.locator(state==='planar'?'.qe-dialog header':'.le-overlay header').first().click();assert.equal(await page.locator('body > .pop-layer').count(),0);
  });
 }
 }
 assert.deepEqual(errors,[]);
}finally{console.log(JSON.stringify({passed:checks.filter(c=>c.pass).length,total:checks.length,pageErrors:errors.length}));await fs.writeFile(`${out}/results.json`,JSON.stringify({checks,layouts,errors},null,2));await browser.close();}
if(phase!=='before')assert.ok(checks.every(c=>c.pass),JSON.stringify(checks.filter(c=>!c.pass)));
