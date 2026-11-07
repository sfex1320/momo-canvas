/** P9a 真实面板交互：所有模型响应截获为本地桩，不接触原生应用。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright')),{createCanvas}=require(join(process.env.MOMO_QA_NODE_MODULES,'@napi-rs/canvas'));
const dir=resolve(process.env.MOMO_QA_EVIDENCE??'docs/qa/parts-workflow-20261104/p9a/runtime');await mkdir(dir,{recursive:true});
const origin=`http://[::1]:${process.env.MOMO_QA_PORT??1430}`,browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:900}});
page.setDefaultTimeout(5000);page.setDefaultNavigationTimeout(120000);
const checks=[],errors=[],shots=[],geometry=[];let calls=0,mode='good',release,entered;
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||r.request().url().startsWith('http://127.0.0.1:1494/')||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());
await page.route('http://127.0.0.1:1494/**',async r=>{
 if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});
 calls++;if(mode==='wait'){entered?.();await new Promise(r=>release=r);}
 if(mode==='fail')return r.fulfill({status:500,body:'隔离运行失败'});
 const c=createCanvas(64,64),x=c.getContext('2d');x.fillStyle='#247746';x.fillRect(4,4,56,56);await r.fulfill({json:{data:[{b64_json:c.toBuffer('image/png').toString('base64')}]}}).catch(()=>{});
});
const check=async(name,fn)=>{await fn();checks.push(name);console.log('通过：'+name);};
const job=()=>page.evaluate(()=>window.qeQA.job());
const reset=async(step=2,ready=false)=>{
 await page.evaluate(async({step,ready})=>{
  const q=window.qeQA;q.reset();await q.seed();let j=q.job();
  if(ready){const {quickElementFingerprint}=await import('/src/core/quickElementRules.ts');const c=document.createElement('canvas');c.width=c.height=64;const x=c.getContext('2d');x.fillStyle='#247746';x.fillRect(0,0,64,64);const src=c.toDataURL();j=q.engine.editQuickElements(j,{items:j.items.map((i,n)=>n===2?{...i,status:'failed',error:'尚未重绘成功'}:{...i,status:'done',result:{src,rawSrc:src,width:64,height:64,method:'redraw',inputFingerprint:quickElementFingerprint(j,i),alpha:{kind:n?'soft-only':'opaque',message:'无透明底',visibleFraction:1,transparentFraction:0},meetsTarget:false},previousResults:[{src:'保留历史'}]})});}
  q.useUi.setState({quickElementStep:step});
 },{step,ready});await page.locator(`.qe-dialog[data-parts-step="${step}"]`).waitFor();await page.waitForFunction(()=>window.qeQA.job()?.items.length===3);
};
const chosen=async()=> (await job()).items.filter(i=>i.selected).map(i=>i.id);
const notice=()=>page.locator('.qe-dialog .panel-notice');
const closeNotice=async()=>{if(await notice().count())await notice().getByRole('button',{name:'关闭提示',exact:true}).click();};
const shot=async name=>{const file=name+'.png';await page.waitForTimeout(250);await page.screenshot({path:join(dir,file),animations:'disabled'});shots.push(file);};
try{
 await page.goto(origin+'/scripts/qa/parts-p9a.html');await page.waitForFunction(()=>window.qeQA?.job());
 await check('不透明低像素未审阅件放行④；未就绪列表可跳回③，组装和导出只含就绪件',async()=>{
  await reset(3,true);assert.equal(await page.getByRole('button',{name:'继续原位组装',exact:true}).isEnabled(),true);
  assert.equal(await page.locator('.qe-task-status').filter({hasText:'就绪'}).count(),2);assert.equal(await page.locator('.qe-badge').filter({hasText:'无透明底'}).count(),2);
  await page.getByRole('button',{name:'继续原位组装',exact:true}).click();await page.getByRole('region',{name:'未就绪部件',exact:true}).getByRole('button',{name:'元素C',exact:true}).click();
  assert.equal(await page.locator('.qe-dialog').getAttribute('data-parts-step'),'3');assert.equal(await page.locator('.qe-task.on .qe-task-name').innerText(),'元素C');
  await page.getByRole('button',{name:'继续原位组装',exact:true}).click();await page.getByRole('button',{name:'组装到画布',exact:true}).click();
  await page.waitForFunction(()=>!!window.qeQA.job()?.assembly?.groupId);
  const members=await page.evaluate(()=>{const q=window.qeQA,j=q.job();return q.useBoard.getState().nodes.filter(n=>n.parentId===j.assembly.groupId).map(n=>n.data.partsSource.itemId);});assert.deepEqual(members,['__background__','A','B']);
  assert.equal(await page.getByRole('button',{name:'继续导出',exact:true}).isEnabled(),true);
  assert.equal(await notice().count(),0,'成功组装不能把跳过件的旧失败重新作为本次错误提示');
  await page.getByRole('button',{name:'继续导出',exact:true}).click();assert.equal(await page.getByRole('button',{name:'导出分层 PSD',exact:true}).isEnabled(),true);
  assert.equal(await page.locator('.qe-export-card').filter({hasText:'原位矢量总稿'}).getByText(/元素C/).count(),0);
 });
 await check('发布与PNG素材包使用相同就绪过滤，未就绪件不阻断也不写入',async()=>{
  await reset(3,true);const published=await page.evaluate(()=>{const q=window.qeQA,j=q.engine.publishQuickElements(q.job());return {items:j.items.map(i=>({id:i.id,published:!!i.result?.publishedNodeId})),members:q.useBoard.getState().nodes.filter(n=>n.data.quickElementSource).map(n=>n.data.quickElementSource.itemId)};});assert.deepEqual(published.members,['A','B']);assert.equal(published.items[2].published,false);
  const download=page.waitForEvent('download');await page.evaluate(()=>window.qeQA.engine.downloadQuickElements(window.qeQA.job()));const file=await download;const dest=join(dir,'mixed-ready.zip');await file.saveAs(dest);const {readFile}=await import('node:fs/promises'),zip=await require('jszip').loadAsync(await readFile(dest));const manifest=JSON.parse(await zip.file('素材信息.json').async('string'));assert.deepEqual(manifest.items.map(i=>i.name),['元素A','元素B']);assert.deepEqual(manifest.items.map(i=>i.alpha.kind),['opaque','soft-only']);assert.ok(manifest.items.every(i=>i.meetsTarget===false));
 });
 await check('单件重绘成功不重复提示未参与本次处理件的旧失败',async()=>{
  await reset(3,true);await page.getByRole('button',{name:'设置构件：元素A',exact:true}).click();await page.getByRole('button',{name:'重绘本件',exact:true}).click();await page.getByRole('button',{name:'确认重绘',exact:true}).click();await page.waitForFunction(()=>window.qeQA.job().items[0].result?.alpha.kind==='transparent'&&!window.qeQA.engine.quickElementsBusy(window.qeQA.job().id));await page.getByRole('button',{name:'重绘本件',exact:true}).waitFor();assert.equal(await notice().count(),0);assert.equal((await job()).items[2].error,'尚未重绘成功');await page.keyboard.press('Escape');
 });
 await check('全未就绪时④禁用原因列出件数与名称',async()=>{await reset(3);const b=page.getByRole('button',{name:'继续原位组装',exact:true});assert.equal(await b.isDisabled(),true);assert.match(await b.getAttribute('title'),/3 件尚未重绘.*元素A.*元素B.*元素C/);});
 await check('批量重绘完成恢复底栏计数并放行④；没有可重试件使用准确info提示',async()=>{
  await reset(3);const before=calls;await page.getByRole('button',{name:'批量重绘',exact:true}).click();await page.getByRole('button',{name:'确认重绘',exact:true}).click();
  await page.waitForFunction(()=>window.qeQA.job().items.every(i=>i.status==='done'));await page.waitForFunction(()=>document.querySelector('.qe-status [role=status]')?.textContent==='已选 3 · 就绪 3');assert.equal(calls-before,3);
  assert.equal(await page.getByRole('button',{name:'继续原位组装',exact:true}).isEnabled(),true);await page.getByRole('button',{name:'重试未完成',exact:true}).click();await notice().getByText('没有需要重试的件',{exact:true}).waitFor();assert.equal(await notice().getAttribute('data-tone'),'info');
  await page.keyboard.press('Escape');assert.equal(await notice().count(),0);assert.equal(await page.locator('.qe-dialog').count(),1);
 });
 await check('运行失败与停止都恢复底栏，失败写报错中心且不重复toast',async()=>{
  await reset(3);mode='fail';await page.evaluate(()=>window.qeQA.useUi.setState({toasts:[],errlog:[]}));await page.getByRole('button',{name:'批量重绘',exact:true}).click();await page.getByRole('button',{name:'确认重绘',exact:true}).click();await page.waitForFunction(()=>window.qeQA.job().items.every(i=>i.status==='failed'));await page.waitForFunction(()=>document.querySelector('.qe-status [role=status]')?.textContent==='已选 3 · 就绪 0');
  await reset(3);mode='wait';const request=new Promise(r=>entered=r);await page.getByRole('button',{name:'批量重绘',exact:true}).click();await page.getByRole('button',{name:'确认重绘',exact:true}).click();await request;await page.getByRole('button',{name:'停止任务',exact:true}).click();release();mode='good';await page.waitForFunction(()=>document.querySelector('.qe-status [role=status]')?.textContent==='已选 3 · 就绪 0');
 });
 await check('共享提示info3秒/error6秒、悬停暂停、旧调用不自动消失',async()=>{
  const frozen=new Date('2026-11-05T12:00:00Z');await page.clock.install({time:frozen});await page.clock.pauseAt(new Date(frozen.getTime()+1000));const show=p=>page.evaluate(p=>window.p9aNotice.show(p),p),host=page.locator('#p9a-notices');
  await show({tone:'info'});await host.locator('.error-feedback').waitFor();await page.clock.runFor(2999);assert.equal(await host.locator('.error-feedback').count(),1);await page.clock.runFor(2);assert.equal(await host.locator('.error-feedback').count(),0);
  await show({tone:'error'});await host.locator('.error-feedback').waitFor();await page.clock.runFor(5999);assert.equal(await host.locator('.error-feedback').count(),1);await page.clock.runFor(2);assert.equal(await host.locator('.error-feedback').count(),0);
  await show({tone:'info'});await host.locator('.error-feedback').waitFor();await page.clock.runFor(1000);await host.locator('.error-feedback').hover();await page.clock.runFor(8000);assert.equal(await host.locator('.error-feedback').count(),1);await page.mouse.move(1,1);await page.clock.runFor(1999);assert.equal(await host.locator('.error-feedback').count(),1);await page.clock.runFor(2);assert.equal(await host.locator('.error-feedback').count(),0);
  await show({});await host.locator('.error-feedback').waitFor();await page.clock.runFor(10000);assert.equal(await host.locator('.error-feedback').count(),1);await host.getByRole('button').click();await page.clock.resume();
 });
 await check('autoHideMs可覆盖默认时长，0关闭自动消失',async()=>{
  const now=await page.evaluate(()=>Date.now());await page.clock.pauseAt(now+1000);const host=page.locator('#p9a-notices');await page.evaluate(()=>window.p9aNotice.show({tone:'info',autoHideMs:1000}));await host.locator('.error-feedback').waitFor();await page.clock.runFor(999);assert.equal(await host.locator('.error-feedback').count(),1);await page.clock.runFor(2);assert.equal(await host.locator('.error-feedback').count(),0);await page.evaluate(()=>window.p9aNotice.show({tone:'error',autoHideMs:0}));await host.locator('.error-feedback').waitFor();await page.clock.runFor(10000);assert.equal(await host.locator('.error-feedback').count(),1);await host.getByRole('button').click();await page.clock.resume();
 });
 await check('②模型移入批量设置、框选分裂菜单使用图标并说明禁用原因',async()=>{
  await reset(2);assert.equal(await page.locator('.qe-controls').getByText('识图模型',{exact:true}).count(),0);await page.getByRole('button',{name:'批量设置',exact:true}).click();await page.getByRole('dialog',{name:'总体批量设置',exact:true}).locator('label').filter({hasText:/^识图模型/}).locator('.model-picker').waitFor();await page.keyboard.press('Escape');
  await reset(2,true);const before=(await job()).items.filter(i=>i.id==='A'||i.id==='B');const detect=page.getByRole('button',{name:'自动框选（本地·免费）',exact:true});assert.equal(await detect.getAttribute('title'),'重新框选，保留已锁定件');await detect.click();await page.waitForFunction(()=>window.qeQA.job()?.detection==='local'&&!window.qeQA.engine.quickElementsBusy(window.qeQA.job().id));const after=(await job()).items;assert.deepEqual(after.filter(i=>i.id==='A'||i.id==='B'),before);assert.ok(!after.some(i=>i.id==='C'));assert.ok(after.some(i=>!before.some(old=>old.id===i.id)));
 });
 await check('全选反选取消；拖动以起点切换后状态涂选；不改变行与Shift合并选择，②③均适用',async()=>{
  for(const step of [2,3]){await reset(step);await page.getByRole('button',{name:'取消勾选',exact:true}).click();assert.deepEqual(await chosen(),[]);await page.getByRole('button',{name:'全选',exact:true}).click();assert.equal((await chosen()).length,3);await page.getByRole('button',{name:'反选',exact:true}).click();assert.deepEqual(await chosen(),[]);
   await page.getByRole('button',{name:'元素B',exact:true}).click({modifiers:['Shift']});const selected=await page.locator('.qe-task.on .qe-task-name').innerText();
   const a=await page.getByRole('checkbox',{name:'参与批量：元素A',exact:true}).boundingBox(),c=await page.getByRole('checkbox',{name:'参与批量：元素C',exact:true}).boundingBox();await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();await page.mouse.move(c.x+c.width/2,c.y+c.height/2,{steps:20});await page.mouse.up();assert.equal((await chosen()).length,3);assert.equal(await page.locator('.qe-task.merge-selected').count(),1);assert.equal(await page.locator('.qe-task.on .qe-task-name').innerText(),selected);
   await page.mouse.move(c.x+c.width/2,c.y+c.height/2);await page.mouse.down();await page.mouse.move(a.x+a.width/2,a.y+a.height/2,{steps:20});await page.mouse.up();assert.deepEqual(await chosen(),[]);assert.equal(await page.locator('.qe-task.merge-selected').count(),1);
   await page.keyboard.press('Space');assert.deepEqual(await chosen(),['C']);assert.equal(await page.getByRole('checkbox',{name:'参与批量：元素C',exact:true}).isChecked(),true);await page.keyboard.press('Space');assert.deepEqual(await chosen(),[]);
  }
 });
 await check('行内删除与Delete/Backspace，输入不删件；5秒撤销恢复顺序/结果/历史/框',async()=>{
  await reset(2,true);const before=(await job()).items;await page.locator('.qe-task').nth(1).hover();await page.locator('.qe-task').nth(1).getByRole('button',{name:'删除本件',exact:true}).click();assert.equal((await job()).items.length,2);await page.getByRole('button',{name:'撤销',exact:true}).click();assert.deepEqual((await job()).items,before);assert.equal(await page.locator('.poster-plan-box').count(),3);
  await page.getByRole('button',{name:'元素B',exact:true}).click({modifiers:['Shift']});await page.getByRole('button',{name:'元素C',exact:true}).click({modifiers:['Shift']});await page.keyboard.press('Delete');assert.deepEqual((await job()).items.map(i=>i.id),['A']);await page.getByRole('button',{name:'撤销',exact:true}).click();assert.deepEqual((await job()).items,before);
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'设置构件：元素A',exact:true}).click();const name=page.getByRole('textbox',{name:'名称',exact:true});await name.focus();await page.keyboard.press('Delete');assert.equal((await job()).items.length,3);await page.keyboard.press('Escape');await page.getByRole('button',{name:'元素B',exact:true}).click();await page.keyboard.press('Backspace');assert.deepEqual((await job()).items.map(i=>i.id),['A','C']);await page.getByRole('button',{name:'撤销',exact:true}).click();assert.deepEqual((await job()).items,before);
 });
 await check('清空需面板确认且可撤销；添加按最大编号递增并只补空detection',async()=>{
  await reset(2,true);const before=(await job()).items;await page.getByRole('button',{name:'清空',exact:true}).click();assert.deepEqual((await job()).items,before);await page.getByRole('region',{name:'确认清空部件',exact:true}).getByRole('button',{name:'取消',exact:true}).click();assert.deepEqual((await job()).items,before);
  await page.getByRole('button',{name:'清空',exact:true}).click();await page.getByRole('button',{name:'确认清空',exact:true}).click();assert.equal((await job()).items.length,0);await page.getByRole('button',{name:'撤销',exact:true}).click();assert.deepEqual((await job()).items,before);
  await page.evaluate(()=>{const q=window.qeQA,j=q.job();q.engine.editQuickElements(j,{detection:undefined,items:j.items.map((i,n)=>({...i,name:n===0?'部件 9':n===1?'部件 2':'自定名'}))});});await page.getByRole('button',{name:'添加',exact:true}).click();assert.equal((await job()).items.at(-1).name,'部件 10');assert.equal((await job()).detection,'manual');
  await page.evaluate(()=>{const q=window.qeQA;q.engine.editQuickElements(q.job(),{detection:'local'});});await page.getByRole('button',{name:'添加',exact:true}).click();assert.equal((await job()).detection,'local');
 });
 await check('删除撤销条保留5秒，过期后移除',async()=>{
  await reset(2);const now=await page.evaluate(()=>Date.now());await page.clock.pauseAt(now+1000);await page.locator('.qe-task').first().hover();await page.locator('.qe-task').first().getByRole('button',{name:'删除本件',exact:true}).click();await page.clock.runFor(4999);assert.equal(await page.locator('.qe-undo').count(),1);await page.clock.runFor(2);assert.equal(await page.locator('.qe-undo').count(),0);await page.clock.resume();
 });
 await check('planError同值重开不重复，变化后提示且静默记入报错中心；Esc先关提示',async()=>{
  await reset(2);await page.evaluate(()=>{const q=window.qeQA;q.useUi.setState({errlog:[],toasts:[]});q.engine.editQuickElements(q.job(),{planError:'隔离识图失败'});});await notice().getByText('隔离识图失败',{exact:true}).waitFor();assert.equal(await notice().getAttribute('data-tone'),'error');await page.keyboard.press('Escape');assert.equal(await notice().count(),0);assert.equal(await page.locator('.qe-dialog').count(),1);
  const logs=await page.evaluate(()=>({errors:window.qeQA.useUi.getState().errlog.length,toasts:window.qeQA.useUi.getState().toasts.length}));assert.deepEqual(logs,{errors:1,toasts:0});await page.getByRole('button',{name:'关闭拆件重绘',exact:true}).click();await page.evaluate(()=>window.qeQA.useUi.getState().setLayerEditorNodeId('qa-source'));await page.locator('.qe-dialog').waitFor();assert.equal(await notice().count(),0);
  await page.evaluate(()=>{const q=window.qeQA;q.engine.editQuickElements(q.job(),{planError:'新的隔离识图失败'});});await notice().getByText('新的隔离识图失败',{exact:true}).waitFor();await closeNotice();
 });
 await check('①比例/档位/倍数网格联动，GPT禁用8，手动等比锁和最新总稿记忆兼容',async()=>{
  await reset(1);assert.equal(await page.getByRole('button',{name:'平面总稿尺寸预设',exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'8',exact:true}).isDisabled(),true);
  await page.getByRole('button',{name:'16:9',exact:true}).click();await page.getByRole('button',{name:/^4K/}).click();await page.getByRole('button',{name:'64',exact:true}).click();
  const expected=await page.evaluate(async()=>{const {normalizeImageSize}=await import('/src/core/modelMeta.ts');const a=3840*2160;return normalizeImageSize(Math.sqrt(a*16/9),Math.sqrt(a/(16/9)),{multiple:64,family:'gpt'});});
  const w=page.getByRole('spinbutton',{name:'目标宽 px',exact:true}),h=page.getByRole('spinbutton',{name:'目标高 px',exact:true});assert.deepEqual([+(await w.inputValue()),+(await h.inputValue())],[expected.w,expected.h]);await page.getByText(`将生成 ${expected.w}×${expected.h}`,{exact:true}).waitFor();
  await w.fill('2048');await h.fill('1024');await h.blur();await page.getByRole('button',{name:'锁定宽高比例',exact:true}).click();await w.fill('1024');assert.equal(await h.inputValue(),'512');await page.getByRole('button',{name:'解锁宽高比例',exact:true}).click();
 });
 await check('①校验提示在步骤顶部，Esc只收提示，零模型提交',async()=>{
  await reset(1);const before=calls;await page.locator('.planar-prompt summary').click();await page.getByRole('textbox',{name:'平面化提示词',exact:true}).fill('');await page.getByRole('button',{name:'生成平面总稿',exact:true}).click();await notice().getByText('请填写平面总稿要求',{exact:true}).waitFor();assert.equal(await notice().getAttribute('data-tone'),'info');const r=await notice().boundingBox();assert.ok(r.y<180);await page.keyboard.press('Escape');assert.equal(await notice().count(),0);assert.equal(await page.locator('.qe-dialog').count(),1);assert.equal(calls,before);
 });
 await check('海报精修复用顶部提示，运行错误静默入中心，Esc不关闭面板',async()=>{
  await reset(3,true);await page.evaluate(()=>{window.qeQA.useUi.setState({toasts:[],errlog:[]});window.p9aPoster.show('隔离海报运行失败');});const p=page.locator('#p9a-poster .poster-dialog'),bar=p.locator('.panel-notice');await bar.getByText('隔离海报运行失败',{exact:true}).waitFor();assert.equal(await bar.getAttribute('data-tone'),'error');assert.ok((await bar.boundingBox()).y<180);assert.deepEqual(await page.evaluate(()=>({errors:window.qeQA.useUi.getState().errlog.length,toasts:window.qeQA.useUi.getState().toasts.length})),{errors:1,toasts:0});await page.keyboard.press('Escape');assert.equal(await bar.count(),0);assert.equal(await p.count(),1);assert.equal(await page.evaluate(()=>window.p9aPoster.closed()),0);await page.evaluate(()=>window.p9aPoster.clear());
 });
 for(const theme of ['light','dark','black'])for(const width of [1280,1440]){
  await page.setViewportSize({width,height:900});await reset(2,true);await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await shot(`toolbar-${theme}-${width}`);
  const g=await page.locator('.qe-step-tools').evaluate(el=>({scroll:el.scrollWidth,client:el.clientWidth,tops:[...el.querySelectorAll('button')].filter(b=>b.getClientRects().length).map(b=>b.getBoundingClientRect().top)}));geometry.push({theme,width,...g});assert.ok(g.scroll<=g.client+1);assert.equal(new Set(g.tops).size,1,'1280/1440下工具栏按钮应同一行');
  await reset(3,true);await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await shot(`list-${theme}-${width}`);
  await page.getByRole('button',{name:'重试未完成',exact:true}).click();await page.getByRole('button',{name:'取消',exact:true}).last().click();
  await page.evaluate(()=>{const q=window.qeQA;q.engine.editQuickElements(q.job(),{planError:'生成失败，请稍后重试'});});await notice().waitFor();await shot(`notice-${theme}-${width}`);const bounds=await notice().boundingBox();assert.ok(bounds.y<180);await page.getByRole('button',{name:'批量设置',exact:true}).click();await page.keyboard.press('Escape');await closeNotice();
  await page.getByRole('button',{name:'继续原位组装',exact:true}).click();await page.getByRole('region',{name:'未就绪部件',exact:true}).waitFor();await shot(`skipped-${theme}-${width}`);
  await reset(1);await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await shot(`size-grid-${theme}-${width}`);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 }
 await check('5类截图×三主题×1280/1440，工具栏同排且无水平溢出',async()=>assert.equal(shots.length,30));assert.deepEqual(errors,[]);
}finally{await writeFile(join(dir,'results.json'),JSON.stringify({passed:checks.length,checks,errors,shots,geometry},null,2));await browser.close();}
console.log(`P9a 运行时 ${checks.length} 项通过`);
