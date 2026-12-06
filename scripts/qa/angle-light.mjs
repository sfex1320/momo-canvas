import {guardPageRoutes,installBrowserCleanup} from './test-lifecycle.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]??=process.cwd()+'/work/build-cache/tmp';
const out=process.env.MOMO_QA_EVIDENCE??'docs/qa/angle-light-20261103';await fs.mkdir(out,{recursive:true});
installBrowserCleanup({browser:()=>browser});
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:1440}}),checks=[],errors=[],geometry=[],requests=[];
page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
const url=(process.env.MOMO_QA_URL??'http://[::1]:1430')+'/scripts/qa/angle-light.html';
const node=id=>page.locator(`[data-id="${id}"]`),state=id=>page.evaluate(id=>window.__sphereQA.state().find(n=>n.id===id).data,id);
const update=(id,data)=>page.evaluate(({id,data})=>window.__sphereQA.update(id,data),{id,data});
const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const center=locator=>locator.evaluate(e=>{const p=e.ownerSVGElement.createSVGPoint();p.x=p.y=0;const q=p.matrixTransform(e.getScreenCTM());return{x:q.x,y:q.y};});
const choose=async(container,label)=>{await container.locator('.pop-trigger').click();await page.locator('.pop-item').getByText(label,{exact:true}).click();};
const prompt=id=>page.evaluate(id=>window.angleLightQA.prompt(id),id);
try{
 await page.goto(url, { timeout: 120000 });await page.waitForFunction(()=>window.angleLightQA);await node('light').locator('.sphere-pad').waitFor();
 // 浏览器重放修前公式，记录背面向右拖却向左移动的数值证据。
 const before=await browser.newPage({viewport:{width:1280,height:1440}});
 await guardPageRoutes(before).route('**/src/ui/SpherePad.tsx*',async route=>{
  const r=await route.fetch(),body=await r.text();
  const replacement='const next = {az: ((d.az + dx / b.width * 300 * speed + 180) % 360 + 360) % 360 - 180, el: Math.max(-limitEl, Math.min(limitEl, d.el - dy / b.height * 180 * speed))};';
  assert.match(body,/const next = advanceSphereDrag\(d,[^;]+;/);
  await route.fulfill({response:r,body:body.replace(/const next = advanceSphereDrag\(d,[^;]+;/,replacement)});
 });
 await before.goto(url, { timeout: 120000 });const oldMark=before.locator('[data-id="camera"] .sp-mark');await oldMark.waitFor();const p0=await center(oldMark);await before.mouse.move(p0.x,p0.y);await before.mouse.down();await before.mouse.move(p0.x+20,p0.y,{steps:5});await before.mouse.up();const p1=await center(oldMark);assert.ok(p1.x<p0.x);await before.screenshot({path:`${out}/before-back-drag.png`});await fs.writeFile(`${out}/reproduction.json`,JSON.stringify({pointerDx:20,markerDx:p1.x-p0.x,method:'以修前原始公式替换 onMove 的角度增量，其他生产组件不变'},null,2));await before.close();checks.push('修前公式重放：背面向右 20px，标记确实向左');
 for(const id of ['light','camera'])for(const az of [0,150,-150,89,91,-89,-91,180])for(const el of [-30,0,id==='light'?80:59]){
  await update(id,id==='light'?{azimuth:az,elevation:el}:{preset:'custom',yaw:az,pitch:el});await settle();
  const mark=node(id).locator('.sp-mark').last(),p=await center(mark),dx=Math.abs(az)===89||Math.abs(az)===91?-Math.sign(az)*5:5,dy=el>0?5:-5;
  await page.mouse.move(p.x,p.y);await page.mouse.down();await page.mouse.move(p.x+dx,p.y+dy,{steps:4});await page.mouse.up();await settle();const q=await center(mark);
  assert.ok((q.x-p.x)*dx>=-.3&& (q.y-p.y)*dy>=-.3,`${id} ${az}/${el} 反向`);
  assert.ok(Math.hypot(q.x-p.x,q.y-p.y)<12,`${id} ${az}/${el} 跳变`);geometry.push({id,az,el,dx,dy,actualX:q.x-p.x,actualY:q.y-p.y});
  const d=await state(id),ranges=node(id).locator('input[type=range]');
  assert.ok(Math.abs(Number(await ranges.nth(id==='light'?1:0).inputValue())-(id==='light'?d.azimuth:d.yaw))<1e-5,'水平方位滑杆与数据同步');
  assert.ok(Math.abs(Number(await ranges.nth(id==='light'?2:1).inputValue())-(id==='light'?d.elevation:d.pitch))<1e-5,'垂直方位滑杆与数据同步');
 }
 checks.push('48 组真实 SVG 前/背/侧/顶拖动方向、连续性；节点与滑杆同步');
 for(const id of ['light','camera']){
  await update(id,id==='light'?{azimuth:80,elevation:0}:{preset:'custom',yaw:80,pitch:0});await settle();const mark=node(id).locator('.sp-mark').last(),p=await center(mark);
  await page.mouse.move(p.x,p.y);await page.mouse.down();await page.mouse.move(p.x+12,p.y,{steps:5});await page.mouse.move(p.x-5,p.y,{steps:5});await page.mouse.up();const d=await state(id);assert.ok((id==='light'?d.azimuth:d.yaw)>90,'侧面连续进入背面');
 }
 checks.push('相机/光源越过侧面轮廓后回拖连续进入另一半球');
 await update('camera',{preset:'custom',yaw:180,pitch:0});await update('light',{azimuth:180,elevation:0});
 const light=node('light'),camera=node('camera');
 await light.getByRole('button',{name:'新增辅助光',exact:true}).click();assert.equal((await state('light')).auxiliaryLights.length,1);
 await light.locator('.cl-details summary').click();await light.getByRole('textbox',{name:'光源名称',exact:true}).fill('烛光辅灯');
 await choose(light.locator('.cl-field').filter({has:page.locator('span', {hasText:/^属性$/})}),'烛光');
 await light.getByRole('slider',{name:'当前光源亮度',exact:true}).fill('25');
 await choose(light.locator('.cl-field').filter({has:page.locator('span',{hasText:/^光路遮挡$/})}),'局部遮挡');
 await light.getByRole('textbox',{name:'光路遮挡物',exact:true}).fill('百叶窗');
 assert.match(await prompt('light'),/二级辅助光「烛光辅灯」/);assert.match(await prompt('light'),/烛光.*局部遮挡.*百叶窗/s);
 const aux1=(await state('light')).auxiliaryLights[0].id;
 await light.getByRole('button',{name:'新增辅助光',exact:true}).click();await light.getByRole('textbox',{name:'光源名称',exact:true}).fill('反光板');
 await choose(light.locator('.cl-field').filter({has:page.locator('span',{hasText:/^属性$/})}),'反光板反光');
 await light.getByRole('button',{name:'光源上移',exact:true}).click();assert.equal((await state('light')).auxiliaryLights[1].id,aux1);
 assert.match(await prompt('light'),/二级辅助光「反光板」/);assert.match(await prompt('light'),/三级辅助光「烛光辅灯」/);
 await light.getByRole('button',{name:'光源下移',exact:true}).click();assert.equal((await state('light')).auxiliaryLights[0].id,aux1);
 await light.locator('.cl-source-actions [role=switch]').click();assert.ok(!(await prompt('light')).includes('反光板反光'));await light.locator('.cl-source-actions [role=switch]').click();
 // 不先选列表，直接抓另一光源，确认修改归属到被抓的标记。
 const auxMark=light.locator(`.sp-mark[data-source-id="${aux1}"]`),ap=await center(auxMark),old=(await state('light')).auxiliaryLights[0];await page.mouse.move(ap.x,ap.y);await page.mouse.down();await page.mouse.move(ap.x+8,ap.y+5,{steps:4});await page.mouse.up();const moved=(await state('light')).auxiliaryLights[0];assert.notEqual(moved.azimuth,old.azimuth);
 assert.equal(await light.getByRole('textbox',{name:'光源名称',exact:true}).inputValue(),'烛光辅灯');checks.push('新增/命名/属性/亮度/光路遮挡/排序/关闭和直接拖动其他辅助光均生效');
 await light.getByRole('button',{name:'新增辅助光',exact:true}).click();await light.getByRole('button',{name:'新增辅助光',exact:true}).click();assert.equal((await state('light')).auxiliaryLights.length,4);assert.equal(await light.getByRole('button',{name:'新增辅助光',exact:true}).isDisabled(),true);await light.getByRole('button',{name:'删除光源',exact:true}).click();assert.equal((await state('light')).auxiliaryLights.length,3);assert.equal(await light.getByRole('button',{name:'新增辅助光',exact:true}).isDisabled(),false);checks.push('最多 4 个辅助光，删除后恢复新增，主光始终保留');
 await camera.locator('.cl-details summary').click();await choose(camera.locator('.cl-field').first(),'轻微');await choose(camera.locator('.cl-field').nth(1),'玻璃反光');assert.match(await prompt('camera'),/相机与主体之间加入轻微遮挡（玻璃反光）/);await choose(camera.locator('.cl-field').first(),'明显');assert.match(await prompt('camera'),/明显遮挡/);checks.push('相机轻微/明显遮挡与类型进入实时提示词');
 await light.locator('.cl-source-list').getByRole('button',{name:'2 · 二级',exact:true}).click();
 for(const theme of ['light','dark','black'])for(const width of [1024,1280,1440]){
  await page.setViewportSize({width,height:1440});await page.evaluate(t=>window.__sphereQA.theme(t),theme);await settle();
  const layout=await page.locator('.cl-lights,.cl-details,.cl-fields,.cl-field').evaluateAll(els=>els.map(e=>({width:e.clientWidth,scroll:e.scrollWidth})));assert.ok(layout.every(l=>l.scroll<=l.width+2),JSON.stringify(layout));
  await page.screenshot({path:`${out}/${theme}-${width}.png`,fullPage:true,animations:'disabled'});
 }
 checks.push('三主题 × 1024/1280/1440 截图与表单无溢出');
 // 同一生产 runner/适配器，拦截 HTTP；核对预览、真正提交与下游提示词一致。
 await guardPageRoutes(page).route('**/__qa_angle_light/**',async route=>{
  const req=route.request();if(req.method()==='OPTIONS'){await route.fulfill({status:204});return;}
  const body=req.postData()??'',match=body.match(/name="prompt"\r?\n\r?\n([\s\S]*?)\r?\n--/);let p=match?.[1];if(!p){try{p=JSON.parse(body).prompt;}catch{}}
  // multipart/form-data 按协议把字段中的 LF 序列化为 CRLF，比较时只归一化换行。
  requests.push({url:req.url(),prompt:p?.replace(/\r\n/g,'\n')});const src=await page.evaluate(()=>window.angleLightQA.source);await route.fulfill({json:{data:[{b64_json:src.split(',')[1]}]}});
 });
 for(const id of ['light','camera']){const expected=await prompt(id);await page.evaluate(id=>window.angleLightQA.run(id),id);assert.equal((await state(id)).status,'done');assert.equal(requests[requests.length-1].prompt,expected);}
 await page.evaluate(()=>window.angleLightQA.downstream());for(const id of ['light','camera']){const output=await page.evaluate(id=>window.angleLightQA.output(id),id);assert.ok(output.includes(await prompt(id)));}
 assert.equal(await page.evaluate(()=>Object.keys(window.angleLightQA.runControl.useRunTasks.getState().tasks).length),0);checks.push('真实 runner → 图生图 HTTP 提示词逐字等于预览；下游文本输出同源；运行登记完成清除（全部响应隔离）');
 assert.deepEqual(errors,[]);checks.push('无浏览器异常');
}finally{await fs.writeFile(`${out}/browser-results.json`,JSON.stringify({checks,geometry,requests,errors},null,2));await browser.close();}
console.log(JSON.stringify(checks,null,2));
