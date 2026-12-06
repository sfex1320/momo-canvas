/** 两张卡片布局、固定行添加坞与原有下拉回归；真实组件隔离，禁止外部模型请求。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve,relative,isAbsolute,sep,join} from 'node:path';
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const taskTemp=resolve(process.env.TEMP??process.env.MOMO_QA_CACHE??'work/build-cache/qa/planar-ui'),tempRelative=relative(resolve('.'),taskTemp);
assert(/^G:[\\/]/i.test(taskTemp)&&tempRelative!=='..'&&!tempRelative.startsWith('..'+sep)&&!isAbsolute(tempRelative),'浏览器临时目录必须在当前G盘工作区');
await fs.mkdir(taskTemp,{recursive:true});
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=taskTemp;
const phase=process.env.U2_PHASE??'after',out=process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/planar-ui/evidence',port=Number(process.env.MOMO_QA_PORT??1430);
assert.ok(Number.isInteger(port)&&port>=1&&port<=65535,'QA 端口必须是 1–65535 的整数');
const url='http://[::1]:'+port;
await fs.mkdir(out,{recursive:true});
let server;
if(process.env.MOMO_QA_SELF_SERVE==='1'){
 const {createServer}=await import('./p13-integ-vite.mjs');
 server=await createServer({configFile:false,root:process.cwd(),cacheDir:join(taskTemp,'vite-planar'),esbuild:{jsx:'automatic'},optimizeDeps:{entries:['scripts/qa/ux-audit.html']},server:{host:'::1',port,strictPort:true,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
 await server.listen();
}
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1920,height:900}}),checks=[],layouts=[],errors=[];
page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',r=>r.request().url().startsWith(url)||r.request().url().startsWith('data:')||r.request().url().startsWith('blob:')?r.continue():r.abort());
const settle=async()=>{await page.waitForTimeout(300);await page.evaluate(async()=>{for(let i=0;i<3;i++)await new Promise(resolve=>requestAnimationFrame(resolve));});};
const mode=async m=>{await page.evaluate(m=>window.uxAudit.change(m),m);await settle();};
const check=async(name,fn)=>{try{await fn();checks.push({name,pass:true});}catch(e){checks.push({name,pass:false,error:e.message});}console.log(JSON.stringify(checks.at(-1)));};
const geometry=()=>page.evaluate(async()=>{
 const rect=e=>{if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:r.width,h:r.height};};
 const canvasEl=document.querySelector('.canvas-wrap'),dockEl=document.querySelector('.dock'),vcEl=document.querySelector('.view-ctrl'),workspace=document.querySelector('.workspace');
 const canvas=rect(canvasEl),dock=rect(dockEl),vc=rect(vcEl),css=getComputedStyle(dockEl),canvasCss=getComputedStyle(canvasEl);
 const panels=[...document.querySelectorAll('.agent-panel,.gallery-dock')].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden').map(e=>({kind:e.matches('.agent-panel')?'助手':'生成记录',...rect(e),radii:['borderTopLeftRadius','borderTopRightRadius','borderBottomLeftRadius','borderBottomRightRadius'].map(key=>parseFloat(getComputedStyle(e)[key]))}));
 const hits=[];
 for(const item of document.querySelectorAll('.dock-item')){
  const r=item.getBoundingClientRect(),cx=r.x+r.width/2;
  if(cx<dock.x+1||cx>dock.right-1){dockEl.scrollLeft+=cx-(dock.x+dock.w/2);await new Promise(resolve=>requestAnimationFrame(resolve));}
  const current=item.getBoundingClientRect();hits.push({label:item.getAttribute('aria-label'),title:item.title,top:current.top,hit:item.contains(document.elementFromPoint(current.x+current.width/2,current.y+current.height/2)),labelVisible:getComputedStyle(item.querySelector('.di-label')).display!=='none'});
 }
 dockEl.scrollLeft=0;
 const minimap=rect(document.querySelector('.react-flow__minimap')),gen=rect(document.querySelector('.gen-panel')),monitor=rect(document.querySelector('.sysmon-toggle'));
 const intersect=(a,b)=>!!a&&!!b&&a.x<b.right-.5&&a.right>b.x+.5&&a.y<b.bottom-.5&&a.bottom>b.y+.5;
 return{canvas,dock,vc,panels,layout:workspace.dataset.layout,density:dockEl.dataset.density,controlDensity:vcEl.dataset.density,
  gap:parseFloat(getComputedStyle(workspace).gap),edge:parseFloat(css.getPropertyValue('--sp-4')),restBottom:parseFloat(css.getPropertyValue('--dock-rest-bottom')),borderBottom:parseFloat(canvasCss.borderBottomWidth),
  radius:parseFloat(canvasCss.borderTopLeftRadius),border:parseFloat(canvasCss.borderLeftWidth),canvasStyle:{transform:canvasCss.transform,filter:canvasCss.filter,backdropFilter:canvasCss.backdropFilter,contain:canvasCss.contain,containerType:canvasCss.containerType,zIndex:canvasCss.zIndex,isolation:canvasCss.isolation},
  minimap,monitor,gen,minimapOverlap:intersect(dock,minimap),minimapHorizontal:!!minimap&&dock.x<minimap.right&&dock.right>minimap.x,
  controlOverlap:intersect(dock,vc),centerDeviation:(dock.x+dock.right-canvas.x-canvas.right)/2,hits,scrollWidth:dockEl.scrollWidth,clientWidth:dockEl.clientWidth,
  previews:[...document.querySelectorAll('.planar-previews figure')].map(rect),panel:(()=>{const e=document.querySelector('.qe-dialog');return e&&{...rect(e),client:e.clientWidth,scroll:e.scrollWidth};})(),
  controlHeights:[...document.querySelectorAll('.planar-settings .pop-trigger,.planar-settings input')].map(e=>e.getBoundingClientRect().height),
  imageContain:[...document.querySelectorAll('.planar-preview img')].every(e=>getComputedStyle(e).objectFit==='contain'),steps:[...document.querySelectorAll('.qe-steps li')].map(e=>({text:e.textContent,current:e.getAttribute('aria-current')}))};
});
const assertLayout=(g,{minimap=false,expanded}={})=>{
 const inside=(r,label)=>{if(r)assert.ok(r.x>=g.canvas.x-.5&&r.right<=g.canvas.right+.5&&r.y>=g.canvas.y-.5&&r.bottom<=g.canvas.bottom+.5,label+'必须完全在画布卡片内：'+JSON.stringify(r));};
 assert.ok(g.radius>0&&g.border>0,'画布始终有圆角和边框');assert.ok(g.canvas.x>0&&g.canvas.right<g.viewportWidth&&g.canvas.bottom<g.viewportHeight,'画布始终保留外侧留边');
 assert.deepEqual(g.canvasStyle,{transform:'none',filter:'none',backdropFilter:'none',contain:'none',containerType:'normal',zIndex:'auto',isolation:'auto'},'画布不能改变fixed定位或堆叠上下文');
 assert.ok(['full','icons','compact','scroll'].includes(g.density),'必须按画布宽度选择密度');
 assert.ok(Math.abs(g.canvas.bottom-g.borderBottom-g.dock.bottom-g.restBottom)<=1,'节点栏必须保持原来的底部一行');
 assert.equal(new Set(g.hits.map(h=>Math.round(h.top))).size,1,'节点栏不得换行');assert.equal(g.controlOverlap,false,'视图条不能与节点栏相交');
 if(['full','icons'].includes(g.density))assert.ok(Math.abs(g.centerDeviation)<=1,'非贴边模式必须按画布卡片居中');
 else{assert.equal(g.controlDensity,'compact','贴边前视图条必须先变紧凑');assert.ok(g.dock.x>=g.vc.right+g.gap-1,'紧凑节点栏必须在视图条右侧');}
 if(g.density!=='full')assert.ok(g.hits.every(h=>!h.labelVisible&&h.label&&h.title.includes(h.label)),'图标模式隐藏文字但保留名称与悬停提示');
 assert.equal(Math.round(g.vc.x-g.canvas.x),15,'视图条保留卡片内左侧14px和1px边框');assert.equal(Math.round(g.canvas.bottom-g.vc.bottom),17,'视图条保留卡片内底部16px和1px边框');
 inside(g.dock,'节点栏');inside(g.monitor,'系统监控');inside(g.minimap,'小地图');inside(g.gen,'生成栏');
 assert.ok(g.panels.length<=1,'生成记录与创作助手必须互斥');
 if(g.panels.length){const p=g.panels[0];assert.ok(p.radii.every(radius=>radius>0),'侧栏四边保留圆角');if(g.layout==='split')assert.ok(Math.abs(p.x-g.canvas.right-g.gap)<=1,'两张卡片之间保留规定间隙');else assert.equal(g.layout,'overlay','只允许明确的窄窗覆盖模式');}
 if(g.layout!=='overlay'||!g.panels.length)assert.ok(g.hits.every(h=>h.hit),'每个节点入口滚入后都必须真实命中：'+JSON.stringify(g.hits.filter(h=>!h.hit)));
 if(minimap){assert.ok(g.minimap,'必须真实显示小地图');assert.equal(g.minimapOverlap,false,'小地图不得与节点栏相交');if(g.minimapHorizontal)assert.ok(g.minimap.bottom<=g.dock.y-1,'水平重叠时小地图须抬到节点栏上方');}
 if(expanded!==undefined)assert.equal(!!g.gen,expanded,'生成栏状态必须真实呈现');
 if(g.gen)assert.ok(g.gen.bottom<=g.dock.y||g.gen.right<=g.dock.x||g.gen.x>=g.dock.right,'生成栏不能盖住节点栏');
};
// 视窗宽度在测量结果记录，保持所有几何断言都使用浏览器实测值。
const capture=async()=>{const g=await geometry();Object.assign(g,await page.evaluate(()=>({viewportWidth:innerWidth,viewportHeight:innerHeight})));return g;};
try{
 const source=await fs.readFile('src/modules/canvas/SmartCanvas.tsx','utf8');
 await check('性能结构：坞测量不使用全文档 MutationObserver、面板测量或轮询',()=>{
  const start=source.indexOf('// 按可见画布居中'),end=source.indexOf('// 点击节点内的交互控件',start);
  assert.ok(start>=0&&end>start,'必须找到完整坞测量 effect');const effect=source.slice(start,end);
  assert.ok(!effect.includes('MutationObserver'),'坞测量不监听全文档属性或子树');
  assert.ok(!effect.includes('.agent-panel')&&!effect.includes('.gallery-dock')&&!effect.includes('findPanels'),'添加坞不再重复测量侧栏或轮询挂载');
 });
 await page.route('**/src/modules/canvas/SmartCanvas.tsx*',async route=>{const response=await route.fetch(),body=await response.text();assert.match(body,/const measure = \(\) => \{/);await route.fulfill({response,body:body.replace('const measure = () => {','const measure = () => { window.__dockMeasures = (window.__dockMeasures ?? 0) + 1;')});});
 await page.route('**/src/modules/canvas/SysMonitor.tsx*',async route=>{const response=await route.fetch(),body=await response.text();assert.match(body,/if \(!isTauri\) return null;/);await route.fulfill({response,body:body.replace('if (!isTauri) return null;','')});});
 await page.goto(url+'/scripts/qa/ux-audit.html',{timeout:180000});await page.waitForFunction(()=>window.uxAudit,null,{timeout:180000});
 await page.evaluate(()=>window.uxAudit.settingsStore.setState(s=>({settings:{...s.settings,models:{providers:[{id:'u2',name:'隔离模型',baseUrl:'https://example.invalid',apiKey:'qa',models:{image:{protocol:'openai',models:['模型甲','模型乙']},chat:{protocol:'openai',models:['对话模型']}}}],defaults:{image:'u2::模型甲',chat:'u2::对话模型'}}}})));
 if(!process.env.U2_DROPDOWNS_ONLY)for(const theme of ['light','dark','black'])for(const width of [1920,1440,1100,800]){
  await page.setViewportSize({width,height:900});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
  for(const state of ['canvas-empty','params-more','planar','planar-result']){
   await mode(state);const g=await capture();layouts.push({state,theme,width,...g});
   await check(state+' '+theme+' '+width+' 布局',()=>{
    if(state.startsWith('planar')){assert.ok(g.panel);assert.ok(g.panel.scroll<=g.panel.client+1,'原有拆件面板不得横向溢出');assert.equal(g.previews[0].h,g.previews[1].h);assert.equal(g.steps.filter(s=>s.current==='step').length,1);assert.ok(g.controlHeights.every(h=>h===30));assert.equal(g.imageContain,true);}
    else assertLayout(g);
   });
  }
  for(const panels of ['关闭','助手','生成记录','助手后开记录','记录后开助手'])for(const expanded of [false,true]){
   await mode(expanded?'params-more':'canvas-empty');
   await page.evaluate(panels=>{
    const ui=window.uxAudit.ui.getState();
    if(panels==='助手'||panels==='助手后开记录')ui.setAgentOpen(true);
    if(panels==='生成记录'||panels==='助手后开记录'||panels==='记录后开助手')ui.setGalleryOpen(true);
    if(panels==='记录后开助手')ui.setAgentOpen(true);
    window.uxAudit.board.setState(s=>({nodes:[...s.nodes,...Array.from({length:4},(_,i)=>({id:'mini-'+i,type:'note',position:{x:100+i*100,y:100},selected:false,data:{kind:'note',text:'小地图验收'}}))]}));
   },panels);await settle();const g=await capture();layouts.push({state:'two-card-matrix',theme,width,panels,expanded,...g});
   await check('两卡片 '+theme+' '+width+' '+panels+' 生成栏'+(expanded?'展开':'关闭'),()=>{
    assertLayout(g,{minimap:true,expanded});assert.equal(g.panels.length,panels==='关闭'?0:1,'实际侧栏数量');
    if(panels!=='关闭')assert.equal(g.panels[0].kind,['助手','记录后开助手'].includes(panels)?'助手':'生成记录','后打开的侧栏必须替换前一个');
    if(width===800&&panels!=='关闭')assert.equal(g.layout,'overlay','窄到画布不足560px时回退覆盖');
    if(width>=1100)assert.equal(g.layout,'split','常规宽度必须采用两张并排卡片');
   });
   if(!expanded&&['关闭','助手'].includes(panels)&&width!==800)await page.screenshot({path:join(out,'cards-'+theme+'-'+width+'-'+(panels==='助手'?'assistant':'closed')+'.png')});
   if(!expanded&&theme==='light'&&width===800&&panels==='助手')await page.screenshot({path:join(out,'cards-light-800-overlay.png')});
  }
 }
 if(!process.env.U2_DROPDOWNS_ONLY){
  await page.setViewportSize({width:1920,height:900});await mode('canvas-empty');
  const measureChange=async(name,change)=>check(name,async()=>{await page.evaluate(change);await settle();const g=await capture();layouts.push({state:'dock-measurement',name,...g});assertLayout(g);});
  await measureChange('ResizeObserver：节点栏自身变宽仍固定底距',()=>document.querySelector('.dock').style.paddingRight='calc(var(--sp-4) * 2)');
  await measureChange('ResizeObserver：视图条变宽后自动紧凑',()=>document.querySelector('.view-ctrl').style.paddingRight='calc(var(--sp-4) * 6)');
  await page.evaluate(()=>{document.querySelector('.dock').style.removeProperty('padding-right');document.querySelector('.view-ctrl').style.removeProperty('padding-right');});
  await measureChange('ResizeObserver：画布自身变窄后重新分级',()=>document.querySelector('.canvas-wrap').style.flex='0 0 1300px');
  await page.evaluate(()=>document.querySelector('.canvas-wrap').style.removeProperty('flex'));await mode('assistant-empty');
  await measureChange('ResizeObserver：助手实际宽度变化只改变卡片边界',()=>document.querySelector('.agent-panel').style.width='512px');
  await page.evaluate(()=>document.querySelector('.agent-panel').style.removeProperty('width'));
  await check('互斥操作：打开记录关闭助手，再打开助手关闭记录',async()=>{
   await page.evaluate(()=>window.uxAudit.ui.getState().setGalleryOpen(true));await settle();assert.equal(await page.locator('.agent-panel').count(),0);assert.equal(await page.locator('.gallery-dock').count(),1);
   await page.evaluate(()=>window.uxAudit.ui.getState().setAgentOpen(true));await settle();assert.equal(await page.locator('.agent-panel').count(),1);assert.equal(await page.locator('.gallery-dock').count(),0);
  });
  await check('zen 模式不渲染节点栏，退出后恢复卡片布局',async()=>{await page.evaluate(()=>window.uxAudit.ui.setState({zen:true}));await settle();assert.equal(await page.locator('.dock').count(),0);await page.evaluate(()=>window.uxAudit.ui.setState({zen:false}));await settle();assert.equal(await page.locator('.dock').count(),1);assertLayout(await capture());});
  await measureChange('视图条增高时节点栏仍固定原行',()=>document.querySelector('.view-ctrl').style.paddingTop='calc(var(--sp-4) * 2)');
  await page.evaluate(()=>document.querySelector('.view-ctrl').style.removeProperty('padding-top'));
  await check('窄画布缩放收进一个按钮，展开后放大、缩小和适应仍可用',async()=>{
   await page.setViewportSize({width:800,height:900});await mode('node-note-idle');await page.evaluate(()=>window.uxAuditFlow.setViewport({x:0,y:0,zoom:1}));await settle();
   const trigger=page.locator('.vc-zoom-trigger');assert.equal(await trigger.isVisible(),true);assert.equal(await page.locator('.vc-zoom-controls').isVisible(),false);
   await trigger.click();await page.locator('.vc-zoom-pop').waitFor();assert.equal(await trigger.getAttribute('aria-expanded'),'true');
   const before=await page.evaluate(()=>window.uxAuditFlow.getViewport().zoom),beforePercent=Number((await page.locator('.vc-zoom-pop .zoom-pct').innerText()).replace('%',''));
   await page.locator('.vc-zoom-pop button[title="放大"]').click();await page.waitForTimeout(250);const bigger=await page.evaluate(()=>window.uxAuditFlow.getViewport().zoom);assert.ok(bigger>before,'放大必须改变真实画布视图');assert.ok(Number((await page.locator('.vc-zoom-pop .zoom-pct').innerText()).replace('%',''))>beforePercent,'菜单中的百分比必须随缩放同步');
   await page.locator('.vc-zoom-pop button[title="缩小"]').click();await page.waitForTimeout(250);assert.ok(await page.evaluate(()=>window.uxAuditFlow.getViewport().zoom)<bigger,'缩小必须改变真实画布视图');
   await page.keyboard.press('Escape');assert.equal(await page.locator('.vc-zoom-pop').count(),0,'Esc必须关闭缩放菜单');assert.equal(await trigger.getAttribute('aria-expanded'),'false');
   await trigger.click();await page.locator('.vc-zoom-pop button[title="适应全部"]').click();await page.waitForTimeout(350);assert.equal(await page.locator('.vc-zoom-pop').count(),0,'适应后收起缩放菜单');
   assertLayout(await capture());
  });
  await check('助手中的适应画布按缩小后的卡片适配节点',async()=>{
   await page.setViewportSize({width:1440,height:900});await mode('canvas-empty');
   await page.evaluate(()=>{window.uxAudit.ui.getState().setAgentOpen(true);window.uxAudit.board.setState({nodes:Array.from({length:4},(_,i)=>({id:'fit-'+i,type:'note',position:{x:100+i*350,y:100+i*120},data:{kind:'note',text:'适配验收'}}))});});await settle();
   await page.evaluate(()=>window.uxAuditFlow.fitView({padding:.15,maxZoom:1,duration:0}));await settle();
   const measured=await page.evaluate(()=>{const c=document.querySelector('.canvas-wrap').getBoundingClientRect();return {canvas:{x:c.left,y:c.top,right:c.right,bottom:c.bottom},nodes:[...document.querySelectorAll('.react-flow__node')].map(e=>{const r=e.getBoundingClientRect();return{x:r.left,y:r.top,right:r.right,bottom:r.bottom};})};});
   assert.equal(measured.nodes.length,4);for(const n of measured.nodes)assert.ok(n.x>=measured.canvas.x&&n.right<=measured.canvas.right&&n.y>=measured.canvas.y&&n.bottom<=measured.canvas.bottom,'适应后的节点须完整位于画布卡片内');layouts.push({state:'assistant-fit-card',...measured});
  });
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
}finally{console.log(JSON.stringify({passed:checks.filter(c=>c.pass).length,total:checks.length,pageErrors:errors.length}));await fs.writeFile(`${out}/results.json`,JSON.stringify({checks,layouts,errors},null,2));await browser.close();await server?.close();}
if(phase!=='before')assert.ok(checks.every(c=>c.pass),JSON.stringify(checks.filter(c=>!c.pass)));
