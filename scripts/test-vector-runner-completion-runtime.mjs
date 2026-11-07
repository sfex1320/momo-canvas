/** P13-W5：真实 runner + Worker + 保存桥；源同 URL 换字节仍拒绝迟到结果。 */
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {realHarness,evidence} from './test-parts-perf-real-runtime.mjs';
let h,source,replacement;const result={cases:[]};
const plugin={name:'runner-completion-boundaries',enforce:'pre',transform(code,id){const path=id.replaceAll('\\','/').split('?')[0];
 if(path.endsWith('/vectorRebuild/store.ts'))return code.replace('export async function probeVectorAsset(','async function __qaProbeVectorAsset(')+'\nexport async function probeVectorAsset(...args:Parameters<typeof __qaProbeVectorAsset>){window.realQA.probes=(window.realQA.probes??0)+1;return __qaProbeVectorAsset(...args);}';
 if(path.endsWith('/services/assetFiles.ts'))return code.replace('export async function storeAssetFile(','async function __qaStoreAssetFile(')+'\nexport async function storeAssetFile(...args:Parameters<typeof __qaStoreAssetFile>){const stored=await __qaStoreAssetFile(...args);await window.realQA.afterAssetWrite?.();return stored;}';
 if(path.endsWith('/structured/client.ts'))return code+'\nexport const __sessionStats=()=>({workers:workers.size,checkpoints:checkpoints.size});';
}};
try{
 h=await realHarness('runner-completion',{plugin});const {page}=h;
 await page.exposeFunction('changeQaSource',async()=>{source=Buffer.from(replacement,'base64');});
 await page.route('**/qa/dynamic.png',route=>route.fulfill({status:200,contentType:'image/png',body:source}));
 const pngs=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=64;c.height=48;const ctx=c.getContext('2d'),all=[];for(const color of ['#2666bb','#cc3366']){ctx.fillStyle='#ffffff';ctx.fillRect(0,0,64,48);ctx.fillStyle='#101820';ctx.fillRect(10,8,44,32);ctx.fillStyle=color;ctx.fillRect(14,12,36,24);all.push(c.toDataURL().split(',')[1]);}window.realQA.otherPng=all[1];return all;});source=Buffer.from(pngs[0],'base64');replacement=pngs[1];
 await page.evaluate(async()=>{const q=window.realQA,id='qa-runner-host';window.__TAURI_INTERNALS__.convertFileSrc=p=>'http://asset.localhost'+encodeURI(p);const s=q.useBoard.getState();q.useBoard.setState({nodes:[...s.nodes,{id,type:'image',position:{x:0,y:0},data:{src:location.origin+'/qa/dynamic.png',rev:0,status:'done'}}]});let d=await q.vectorCore.openVectorRebuild(id);q.runnerDraft=q.vectorStore.saveVectorDraft({...d,config:{...d.config,partEngine:'geometry',gradient:'off',layering:'cutout',computeDevice:'cpu'}});});
 for(let round=1;round<=3;round++){
  if(round===3)await page.evaluate(()=>{window.realQA.afterAssetWrite=()=>window.changeQaSource();});
  const row=await page.evaluate(async round=>{const q=window.realQA,stages=[];q.probes=0;const before=q.runnerDraft.candidates.map(c=>c.id);const done=await q.vectorCore.runVectorRebuild(q.runnerDraft,p=>stages.push(p));q.runnerDraft=done;return {round,execution:done.execution,error:done.error,probes:q.probes,before,ids:done.candidates.map(c=>c.id),stages,tasks:Object.keys(q.useRunTasks.getState().tasks),sessions:(await import('/src/core/vectorRebuild/structured/client.ts')).__sessionStats()};},round);
  result.cases.push(row);assert.deepEqual(row.tasks,[]);assert.equal(row.probes,2,'初始/写盘后各核验一次，同源宿主不重复解码');assert.ok(row.stages.some(p=>p.startsWith('保存结果')));
  if(round<3){assert.equal(row.execution,'done',row.error);assert.equal(row.ids.length,1);if(round===2)assert.deepEqual(row.ids,row.before,'第二次相同结果选中原候选');}
  else{assert.equal(row.execution,'failed');assert.match(row.error,/原图内容已变化/);assert.deepEqual(row.ids,row.before,'同URL源变化不能采用新结果');}
  assert.ok(row.sessions.workers<=2&&row.sessions.checkpoints<=2);
  if(round===2){
    result.history=await page.evaluate(async()=>{const q=window.realQA,d=q.runnerDraft,original=d.candidates[0],before=JSON.stringify(original),id=d.nodeId,source=q.vectorStore.currentMainImage(id).src;
      q.useBoard.getState().updateData(id,{vectorRebuildHistory:[d]},{result:true});
      const history=q.useBoard.getState().nodes.find(n=>n.id===id).data.vectorRebuildHistory;
      await q.vectorCore.applyVectorRebuild(d);const preview=q.vectorStore.currentMainImage(id).src;
      let current=q.vectorStore.readVectorDraft(q.vectorStore.currentMainImage(id).node);
      const {structuredSvg}=await import('/src/core/vectorRebuild/structuredCandidate.ts');
      for(let k=0;k<5;k++){const structured={...original.structured,parts:original.structured.parts.map((p,n)=>n? p:{...p,name:p.name+' '+k})};
        const c=q.draftApi.normalizeVectorCandidate({...original,id:'qa-history-'+k,structured,svg:structuredSvg(structured,original.width,original.height)},d.source);
        current=q.vectorStore.saveVectorDraft({...current,candidates:[...current.candidates,c],selectedCandidateId:c.id});
      }
      const bounded=current.candidates.length,pruned=!current.candidates.some(c=>c.id===original.id),historySame=q.useBoard.getState().nodes.find(n=>n.id===id).data.vectorRebuildHistory===history;
      q.useBoard.getState().undo();let node=q.vectorStore.currentMainImage(id).node,restored=q.vectorStore.readVectorDraft(node);
      const undoSvgSame=JSON.stringify(restored.candidates[0])===before&&q.vectorStore.currentMainImage(id).src===source;
      q.useBoard.getState().redo();const redoPreviewSame=q.vectorStore.currentMainImage(id).src===preview;
      q.useBoard.getState().undo();q.runnerDraft=q.vectorStore.readVectorDraft(q.vectorStore.currentMainImage(id).node);
      return {bounded,pruned,historySame,undoSvgSame,redoPreviewSame};
    });
    assert.deepEqual(result.history,{bounded:3,pruned:true,historySame:true,undoSvgSame:true,redoPreviewSame:true});
  }
 }
 result.sourceCompatibility=await page.evaluate(async()=>{
  const q=window.realQA,rows=[];
  const c=document.createElement('canvas');c.width=65;c.height=49;c.getContext('2d').fillRect(3,3,30,30);
  const Original=window.Worker;window.Worker=class{constructor(){throw Error('QA：工作线程不可创建');}};
  try{const probe=await q.vectorStore.probeVectorAsset(c.toDataURL(),0);if(probe.hasTransparency!==true)throw Error('Worker 不可用时源探针兼容失败');rows.push({kind:'unavailable-worker',transparent:true});}finally{window.Worker=Original;}
  return rows;
 });
 assert.deepEqual(h.errors,[]);assert.deepEqual(h.blocked,[]);
}catch(e){result.failure=e.stack;process.exitCode=1;}finally{await h?.close();await writeFile(join(evidence,'runner-completion.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));}
