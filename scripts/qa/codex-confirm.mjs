/** 真实 runner 的单节点/运行全部确认路径；Codex 在浏览器按桌面限制拒绝，不提交模型。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const out=process.env.MOMO_QA_EVIDENCE??'docs/qa/planar-ui-20261103',url=`http://[::1]:${process.env.MOMO_QA_PORT??1430}`;
const browser=await chromium.launch({headless:true}),page=await browser.newPage(),results=[];
await page.route('**/*',r=>r.request().url().startsWith(url)||r.request().url().startsWith('data:')?r.continue():r.abort());
try{
 await page.goto(url+'/scripts/qa/ux-audit.html', { timeout: 120000 });await page.waitForFunction(()=>window.uxAudit);
 for(const mode of ['single-codex','all-codex','all-paid','all-mixed']){
  const r=await page.evaluate(async mode=>{
   const {board,settingsStore}=window.uxAudit,{runAllFlows,runCurrentNode}=await import('/src/core/runner.ts');
   const old=window.confirm,calls=[];window.confirm=text=>{calls.push(text);return false;};
   settingsStore.setState(s=>({settings:{...s.settings,budget:{confirmOverCost:.001,dailyCap:0,perRunCap:0},models:{providers:['codex','openai'].map(protocol=>({id:protocol,name:protocol,baseUrl:'https://example.invalid',apiKey:'qa',models:{image:{protocol,models:['gpt-image-2']}}})),defaults:{image:'codex::gpt-image-2'}}}}));
   const protocols=mode==='all-mixed'?['codex','openai']:[mode==='all-paid'?'openai':'codex'];
   const nodes=protocols.map((p,i)=>({id:'confirm-'+i,type:'imageGen',position:{x:i*400,y:0},data:{prompt:'隔离确认检查',modelId:p+'::gpt-image-2',count:1,status:'idle'}}));
   board.setState({nodes,edges:[]});
   try{if(mode.startsWith('single'))await runCurrentNode(nodes[0].id);else await runAllFlows();}finally{window.confirm=old;}
   return{mode,calls,nodes:board.getState().nodes.map(n=>({status:n.data.status,error:n.data.error}))};
  },mode);
  results.push(r);
  if(mode.endsWith('codex')){assert.equal(r.calls.length,0,JSON.stringify(r));assert.equal(r.nodes[0].status,'error','浏览器隔离运行须抵达 Codex 桌面能力守卫');assert.match(r.nodes[0].error,/Codex|桌面/);}
  else{assert.equal(r.calls.length,1,JSON.stringify(r));assert.ok(r.nodes.every(n=>n.status==='idle'),'拒绝付费/混合确认后不执行');}
 }
 await fs.writeFile(out+'/runner-confirm.json',JSON.stringify(results,null,2));console.log('PASS 真实 runner：Codex 单节点/全跑无确认，付费/混合全跑保留确认');
}finally{await browser.close();}
