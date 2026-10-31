/** 复用现有生产Editor的隔离DOM宿主；不启动MOMO或调用真实引擎。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
const root=process.cwd(),out=path.resolve(process.env.VECTOR_REBUILD_EVIDENCE_DIR||'work/build-cache/vr-u2-shots/ui');
await fs.mkdir(out,{recursive:true});
let prefix=(await fs.readFile('scripts/test-vector-rebuild-ui-actions.mjs','utf8')).split('\ntry{')[0];
prefix=prefix.replace('const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");',`const root=${JSON.stringify(root)};`)
  .replace('import {VectorRebuildEditor} from', 'import {VectorRebuildEditor,vectorRebuildErrorSummary} from')
  .replace('window.__vrRender=nodeId=>{','window.__vrSummary=vectorRebuildErrorSummary; window.__vrRender=nodeId=>{')
  .replace('export const useSettings=Object.assign','window.__vrSettings=settings; export const useSettings=Object.assign')
  .replace('import "./src/styles/base.css";', 'import "./src/styles/base.css"; import "./src/styles/cursors.css";');
const tests=String.raw`
try{
 browser=await chromium.launch({executablePath:chrome,headless:true,env:process.env});
 await test('U2 无错误正文的失败仍显示失败和详情',{},async page=>{
  await page.evaluate(()=>{const q=window.__vrTest;q.core.openVectorRebuild=async()=>({...q.peek(),execution:'failed',error:undefined,candidates:[],selectedCandidateId:undefined});window.__vrRender('missing-error');});
  await page.waitForFunction(()=>document.querySelector('[data-vr-footer-status]')?.textContent.includes('重建失败（未记录原因），请重试'));
  assert.equal(await page.locator('[data-vr-footer-status]').getAttribute('role'),'alert');
  assert.ok(!(await page.locator('[data-vr-footer-status]').innerText()).includes('选择模式'));
  await page.locator('[data-vr-error-details]').click();
  assert.equal(await page.locator('[data-vr-error-raw] pre').innerText(),'这次失败没有保存错误原文，可能来自旧版本或中途中断。请重试；如再失败，详情会显示完整原因。');
 });
 await test('U2 Rust真实原文摘要且完整详情保留',{},async page=>{
  const files=['tools/vector/worker/src/flat_logo.rs','tools/vector/worker/src/trace.rs','tools/vector/worker/src/topology.rs'];
  const rust=(await Promise.all(files.map(file=>fs.readFile(path.join(root,file),'utf8')))).join('\n');
  const errors=['接点测量回退超过1源像素，保留原图待审','细化候选未通过：孔洞包含检查超过预算；原像素边界也未通过：候选出现自交、非关联边交叉或重叠','孔洞包含检查超过预算','候选出现自交、非关联边交叉或重叠'];
  for(const text of [errors[0],'细化候选未通过：{refined_error}；原像素边界也未通过：{error}',errors[2],errors[3]])assert.ok(rust.includes(text),text);
  for(const raw of errors)assert.equal(await page.evaluate(raw=>window.__vrSummary(raw),raw),'图形太复杂，交汇处无法精确测量。可改用“高保真描摹”，或开启“平面Logo”后重试。');
  const raw='原生矢量worker退出码 1：'+errors[1];
  await page.evaluate(raw=>{const q=window.__vrTest;q.core.openVectorRebuild=async()=>({...q.peek(),execution:'failed',error:raw});window.__vrRender('raw-error');},raw);
  await page.locator('[data-vr-error-details]').click();assert.equal(await page.locator('[data-vr-error-raw] pre').innerText(),raw);
 });
 await test('U2 工具切换、保护框清理、可配置键及aria-pressed',{},async page=>{
  const select=page.getByRole('button',{name:'选择工具',exact:true}),hand=page.getByRole('button',{name:'抓手工具',exact:true}),move=page.getByRole('button',{name:'移动工具',exact:true});
  assert.equal(await select.getAttribute('aria-pressed'),'true');assert.equal(await move.isDisabled(),true);
  assert.ok((await move.getAttribute('title')).includes('共边结构'));assert.ok((await select.getAttribute('title')).includes('Shift+V'));
  await hand.click();assert.equal(await hand.getAttribute('aria-pressed'),'true');assert.equal(await select.getAttribute('aria-pressed'),'false');
  const saves=(await stats(page)).saves;await page.locator('.vr-hit-path').dispatchEvent('click');assert.equal((await stats(page)).saves,saves);
  await page.keyboard.press('Shift+V');assert.equal(await select.getAttribute('aria-pressed'),'true');
  await page.keyboard.press('Shift+H');assert.equal(await hand.getAttribute('aria-pressed'),'true');
  await page.evaluate(()=>{window.__vrSettings.hotkeys={vectorStageSelect:'alt+q',vectorStageHand:'alt+w',vectorStageMove:''};});
  await select.click();await page.keyboard.press('Shift+H');assert.equal(await select.getAttribute('aria-pressed'),'true');
  await page.keyboard.press('Alt+W');assert.equal(await hand.getAttribute('aria-pressed'),'true');
  await page.keyboard.press('Alt+Q');assert.equal(await select.getAttribute('aria-pressed'),'true');
  await protection(page);await page.getByRole('button',{name:'在图上画保护框',exact:true}).click();
  assert.equal(await hand.getAttribute('aria-pressed'),'false');assert.equal(await select.getAttribute('aria-pressed'),'false');
  await select.click();assert.equal(await page.locator('[data-vr-capture]').count(),0);assert.equal(await select.getAttribute('aria-pressed'),'true');
 });
 await test('U2 空格捕获、重复键、输入焦点、失焦与卸载清理',{},async page=>{
  const stage=page.locator('.vr-stage'),select=page.getByRole('button',{name:'选择工具',exact:true});
  await page.evaluate(()=>{window.__bubbled=0;document.addEventListener('keydown',()=>window.__bubbled++);});
  await select.focus();await page.keyboard.down('Space');await page.keyboard.down('Space');
  assert.equal(await stage.evaluate(el=>getComputedStyle(el).cursor),'grab');assert.equal(await page.evaluate(()=>window.__bubbled),0);
  await page.keyboard.up('Space');assert.equal(await select.getAttribute('aria-pressed'),'true');assert.notEqual(await stage.evaluate(el=>getComputedStyle(el).cursor),'grab');
  await advanced(page);const input=page.getByLabel('锁定色板',{exact:true});await input.focus();await page.keyboard.down('Space');
  assert.notEqual(await stage.evaluate(el=>getComputedStyle(el).cursor),'grab');await page.keyboard.up('Space');
  await page.keyboard.press('Shift+H');assert.equal(await select.getAttribute('aria-pressed'),'true');
  for(const tag of ['textarea','select','div']){
   await page.evaluate(tag=>{const el=document.createElement(tag);el.id='u2-editable';if(tag==='div'){el.contentEditable='true';el.textContent='可编辑';}document.querySelector('.vr-dialog').append(el);el.focus();},tag);
   await page.keyboard.down('Space');assert.notEqual(await stage.evaluate(el=>getComputedStyle(el).cursor),'grab');await page.keyboard.up('Space');await page.locator('#u2-editable').evaluate(el=>el.remove());
  }
  await select.focus();await page.keyboard.down('Space');await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  assert.notEqual(await stage.evaluate(el=>getComputedStyle(el).cursor),'grab');await page.keyboard.up('Space');
  await page.keyboard.down('Space');await page.getByRole('button',{name:'关闭矢量重建',exact:true}).click();
  assert.equal(await page.evaluate(()=>{const e=new KeyboardEvent('keydown',{key:' ',code:'Space',bubbles:true,cancelable:true});window.dispatchEvent(e);return e.defaultPrevented;}),false);await page.keyboard.up('Space');
 });
 await test('U2 原生非passive滚轮、锚点、捏合、抓手平移与自定义指针',{},async page=>{
  const stage=page.locator('.vr-stage');
  await page.evaluate(()=>{window.__wheelBubbled=0;document.addEventListener('wheel',()=>window.__wheelBubbled++);});
  const wheel=async(deltaY,ctrlKey=false)=>{const prevented=await stage.evaluate((el,args)=>{const r=el.getBoundingClientRect();const e=new WheelEvent('wheel',{deltaY:args.deltaY,ctrlKey:args.ctrlKey,clientX:r.left+el.clientLeft+el.clientWidth*.45,clientY:r.top+el.clientTop+el.clientHeight*.4,bubbles:true,cancelable:true});el.dispatchEvent(e);return e.defaultPrevented;},{deltaY,ctrlKey});assert.equal(prevented,true);await page.waitForTimeout(35);};
  await wheel(-1000);const before=await stage.evaluate(el=>{el.scrollLeft=200;el.scrollTop=150;const s=el.getBoundingClientRect(),b=el.querySelector('[data-vr-stage-box]').getBoundingClientRect();return{x:(s.left+el.clientLeft+el.clientWidth*.45-b.left)/b.width,y:(s.top+el.clientTop+el.clientHeight*.4-b.top)/b.height};});
  await wheel(-100,true);
  const after=await stage.evaluate(el=>{const s=el.getBoundingClientRect(),b=el.querySelector('[data-vr-stage-box]').getBoundingClientRect();return{x:(s.left+el.clientLeft+el.clientWidth*.45-b.left)/b.width,y:(s.top+el.clientTop+el.clientHeight*.4-b.top)/b.height};});
  assert.ok(Math.abs(before.x-after.x)<.002&&Math.abs(before.y-after.y)<.002,JSON.stringify({before,after}));assert.equal(await page.evaluate(()=>window.__wheelBubbled),0);
  await page.getByRole('button',{name:'抓手工具',exact:true}).click();const r=await stage.boundingBox();await page.mouse.move(r.x+180,r.y+150);
  const scrollBefore=await stage.evaluate(el=>({x:el.scrollLeft,y:el.scrollTop}));await page.mouse.down();assert.equal(await stage.evaluate(el=>getComputedStyle(el).cursor),'grabbing');
  await page.mouse.move(r.x+140,r.y+120);await page.mouse.up();const scrollAfter=await stage.evaluate(el=>({x:el.scrollLeft,y:el.scrollTop}));
  assert.ok(Math.abs(scrollAfter.x-scrollBefore.x-40)<=1&&Math.abs(scrollAfter.y-scrollBefore.y-30)<=1);
  await page.evaluate(()=>{document.documentElement.dataset.cursorStyle='paper';document.documentElement.style.setProperty('--momo-cursor-grab','crosshair');});
  assert.equal(await stage.evaluate(el=>getComputedStyle(el).cursor),'crosshair');
  await wheel(-100000);assert.equal((await page.getByRole('button',{name:'适应窗口',exact:true}).innerText()).trim(),'800%');
  await stage.evaluate(el=>{el.scrollLeft=200;el.scrollTop=150;});await wheel(-100);
  await stage.evaluate(el=>{el.scrollLeft=600;el.scrollTop=450;});
  const expected=await stage.evaluate(el=>({x:(el.scrollLeft+el.clientWidth*.45-8)/1.1+8-el.clientWidth*.45,y:(el.scrollTop+el.clientHeight*.4-8)/1.1+8-el.clientHeight*.4}));
  await wheel(100);const actual=await stage.evaluate(el=>({x:el.scrollLeft,y:el.scrollTop}));
  assert.ok(Math.abs(expected.x-actual.x)<=1&&Math.abs(expected.y-actual.y)<=1,'到上限后平移再缩小，不能复用旧滚动位置：'+JSON.stringify({expected,actual}));
  await wheel(100000);assert.equal((await page.getByRole('button',{name:'适应窗口',exact:true}).innerText()).trim(),'25%');
 });
}finally{boardGate?.resolve();await browser?.close();await new Promise(resolve=>server.close(resolve));}
await fs.writeFile(path.join(evidenceDir,'u2-ui-results.json'),JSON.stringify(rows,null,2));console.log(rows.filter(r=>r.passed).length+'/'+rows.length+'项通过');process.exitCode=rows.every(r=>r.passed)?0:1;
`;
const file=path.join(out,'u2-ui-harness.mjs');await fs.writeFile(file,prefix+tests);
const code=await new Promise(resolve=>{const child=spawn(process.execPath,[file],{cwd:root,windowsHide:true,env:{...process.env,VECTOR_REBUILD_EVIDENCE_DIR:out},stdio:'inherit'});child.on('exit',resolve);child.on('error',e=>{console.error(e);resolve(1);});});process.exitCode=code;
