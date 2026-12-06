/** V2b：真实 runner → 不取消预览直接下载 → 输出卫星节点；原生替换另由隔离协议覆盖。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=process.cwd()+'/work/build-cache/tmp';
const out=process.env.STRUCTURED_AUDIT_EVIDENCE??'docs/qa/svg-structure-20261103/v2b',baseline=process.argv.includes('--baseline');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[],checks=[];
page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30000);
try{
 await page.goto('http://[::1]:1430/scripts/qa/structured-adjust.html', { timeout: 120000 });
 await page.waitForFunction(()=>window.structuredAdjustReady,{},{timeout:15000}).catch(e=>{if(errors.length)throw Error(errors.join('\n'));throw e;});
 assert.ok(!baseline,'基线应在真实 runner 审计处失败');
 await page.locator('[data-vr-step="3"] > summary').evaluate(e=>e.parentElement.open=true);
 const count=await page.evaluate(()=>window.structuredAdjustQA.get().candidates.length);
 await page.locator('[data-vr-run]').click();
 await page.waitForFunction(n=>window.structuredAdjustQA.get().execution==='done'&&window.structuredAdjustQA.get().candidates.length>n,count);
 const candidate=await page.evaluate(()=>{const d=window.structuredAdjustQA.get();return d.candidates.find(c=>c.id===d.selectedCandidateId);});
 assert.equal(candidate.engine,'structured-redraw');assert.ok(candidate.svg.includes('data-part-id='));
 assert.equal(await page.locator('[data-vr-pending-preview]').count(),0);
 // 不点击取消预览，生成完成后直接走生产导出按钮和审计。
 await page.locator('.vr-footer').getByRole('button',{name:'导出',exact:true}).click();
 const download=page.waitForEvent('download');await page.getByRole('menuitem',{name:'SVG',exact:true}).click();
 await (await download).saveAs(out+'/flow-export.svg');
 const exported=await fs.readFile(out+'/flow-export.svg','utf8');assert.equal(exported,candidate.svg);
 checks.push({step:'真实组件点击生成 → runner/Worker → 直接 SVG 导出',ok:true,candidate:candidate.id});
 const before=await page.evaluate(()=>{const s=window.structuredAdjustQA.board.getState();return{nodes:s.nodes.length,source:JSON.stringify(s.nodes[0].data)};});
 await page.locator('.vr-footer').getByRole('button',{name:'输出为新节点',exact:true}).click();
 await page.waitForFunction(n=>window.structuredAdjustQA.board.getState().nodes.length===n+1,before.nodes);
 const output=await page.evaluate(()=>{const s=window.structuredAdjustQA.board.getState(),node=s.nodes.at(-1),d=node.data.vectorRebuild;return{source:JSON.stringify(s.nodes[0].data),id:node.id,draft:d,edge:s.edges.find(e=>e.target===node.id)};});
 assert.equal(output.source,before.source);assert.equal(output.draft.nodeId,output.id);assert.equal(output.draft.attachment,'applied');
 assert.equal(output.draft.candidates.find(c=>c.id===output.draft.selectedCandidateId).svg,exported);
 assert.equal(output.edge.source,'adjust-source');
 checks.push({step:'生产 applyVectorRebuild(new-node) → 原子卫星节点/连线',ok:true,id:output.id});
 await fs.writeFile(out+'/flow-output-draft.json',JSON.stringify(output.draft,null,2));
 const retained=await page.evaluate(async id=>{
  const {auditSvg}=await import('/src/core/vectorRebuild/svgAudit.ts'),board=window.structuredAdjustQA.board;
  const svg=id=>{const d=board.getState().nodes.find(n=>n.id===id).data.vectorRebuild;return d.candidates.find(c=>c.id===d.selectedCandidateId).svg;};
  const original=svg(id),copy=board.getState().cloneNodes([id]).get(id),copied=svg(copy);
  board.getState().undo();const removed=!board.getState().nodes.some(n=>n.id===copy);
  board.getState().redo();const restored=svg(copy);
  return{same:original===copied&&copied===restored,removed,ok:auditSvg(copied).ok&&auditSvg(restored).ok};
 },output.id);
 assert.deepEqual(retained,{same:true,removed:true,ok:true});checks.push({step:'真实 boardStore 复制节点及撤销/重做保留 SVG，重新审计通过',ok:true});
 // 结构化重绘不生产文字转曲稿；隔离填入现有可选槽，验证菜单选中该槽并真实审计/下载。
 await page.evaluate(async()=>{
  const {saveVectorRebuild}=await import('/src/core/vectorRebuild.ts'),d=window.structuredAdjustQA.get();
  saveVectorRebuild({...d,candidates:d.candidates.map(c=>c.id===d.selectedCandidateId?{...c,outlineSvg:c.svg}:c)});
  window.structuredAdjustQA.mount();
 });
 await page.waitForFunction(()=>document.querySelector('.vr-export-menu > button')&&!document.querySelector('.vr-export-menu > button').disabled);
 await page.locator('.vr-footer').getByRole('button',{name:'导出',exact:true}).click();
 const outlineDownload=page.waitForEvent('download');await page.getByRole('menuitem',{name:'文字转曲副本',exact:true}).click();
 await (await outlineDownload).saveAs(out+'/flow-outline-slot.svg');
 assert.equal(await fs.readFile(out+'/flow-outline-slot.svg','utf8'),exported);
 checks.push({step:'现有 outlineSvg 槽的真实菜单/审计/下载',ok:true,scope:'隔离填槽，未调用原生字体转曲'});
 for(const theme of ['light','dark','black'])for(const width of [1024,1280,1440]){
  await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.setViewportSize({width,height:900});
  await page.screenshot({path:`${out}/flow-${theme}-${width}.png`});
 }
 // 浏览器不支持替换原图；确认实际拒绝，不冒充原生通过。
 const replacement=await page.evaluate(async()=>{const {applyVectorRebuild}=await import('/src/core/vectorRebuild/apply.ts');try{await applyVectorRebuild(window.structuredAdjustQA.get());return 'unexpected-success';}catch(e){return e.message;}});
 assert.match(replacement,/仅桌面版支持/);checks.push({step:'浏览器替换原图门禁',result:replacement});
 assert.deepEqual(errors,[]);console.log('PASS 生成 → 直接导出 SVG → 生产审计/输出卫星节点；九张主题/宽度截图；原图完整不变');
}catch(e){
 await page.screenshot({path:out+(baseline?'/baseline-runner.png':'/flow-failure.png')});
 await fs.writeFile(out+(baseline?'/baseline-runner.json':'/flow-failure.json'),JSON.stringify({message:String(e),errors,checks},null,2));throw e;
}finally{await fs.writeFile(out+(baseline?'/baseline-flow-results.json':'/flow-results.json'),JSON.stringify({scope:'真实浏览器 React/Worker/runner/auditSvg/boardStore；非 Tauri 原生 GUI',checks,errors},null,2));await browser.close();}
