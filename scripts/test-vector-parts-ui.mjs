/** 真实 React 卡片/面板与假 Tauri 命令；只启动独立 QA Vite 和后台 Chrome。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
const root=process.cwd(),out=path.resolve('work/build-cache/vr-i2-shots'),tmp=path.resolve('work/build-cache/tmp');
await fs.mkdir(out,{recursive:true});await fs.mkdir(tmp,{recursive:true});
const env={...process.env,TEMP:tmp,TMP:tmp,TMPDIR:tmp};
const {chromium}=await import(pathToFileURL('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs').href);
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','::1','--port','14402','--strictPort'],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
let serverLog='';server.stdout.on('data',d=>serverLog+=d);server.stderr.on('data',d=>serverLog+=d);
let browser;
try{
  const url='http://[::1]:14402/scripts/qa/vector-parts.html';let ready=false;
  for(let i=0;i<80;i++){try{ready=(await fetch(url,{signal:AbortSignal.timeout(1000)})).ok;if(ready)break;}catch{}await new Promise(r=>setTimeout(r,250));}
  assert.ok(ready,serverLog);
  browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',env});
  const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  await page.addInitScript(()=>{
    let next=1;const callbacks=new Map(),listeners=new Map();
    window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener(_event,id){listeners.delete(id);}};
    const q=window.__partsHost={state:'notInstalled',calls:[],pending:null,emit(payload){for(const [id,row] of listeners)if(row.event==='vector-parts-progress')callbacks.get(row.handler)?.({event:row.event,id,payload});},finish(error){const p=q.pending;if(!p)return;q.pending=null;q.state=error?'notInstalled':'installed';error?p.reject(error):p.resolve({state:'installed',modelVersion:'locked-qa'});}};
    window.__TAURI_INTERNALS__={transformCallback(callback){const id=next++;callbacks.set(id,callback);return id;},unregisterCallback(id){callbacks.delete(id);},invoke:async(cmd,args)=>{
      q.calls.push({cmd,args});
      if(cmd==='vector_parts_status')return {state:q.state,modelVersion:'locked-qa'};
      if(cmd==='vector_parts_install'){q.state='installing';return new Promise((resolve,reject)=>{q.pending={resolve,reject,id:args.taskId};});}
      if(cmd==='vector_parts_cancel'){q.finish('已取消部件识别任务');return;}
      if(cmd==='vector_parts_uninstall'){q.state='notInstalled';return {state:q.state};}
      if(cmd==='plugin:event|listen'){const id=next++;listeners.set(id,args);return id;}
      if(cmd==='plugin:event|unlisten'){listeners.delete(args.eventId);return;}
      return null;
    }};
  });
  await page.goto(url);await page.waitForSelector('#vector-parts-settings');
  const card=page.locator('#vector-parts-settings');
  assert.equal(await page.evaluate(()=>window.__partsHost.calls.filter(c=>c.cmd==='vector_parts_install').length),0,'打开设置禁止自动安装');
  await card.locator('.pop-trigger').click();await page.getByRole('button',{name:/国内镜像/}).click();
  await card.getByRole('button',{name:'安装',exact:true}).click();
  await page.waitForFunction(()=>!!window.__partsHost.pending);
  assert.equal(await page.evaluate(()=>window.__partsHost.calls.find(c=>c.cmd==='vector_parts_install').args.source),'mirror');
  await page.evaluate(()=>{const q=window.__partsHost;q.emit({taskId:q.pending.id,step:5,stage:'下载 model.safetensors',received:400*1024*1024,total:900*1024*1024,completed:4,steps:7});});
  await card.getByRole('progressbar').waitFor();assert.match(await card.innerText(),/400.0 MB/);
  await card.getByRole('button',{name:'取消安装',exact:true}).click();
  await card.getByRole('button',{name:'安装',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__partsHost.calls.filter(c=>c.cmd==='vector_parts_cancel').length),1);
  await card.getByRole('button',{name:'安装',exact:true}).click();await page.waitForFunction(()=>!!window.__partsHost.pending);
  await page.evaluate(()=>window.__partsHost.finish('模型 SHA-256 校验失败'));
  await card.getByRole('alert').waitFor();assert.match(await card.getByRole('alert').innerText(),/SHA-256/);
  await page.evaluate(()=>window.vectorPartQA.setStatus('damaged'));assert.ok(await card.getByRole('button',{name:'修复',exact:true}).isEnabled());
  await card.getByRole('button',{name:'修复',exact:true}).click();await page.waitForFunction(()=>!!window.__partsHost.pending);
  await page.evaluate(()=>window.__partsHost.finish());await card.getByRole('button',{name:'已启用',exact:true}).waitFor();
  await card.getByRole('button',{name:'卸载',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.__partsHost.calls.filter(c=>c.cmd==='vector_parts_uninstall').length),0,'卸载必须二次确认');
  await card.getByRole('button',{name:'保留',exact:true}).click();
  await card.getByRole('button',{name:'卸载',exact:true}).click();await card.getByRole('button',{name:'确认卸载',exact:true}).click();
  await card.getByRole('button',{name:'安装',exact:true}).waitFor();
  for(const theme of ['light','dark','black']){
    await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    for(const state of ['notInstalled','installed','installing','damaged','needsUpdate']){
      await page.evaluate(s=>{window.vectorPartQA.setStatus(s);if(s==='installing')window.vectorPartQA.store.setState({taskId:'shots',progress:{taskId:'shots',step:5,stage:'下载 model.safetensors',received:400*1024*1024,total:900*1024*1024,completed:4,steps:7}});else window.vectorPartQA.store.setState({taskId:undefined,progress:undefined});},state);
      await page.waitForTimeout(80);await card.screenshot({path:path.join(out,`settings-${theme}-${state}.png`)});
    }
    await page.evaluate(()=>{window.vectorPartQA.setStatus('notInstalled');window.vectorPartQA.setMode('panel');});await page.waitForSelector('.vr-dialog');
    await page.getByRole('button',{name:/下一步：关键设置/}).click();await page.getByRole('button',{name:'未安装 · 去设置安装',exact:true}).waitFor();
    for(const state of ['notInstalled','installed']){
      await page.evaluate(s=>window.vectorPartQA.setStatus(s),state);await page.waitForTimeout(80);
      await page.locator('.vr-dialog').screenshot({path:path.join(out,`panel-${theme}-${state}.png`)});
    }
    await page.evaluate(()=>window.vectorPartQA.setStatus('notInstalled'));
    await page.getByRole('button',{name:'未安装 · 去设置安装',exact:true}).click();
    await page.waitForFunction(()=>!document.querySelector('.vr-dialog'));
    assert.equal(await page.evaluate(()=>window.vectorPartQA.ui.getState().settingsTab),'models');
    await page.evaluate(()=>window.vectorPartQA.setMode('settings'));await card.waitFor();
    await page.waitForFunction(()=>document.activeElement?.id==='vector-parts-settings');
  }
  await page.setViewportSize({width:420,height:800});await page.evaluate(()=>window.vectorPartQA.setStatus('notInstalled'));await card.screenshot({path:path.join(out,'settings-black-narrow.png')});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'窄窗口不得横向溢出');
  assert.deepEqual(errors,[],'页面不得出现运行错误');
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({passed:true,screenshots:(await fs.readdir(out)).filter(f=>f.endsWith('.png')).length,calls:await page.evaluate(()=>window.__partsHost.calls.filter(c=>c.cmd.startsWith('vector_parts')).map(c=>({cmd:c.cmd,source:c.args?.source})))},null,2));
  console.log('PASS I2 UI：零自动安装、安装进度/取消、校验错误、修复、卸载二次确认、设置定位、三主题/窄窗口截图');
}finally{await browser?.close();server.kill();await fs.writeFile(path.join(out,'vite.log'),serverLog);}
