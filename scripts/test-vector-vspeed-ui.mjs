/** 真实面板：阶段文字、完整 title、回开持久化及三主题；不启动原生宿主。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {browserHarness,evidence} from './vector-vspeed-utils.mjs';
const harness=await browserHarness(`
import React from 'react';import {createRoot} from 'react-dom/client';
import {VectorRebuildEditor} from '/src/modules/canvas/VectorRebuildPanel';
import {useBoard} from '/src/core/stores/boardStore';
import {asVectorRebuildDraft} from '/src/core/vectorRebuild/draft';
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';
const canvas=document.createElement('canvas');canvas.width=canvas.height=64;const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,64,64);ctx.fillStyle='#222';ctx.fillRect(16,16,32,32);
const node={id:'timings-node',type:'image',position:{x:0,y:0},data:{src:canvas.toDataURL(),rev:1,status:'done'}},boardId='p13-vspeed-qa';
useBoard.setState({activeId:boardId,loaded:true,boards:{[boardId]:{meta:{id:boardId,name:'耗时验证',updatedAt:0},nodes:[node],edges:[]}},nodes:[node],edges:[]});
let root=createRoot(document.body);const mount=()=>root.render(React.createElement(VectorRebuildEditor,{nodeId:node.id,partMasks:[]}));
window.getDraft=()=>useBoard.getState().nodes[0].data.vectorRebuild;
window.forceGpu=()=>{const n=useBoard.getState().nodes[0],d=window.getDraft();useBoard.setState({nodes:[{...n,data:{...n.data,vectorRebuild:{...d,config:{...d.config,computeDevice:'gpu'}}}}]});};
window.reopen=()=>{root.unmount();const d=asVectorRebuildDraft(JSON.parse(JSON.stringify(window.getDraft())));if(!d)throw Error('草稿回开失败');const n=useBoard.getState().nodes[0];useBoard.setState({nodes:[{...n,data:{...n.data,vectorRebuild:d}}]});root=createRoot(document.body);mount();};
mount();window.ready=true;`,{name:'timings-ui',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const {page}=harness;await page.waitForFunction(()=>!!window.getDraft());await page.evaluate(()=>window.forceGpu());
 await page.locator('[data-vr-step="3"] > summary').evaluate(e=>e.parentElement.open=true);await page.locator('[data-vr-run]').click();
 await page.waitForFunction(()=>['done','failed'].includes(window.getDraft()?.execution));const draft=await page.evaluate(()=>window.getDraft());assert.equal(draft.execution,'done',draft.error);
 const report=page.locator('[data-vr-compute-report]');await report.waitFor();assert.match(await report.innerText(),/主色 [\d.]+ 秒 · 几何 [\d.]+ 秒 · 设备 CPU/);assert.match(await report.innerText(),/GPU 回退：.*软件渲染/);
 const detail=JSON.parse(await report.getAttribute('title'));assert.equal(detail.compute.device,'CPU');assert.ok(detail.timings.total>0);assert.ok(detail.timings.coreMs>=0);
 await page.evaluate(()=>window.reopen());await report.waitFor();assert.deepEqual(JSON.parse(await report.getAttribute('title')),detail,'回开后阶段与设备必须保持');
 const themes=[];for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await report.scrollIntoViewIfNeeded();themes.push(await report.evaluate(el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {theme:document.documentElement.dataset.theme,color:s.color,fontSize:s.fontSize,width:r.width,visible:r.width>0&&r.height>0,overflow:el.scrollWidth>el.clientWidth};}));await report.screenshot({path:path.join(evidence,'timings-'+theme+'.png')});}
 assert.ok(themes.every(t=>t.visible&&!t.overflow));assert.deepEqual(harness.errors,[]);await fs.writeFile(path.join(evidence,'timings-ui.json'),JSON.stringify({detail,themes,reopened:true},null,2));console.log('PASS：真实面板阶段用时、GPU 回退原因、完整 title、回开和三主题');
}finally{await harness.close();}
