// 使用本机已配置、已安装的 Ollama；不含假响应，不读取/解密桌面密钥。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
const require=createRequire(import.meta.url);
const {chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1800,height:1100}}),network=[],errors=[];
const began=Date.now();page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.url().includes('11434/api/chat'))network.push({endpoint:r.url(),status:r.status(),at:Date.now()})});
const out='work/agent-runs/20261016-agent-upgrade';
try{
  await page.goto('http://127.0.0.1:14305/scripts/qa/agent-runtime.html?backend=real', { timeout: 120000 });await page.waitForFunction(()=>window.agentRuntimeQA);
  await page.getByRole('button',{name:'Agent 自主创作',exact:true}).click();
  await page.getByLabel('自主创作目标').fill('为一部两分钟科幻短片先做文字小样，无须追问，普通创意自主决定。本轮严格只建3个节点：1个目标prompt、1个llmText剧本、1个依赖剧本的llmText分镜。仅使用已配置的本地Ollama，不创建图片或视频节点。剧本正文300字以内；分镜列6镜，每镜20秒，每镜写机位、前中后景、人物接触因果。只交付文字阶段，明确成片尚未生产。');
  await page.getByRole('button',{name:'生成计划并落图',exact:true}).click();
  await page.waitForFunction(()=>{const r=window.agentRuntimeQA?.store.useAgentRuns.getState().runs[0];return r&&(r.applied||['failed','paused','waiting_approval'].includes(r.status))},{},{timeout:150000});
  let run=await page.evaluate(()=>window.agentRuntimeQA.store.useAgentRuns.getState().runs[0]);
  if(run.status==='waiting_approval'&&!run.applied&&run.questions.length){
    await writeFile(`${out}/real-ollama-questions.json`,JSON.stringify({classification:'真实模型追问记录',questions:run.questions},null,2));
    for(const question of run.questions)await page.getByLabel(question.text,{exact:true}).fill('由导演自主决定：近未来写实科幻，青年主角，地铁站，人物交换实体钥匙；只做本轮文字阶段。');
    await page.getByRole('button',{name:'补充要求并继续规划'}).click();
    await page.waitForFunction(()=>{const r=window.agentRuntimeQA.store.useAgentRuns.getState().runs[0];return r.applied||['failed','paused'].includes(r.status)},{},{timeout:150000});
    run=await page.evaluate(()=>window.agentRuntimeQA.store.useAgentRuns.getState().runs[0]);
  }
  if(!run.applied){await writeFile(`${out}/real-ollama-failure.json`,JSON.stringify({classification:'Failed (Real)',network,run,elapsedMs:Date.now()-began},null,2));throw Error(run.error||'真实模型计划未通过本地校验')}
  console.log(`真实规划通过：${run.tasks.length}个节点；开始执行本地文本节点。`);
  await page.getByRole('button',{name:'审阅并执行 / 恢复'}).click();
  await page.waitForFunction(()=>{const r=window.agentRuntimeQA.store.useAgentRuns.getState().runs[0];return ['succeeded','failed','needs_review','waiting_approval','paused'].includes(r.status)},{},{timeout:180000});
  const evidence=await page.evaluate(()=>{const q=window.agentRuntimeQA,r=q.store.useAgentRuns.getState().runs[0];return{run:r,nodes:q.useBoard.getState().nodes.filter(n=>r.tasks.some(t=>t.nodeId===n.id)).map(n=>({id:n.id,type:n.type,data:{status:n.data.status,result:n.data.result,text:n.data.text}}))}});
  await writeFile(`${out}/real-ollama-result.json`,JSON.stringify({classification:'Passed (Real) / 本地文字生成；不含图像视频或原生GUI',model:'qwen3.5:9b',elapsedMs:Date.now()-began,network,errors,...evidence},null,2));
  assert.equal(evidence.run.status,'succeeded',evidence.run.tasks.map(t=>`${t.goal}:${t.status}:${t.error}`).join('\n'));
  assert.ok(evidence.nodes.filter(n=>n.type==='llmText').every(n=>n.data.result?.length>20));assert.ok(network.length>=3);assert.ok(network.every(n=>n.status===200));
  const scriptNode=evidence.nodes.find(n=>evidence.run.tasks.some(t=>t.nodeId===n.id&&t.agent==='script'));
  assert.ok(scriptNode&&!/^[*\s]*(目标|约束|输出格式)[*：:]/.test(scriptNode.data.result),'剧本节点应产出作品，不能仅复述创作要求');
  await page.screenshot({path:`${out}/real-ollama-canvas.png`});
  const completedRequests=network.length;await page.waitForTimeout(900);await page.reload();await page.waitForFunction(()=>window.agentRuntimeQA);
  const restored=await page.evaluate(()=>{const q=window.agentRuntimeQA,r=q.store.useAgentRuns.getState().runs[0];return {run:r,nodeCount:q.useBoard.getState().nodes.filter(n=>r.tasks.some(t=>t.nodeId===n.id)).length,outputs:q.useBoard.getState().nodes.filter(n=>n.type==='llmText').map(n=>n.data.result)}});
  assert.equal(restored.run.status,'succeeded');assert.equal(restored.nodeCount,evidence.run.tasks.length);assert.equal(network.length,completedRequests,'重载不重复请求真实模型');assert.deepEqual(errors,[]);
  await writeFile(`${out}/real-ollama-restore.json`,JSON.stringify({classification:'Passed (Real) / 浏览器持久化重载，非原生进程重启',requests:network.length,restored},null,2));
  console.log(`真实 Ollama E2E 通过，耗时 ${((Date.now()-began)/1000).toFixed(1)} 秒：自然语言规划、原生节点执行、真实文本输出、持久化重载；图片/视频未生成，未声明原生GUI通过。`);
}catch(e){try{const state=await page.evaluate(()=>({runs:window.agentRuntimeQA?.store.useAgentRuns.getState().runs,errorText:document.querySelector('.ar-error')?.textContent}));await writeFile(`${out}/real-ollama-latest-diagnostic.json`,JSON.stringify({error:String(e),network,errors,state},null,2))}catch{}throw e}finally{await browser.close()}
