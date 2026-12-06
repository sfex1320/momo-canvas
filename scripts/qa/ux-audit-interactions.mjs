/** 明确缺陷的定向复现/回归；基线模式保留失败但不终止。 */
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]='G:/Project/momo智能画布/work/build-cache/tmp';
const phase=process.env.AUDIT_PHASE??'after',out=`${process.env.AUDIT_ROOT??'docs/qa/ux-audit-20261103'}/${phase}`;await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1024,height:900}}),checks=[];
const check=async(name,fn)=>{try{await fn();checks.push({name,pass:true});}catch(e){checks.push({name,pass:false,error:e.message});}console.log(checks.at(-1));};
const mode=async name=>{await page.evaluate(s=>window.uxAudit.change(s),name);await page.waitForTimeout(300);};
try{
 await page.goto('http://[::1]:1430/scripts/qa/ux-audit.html', { timeout: 120000 });await page.waitForFunction(()=>window.uxAudit);
 await check('工具坞与运行缩放条不重叠',async()=>{
  const r=await page.evaluate(()=>{const a=document.querySelector('.dock').getBoundingClientRect(),v=document.querySelector('.view-ctrl'),b=v.getBoundingClientRect(),c=v.parentElement.getBoundingClientRect();return{dockLeft:a.left,dockTop:a.top,controlsRight:b.right,controlsLeft:b.left,canvasLeft:c.left,controlsBottom:b.bottom,canvasBottom:c.bottom};});
  await page.screenshot({path:`${out}/target-dock.png`});assert.ok(r.controlsRight+4<=r.dockLeft||r.controlsBottom+4<=r.dockTop,JSON.stringify(r));assert.ok(r.controlsLeft<=r.canvasLeft+20&&Math.abs(r.canvasBottom-r.controlsBottom-16)<1,JSON.stringify(r));
 });
 await check('添加坞可用原生按钮键盘操作',async()=>{const n=await page.locator('.dock-item').first().evaluate(el=>el.tagName);assert.equal(n,'BUTTON');const before=await page.evaluate(()=>window.uxAudit.board.getState().nodes.length);await page.locator('.dock-item').first().focus();await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>window.uxAudit.board.getState().nodes.length),before+1);});
 await check('拥挤标题栏品牌始终单行',async()=>{
  await page.evaluate(()=>{const b=window.uxAudit.board,s=b.getState(),r=s.boards.audit;const more=Object.fromEntries(Array.from({length:10},(_,i)=>[`long${i}`,{...r,meta:{...r.meta,id:`long${i}`,name:`这是一个很长的画布名称${i}`}}]));b.setState({boards:{audit:r,...more},order:['audit',...Object.keys(more)]});});
  await page.waitForTimeout(100);await page.screenshot({path:`${out}/target-titlebar.png`});const r=await page.locator('.brand > span').evaluate(el=>({height:el.getBoundingClientRect().height,nowrap:getComputedStyle(el).whiteSpace}));assert.equal(r.nowrap,'nowrap');assert.ok(r.height<28,JSON.stringify(r));
 });
 await mode('dialog');
 await check('通用对话框有语义、初始焦点和Tab圈定',async()=>{const modal=page.locator('.modal');assert.equal(await modal.getAttribute('role'),'dialog');assert.equal(await modal.getAttribute('aria-modal'),'true');assert.equal(await modal.evaluate(el=>el.contains(document.activeElement)),true);await modal.getByRole('button',{name:'取消',exact:true}).focus();await page.keyboard.press('Tab');assert.equal(await modal.evaluate(el=>el.contains(document.activeElement)),true);await page.screenshot({path:`${out}/target-dialog.png`});});
 await check('通用对话框Esc关闭',async()=>{await page.keyboard.press('Escape');assert.equal(await page.locator('.modal').count(),0);});
 await mode('dialog-nested');
 await check('下拉Esc只关闭下拉，嵌套确认Esc只取消最上层并恢复焦点',async()=>{
  await page.getByRole('button',{name:'隔离下拉'}).click();await page.keyboard.press('Escape');assert.equal(await page.locator('.pop-layer').count(),0);assert.equal(await page.locator('.modal').count(),1);
  await page.getByRole('button',{name:'打开嵌套确认'}).click();await page.keyboard.press('Escape');assert.equal(await page.locator('.ds-ask-card').count(),0);assert.equal(await page.locator('.modal').count(),1);assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'打开嵌套确认');await page.keyboard.press('Escape');assert.equal(await page.locator('.modal').count(),0);
 });
 await mode('confirm-card');
 await check('破坏性确认卡圈定焦点，Esc等同取消',async()=>{const card=page.locator('.ds-ask-card');assert.equal(await card.getAttribute('role'),'alertdialog');assert.equal(await card.evaluate(el=>el.contains(document.activeElement)),true);await card.getByRole('button',{name:'确认删除',exact:true}).focus();await page.keyboard.press('Tab');assert.equal(await card.evaluate(el=>el.contains(document.activeElement)),true);await page.screenshot({path:`${out}/target-confirm.png`});await page.keyboard.press('Escape');assert.equal(await card.count(),0);});
 for(const state of ['node-relight-idle','node-multiAngle-idle']){
  await mode(state);await page.locator('.cl-details').evaluateAll(els=>els.forEach(el=>el.open=true));await page.evaluate(()=>window.uxAuditFlow.fitView({padding:.2,maxZoom:.7}));await page.waitForTimeout(150);
  await check(`${state} 选中值及选项有区分图标`,async()=>{
   const triggers=page.locator('.cl-fields .pop-trigger');const count=await triggers.count();assert.equal(count,2);
   await page.screenshot({path:`${out}/target-${state}.png`});
   for(const t of await triggers.all()){assert.equal(await t.locator('.pt-ic svg').count(),1);await t.click();const paths=await page.locator('.pop-layer .pi-icon').evaluateAll(els=>els.map(e=>e.innerHTML));assert.ok(paths.length>=3);assert.equal(new Set(paths).size,paths.length);await page.keyboard.press('Escape');}
  });
 }
 await mode('node-relight-idle');await page.getByRole('button',{name:'新增辅助光',exact:true}).click();
 await check('辅助光排序使用SVG并保留名称',async()=>{for(const name of ['光源上移','光源下移'])assert.equal(await page.getByRole('button',{name,exact:true}).locator('svg').count(),1);await page.screenshot({path:`${out}/target-light-sort.png`});});
 await fs.writeFile(`${out}/interactions.json`,JSON.stringify(checks,null,2));if(phase!=='before')assert.ok(checks.every(c=>c.pass),JSON.stringify(checks.filter(c=>!c.pass)));
}finally{await browser.close();}
