// 把真实文字运行快照用原分享包管线导出，并用原模板导入器回读，不调用模型。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const dir='work/agent-runs/20261016-agent-upgrade',evidence=JSON.parse(await readFile(`${dir}/real-ollama-result.json`,'utf8'));
assert.equal(evidence.run.status,'succeeded');
const browser=await chromium.launch({headless:true}),page=await browser.newPage();let calls=0;page.on('request',r=>{if(r.url().includes('/api/chat'))calls++});
try{
  await page.goto('http://127.0.0.1:14305/scripts/qa/agent-runtime.html?backend=real', { timeout: 120000 });await page.waitForFunction(()=>window.agentRuntimeQA);
  const result=await page.evaluate(async source=>{
    const api=await import('/src/core/momoflow.ts'),{useTemplates}=await import('/src/core/stores/templateStore.ts');
    const nodes=source.run.tasks.map((t,i)=>({id:t.nodeId,type:t.kind,position:{x:100+i*380,y:100},data:{...t.data,...source.nodes.find(n=>n.id===t.nodeId).data,name:t.goal}}));
    const edges=source.run.tasks.flatMap(t=>t.dependsOn.map(d=>({id:d+'_'+t.id,source:source.run.tasks.find(x=>x.id===d).nodeId,target:t.nodeId,sourceHandle:'out',targetHandle:'in'})));
    const payload=await api.buildPayload('Agent真实文字小样（创意待复核）',nodes,edges,true);
    await useTemplates.getState().init();const imported=await useTemplates.getState().importText(JSON.stringify(payload));const tpl=useTemplates.getState().templates[0];useTemplates.getState().instantiate(tpl,{x:100,y:100});
    return {payload,imported,nodeCount:window.agentRuntimeQA.useBoard.getState().nodes.length,resultCount:window.agentRuntimeQA.useBoard.getState().nodes.filter(n=>n.type==='llmText'&&n.data.result).length};
  },evidence);
  assert.equal(result.nodeCount,3);assert.equal(result.resultCount,2);assert.equal(calls,0);
  await writeFile(`${dir}/Agent真实文字小样.momoflow`,JSON.stringify(result.payload,null,2));
  await writeFile(`${dir}/sample-roundtrip.json`,JSON.stringify({classification:'Passed (Real) / 原分享包导出与导入，无新增模型调用',nodeCount:result.nodeCount,resultCount:result.resultCount,modelCalls:calls,imported:result.imported},null,2));
  console.log('通过：真实文字快照经原buildPayload导出.momoflow，原模板导入并实例化3节点/2正文，新增模型请求0。');
}finally{await browser.close()}
