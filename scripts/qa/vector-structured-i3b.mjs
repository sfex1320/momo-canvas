/** I3b：隔离来源的真实React面板/草稿/runner/Worker，无Tauri、无宿主应用启动。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {loadInput} from '../test-vector-structured-parity.mjs';
const root=process.cwd(),tmp=path.resolve('work/build-cache/tmp/vr-i3b-ui'),out=path.resolve('work/build-cache/vr-i3b-shots');
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=path.resolve('work/build-cache/tmp');
await fs.mkdir(tmp,{recursive:true});await fs.mkdir(out,{recursive:true});if(process.env.VECTOR_I3B_REOPEN_ONLY)await fs.copyFile(path.join(out,'corrected-draft.json'),path.join(tmp,'saved-draft.json'));
const input=await loadInput('画板 1',{corrections:false});
await fs.writeFile(path.join(tmp,'masks.json'),JSON.stringify(input.masks.map(m=>({...m,mask:Buffer.from(m.mask).toString('base64')}))));
await fs.writeFile(path.join(tmp,'index.html'),'<meta charset="utf-8"><div id="root"></div><script type="module" src="./harness.tsx"></script>');
await fs.writeFile(path.join(tmp,'harness.tsx'),`
import React from 'react';import {createRoot} from 'react-dom/client';
import {VectorRebuildEditor} from '/src/modules/canvas/VectorRebuildPanel';
import {useBoard} from '/src/core/stores/boardStore';
import {asVectorRebuildDraft} from '/src/core/vectorRebuild/draft';
import {runVectorRebuild,cancelVectorRebuild} from '/src/core/vectorRebuild/runner';
import '/src/styles/theme.css';import '/src/styles/base.css';
const src='/转矢量测试/画板 1.png',node={id:'i3b-node',type:'image',position:{x:0,y:0},data:{src,rev:1,status:'idle'}};
useBoard.setState({activeId:'i3b-board',loaded:true,boards:{'i3b-board':{meta:{id:'i3b-board',name:'I3b隔离验收',updatedAt:Date.now()},nodes:[node],edges:[]}},nodes:[node],edges:[]});
let masks=await fetch('./masks.json').then(r=>r.json()).then(rows=>rows.map(m=>({...m,mask:Uint8Array.from(atob(m.mask),c=>c.charCodeAt(0))})));let root=createRoot(document.getElementById('root'));const mount=()=>root.render(<VectorRebuildEditor nodeId="i3b-node" partMasks={masks}/>);
window.loadSaved=async()=>{root.unmount();const d=asVectorRebuildDraft(await fetch('./saved-draft.json').then(r=>r.json()));if(!d)throw Error('回开失败');const n=useBoard.getState().nodes[0];useBoard.setState({nodes:[{...n,data:{...n.data,vectorRebuild:d}}]});root=createRoot(document.getElementById('root'));mount();};
window.getDraft=()=>useBoard.getState().nodes[0].data.vectorRebuild;
window.reopen=()=>{root.unmount();const d=asVectorRebuildDraft(JSON.parse(JSON.stringify(window.getDraft())));if(!d)throw Error('回开失败');const n=useBoard.getState().nodes[0];useBoard.setState({nodes:[{...n,data:{...n.data,vectorRebuild:d}}]});root=createRoot(document.getElementById('root'));mount();};
window.useMasks=async()=>{const encoded=await fetch('./masks.json').then(r=>r.json());masks=encoded.map(m=>({...m,mask:Uint8Array.from(atob(m.mask),c=>c.charCodeAt(0))}));mount();};
window.guardTests=async()=>{
 const before=window.getDraft(),status=[];
 const canceled=runVectorRebuild(before,p=>{if(p.includes('主色'))cancelVectorRebuild(window.getDraft());});status.push((await canceled).execution);
 const job=runVectorRebuild(window.getDraft(),p=>{if(p.includes('主色')){const node=useBoard.getState().nodes[0];useBoard.setState({nodes:[{...node,data:{...node.data,rev:2}}]});}});status.push((await job).execution);return status;
};
mount();window.ready=true;
`);
const server=await createServer({configFile:false,root,plugins:[react({include:/\.(jsx|tsx)$/})],cacheDir:path.join(tmp,'vite-cache'),server:{host:'127.0.0.1',port:0,watch:null},optimizeDeps:{entries:[path.join(tmp,'index.html')]}});
await server.listen();console.log('隔离Vite已就绪');
const {chromium}=createRequire('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/placeholder.js')('playwright');
let browser;
try{
 browser=await chromium.launchPersistentContext(path.join(tmp,'chrome-profile'),{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,viewport:{width:1640,height:1100},downloadsPath:path.join(tmp,'downloads'),args:['--disk-cache-dir='+path.join(tmp,'chrome-cache')],env:process.env});
 const page=await browser.newPage(),errors=[];page.setDefaultTimeout(30000);page.on('pageerror',e=>{errors.push(String(e));console.log('PAGEERROR',String(e));});
 page.on('console',m=>{if(m.type()==='error')console.log('browser:',m.text().slice(0,300));});
 await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/work/build-cache/tmp/vr-i3b-ui/index.html',{waitUntil:'commit',timeout:120000});
 await page.waitForSelector('[data-vr-engine="structured-redraw"]',{timeout:120000});
 const candidate=()=>page.evaluate(()=>{const d=window.getDraft();return d.candidates.find(c=>c.id===d.selectedCandidateId);});
 const screenshot=async(name)=>{for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.screenshot({path:path.join(out,`${theme}-${name}.png`)});}};
 if(process.env.VECTOR_I3B_REOPEN_ONLY){
  await page.evaluate(()=>window.loadSaved());await page.locator('[data-vr-structured-stage]').waitFor();const final=await candidate();
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'导出 SVG',exact:true}).click();await(await download).saveAs(path.join(out,'corrected.svg'));assert.equal(await fs.readFile(path.join(out,'corrected.svg'),'utf8'),final.svg);
  const md=page.waitForEvent('download');await page.getByRole('button',{name:'导出绘制说明（Markdown）',exact:true}).click();await(await md).saveAs(path.join(out,'绘制说明.md'));assert.match(await fs.readFile(path.join(out,'绘制说明.md'),'utf8'),/<details>/);
  await fs.writeFile(path.join(out,'reopen-report.json'),JSON.stringify({actualUiExport:true,svgByteEqual:true,markdownHiddenFolded:true,errors}));console.log('PASS：最新面板回开、SVG逐字节相同、Markdown不可见补全默认折叠');
 }else{
 assert.equal((await page.evaluate(()=>window.getDraft())).config.engine,'structured-redraw');
 await screenshot('mode-default');
 await page.locator('[data-vr-step="3"] > summary').click();await page.locator('[data-vr-run]').click();
 await page.waitForFunction(()=>window.getDraft()?.execution!=='running',{timeout:240000});
 let d=await page.evaluate(()=>window.getDraft());assert.equal(d.execution,'done',d.error);let c=await candidate();
 await fs.writeFile(path.join(out,'before-draft.json'),JSON.stringify(d));
 assert.equal(new Set(c.structured.parts.map(p=>p.name)).size,c.structured.parts.length);
 const hand=c.structured.parts.find(p=>p.name==='手（右）'),leg=c.structured.parts.find(p=>p.id==='part-leg-1'),sock=c.structured.parts.find(p=>p.id==='part-sock-1'),leg2=c.structured.parts.find(p=>p.id==='part-leg-2'),sock2=c.structured.parts.find(p=>p.id==='part-sock-2'),shoe=c.structured.parts.find(p=>p.id==='part-shoe-2');assert.ok(hand&&shoe);
 const row=id=>page.locator(`[data-vr-part="${id}"]`),select=id=>row(id).locator('.vr-part-name').click();
 await screenshot('layers');await select(hand.id);await screenshot('layers-disambiguated');await page.getByRole('button',{name:'显示锚点',exact:true}).click();
 await page.waitForFunction(()=>document.querySelectorAll('[data-vr-anchor-label]').length>0);
 await page.locator('[data-vr-instructions] > details').first().evaluate(el=>{el.open=true;el.scrollIntoView({block:'end'});});
 console.log('LOCATE',await page.locator('.vr-stage').evaluate(el=>({left:el.scrollLeft,top:el.scrollTop,sw:el.scrollWidth,sh:el.scrollHeight,w:el.clientWidth,h:el.clientHeight})));await screenshot('hand-located-anchors');
 const labels=await page.locator('[data-vr-anchor-label="auto"]').count();assert.ok(labels>0);
 const first=page.locator('[data-vr-anchor]').first();await first.dispatchEvent('pointerover');assert.match(await page.locator('[data-vr-anchor-label="hover"]').textContent(),/P\d+ · (平滑点|转角)/);await first.dispatchEvent('pointerout');
 if(await page.locator('[data-vr-hidden-paths]').count())assert.equal(await page.locator('[data-vr-hidden-paths]').getAttribute('open'),null);await screenshot('instructions');
 // 固定300%与相同滚动位置，前后均用完整黑线/白面绘制，不淡化其它部件。
 await page.getByRole('button',{name:'显示锚点',exact:true}).click();await page.getByRole('button',{name:'适应窗口',exact:true}).click();
 const focus=await page.locator(`[data-vr-paint-part="${hand.id}"]`).evaluate(el=>{const b=el.getBBox(),p=new DOMPoint(b.x+b.width/2,b.y+b.height/2).matrixTransform(el.getScreenCTM());return {x:p.x,y:p.y};});
 await page.mouse.move(focus.x,focus.y);await page.mouse.wheel(0,-100*Math.log(3)/Math.log(1.1));
 await page.waitForFunction(()=>document.querySelector('[aria-label="适应窗口"]').textContent==='300%');
 await page.getByRole('button',{name:'抓手工具',exact:true}).click().catch(async()=>{await page.getByRole('button',{name:/抓手工具/}).click();});
 const stage=await page.locator('.vr-stage').boundingBox();const center={x:stage.x+stage.width/2,y:stage.y+stage.height/2};
 const handAt=await page.locator(`[data-vr-paint-part="${hand.id}"]`).evaluate(el=>{const b=el.getBBox(),p=new DOMPoint(b.x+b.width/2,b.y+b.height/2).matrixTransform(el.getScreenCTM());return {x:p.x,y:p.y};});
 // 以当前可见舞台中心拖动抓手，同一位移把手中心移向舞台中心。
 await page.mouse.move(center.x,center.y);await page.mouse.down();await page.mouse.move(center.x+center.x-handAt.x,center.y+center.y-handAt.y,{steps:8});await page.mouse.up();
 await page.getByRole('button',{name:'移动工具',exact:true}).click();await screenshot('before-300-anchors-off');
 const hit=await page.evaluate(id=>{const stage=document.querySelector('.vr-stage').getBoundingClientRect();for(let y=stage.top+12;y<stage.bottom-12;y+=3)for(let x=stage.left+12;x<stage.right-12;x+=3){const el=document.elementFromPoint(x,y);if(el?.getAttribute('data-vr-part-path')===id)return {x,y};}throw Error('找不到手部命中点');},hand.id);
 await page.mouse.move(hit.x,hit.y);await page.mouse.down();await page.mouse.move(hit.x+38,hit.y+26,{steps:10});await page.mouse.up();
 await page.waitForFunction(id=>window.getDraft().candidates.find(c=>c.id===window.getDraft().selectedCandidateId).structured.offsets[id],hand.id);await page.waitForFunction(()=>!document.querySelector('[aria-label="撤销部件调整"]').disabled);
 await screenshot('after-300-anchors-off');await fs.writeFile(path.join(out,'moved-draft.json'),JSON.stringify(await page.evaluate(()=>window.getDraft())));
 // 锚点切换会自动定位；随后恢复300%和同一区域的滚动坐标用于同屏核查。
 const scroll=await page.locator('.vr-stage').evaluate(el=>({left:el.scrollLeft,top:el.scrollTop}));
 await page.getByRole('button',{name:'显示锚点',exact:true}).click();await page.getByRole('button',{name:'适应窗口',exact:true}).click();await page.mouse.move(center.x,center.y);await page.mouse.wheel(0,-100*Math.log(3)/Math.log(1.1));await page.waitForFunction(()=>document.querySelector('[aria-label="适应窗口"]').textContent==='300%');await page.locator('.vr-stage').evaluate((el,s)=>{el.scrollLeft=s.left;el.scrollTop=s.top;},scroll);
 await screenshot('after-300-anchors-on');
 await page.keyboard.press('Control+z');await page.waitForFunction(id=>!window.getDraft().candidates.find(c=>c.id===window.getDraft().selectedCandidateId).structured.offsets[id],hand.id);await page.waitForFunction(()=>!document.querySelector('[aria-label="重做部件调整"]').disabled);await screenshot('before-300-anchors-on');
 await page.keyboard.press('Control+y');await page.waitForFunction(id=>window.getDraft().candidates.find(c=>c.id===window.getDraft().selectedCandidateId).structured.offsets[id],hand.id);
 await page.waitForFunction(()=>!document.querySelector('[aria-label="撤销部件调整"]').disabled);
 await row(hand.id).locator('.vr-part-name').dblclick();let rename=page.getByRole('textbox',{name:'部件名称',exact:true});await rename.fill('取消此名称');await rename.press('Escape');assert.equal(await page.getByRole('dialog',{name:'矢量重建',exact:true}).count(),1);assert.equal((await candidate()).structured.parts.find(p=>p.id===hand.id).name,hand.name);await row(hand.id).locator('.vr-part-name').dblclick();rename=page.getByRole('textbox',{name:'部件名称',exact:true});await rename.fill('右侧握拳');await rename.press('Enter');await page.waitForFunction(()=>window.getDraft().candidates.find(c=>c.id===window.getDraft().selectedCandidateId).structured.parts.some(p=>p.name==='右侧握拳'));await page.waitForFunction(()=>!document.querySelector('[aria-label="撤销部件调整"]').disabled);
 const beforeZ=(await candidate()).structured.parts.find(p=>p.id===hand.id).z;await row(hand.id).getByRole('button',{name:'上移右侧握拳',exact:true}).click();await page.waitForFunction(({id,z})=>window.getDraft().candidates.find(c=>c.id===window.getDraft().selectedCandidateId).structured.parts.find(p=>p.id===id).z>z,{id:hand.id,z:beforeZ});await page.waitForFunction(()=>!document.querySelector('[aria-label="撤销部件调整"]').disabled);await screenshot('renamed-reordered');
 await page.getByRole('button',{name:'撤销部件调整',exact:true}).click();await page.waitForFunction(({id,z})=>window.getDraft().candidates.find(c=>c.id===window.getDraft().selectedCandidateId).structured.parts.find(p=>p.id===id).z===z,{id:hand.id,z:beforeZ});await page.waitForFunction(()=>!document.querySelector('[aria-label="重做部件调整"]').disabled);await page.keyboard.press('Control+y');await page.waitForFunction(()=>!document.querySelector('[aria-label="撤销部件调整"]').disabled);
 const saved=await candidate();await page.evaluate(()=>window.reopen());await page.locator('[data-vr-structured-stage]').waitFor();assert.equal((await candidate()).svg,saved.svg);assert.ok((await candidate()).structured.parts.some(p=>p.name==='右侧握拳'));
 await fs.writeFile(path.join(out,'edited.svg'),saved.svg);
 // 通过真实拖线及带图标PopSelect重现I1b两侧踝口校对。直线延长与fixture完全共线。
 await page.locator('[data-vr-corrections]').evaluate(el=>{el.open=true;el.scrollIntoView({block:'end'});});await page.getByRole('button',{name:'适应窗口',exact:true}).click();
 async function draw(kind,start,end){await page.getByRole('button',{name:kind==='ownershipLine'?'画分界线':'框选鞋带区域',exact:true}).click();const box=await page.locator('[data-vr-correction-stage]').boundingBox();const w=c.width,h=c.height;await page.mouse.move(box.x+start[0]/w*box.width,box.y+start[1]/h*box.height);await page.mouse.down();await page.mouse.move(box.x+end[0]/w*box.width,box.y+end[1]/h*box.height,{steps:8});await page.mouse.up();await page.locator('[data-vr-correction-choice]').waitFor();}
 async function choose(label,name){const trigger=page.locator('[data-vr-correction-choice] label').filter({hasText:new RegExp('^'+label)}).locator('button').first();await trigger.click();if(label==='部件 A')await screenshot('correction-part-options');await page.locator('.pop-layer').getByText(name,{exact:true}).click();}
 for(const [a,b,start,end] of [[leg2,sock2,[99,654],[399,554]],[leg,sock,[300,640],[520,530]]]){
  await draw('ownershipLine',start,end);await choose('部件 A',a.name);await choose('部件 B',b.name);await choose('A 所在侧','右侧（起点→终点）');await screenshot('correction-line-'+a.id);await page.getByRole('button',{name:'保存这条校对',exact:true}).click();
 }
 await draw('laceRegion',[414,628],[490,653]);await choose('所属鞋',shoe.name);await screenshot('correction-lace-box');await page.getByRole('button',{name:'保存这条校对',exact:true}).click();
 await page.waitForFunction(()=>window.getDraft().structureCorrections?.length===3);await page.evaluate(()=>window.reopen());await page.locator('[data-vr-corrections]').evaluate(el=>{el.open=true;el.scrollIntoView({block:'end'});});assert.equal((await page.evaluate(()=>window.getDraft())).structureCorrections.length,3);
 await page.getByRole('button',{name:'按校对重新生成',exact:true}).click();await page.waitForFunction(()=>window.getDraft()?.execution!=='running',{timeout:240000});d=await page.evaluate(()=>window.getDraft());assert.equal(d.execution,'done',d.error);const corrected=await candidate();assert.equal(corrected.structured.corrections.length,3);assert.notEqual(corrected.svg,c.svg);assert.ok(corrected.structured.metrics.shoelaces<c.structured.metrics.shoelaces);const fixture=JSON.parse(await fs.readFile(path.join(root,'work/build-cache/vector-structured/画板 1-result.json'),'utf8'));assert.equal(corrected.structured.metrics.shoelaces,fixture.metrics.shoelaceStrokes);assert.deepEqual(corrected.structured.parts.map(p=>[p.id,p.anchors]),fixture.parts.map(p=>[p.id,p.anchors]),'真实UI校正须复现I1b fixture的每个部件点数');
 await page.locator('[data-vr-correction-count]').waitFor();await screenshot('corrected-result');await fs.writeFile(path.join(out,'corrected-draft.json'),JSON.stringify(d));
 // 保存/回开/真实下载同一候选，SVG和Markdown中的名称同源。
 const final=await candidate();await page.evaluate(()=>window.reopen());await page.locator('[data-vr-structured-stage]').waitFor();assert.equal((await candidate()).svg,final.svg);
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'导出 SVG',exact:true}).click();await(await download).saveAs(path.join(out,'corrected.svg'));
 const md=page.waitForEvent('download');await page.getByRole('button',{name:'导出绘制说明（Markdown）',exact:true}).click();await(await md).saveAs(path.join(out,'绘制说明.md'));
 assert.deepEqual(errors,[]);const report={realWorker:true,defaultEngine:true,disambiguated:true,anchorLabels:labels,zoom300:true,move:true,rename:true,reorder:true,undoRedo:true,persistence:true,uiCorrections:3,fixtureGeometryEqual:true,laceBefore:c.structured.metrics.shoelaces,laceAfter:corrected.structured.metrics.shoelaces,errors};await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}}catch(error){console.log('FAILURE',String(error));await fs.writeFile(path.join(out,'failure-draft.json'),JSON.stringify(await browser.pages().at(-1).evaluate(()=>window.getDraft()).catch(()=>null)));throw error;}finally{await browser?.close();await server.close();}
