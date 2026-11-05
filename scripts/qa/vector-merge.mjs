/** 真实Vite组件、画布JSON读写和撤销；桌面引擎由 vector-merge-protocol.mjs 隔离验证。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]='G:/Project/momo智能画布/work/build-cache/tmp';
const dir='docs/qa/vector-slim-20261103/vector-merge';await fs.mkdir(dir,{recursive:true});
const browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],checks=[],layouts=[];
page.on('pageerror',e=>errors.push(e.message));
const url=(process.env.VECTOR_MERGE_URL??'http://[::1]:1430')+'/scripts/qa/vector-merge.html';
try {
  await page.goto(url);await page.waitForFunction(()=>window.vectorMergeQA?.board.getState().loaded);
  const loaded=await page.evaluate(()=>{const q=window.vectorMergeQA,s=q.board.getState();return{old:s.nodes.find(n=>n.id==='legacy'),input:q.collectUpstream('legacy').images,order:q.flowRunNodeIds('legacy'),catalog:q.catalog.map(n=>n.kind)};});
  assert.equal(loaded.old.data.assetId,'legacy-svg-asset');assert.equal(loaded.old.data.preset,'comic');assert.equal(loaded.input.length,1);assert.ok(loaded.order.includes('legacy'));assert.ok(!loaded.catalog.includes('vectorize'));
  await fs.writeFile(dir+'/legacy-input.json',JSON.stringify(await page.evaluate(()=>window.vectorMergeQA.fixture),null,2));checks.push('旧JSON经真实init读取，参数/SVG资产引用/连线/依赖保留；目录不再创建旧节点');
  for(const width of [1024,1280,1440])for(const zoom of [1,1.25]){
    await page.setViewportSize({width:Math.round(width/zoom),height:Math.round(900/zoom)});const cdp=await page.context().newCDPSession(page);await cdp.send('Emulation.setDeviceMetricsOverride',{width:Math.round(width/zoom),height:Math.round(900/zoom),deviceScaleFactor:zoom,mobile:false});await page.evaluate(()=>window.vectorMergeQA.menu());
    await page.getByRole('button',{name:'编辑',exact:true}).click();const item=page.locator('.ne-menu2 .pop-item').filter({has:page.locator('.pi-label',{hasText:/^矢量重建$/})});await item.waitFor();await page.locator('.ne-menu-pop').evaluate(async e=>{await Promise.all(e.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{})));});await item.isEnabled().then(v=>assert.ok(v));
    const layout=await page.locator('.ne-menu-pop').evaluate(e=>{const r=e.getBoundingClientRect();const buttons=[...e.querySelector('.ne-menu2').querySelectorAll('.pi-label')].map(x=>x.textContent);return{left:r.left,right:r.right,top:r.top,bottom:r.bottom,scroll:e.scrollWidth,client:e.clientWidth,columns:getComputedStyle(e.querySelector('.ne-menu2')).gridTemplateColumns,buttons,more:e.querySelector('details').textContent,width:innerWidth,height:innerHeight};});
    layouts.push({windowWidth:width,zoom,...layout});
    assert.equal(layout.buttons[layout.buttons.indexOf('创意模板')+1],'矢量重建');assert.ok(!layout.more.includes('矢量重建'));assert.ok(layout.scroll<=layout.client+1);assert.ok(layout.left>=0&&layout.right<=layout.width+1&&layout.top>=0&&layout.bottom<=layout.height+1,JSON.stringify(layout));assert.equal(layout.columns.split(' ').length,2);
    await page.screenshot({path:`${dir}/menu-${width}-${zoom}.png`});checks.push(`菜单 ${width}px × ${zoom}：创意模板后一步可达、两列不溢出`);
    await page.keyboard.press('Escape');
  }
  await page.evaluate(()=>{document.body.style.zoom='1';const s=window.vectorMergeQA.board.getState();s.updateData('source',{src:'data:image/png;base64,invalid'});window.vectorMergeQA.menu();});
  await page.getByRole('button',{name:'编辑',exact:true}).click();const disabled=page.getByRole('button',{name:'矢量重建 描摹/重绘为可编辑 SVG'});await disabled.waitFor();assert.equal(await disabled.isDisabled(),true);assert.match(await disabled.getAttribute('title'),/加载失败/);await page.keyboard.press('Escape');
  await page.evaluate(()=>{window.vectorMergeQA.board.getState().updateData('source',{src:''});window.vectorMergeQA.menu();});assert.equal(await page.getByRole('button',{name:'编辑',exact:true}).count(),0);
  await page.evaluate(()=>{const q=window.vectorMergeQA;q.board.setState(s=>({nodes:s.nodes.map(n=>n.id==='source'?{...n,type:'video',data:{src:q.src,status:'done'}}:n)}));q.menu();});assert.equal(await page.getByText('矢量重建',{exact:true}).count(),0);checks.push('坏图入口禁用有提示，空图及视频无矢量入口');
  await page.evaluate(()=>{const q=window.vectorMergeQA;q.board.setState(s=>({nodes:s.nodes.map(n=>n.id==='source'?{...n,type:'image',data:{src:q.src,status:'done'}}:n)}));q.legacy();});
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'SVG',exact:true}).click();const file=await download;await file.saveAs(`${dir}/legacy-export.svg`);assert.ok((await fs.readFile(`${dir}/legacy-export.svg`,'utf8')).includes('M8 8H56'));
  const migration=await page.evaluate(async()=>{const q=window.vectorMergeQA,before=structuredClone(q.board.getState().nodes.find(n=>n.id==='legacy'));q.unmount();const id=await q.migrate('legacy');const migrated=q.board.getState().nodes.find(n=>n.id===id);q.board.getState().undo();const removed=!q.board.getState().nodes.some(n=>n.id===id);q.board.getState().redo();return{id,before,old:q.board.getState().nodes.find(n=>n.id==='legacy'),draft:migrated.data.vectorRebuild,src:migrated.data.src,expected:q.src,removed,restored:q.board.getState().nodes.some(n=>n.id===id)};});
  assert.deepEqual(migration.before,migration.old);assert.equal(migration.src,migration.expected);assert.equal(migration.draft.config.engine,'smart-vector');for(const key of ['preset','colorMode','hierarchical','colorPrecision','filterSpeckle','pathPrecision','geometry','quality','flatColors','exportWidthMm','exportScale'])assert.equal(migration.draft.config.smart[key],loaded.old.data[key],key);assert.ok(migration.removed&&migration.restored);checks.push('迁移不修改旧节点，映射全部参数；真实undo/redo一步移除/恢复迁移草稿');
  await page.evaluate(id=>window.vectorMergeQA.editor(id),migration.id);await page.locator('[data-vr-step="2"] > summary').click();await page.locator('.vr-smart-controls').waitFor();await page.screenshot({path:`${dir}/smart-controls.png`});
  await page.evaluate(async id=>{const q=window.vectorMergeQA;q.unmount();let draft=await q.open(id);q.save({...draft,config:{...draft.config,smart:{...draft.config.smart,preset:'flat',flatColors:24}}});await q.flush();},migration.id);
  await page.goto(url+'?restore=1');await page.waitForFunction(()=>window.vectorMergeQA?.board.getState().loaded);
  const reopened=await page.evaluate(async id=>{const q=window.vectorMergeQA,d=await q.open(id);return{draft:d,old:q.board.getState().nodes.find(n=>n.id==='legacy'),edges:q.board.getState().edges};},migration.id);assert.equal(reopened.draft.config.smart.flatColors,24);assert.deepEqual(reopened.old,migration.old);assert.ok(reopened.edges.some(e=>e.id==='input-edge')&&reopened.edges.some(e=>e.id==='output-edge'));checks.push('flush真实保存，整页关闭重开经init恢复：编辑参数/旧SVG/资产引用/原连线完整');
  // 浏览器中用真实结构化管线验证T2的非破坏输出与重开后撤销；智能引擎协议单独验证。
  const output=await page.evaluate(async id=>{const q=window.vectorMergeQA;let d=await q.open(id);d=q.save({...d,config:{...d.config,engine:'structured-redraw',tolerance:1}});d=await q.run(d,()=>{},undefined,[]);if(d.execution!=='done')throw Error(d.error);const n=q.board.getState().nodes.length;await q.apply(d,undefined,'new-node');const added=q.board.getState().nodes.length;q.board.getState().undo();const undone=q.board.getState().nodes.length;q.board.getState().redo();return{n,added,undone,redone:q.board.getState().nodes.length,old:q.board.getState().nodes.find(n=>n.id==='legacy')};},migration.id);assert.equal(output.added,output.n+1);assert.equal(output.undone,output.n);assert.equal(output.redone,output.n+1);assert.deepEqual(output.old,migration.old);checks.push('重开后实际结构化出图→新节点→真实撤销/重做，旧节点与原图保留（智能矢量执行见协议验证）');
  assert.deepEqual(errors,[]);await fs.writeFile(dir+'/browser-results.json',JSON.stringify({scope:'Vite真实组件/本地存储/画布历史，非原生GUI',checks,layouts,errors},null,2));console.log(`PASS ${checks.length} 浏览器检查；${dir}`);
}finally{await browser.close();}
