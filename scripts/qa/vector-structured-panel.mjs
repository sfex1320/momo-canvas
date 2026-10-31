/** I3a：隔离来源的真实React面板/草稿/runner/Worker，无Tauri、无宿主应用启动。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {loadInput} from '../test-vector-structured-parity.mjs';
const root=process.cwd(),tmp=path.resolve('work/build-cache/tmp/vr-i3a-ui'),out=path.resolve('work/build-cache/vr-i3a-shots');
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=path.resolve('work/build-cache/tmp');
await fs.mkdir(tmp,{recursive:true});await fs.mkdir(out,{recursive:true});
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
const src='/转矢量测试/画板 1.png',node={id:'i3a-node',type:'image',position:{x:0,y:0},data:{src,rev:1,status:'idle'}};
useBoard.setState({activeId:'i3a-board',loaded:true,boards:{'i3a-board':{meta:{id:'i3a-board',name:'I3a隔离验收',updatedAt:Date.now()},nodes:[node],edges:[]}},nodes:[node],edges:[]});
let masks;let root=createRoot(document.getElementById('root'));const mount=()=>root.render(<VectorRebuildEditor nodeId="i3a-node" partMasks={masks}/>);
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
 browser=await chromium.launchPersistentContext(path.join(tmp,'chrome-profile'),{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,viewport:{width:1500,height:1050},downloadsPath:path.join(tmp,'downloads'),args:['--disk-cache-dir='+path.join(tmp,'chrome-cache')],env:process.env});
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(String(e)));
 page.on('console',m=>{if(m.type()==='error')console.log('browser:',m.text().slice(0,200));});
 const address=server.httpServer.address();await page.goto('http://127.0.0.1:'+address.port+'/work/build-cache/tmp/vr-i3a-ui/index.html',{waitUntil:'commit',timeout:120000});
 console.log('Chrome已连接');await page.waitForSelector('[data-vr-engine="structured-redraw"]',{timeout:120000});
 for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.screenshot({path:path.join(out,theme+'-mode.png')});}
 await page.locator('[data-vr-engine="structured-redraw"]').click();
 await page.getByRole('button',{name:'下一步：生成并检查 →'}).click();
 await page.locator('[data-vr-run]').click();
 await page.waitForFunction(()=>window.getDraft()?.execution!=='running',{timeout:180000});
 let d=await page.evaluate(()=>window.getDraft());assert.equal(d.execution,'done',d.error);assert.ok(d.candidates[0].structured.parts.every(p=>!p.semantic));
 await fs.writeFile(path.join(out,'geometric-draft.json'),JSON.stringify(d));console.log('PASS：画板1无掩码真实面板→Worker→候选完整流程');
 // 只读既有掩码作为 I2 预留接口输入；不冒充本轮自动检测，无人工校对。
 await page.evaluate(()=>window.useMasks());await page.locator('[data-vr-run]').click();
 await page.waitForFunction(()=>window.getDraft()?.execution!=='running',{timeout:180000});
 d=await page.evaluate(()=>window.getDraft());assert.equal(d.execution,'done',d.error);
 await fs.writeFile(path.join(out,'masked-draft.json'),JSON.stringify(d));const candidate=d.candidates.find(c=>c.id===d.selectedCandidateId);assert.ok(candidate.structured.parts.some(p=>p.name==='手'));
 const hand=candidate.structured.parts.find(p=>p.name==='手'),lace=candidate.structured.parts.find(p=>p.paths.some(p=>p.role==='lace'));assert.ok(lace);
 for(const theme of ['light','dark','black']){
  await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.screenshot({path:path.join(out,theme+'-results.png')});
  await page.locator('[data-vr-part="'+hand.id+'"] .vr-part-name').click();
  const anchors=page.getByRole('button',{name:'显示锚点'});if(await anchors.getAttribute('aria-pressed')!=='true')await anchors.click();
  await page.locator('[data-vr-instructions] > details').first().evaluate(el=>el.open=true);await page.locator('[data-vr-instructions]').evaluate(el=>el.scrollIntoView({block:'end'}));
  await page.screenshot({path:path.join(out,theme+'-hand-anchors.png')});
  await page.locator('[data-vr-laces="'+lace.id+'"]').evaluate(el=>{el.open=true;el.scrollIntoView({block:'nearest'});});
  await page.screenshot({path:path.join(out,theme+'-laces.png')});
 }
 // 选中联动、显隐不污染SVG，缩放后实际DOM屏幕坐标误差。
 const beforeSvg=await page.evaluate(()=>{const d=window.getDraft();return d.candidates.find(c=>c.id===d.selectedCandidateId).svg;});
 await page.locator('[data-vr-part="'+hand.id+'"] .icon-btn').click();assert.equal(await page.locator('[data-vr-paint-part="'+hand.id+'"]').count(),0);assert.equal(await page.evaluate(()=>{const d=window.getDraft();return d.candidates.find(c=>c.id===d.selectedCandidateId).svg;}),beforeSvg);
 await page.locator('[data-vr-part="'+hand.id+'"] .icon-btn').click();
 const zoom=page.getByRole('button',{name:'放大',exact:true});await zoom.click();
 const error=await page.locator('[data-vr-anchor]').first().evaluate(el=>{const svg=el.ownerSVGElement,shape=el.querySelector(':scope > circle,:scope > rect'),pt=new DOMPoint(Number(el.dataset.x),Number(el.dataset.y)).matrixTransform(el.getScreenCTM()),r=shape.getBoundingClientRect();return Math.hypot(pt.x-(r.x+r.width/2),pt.y-(r.y+r.height/2));});assert.ok(error<=.5,'锚点屏幕误差 '+error);
 await page.locator('[data-vr-part-path="'+lace.id+'"]').first().dispatchEvent('pointerdown',{button:0});assert.equal(await page.locator('[data-vr-part="'+lace.id+'"] .vr-part-name').getAttribute('aria-pressed'),'true');await page.locator('[data-vr-part="'+hand.id+'"] .vr-part-name').click();
 await page.getByRole('button',{name:'移动工具',exact:true}).click();
 const paint=page.locator('[data-vr-part-path="'+hand.id+'"]').first();
 const point=await paint.evaluate(el=>{const b=el.getBBox(),s=el.ownerSVGElement;const p=new DOMPoint(b.x+b.width/2,b.y+b.height/2).matrixTransform(el.getScreenCTM());return {x:p.x,y:p.y};});
 // 中心可能在孔洞中；选择paint上的实际可命中点。
 const hit=await page.evaluate(({id,point})=>{for(let y=point.y-60;y<point.y+60;y+=2)for(let x=point.x-60;x<point.x+60;x+=2){const el=document.elementFromPoint(x,y);if(el?.getAttribute('data-vr-part-path')===id)return {x,y};}throw Error('找不到手部命中点');},{id:hand.id,point});
 await page.mouse.move(hit.x,hit.y);await page.mouse.down();await page.mouse.move(hit.x+28,hit.y+12,{steps:8});await page.mouse.up();
 await page.waitForFunction(id=>window.getDraft().candidates.find(c=>c.id===window.getDraft().selectedCandidateId).structured.offsets[id],hand.id);
 await page.getByText('已手动调整',{exact:true}).waitFor();
 for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.screenshot({path:path.join(out,theme+'-moved.png')});}
 await page.waitForFunction(()=>!document.querySelector('[aria-label="撤销部件移动"]').disabled);
 await page.keyboard.press('Control+z');await page.waitForFunction(id=>!window.getDraft().candidates.find(c=>c.id===window.getDraft().selectedCandidateId).structured.offsets[id],hand.id);
 await page.waitForFunction(()=>!document.querySelector('[aria-label="重做部件移动"]').disabled);await page.keyboard.press('Control+y');
 await page.waitForFunction(id=>window.getDraft().candidates.find(c=>c.id===window.getDraft().selectedCandidateId).structured.offsets[id],hand.id);
 await page.waitForFunction(()=>!document.querySelector('[aria-label="撤销部件移动"]').disabled);
 const moved=await page.evaluate(()=>{const d=window.getDraft();return d.candidates.find(c=>c.id===d.selectedCandidateId).svg;});assert.notEqual(moved,beforeSvg);
 await page.evaluate(()=>window.reopen());await page.locator('[data-vr-structured-stage]').waitFor();
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'导出 SVG',exact:true}).click();const saved=await download;const exportPath=path.join(out,'reopened.svg');await saved.saveAs(exportPath);assert.equal(await fs.readFile(exportPath,'utf8'),moved);
 const mdDownload=page.waitForEvent('download');await page.getByRole('button',{name:'导出绘制说明（Markdown）'}).click();await (await mdDownload).saveAs(path.join(out,'绘制说明.md'));
 assert.deepEqual(await page.evaluate(()=>window.guardTests()),['canceled','interrupted']);
 assert.deepEqual(errors,[]);
 const report={realWorker:true,noMasks:true,masks:'只读既有标注，非I2自动识别',parts:candidate.structured.parts.length,anchors:candidate.structured.metrics.anchors,laceStrokes:candidate.structured.metrics.shoelaces,anchorScreenError:error,roundtripByteIdentical:true,undoRedo:true,sourceGuard:true,cancel:true,errors};await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await browser?.close();await server.close();}
