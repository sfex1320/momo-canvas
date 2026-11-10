/** 隔离真实编辑器：配置、前后切换、退回、保存回开及三主题，不接原生宿主。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from './qa/p13-integ-vite.mjs';
import react from '@vitejs/plugin-react';
const root=process.cwd(),cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-vopt','ui'),out=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-vector-structure-optimize-ui"),port=Number(process.env.MOMO_QA_PORT??1466);
const realFixture='/'+path.relative(root,path.resolve(process.env.MOMO_QA_REAL_CACHE??'work/build-cache/p13-vopt','autumn-compact.json')).replaceAll('\\','/');
await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
const {chromium}=createRequire(path.resolve(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','placeholder.js'))('playwright');
await fs.writeFile(path.join(cache,'index.html'),'<meta charset="utf-8"><title>结构优化验收</title><div id="root"></div><script type="module" src="./harness.tsx"></script>');
await fs.writeFile(path.join(cache,'harness.tsx'),`
import React from 'react';import {createRoot} from 'react-dom/client';
import {VectorRebuildEditor} from '/src/modules/canvas/VectorRebuildPanel';
import {VectorStructuredParts,VectorStructuredStage} from '/src/modules/canvas/VectorStructuredControls';
import {useBoard} from '/src/core/stores/boardStore';
import {asVectorRebuildDraft} from '/src/core/vectorRebuild/draft';
import {structuredSvg,validateStructured,commitPartMove,partBounds,switchStructureOptimization} from '/src/core/vectorRebuild/structuredCandidate';
import {auditSvg} from '/src/core/vectorRebuild/svgAudit';
import {structuredPng} from '/src/core/vectorRebuild/structuredRender';
import {createOffscreenRasterBackend} from '/src/core/vectorRebuild/structured/backend';
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';
window.optimizeRuns=0;const nativePost=Worker.prototype.postMessage;Worker.prototype.postMessage=function(message,...rest){if(message?.type==='run')window.optimizeRuns++;return nativePost.call(this,message,...rest);};
const canvas=document.createElement('canvas');canvas.width=192;canvas.height=128;const ctx=canvas.getContext('2d'),gradient=ctx.createLinearGradient(0,0,192,0);gradient.addColorStop(0,'#f8d18a');gradient.addColorStop(1,'#a8634e');ctx.fillStyle=gradient;ctx.fillRect(0,0,192,128);ctx.fillStyle='#231a19';ctx.fillRect(48,30,96,72);ctx.fillStyle=gradient;ctx.fillRect(60,42,72,18);ctx.fillRect(60,72,72,18);
const node={id:'optimize-node',type:'image',position:{x:0,y:0},data:{src:canvas.toDataURL(),rev:1,status:'done'}},boardId='p13-optimize-qa';
useBoard.setState({activeId:boardId,loaded:true,boards:{[boardId]:{meta:{id:boardId,name:'结构优化',updatedAt:0},nodes:[node],edges:[]}},nodes:[node],edges:[]});
let reactRoot=createRoot(document.getElementById('root'));const mount=()=>reactRoot.render(<VectorRebuildEditor nodeId={node.id} partMasks={[]}/>);
window.getDraft=()=>useBoard.getState().nodes[0].data.vectorRebuild;
window.reopen=()=>{reactRoot.unmount();const d=asVectorRebuildDraft(JSON.parse(JSON.stringify(window.getDraft())));if(!d)throw Error('草稿回开失败');const n=useBoard.getState().nodes[0];useBoard.setState({nodes:[{...n,data:{...n.data,vectorRebuild:d}}]});reactRoot=createRoot(document.getElementById('root'));mount();};
window.check=()=>{const d=window.getDraft(),c=d.candidates.find(c=>c.id===d.selectedCandidateId),s=validateStructured(c.structured),svg=structuredSvg(s,c.width,c.height);if(svg!==c.svg)throw Error('SVG 与候选不一致');const audit=auditSvg(svg);if(!audit.ok)throw Error(audit.reason);return {svg,optimization:s.optimization,preview:c.preview,tauri:!!window.__TAURI_INTERNALS__};};
window.openGroups=async()=>{
 const initial=validateStructured(await fetch('${realFixture}').then(r=>r.json()));document.getElementById('root').style.display='none';
 const host=document.createElement('div');host.id='group-root';host.style.cssText='display:flex;gap:24px;align-items:flex-start';document.body.append(host);let groupRoot=createRoot(host),saved=initial;
 function Groups(){const [value,setValue]=React.useState(saved),[selected,setSelected]=React.useState(null);saved=value;window.groupView=()=>({value,selected,svg:structuredSvg(value,407,709),bounds:value.parts.map(p=>({id:p.id,box:partBounds(p)}))});
  return <><div style={{width:380}}><VectorStructuredParts value={value} selected={selected} hidden={new Set()} disabled={false} onSelect={setSelected} onLocate={setSelected} onHide={()=>{}} onRename={()=>{}} onReorder={()=>{}}/></div><div style={{width:407,height:709,position:'relative'}}><VectorStructuredStage value={value} width={407} height={709} selected={selected} hidden={new Set()} anchors={false} interactive={true} move={true} screenWidth={407} opacity={1} onSelect={setSelected} onMove={(id,offset)=>setValue(commitPartMove(value,id,offset,{past:[],future:[]}))}/></div></>;
 }
 window.reopenGroups=()=>{groupRoot.unmount();saved=validateStructured(JSON.parse(JSON.stringify(saved)));groupRoot=createRoot(host);groupRoot.render(<Groups/>);};groupRoot.render(<Groups/>);
};
window.groupPixels=async()=>{const s=window.groupView().value,backend=createOffscreenRasterBackend(),png=await backend.decode(await structuredPng(s,407,709)),svg=await backend.renderToPixels(structuredSvg(s,407,709),407,709);return png.rgba.reduce((n,v,i)=>n+Math.abs(v-svg.rgba[i]),0)/png.rgba.length;};
window.groupOffsetSwitch=async()=>{const s=window.groupView().value,before=await switchStructureOptimization(s,'before'),after=await switchStructureOptimization(before,'after');return structuredSvg(after,407,709)===structuredSvg(s,407,709)&&JSON.stringify(after.offsets)===JSON.stringify(s.offsets);};
mount();
`);
const server=await createServer({configFile:false,root,plugins:[react()],cacheDir:path.join(cache,'vite-cache'),server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},optimizeDeps:{entries:[path.join(cache,'index.html')]}});
let browser;const results={themes:[]};
try{
 await server.listen();browser=await chromium.launch({headless:true,env:process.env,args:['--disk-cache-dir='+path.join(cache,'chrome-cache')]});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.setDefaultTimeout(120000);page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+port+'/'+path.relative(root,path.join(cache,'index.html')).replaceAll('\\','/'));
 await page.waitForSelector('[data-vr-optimize-setting]',{state:'attached'});
 await page.locator('[data-vr-step="2"] > summary').evaluate(e=>e.parentElement.open=true);
 const setting=page.locator('[data-vr-optimize-setting]');assert.match(await setting.innerText(),/自动/);
 for(const [label,value] of [['关闭','off'],['自动','auto']]){
  await setting.locator('.pop-trigger').click();await page.locator('.pop-item').filter({has:page.locator('.pi-label',{hasText:new RegExp('^'+label+'$')})}).click();
  await page.waitForFunction(value=>window.getDraft().config.structureOptimize===value,value);
  await page.evaluate(()=>window.reopen());await page.waitForSelector('[data-vr-optimize-setting]',{state:'attached'});assert.equal(await page.evaluate(()=>window.getDraft().config.structureOptimize),value);
  await page.locator('[data-vr-step="2"] > summary').evaluate(e=>e.parentElement.open=true);
 }
 await page.locator('[data-vr-step="3"] > summary').evaluate(e=>e.parentElement.open=true);await page.locator('[data-vr-run]').click();
 await page.waitForFunction(()=>['done','failed'].includes(window.getDraft()?.execution));const d=await page.evaluate(()=>window.getDraft());assert.equal(d.execution,'done',d.error);
 await page.waitForSelector('[data-vr-optimization]');const after=await page.evaluate(()=>window.check());assert.equal(after.optimization.active,'after');assert.equal(after.tauri,false);
 const pipelineRuns=await page.evaluate(()=>window.optimizeRuns);assert.equal(pipelineRuns,1);
 await page.getByRole('button',{name:'优化前',exact:true}).click();await page.waitForFunction(()=>window.check().optimization.active==='before');const before=await page.evaluate(()=>window.check());
 await page.getByRole('button',{name:'优化后',exact:true}).click();await page.waitForFunction(()=>window.check().optimization.active==='after');assert.equal((await page.evaluate(()=>window.check())).svg,after.svg);
 await page.getByRole('button',{name:'退回优化前',exact:true}).click();await page.waitForFunction(()=>window.check().optimization.active==='before');assert.equal((await page.evaluate(()=>window.check())).svg,before.svg);
 await page.evaluate(()=>window.reopen());await page.waitForSelector('[data-vr-optimization]',{state:'attached'});assert.equal((await page.evaluate(()=>window.check())).optimization.active,'before');
 assert.equal(await page.evaluate(()=>window.optimizeRuns),pipelineRuns,'前后切换与退回不得重跑主色、部件和几何');results.pipelineRuns=pipelineRuns;
 await page.locator('[data-vr-step="3"] > summary').evaluate(e=>e.parentElement.open=true);
 for(const theme of ['light','dark','black']){
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);await page.locator('[data-vr-optimization]').scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(out,'ui-'+theme+'.png')});results.themes.push(theme);
 }
 await page.evaluate(()=>window.openGroups());await page.waitForSelector('#group-root [data-vr-structured-stage]');
 const groupPreviewMae=await page.evaluate(()=>window.groupPixels());assert.ok(groupPreviewMae<.01,'实际分组的 PNG 与 SVG 使用同一填充规则');
 const groups=await page.evaluate(()=>{const v=window.groupView();return [{box:[44,210,186,296]},{box:[49,291,346,387]}].map(({box:b})=>v.value.parts.find(p=>{const a=v.bounds.find(a=>a.id===p.id).box;return p.paints.length===1&&p.paints[0].compound&&p.paints[0].fill==='#381603'&&a[0]>=b[0]&&a[1]>=b[1]&&a[2]<=b[2]&&a[3]<=b[3];})?.id);});
 assert.ok(groups.every(Boolean)&&groups[0]!==groups[1],'两行文字应分别列入部件');
 for(const id of groups){await page.locator('[data-vr-part="'+id+'"] .vr-part-name').click();await page.waitForFunction(id=>window.groupView().selected===id,id);assert.equal(await page.locator('[data-vr-paint-part="'+id+'"] rect').count(),1);}
 const id=groups[0],point=await page.locator('[data-vr-part-path="'+id+'"]').evaluate(p=>{const b=p.getBBox(),s=p.ownerSVGElement,r=s.getBoundingClientRect();for(let y=b.y+2;y<b.y+b.height;y+=2)for(let x=b.x+2;x<b.x+b.width;x+=2)if(p.isPointInFill(new DOMPoint(x,y)))return {x:r.x+x/407*r.width,y:r.y+y/709*r.height};throw Error('复合对象没有命中像素');});
 await page.mouse.move(point.x,point.y);await page.mouse.down();await page.mouse.move(point.x+8,point.y+6,{steps:4});await page.mouse.up();
 await page.waitForFunction(id=>!!window.groupView().value.offsets[id],id);const moved=await page.evaluate(()=>window.groupView());
 assert.ok(Math.abs(moved.value.offsets[id][0]-8)<.01&&Math.abs(moved.value.offsets[id][1]-6)<.01);assert.equal(moved.value.offsets[groups[1]],undefined,'另一行及花草不能一起移动');assert.equal(Object.keys(moved.value.offsets).length,1);
 await page.evaluate(()=>window.reopenGroups());await page.waitForFunction(id=>!!window.groupView().value.offsets[id],id);assert.equal((await page.evaluate(()=>window.groupView())).svg,moved.svg,'分组位移保存回开保持 SVG');
 const groupMoveMae=await page.evaluate(()=>window.groupPixels());assert.ok(groupMoveMae<.01,'分组移动后 PNG 与 SVG 保持一致');
 assert.ok(await page.evaluate(()=>window.groupOffsetSwitch()),'优化前后切换须保留分组版本的位移');
 assert.equal(await page.evaluate(()=>window.optimizeRuns),pipelineRuns,'分组选择、移动与回开不重跑 Worker');results.groupSelection={textParts:groups,offset:moved.value.offsets[id],reopened:true,offsetSwitch:true,pipelineRuns,previewMae:groupPreviewMae,moveMae:groupMoveMae};
 await page.screenshot({path:path.join(out,'ui-groups.png')});
 assert.deepEqual(errors,[]);results.passed=true;results.before=before.optimization.before;results.after=after.optimization.after;results.snapshot={rawBytes:after.optimization.alternate.rawBytes,bytes:after.optimization.alternate.bytes};results.errors=errors;
 await fs.writeFile(path.join(out,'ui-results.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results,null,2));
}finally{await browser?.close();await server.close();}
