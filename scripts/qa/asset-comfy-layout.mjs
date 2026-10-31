import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
// 产物写本轮专属目录，不覆盖 docs/qa/asset-comfy-20260929 的留存证据；命令行参数作子目录名（红/绿各一份）。
const outDir=path.resolve('work/agent-runs/20261015-comfy-panel-layout',process.argv[2]??'.');
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1440,height:960}}), errors=[],checks=[];
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/__qa_comfy/object_info',r=>r.fulfill({json:{}}));
const check=(name,actual)=>{checks.push({name,passed:!!actual});};
// 默认端口 1430；Windows 动态保留段可能占用时用 MOMO_QA_PORT 指定备用端口（页面路由拦截与端口无关）。
const port=process.env.MOMO_QA_PORT??'1430';
// 断言只看 DOM 真实几何（top/left），不读 CSS 字符串：卡片矩形 + 首行（同一 top 的卡按 left 升序）。
const cardRects=async()=>page.locator('.cf-masonry').evaluate(e=>[...e.children].map(n=>{const b=n.getBoundingClientRect();return {key:n.dataset.paramKey??'',top:b.top,left:b.left,right:b.right,bottom:b.bottom};}));
const firstRow=rects=>{const top=Math.min(...rects.map(r=>r.top));return rects.filter(r=>Math.abs(r.top-top)<4).sort((a,b)=>a.left-b.left);};
try {
 await page.goto(`http://[::1]:${port}/scripts/qa/asset-comfy-layout.html`);
 await page.locator('.a-card').waitFor();
 check('资产库可以打开',await page.locator('.assetlib').isVisible());
 await page.locator('.a-card').dispatchEvent('dragstart',{dataTransfer:await page.evaluateHandle(()=>new DataTransfer())});
 await page.locator('.sc-bar').dispatchEvent('dragover',{clientX:1380,clientY:100});
 check('快捷栏内拖拽保持显示',!await page.locator('.assetlib-mask').evaluate(e=>e.classList.contains('drag-out')));
 await page.locator('.a-card').dispatchEvent('dragend',{dataTransfer:await page.evaluateHandle(()=>{const d=new DataTransfer();d.dropEffect='copy';return d;})});
 await page.waitForTimeout(60);
 check('快捷栏投放不关闭资产库',await page.locator('.assetlib').count()===1);
 await page.evaluate(()=>window.__assetQA.open(true));
 await page.locator('.a-card').dispatchEvent('dragstart',{dataTransfer:await page.evaluateHandle(()=>new DataTransfer())});
 await page.evaluate(()=>window.dispatchEvent(new DragEvent('dragover',{clientX:0,clientY:0})));
 check('离开资产库才隐藏',await page.locator('.assetlib-mask').evaluate(e=>e.classList.contains('drag-out')));
 await page.evaluate(()=>window.__assetQA.open(false));
 check('任务项显示自动参考模式',await page.getByRole('textbox',{name:'任务',exact:true}).inputValue()==='自动（随有效参考图切换）');
 await page.evaluate(()=>window.__assetQA.open(true));
 check('中断拖拽后重新打开能恢复',!await page.locator('.assetlib-mask').evaluate(e=>e.classList.contains('drag-out')));
 await page.evaluate(()=>window.__assetQA.open(false));
 for(const width of [1440,1024,700]) {
  await page.setViewportSize({width,height:960});
  await page.waitForTimeout(300);
  const rects=await page.locator('.comfy-config-panel').evaluate(e=>{const r=n=>{const b=n.getBoundingClientRect();return {top:b.top,left:b.left,right:b.right,bottom:b.bottom}};const calc=[...e.querySelectorAll('button')].find(n=>n.textContent.trim()==='计算器');return {panel:r(e),toolbar:r(e.querySelector('.gd-toolbar')),actions:r(e.querySelector('.cf-toolbar-actions')),layout:r([...e.querySelectorAll('.pop-trigger')].find(n=>n.textContent.includes('瀑布流'))),run:r(e.querySelector('.gd-send')),calc:calc?r(calc):null};});
  check(`${width}px 运行按钮在首行右上角`,rects.run.top<rects.toolbar.top+6&&rects.run.right>rects.panel.right-35);
  check(`${width}px 瀑布流与运行按钮同行靠右`,Math.abs(rects.layout.top-rects.run.top)<10&&rects.layout.right<=rects.run.left&&rects.layout.right>rects.run.left-25);
  // 计算器固定在右侧操作组首行：不随左侧选项换行掉行，完整落在面板内不被裁切。
  check(`${width}px 计算器在右侧操作组首行`,!!rects.calc&&Math.abs(rects.calc.top-rects.run.top)<10&&rects.calc.left>=rects.actions.left-1&&rects.calc.left<rects.layout.left);
  check(`${width}px 计算器完整可见不被裁切`,!!rects.calc&&rects.calc.left>=rects.panel.left&&rects.calc.right<=rects.panel.right&&rects.calc.top>=rects.panel.top&&rects.calc.bottom<=rects.toolbar.bottom+2);
 }
 await page.setViewportSize({width:1440,height:960});
 await page.waitForTimeout(200);
 // 计算器弹层可正常打开与关闭（PopLayer 锚点不因位置调整失效）。
 await page.getByRole('button',{name:'计算器',exact:true}).click();
 check('计算器弹层可打开',await page.locator('.pixel-calculator').isVisible());
 await page.getByRole('button',{name:'关闭计算器'}).click();
 check('计算器弹层可关闭',await page.locator('.pixel-calculator').count()===0);
 check('无渲染异常',errors.length===0);
 const oldWidth=await page.locator('.comfy-config-panel').evaluate(e=>e.getBoundingClientRect().width);
 await page.evaluate(()=>window.__assetQA.moreParams());
 await page.waitForTimeout(100);
 check('参数增多时自动扩宽',await page.locator('.comfy-config-panel').evaluate(e=>e.getBoundingClientRect().width)>oldWidth);
 // 自动列数：按可用宽度横向先填满一行再换行；两个长文本参数同一行且左右顺序与参数顺序一致。
 let rects=await cardRects();
 let row=firstRow(rects);
 const prompt=rects.find(r=>r.key==='4.prompt'),negative=rects.find(r=>r.key==='4.negative');
 check('自动模式首行至少三列',row.length>=3);
 check('两个长文本参数同一行',Math.abs(prompt.top-negative.top)<4&&prompt.left<negative.left);
 check('首行左右顺序与参数顺序一致',row.every((r,i)=>r.key===rects[i].key));
 check('行优先：首行排满才换行',rects[row.length].top>row[0].top+40);
 // 手动 3 列：首行恰好三张、第四张换到下一行。
 await page.locator('.cf-toolbar-actions .pop-trigger').click();
 await page.locator('.pop-layer').getByText('瀑布流 · 3 列',{exact:true}).click();
 await page.waitForTimeout(100);
 rects=await cardRects();row=firstRow(rects);
 check('手动3列首行恰好三张',row.length===3&&row.every((r,i)=>r.key===rects[i].key));
 check('手动3列第四张在下一行',rects[3].top>rects[0].top+40);
 // 手动 6 列：宽面板容得下时严格遵守所选列数。
 await page.locator('.cf-toolbar-actions .pop-trigger').click();
 await page.locator('.pop-layer').getByText('瀑布流 · 6 列',{exact:true}).click();
 await page.waitForTimeout(100);
 rects=await cardRects();row=firstRow(rects);
 check('手动6列在宽面板保持6列',row.length===6&&row.every((r,i)=>r.key===rects[i].key));
 // 窄窗口：合理降列、不横向溢出、参数区仍可垂直滚动。
 await page.setViewportSize({width:700,height:960});
 await page.waitForTimeout(300);
 rects=await cardRects();row=firstRow(rects);
 check('窄窗口手动6列合理降列',row.length>=2&&row.length<6);
 check('参数区不横向溢出',await page.locator('.cf-params').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 check('参数区仍可垂直滚动',await page.locator('.cf-params').evaluate(e=>e.scrollHeight>e.clientHeight+1));
 await page.screenshot({path:path.join(outDir,'narrow-manual6.png')});
 // 恢复自动列数并回到宽窗口：列数重新按可用宽度自适应。
 await page.setViewportSize({width:1440,height:960});
 await page.locator('.cf-toolbar-actions .pop-trigger').click();
 await page.locator('.pop-layer').getByText('瀑布流 · 自动',{exact:true}).click();
 await page.waitForTimeout(200);
 rects=await cardRects();row=firstRow(rects);
 check('可恢复自动列数',row.length>=3&&row.every((r,i)=>r.key===rects[i].key));
 await page.screenshot({path:path.join(outDir,'wide-auto.png')});
 // 执行真实 Tauri 分支，只隔离 IPC：不启动软件、不写磁盘、不访问模型。
 const native=await browser.newPage({viewport:{width:1440,height:960}});
 native.on('pageerror',e=>errors.push(e.message));
 await native.addInitScript(()=>{
  window.__nativeCalls=[];
  window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'main'},currentWebview:{label:'main'}},transformCallback:()=>1,unregisterCallback:()=>{},invoke:async(cmd,args)=>{
   if(cmd==='plugin:drag|start_drag') {
    window.__nativeCalls.push({cmd,args});
    return new Promise(resolve=>{window.__finishNative=()=>{args.onEvent.onmessage({result:'Dropped',cursorPos:{x:1,y:1}});resolve();};});
   }
   if(cmd==='plugin:fs|exists')return false;
   if(cmd==='plugin:fs|copy_file'){window.__nativeCalls.push({cmd,args});return;}
   throw Error(`隔离测试禁止 IPC：${cmd}`);
  }};
 });
 await native.goto(`http://[::1]:${port}/scripts/qa/asset-comfy-layout.html`);
 await native.locator('.a-card').waitFor();
 await native.locator('.a-card').dispatchEvent('dragstart',{dataTransfer:await native.evaluateHandle(()=>new DataTransfer())});
 await native.waitForFunction(()=>!!window.__finishNative);
 const preview=await native.evaluate(async()=>{const call=window.__nativeCalls[0];const im=new Image();im.src=call.args.image;await im.decode();return {w:im.width,h:im.height,png:im.src.startsWith('data:image/png;base64,'),id:window.__assetQA.dragging()};});
 check('原生拖影是卡片大小 PNG，资产 id 在投放前保留',preview.png&&preview.w<=320&&preview.h<=480&&preview.id==='asset');
 await native.locator('.sc-ic').first().dispatchEvent('drop',{dataTransfer:await native.evaluateHandle(()=>new DataTransfer())});
 await native.waitForFunction(()=>window.__nativeCalls.some(c=>c.cmd==='plugin:fs|copy_file'));
 await native.evaluate(()=>window.__finishNative());
 check('原生投放复用快捷方式发送并清理状态',await native.evaluate(()=>window.__assetQA.dragging()===null));
 check('原生快捷栏投放保持资产库可见',await native.locator('.assetlib').isVisible());
 await native.close();
 await mkdir(outDir,{recursive:true});
 await page.screenshot({path:path.join(outDir,'layout.png')});
 await writeFile(path.join(outDir,'ui.json'),JSON.stringify({checks,errors},null,2));
 console.log(JSON.stringify({checks,errors},null,2));
 assert.ok(checks.every(c=>c.passed),'资产库与右上角布局回归');
}finally{await browser.close();}
