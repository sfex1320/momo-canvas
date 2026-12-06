/** 真实浏览器/画布事务验证两类下线候选；不调用旧引擎或原生 GUI。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=process.cwd()+'/work/build-cache/tmp';
const out=process.env.STRUCTURED_SLIM_EVIDENCE??'docs/qa/vector-slim-20261103/legacy';await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:900}}),checks=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30000);
try{
 for(const engine of ['inkvec-constrained','inkvec-quality']){
  await page.goto('http://[::1]:1430/scripts/qa/structured-adjust.html', { timeout: 120000 });await page.waitForFunction(()=>window.structuredAdjustReady);
  const d=await page.evaluate(engine=>window.structuredAdjustQA.legacy(engine),engine),c=d.candidates[0];
  assert.equal(d.config.engine,'structured-redraw');assert.equal(d.config.tolerance,1);assert.equal(c.engine,engine);assert.equal(c.engineVersion,'历史冻结版本');
  await page.waitForFunction(()=>document.querySelector('.vr-export-menu > button')&&!document.querySelector('.vr-export-menu > button').disabled);
  await page.locator('[data-vr-step="1"] > summary').click();
  assert.deepEqual(await page.locator('[data-vr-engine]').evaluateAll(items=>items.map(item=>item.dataset.vrEngine)),['structured-redraw','smart-vector']);
  await page.locator('[data-vr-show-professional]').click();assert.equal(await page.locator('[data-vr-mode="professional"]').count(),1);
  await page.locator('[data-vr-mode="professional"]').click();await page.locator('[data-vr-professional]').waitFor({state:'visible'});await page.locator('[data-vr-back]').click();
  await page.locator('[data-vr-step="3"] > summary').click();assert.match(await page.locator('[data-vr-retired-candidate]').innerText(),/旧引擎候选（已下线）/);
  await page.locator('[data-vr-step="2"] > summary').click();await page.locator('[data-vr-more] > summary').click();
  const localSummary=page.locator('summary').filter({hasText:'对象与局部重算'});await localSummary.click();
  const local=page.getByRole('button',{name:'局部重算',exact:true});assert.equal(await local.isDisabled(),true);assert.match(await local.getAttribute('title'),/已下线/);
  assert.equal(await page.getByRole('button',{name:'移动工具',exact:true}).isDisabled(),true);assert.match(await page.getByRole('button',{name:'移动工具',exact:true}).getAttribute('title'),/已下线/);
  await page.locator('[data-vr-step="3"] > summary').click();
  for(const theme of ['light','dark','black'])for(const width of [1024,1280,1440]){
   await page.setViewportSize({width,height:900});await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);await page.locator('.vr-quality-metrics').scrollIntoViewIfNeeded();await page.screenshot({path:`${out}/${engine}-${theme}-${width}.png`});
  }
  for(const format of ['SVG','PNG']){
   await page.locator('.vr-footer').getByRole('button',{name:'导出',exact:true}).click();const download=page.waitForEvent('download');await page.getByRole('menuitem',{name:format,exact:true}).click();await(await download).saveAs(`${out}/${engine}.${format.toLowerCase()}`);
  }
  assert.equal(await fs.readFile(`${out}/${engine}.svg`,'utf8'),c.svg);
  const before=await page.evaluate(()=>({count:window.structuredAdjustQA.board.getState().nodes.length,src:window.structuredAdjustQA.board.getState().nodes[0].data.src}));
  await page.getByRole('button',{name:'输出为新节点',exact:true}).click();await page.waitForFunction(n=>window.structuredAdjustQA.board.getState().nodes.length===n+1,before.count);
  const added=await page.evaluate(()=>{const nodes=window.structuredAdjustQA.board.getState().nodes;return{src:nodes[0].data.src,draft:nodes.at(-1).data.vectorRebuild};});assert.equal(added.src,before.src);assert.equal(added.draft.candidates[0].svg,c.svg);assert.equal(added.draft.candidates[0].engine,engine);
  // 节点插入早于面板回读完成；等待动作完成提示，避免撤销/替换撞上防重入闸。
  await page.getByRole('button',{name:'当前操作说明',exact:true}).hover();
  await page.getByRole('tooltip').filter({hasText:'已输出 SVG 节点，原图保留'}).waitFor();
  await page.evaluate(()=>window.structuredAdjustQA.board.getState().undo());await page.waitForFunction(n=>window.structuredAdjustQA.board.getState().nodes.length===n,before.count);
  await page.getByRole('button',{name:'替换原图',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-vr-footer-status]')?.textContent.includes('仅桌面版支持'));
  assert.equal(await page.evaluate(()=>window.structuredAdjustQA.board.getState().nodes[0].data.src),before.src);
  checks.push({engine,history:'SVG/PNG/版本/选择保留',run:'结构化重绘',export:'SVG原文一致、PNG下载',output:'新节点候选保留，原图不变',replace:'浏览器按原门禁拒绝，真实替换由生命周期隔离协议验证',nativeEdits:'局部重算/共边移动禁用且给原因',themes:9});
 }
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/results.json',JSON.stringify({scope:'真实浏览器组件/画布事务，非原生GUI',checks,errors},null,2));console.log('PASS 两类旧候选导出/新节点/替换门禁/撤销/专业入口；18张三主题三宽度截图');
}catch(e){await page.screenshot({path:out+'/failure.png'});throw e;}finally{await browser.close();}
