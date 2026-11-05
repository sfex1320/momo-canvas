/** I3b：隔离来源的真实React面板/草稿/runner/Worker，无Tauri、无宿主应用启动。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {loadInput} from '../test-vector-structured-parity.mjs';
const root=process.cwd(),tmp=path.resolve('work/build-cache/tmp/vr-m2-ui'),out=path.resolve('work/build-cache/vr-m2-shots');
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=path.resolve('work/build-cache/tmp');
await fs.mkdir(tmp,{recursive:true});await fs.mkdir(out,{recursive:true});if(process.env.VECTOR_I3B_REOPEN_ONLY)await fs.copyFile(path.join(out,'corrected-draft.json'),path.join(tmp,'saved-draft.json'));
const input=await loadInput('画板 1',{corrections:false});
await fs.copyFile(path.resolve('work/build-cache/tmp/m1-base.json'),path.join(tmp,'base.json'));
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
const {createVectorRebuildDraft}=await import('/src/core/vectorRebuild/draft');
const data=await fetch('./base.json').then(r=>r.json()),sourceBytes=new Uint8Array(await fetch(src).then(r=>r.arrayBuffer())),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',sourceBytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
const source={src,hash,width:data.base.plan.width,height:data.base.plan.height,revision:1},draft=createVectorRebuildDraft({nodeId:node.id,boardId:'i3b-board',probe:source});
const {structuredSvg}=await import('/src/core/vectorRebuild/structuredCandidate');
const {startStructuredRedraw}=await import('/src/core/vectorRebuild/structured/client');
const {createOffscreenRasterBackend}=await import('/src/core/vectorRebuild/structured/backend');
const {compactStructuredResult}=await import('/src/core/vectorRebuild/structuredCandidate');const {createReplay}=await import('/src/core/vectorRebuild/structured/refit');
const pixels=await createOffscreenRasterBackend().decode(sourceBytes),result=await startStructuredRedraw({...pixels,masks,structureCorrections:data.candidate.corrections,options:data.candidate.options},{candidateId:'m1-board1'}).promise;
const structured=compactStructuredResult(result,1);structured.replay=await createReplay(result,masks);
const candidate={id:'m1-board1',engine:'structured-redraw',engineVersion:'m1',svg:structuredSvg(structured,source.width,source.height),structured,width:source.width,height:source.height,preview:src,previewHash:hash,elapsedMs:data.base.timings.total,objects:[],objectsTruncated:false,quality:{status:'NEEDS_REVIEW',profile:'structured-redraw',issues:[]}};
const n=useBoard.getState().nodes[0];useBoard.setState({nodes:[{...n,data:{...n.data,vectorRebuild:{...draft,candidates:[candidate],selectedCandidateId:candidate.id,execution:'done'}}}]});
window.benchmark=async()=>{const {startRefitParts}=await import('/src/core/vectorRebuild/structured/client');const rows=[];
 await startStructuredRedraw({...pixels,masks,structureCorrections:structured.corrections,options:structured.options},{candidateId:'m1-bench'}).promise;
 for(const name of ['手（右）','鞋（左）','文字','全部']){const ids=name==='全部'?structured.parts:structured.parts.filter(p=>p.name===name),patch=Object.fromEntries(ids.map(p=>[p.id,{tolerance:3,smoothing:100}]));const sessionId=name==='全部'?'m1-bench-all':'m1-bench';if(name==='全部')await startStructuredRedraw({...pixels,masks,structureCorrections:structured.corrections,options:structured.options},{candidateId:sessionId}).promise;const started=performance.now(),r=await startRefitParts(sessionId,structured,patch,{recover:async()=>pixels}).promise;rows.push({name,elapsedMs:r.elapsedMs,wallMs:performance.now()-started});}return rows;};
mount();window.ready=true;
`);
const server=await createServer({configFile:false,root,plugins:[react({include:/\.(jsx|tsx)$/})],cacheDir:path.join(tmp,'vite-cache'),server:{host:'127.0.0.1',port:0,watch:null},optimizeDeps:{entries:[path.join(tmp,'index.html')]}});
await server.listen();console.log('隔离Vite已就绪');
const {chromium}=createRequire('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/placeholder.js')('playwright');
let browser,page;
try{
 browser=await chromium.launchPersistentContext(path.join(tmp,'chrome-profile-v2'),{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,viewport:{width:1700,height:1100},downloadsPath:path.join(tmp,'downloads'),args:['--disk-cache-dir='+path.join(tmp,'chrome-cache')],env:process.env});
 page=await browser.newPage();const errors=[];page.setDefaultTimeout(120000);page.on('pageerror',e=>{errors.push(String(e));console.log('PAGEERROR',String(e));});
 const address=server.httpServer.address();await page.goto('http://127.0.0.1:'+address.port+'/work/build-cache/tmp/vr-m2-ui/index.html',{waitUntil:'domcontentloaded',timeout:180000});
 await page.waitForFunction(()=>window.ready);await page.locator('[data-vr-structured-stage]').waitFor();
 const current=()=>page.evaluate(()=>{const d=window.getDraft();return d.candidates.find(c=>c.id===d.selectedCandidateId);});

 const initial=await current(),hand=initial.structured.parts.find(p=>p.name==='手（右）');assert.ok(hand);
 const waitSaved=async()=>{await page.waitForTimeout(150);await page.waitForFunction(()=>!document.querySelector('[aria-label="撤销部件调整"]').disabled);};
 const shot=async name=>{await page.locator('[data-vr-adjustment]').evaluate(el=>el.scrollIntoView({block:'nearest'}));for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.screenshot({path:path.join(out,theme+'-'+name+'.png')});}};
 const range=async(label,value)=>page.getByRole('slider',{name:label,exact:true}).evaluate((el,value)=>{const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(el,String(value));el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));},value);
 await page.locator('[data-vr-part="'+hand.id+'"] .vr-part-name').click();
 await shot('m1-sliders');
 // 确认实际计算样式中的细轨道与主题填充分段。
 for(const theme of ['light','dark','black']){const track=await page.evaluate(t=>{document.documentElement.dataset.theme=t;const el=document.querySelector('[aria-label="部件点数"]');const s=getComputedStyle(el,'::-webkit-slider-runnable-track');return {height:s.height,background:s.backgroundImage};},theme);assert.ok(await page.evaluate(()=>[...document.styleSheets].some(sheet=>{try{return [...sheet.cssRules].some(r=>r.selectorText==='.vr-adjustment input.range::-webkit-slider-runnable-track'&&r.style.height==='3px'&&r.style.background.includes('var(--accent)'));}catch{return false;}}))); }
 await page.locator('[data-vr-part="'+hand.id+'"] .vr-part-name').dblclick();await page.getByRole('textbox',{name:'部件名称',exact:true}).press('Escape');await page.getByRole('button',{name:'直接选择工具',exact:true}).click();
 const target=hand.paths.find(p=>p.role==='silhouette'),id=target.id;
 await page.locator('[data-vr-direct-path="'+id+'"]').dispatchEvent('pointerdown',{button:0,pointerId:90});
 await page.locator('[data-vr-direct-anchors]').waitFor();await shot('direct-selected');
 const anchor=page.locator('[data-vr-direct-anchor="0:0"]');
 const point=async locator=>locator.evaluate(el=>{const e=el.matches('g')?el.querySelector('circle:last-of-type'):el;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});
 const drag=async(locator,dx,dy,alt=false)=>{await locator.scrollIntoViewIfNeeded();const p=await point(locator);if(alt)await page.keyboard.down('Alt');await page.mouse.move(p.x,p.y);await page.mouse.down();await page.mouse.move(p.x+dx,p.y+dy,{steps:6});await page.mouse.up();if(alt)await page.keyboard.up('Alt');await waitSaved();};
 await anchor.scrollIntoViewIfNeeded();await shot('anchor-before');
 await drag(anchor,12,4);await shot('anchor-after');
 const moved=await current();assert.ok(moved.structured.manualEdits?.[id]);assert.notEqual(moved.svg,initial.svg);assert.equal(moved.structured.manualEdits[id].anchors[0][0]>target.anchors[0][0],true);
 await page.getByRole('button',{name:'撤销部件调整',exact:true}).click();await page.waitForFunction(svg=>window.getDraft().candidates[0].svg===svg,initial.svg);await page.getByRole('button',{name:'重做部件调整',exact:true}).click();await page.waitForFunction(svg=>window.getDraft().candidates[0].svg===svg,moved.svg);await waitSaved();
 // 实际方向键及Shift多选，先聚焦舞台，避免全局输入框吞键。
 const at=await point(anchor);await page.mouse.click(at.x,at.y);await page.keyboard.press('ArrowRight');await waitSaved();
 let nudge=await current();assert.ok(Math.abs(nudge.structured.manualEdits[id].anchors[0][0]-moved.structured.manualEdits[id].anchors[0][0]-.1)<1e-9);
 await page.keyboard.press('Shift+ArrowDown');await waitSaved();
 const a1=page.locator('[data-vr-direct-anchor="0:1"]');await a1.scrollIntoViewIfNeeded();let p1=await point(a1);await page.keyboard.down('Shift');await page.mouse.click(p1.x,p1.y);await page.keyboard.up('Shift');assert.equal(await page.locator('[data-vr-anchor-selected="true"]').count(),2);
 await drag(anchor,3,2);await shot('multi-anchor');
 // 选择一个具有实际手柄的锚点，Alt拖动断开。
 let state=await current(),g=state.structured.parts.find(p=>p.id===hand.id).paths.find(p=>p.id===id),gi=0;
 const contours=g.subpaths.length?g.subpaths:[g];let ai=contours[0].anchors.findIndex(a=>a[2]===null&&a[5]!==null);assert.ok(ai>=0);
 const h=page.locator('[data-vr-handle="'+gi+':'+ai+':out"]');await drag(h,8,5,true);await shot('alt-corner');state=await current();g=state.structured.manualEdits[id];assert.notEqual((g.subpaths.length?g.subpaths[0]:g).anchors[ai][2],null);
 // 用真实双击在路径段中部加点。
 const chosen=await page.evaluate(async({id,partId})=>{const {geometryAt,contours}=await import('/src/core/vectorRebuild/structured/manual');const c=window.getDraft().candidates[0],g=c.structured.manualEdits[id],part=c.structured.parts.find(p=>p.id===partId),offset=c.structured.offsets[partId]??[0,0],q=contours(g)[0];let best=0;for(let i=1;i<q.segments.length;i++){const len=j=>Math.hypot(q.anchors[j][0]-q.anchors[(j+1)%q.anchors.length][0],q.anchors[j][1]-q.anchors[(j+1)%q.anchors.length][1]);if(len(i)>len(best))best=i;}const p=geometryAt(q,best,.5);return {x:p[0]+offset[0],y:p[1]+offset[1],count:q.anchors.length};},{id,partId:hand.id});
 const clickPoint=await page.locator('[data-vr-direct-stage]').evaluate((el,p)=>{const r=el.getBoundingClientRect(),v=el.viewBox.baseVal;return{x:r.x+p.x/v.width*r.width,y:r.y+p.y/v.height*r.height};},chosen);
 await page.mouse.dblclick(clickPoint.x,clickPoint.y);await waitSaved();await shot('point-added');state=await current();g=state.structured.manualEdits[id];assert.equal((g.subpaths.length?g.subpaths[0]:g).anchors.length,chosen.count+1);
 await page.keyboard.press('Delete');await waitSaved();await shot('point-deleted');await page.locator('[data-vr-merge-deviation]').waitFor();
 // 隐藏补全缺省不命中；打开后按虚线显示。
 const hidden=hand.paths.filter(p=>p.role.startsWith('occlusion-'));for(const p of hidden)assert.equal(await page.locator('[data-vr-direct-path="'+p.id+'"]').count(),0);
 await page.getByRole('checkbox',{name:'显示隐藏补全',exact:true}).check();for(const p of hidden)assert.ok(await page.locator('[data-vr-direct-path="'+p.id+'"]').getAttribute('stroke-dasharray'));await page.getByRole('checkbox',{name:'显示隐藏补全',exact:true}).uncheck();
 // 覆盖确认的取消必须不写候选；应用、恢复默认都询问。
 // 可配置直接选择键与转角切换键，通过生产设置store变更。
 await page.evaluate(async()=>{const {useSettings}=await import('/src/core/stores/settingsStore.ts');const settings=useSettings.getState().settings;useSettings.setState({settings:{...settings,hotkeys:{...settings.hotkeys,vectorStageDirect:'alt+q',vectorAnchorToggle:'alt+w'}}});});
 await page.waitForFunction(()=>document.querySelector('[aria-label="直接选择工具"]').title.includes('ALT+Q'));await page.getByRole('button',{name:'选择工具',exact:true}).click();await page.keyboard.press('Alt+Q');await page.waitForFunction(()=>document.querySelector('[aria-label="直接选择工具"]').getAttribute('aria-pressed')==='true');assert.equal(await page.getByRole('button',{name:'直接选择工具',exact:true}).getAttribute('aria-pressed'),'true');
 await page.locator('[data-vr-direct-path="'+id+'"]').dispatchEvent('pointerdown',{button:0,pointerId:91});
 const toggleAnchor=page.locator('[data-vr-direct-anchor="0:0"]');await toggleAnchor.scrollIntoViewIfNeeded();const togglePoint=await point(toggleAnchor);await page.mouse.click(togglePoint.x,togglePoint.y);const previousKind=await toggleAnchor.getAttribute('data-vr-anchor-kind');await page.keyboard.press('Alt+W');await waitSaved();assert.notEqual(await toggleAnchor.getAttribute('data-vr-anchor-kind'),previousKind);
 // 框选使用真实指针，从选中路径外的空白区域开始。
 const svgBox=await page.locator('[data-vr-direct-stage]').boundingBox(),nodeBoxes=await page.locator('[data-vr-direct-anchor]').evaluateAll(els=>els.map(e=>{const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};}));
 const minX=Math.max(svgBox.x+3,Math.min(...nodeBoxes.map(p=>p.x))-20),minY=Math.max(165,Math.min(...nodeBoxes.map(p=>p.y))-20),maxX=Math.min(850,Math.max(...nodeBoxes.map(p=>p.x))+20),maxY=Math.min(780,Math.max(...nodeBoxes.map(p=>p.y))+20);
 await page.mouse.move(minX,minY);await page.mouse.down();await page.mouse.move(maxX,maxY,{steps:5});await page.mouse.up();assert.ok(await page.locator('[data-vr-anchor-selected="true"]').count()>2,'真实框选多个锚点');
 const beforeConflict=await current();await page.getByRole('button',{name:'应用到同类部件',exact:true}).click();await page.getByRole('alertdialog').waitFor();await shot('conflict-confirm');await page.getByRole('button',{name:'取消',exact:true}).click();assert.equal((await current()).svg,beforeConflict.svg);
 await page.getByRole('button',{name:'恢复默认',exact:true}).click();await page.getByRole('alertdialog').waitFor();await page.getByRole('button',{name:'取消',exact:true}).click();assert.equal((await current()).svg,beforeConflict.svg);
 // 回开逐字节导出，真实生产Worker缓存回收后再调节其它部件。
 const expected=await current(),md=await page.evaluate(async()=>{const {structuredMarkdown}=await import('/src/core/vectorRebuild/structuredCandidate');return structuredMarkdown(window.getDraft().candidates[0].structured);});
 await fs.writeFile(path.join(out,'saved-draft.json'),JSON.stringify(await page.evaluate(()=>window.getDraft())));await page.evaluate(()=>window.reopen());await page.locator('[data-vr-structured-stage]').waitFor();assert.equal((await current()).svg,expected.svg);
 let d=page.waitForEvent('download');await page.getByRole('button',{name:'导出 SVG',exact:true}).click();await(await d).saveAs(path.join(out,'reopened.svg'));assert.equal(await fs.readFile(path.join(out,'reopened.svg'),'utf8'),expected.svg);
 d=page.waitForEvent('download');await page.getByRole('button',{name:'导出绘制说明（Markdown）',exact:true}).click();await(await d).saveAs(path.join(out,'reopened.md'));assert.equal(await fs.readFile(path.join(out,'reopened.md'),'utf8'),md);
 await page.locator('[data-vr-part="'+hand.id+'"] .vr-part-name').click();await page.getByRole('button',{name:'应用到此部件',exact:true}).isDisabled();await page.getByRole('button',{name:'应用到同类部件',exact:true}).click();await page.getByRole('alertdialog').waitFor();await page.getByRole('button',{name:'确认覆盖',exact:true}).click();await waitSaved();assert.equal(Object.keys((await current()).structured.manualEdits).length,0);
 assert.deepEqual(errors,[]);await fs.writeFile(path.join(out,'ui-result.json'),JSON.stringify({passed:true,errors},null,2));console.log('PASS M2 真实面板拖动/多选/微调/Alt断开/加删点、覆盖确认与取消、共用历史、回开导出字节一致、三主题截图');
}catch(e){console.log('UI_FAILURE',String(e),await page?.locator('body').innerText());await page?.screenshot({path:path.join(out,'ui-failure.png')});throw e;}finally{await browser?.close();await server.close();}
