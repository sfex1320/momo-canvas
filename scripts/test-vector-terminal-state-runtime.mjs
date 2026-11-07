/** P13-W5：真实编辑器/保存队列/CAS；在保存返回前注入权威终态，复现遗漏的订阅事件。 */
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {realHarness,evidence} from './test-parts-perf-real-runtime.mjs';
const result={checks:[],cases:[]};let h;
const plugin={name:'terminal-race-boundaries',enforce:'pre',transform(code,id){const path=id.replaceAll('\\','/').split('?')[0];
 if(path.endsWith('/vectorRebuild/store.ts'))return code.replace('export function saveVectorDraft(','function __terminalSaveVectorDraft(')+'\nexport function saveVectorDraft(...args:Parameters<typeof __terminalSaveVectorDraft>){const saved=__terminalSaveVectorDraft(...args);globalThis.window?.realQA?.afterSave?.(saved);return saved;}';
 if(path.endsWith('/canvas/VectorRebuildPanel.tsx'))return code.replace('if (fixtureRef.current || !mounted.current || pendingPatch.current || savePromise.current) return;','if (window.realQA.suppressTerminal || fixtureRef.current || !mounted.current || pendingPatch.current || savePromise.current) return;').replace('  const runAll =','  Object.assign(window.realQA,{editor:{patch,drainSaves,action,local:()=>draftRef.current}});\n  const runAll =').replace('<VectorStructureCorrections src={draft.source.src}','<VectorStructureCorrections src={undefined}');
}};
try{h=await realHarness('terminal',{plugin});const {page}=h;await page.evaluate(async()=>{const q=window.realQA;q.sourceTarget=q.target;const d=await q.vectorCore.openVectorRebuild(q.target),slot=q.vectorStore.currentMainImage(q.target),id='qa-normal-vector';const normal={...d,id:'qa-normal-draft',nodeId:id,partsTarget:undefined,operationRevision:0};const node={...slot.node,id,data:{...slot.node.data,vectorRebuild:normal}};q.useBoard.setState({nodes:[...q.useBoard.getState().nodes,node]});q.normalTarget=id;});
 for(const host of ['parts','node'])for(let round=1;round<=2;round++){
 await page.evaluate(({host})=>{const q=window.realQA;q.target=host==='parts'?q.sourceTarget:q.normalTarget;q.render('vector');},{host});await page.locator('[data-vr-footer-status]').waitFor();
 await page.evaluate(async()=>{const q=window.realQA;q.editor.patch({execution:'running'});await q.editor.drainSaves();});await page.locator('[data-vr-running]').first().waitFor();await page.waitForTimeout(60);if(host==='parts'&&round===1)await page.screenshot({path:join(evidence,'terminal-running.png')});
 const values=await page.evaluate(async()=>{const q=window.realQA;let terminal;q.afterSave=saved=>{q.afterSave=undefined;terminal=q.vectorStore.saveVectorDraft({...saved,execution:'done',error:undefined});};q.editor.patch({selectedObjectIds:[]});await q.editor.drainSaves();return {authority:terminal.execution,revision:terminal.operationRevision};});
 await page.waitForFunction(()=>!document.querySelector('[data-vr-running]'),{},{timeout:4000});
 const state=await page.evaluate(()=>({local:window.realQA.editor.local().execution,tasks:Object.values(window.realQA.useRunTasks.getState().tasks).filter(t=>/vector/.test(t.editor??t.id??'')),status:document.querySelector('[data-vr-footer-status]')?.textContent}));
 assert.equal(values.authority,'done');assert.equal(state.local,'done');assert.equal(state.tasks.length,0);assert.doesNotMatch(state.status,/正在重建/);if(host==='parts'&&round===1)await page.screenshot({path:join(evidence,'terminal-done.png')});result.cases.push({host,round,...values,...state});
 await page.evaluate(()=>window.realQA.render('closed'));await page.evaluate(()=>window.realQA.render('vector'));await page.locator('[data-vr-footer-status]').waitFor();assert.equal(await page.locator('[data-vr-running]').count(),0,'终态关闭重开不能继续显示运行');
 await page.evaluate(()=>window.realQA.render('closed'));
 }
 for(const host of ['parts','node']){
  await page.evaluate(host=>{const q=window.realQA;q.target=host==='parts'?q.sourceTarget:q.normalTarget;q.render('vector');},host);await page.locator('[data-vr-footer-status]').waitFor();
  await page.evaluate(async()=>{const q=window.realQA;q.editor.patch({execution:'running'});await q.editor.drainSaves();});await page.locator('[data-vr-running]').first().waitFor();
  await page.evaluate(async()=>{const q=window.realQA;await q.editor.action(async()=>{q.suppressTerminal=true;const d=q.vectorStore.readVectorDraft(q.vectorStore.currentMainImage(q.target).node);q.vectorStore.saveVectorDraft({...d,execution:'done'});q.suppressTerminal=false;});});
  await page.waitForFunction(()=>!document.querySelector('[data-vr-running]'),{},{timeout:4000});
  const state=await page.evaluate(()=>({local:window.realQA.editor.local().execution,tasks:Object.keys(window.realQA.useRunTasks.getState().tasks)}));assert.equal(state.local,'done');assert.deepEqual(state.tasks,[]);result.cases.push({host,route:'action-finally',...state});
  await page.evaluate(()=>window.realQA.render('closed'));
 }
 result.checks.push('action finally：故意错过一次权威订阅通知，无新 board 事件仍核对终态并释放 editor 任务');
 result.checks.push('拆件/普通宿主各连续两次：权威终态在 savePromise 排空前已发出，排空后无需新 board 事件退出运行；关闭重开保持终态');
 assert.deepEqual(h.errors,[]);assert.deepEqual(h.blocked,[]);
}catch(e){result.failure=e.stack;process.exitCode=1;}finally{await h?.close();await writeFile(join(evidence,'terminal-state.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));}
