/** 真实React面板与Worker；只检查现有耗时行，三主题、窄窗口和候选回开。 */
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
const canvas=document.createElement('canvas');canvas.width=canvas.height=256;const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,256,256);ctx.fillStyle='#222';
for(let y=0;y<6;y++)for(let x=0;x<6;x++){ctx.beginPath();ctx.arc(24+x*40,24+y*40,11,0,Math.PI*2);ctx.fill();}
const node={id:'w5-timing-node',type:'image',position:{x:0,y:0},data:{src:canvas.toDataURL(),rev:1,status:'done'}},boardId='w5-timing';
useBoard.setState({activeId:boardId,loaded:true,boards:{[boardId]:{meta:{id:boardId,name:'结构优化耗时验收',updatedAt:0},nodes:[node],edges:[]}},nodes:[node],edges:[]});
let root=createRoot(document.body);const mount=()=>root.render(React.createElement(VectorRebuildEditor,{nodeId:node.id,partMasks:[]}));
window.draft=()=>useBoard.getState().nodes[0].data.vectorRebuild;
window.cpu=()=>{const n=useBoard.getState().nodes[0],d=window.draft();useBoard.setState({nodes:[{...n,data:{...n.data,vectorRebuild:{...d,config:{...d.config,computeDevice:'cpu',partEngine:'geometry'}}}}]});};
window.reopen=()=>{root.unmount();const d=asVectorRebuildDraft(JSON.parse(JSON.stringify(window.draft())));if(!d)throw Error('候选回开失败');const n=useBoard.getState().nodes[0];useBoard.setState({nodes:[{...n,data:{...n.data,vectorRebuild:d}}]});root=createRoot(document.body);mount();};mount();window.ready=true;`,{name:'w5-optimization-timing-ui'});
try{
 const {page}=harness;await page.setViewportSize({width:1280,height:960});await page.waitForFunction(()=>!!window.draft());await page.evaluate(()=>window.cpu());
 await page.locator('[data-vr-step="3"] > summary').evaluate(e=>e.parentElement.open=true);await page.locator('[data-vr-run]').click();
 await page.waitForFunction(()=>['done','failed'].includes(window.draft()?.execution));const draft=await page.evaluate(()=>window.draft());assert.equal(draft.execution,'done',draft.error);
 const line=page.locator('[data-vr-optimization-timing]');await line.waitFor();const text=await line.innerText();assert.match(text,/结构优化 [\d.]+ 秒（并行 ×\d+）/,'必须显示实际结构优化线程数');
 const report=page.locator('[data-vr-compute-report]'),shots=[];
 for(const theme of ['light','dark','black']){
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);await report.scrollIntoViewIfNeeded();
  const layout=await report.evaluate(el=>({theme:document.documentElement.dataset.theme,width:el.clientWidth,scrollWidth:el.scrollWidth,color:getComputedStyle(el).color,fontSize:getComputedStyle(el).fontSize}));assert.ok(layout.scrollWidth<=layout.width,'耗时行不应横向溢出');shots.push(layout);
  await report.screenshot({path:path.join(evidence,'timing-'+theme+'.png')});
 }
 await page.setViewportSize({width:600,height:900});await report.scrollIntoViewIfNeeded();const narrow=await report.evaluate(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth}));assert.ok(narrow.scrollWidth<=narrow.width);await report.screenshot({path:path.join(evidence,'timing-narrow.png')});
 await page.evaluate(()=>window.reopen());await line.waitFor();assert.equal(await line.innerText(),text,'回开仍显示同一初次测量与线程报告');assert.deepEqual(harness.errors,[]);
 await fs.writeFile(path.join(evidence,'timing-ui.json'),JSON.stringify({text,shots,narrow,reopened:true},null,2));console.log('PASS：实际结构优化耗时/线程数、三主题、窄窗口及回开');
}finally{await harness.close();}
