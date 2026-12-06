/** 真实 React 卡片/面板与假 Tauri 命令；只启动独立 QA Vite 和后台 Chrome。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createServer} from './qa/p13-integ-vite.mjs';
import {pathToFileURL} from 'node:url';
const root=process.cwd(),out=path.resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/vr-i2-shots'),tmp=process.env.TEMP??path.resolve('work/build-cache/p11-w6'),port=Number(process.env.MOMO_QA_PORT??1432);
await fs.mkdir(out,{recursive:true});await fs.mkdir(tmp,{recursive:true});
const env={...process.env,TEMP:tmp,TMP:tmp,TMPDIR:tmp};
const {chromium}=await import(pathToFileURL('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs').href);
let serverLog='';
const server=await createServer({root,configLoader:'runner',cacheDir:path.join(tmp,'vector-parts-vite'),optimizeDeps:{entries:['scripts/qa/vector-parts.html']},server:{host:'::1',port,strictPort:true,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});await server.listen();
let browser;
try{
  const url=`http://[::1]:${port}/scripts/qa/vector-parts.html`;let ready=false;
  for(let i=0;i<80;i++){try{ready=(await fetch(url,{signal:AbortSignal.timeout(1000)})).ok;if(ready)break;}catch{}await new Promise(r=>setTimeout(r,250));}
  assert.ok(ready,serverLog);
  browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',env});
  const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  await page.addInitScript(()=>{
    let next=1;const callbacks=new Map(),listeners=new Map();
    window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener(_event,id){listeners.delete(id);}};
    const q=window.__partsHost={state:'notInstalled',calls:[],pending:null,emit(payload){for(const [id,row] of listeners)if(row.event==='vector-parts-progress')callbacks.get(row.handler)?.({event:row.event,id,payload});},finish(error){const p=q.pending;if(!p)return;q.pending=null;if(!p.full)q.state=error?'notInstalled':'installed';error?p.reject(error):p.resolve({state:'installed',modelVersion:'locked-qa'});}};
    window.__TAURI_INTERNALS__={transformCallback(callback){const id=next++;callbacks.set(id,callback);return id;},unregisterCallback(id){callbacks.delete(id);},invoke:async(cmd,args)=>{
      q.calls.push({cmd,args});
      if(cmd==='vector_parts_status'){
        if(args?.full)return new Promise((resolve,reject)=>{q.pending={resolve,reject,id:args.taskId,full:true};});
        if(!q.initialChecked)return new Promise(resolve=>{q.resolveStatus=()=>{q.initialChecked=true;resolve({state:q.state,modelVersion:'locked-qa'});};});
        return {state:q.state,modelVersion:'locked-qa'};
      }
      if(cmd==='vector_parts_install'){q.state='installing';return new Promise((resolve,reject)=>{q.pending={resolve,reject,id:args.taskId};});}
      if(cmd==='vector_parts_cancel'){q.finish('已取消部件识别任务');return;}
      if(cmd==='vector_parts_uninstall'){q.state='notInstalled';return {state:q.state};}
      if(cmd==='plugin:event|listen'){const id=next++;listeners.set(id,args);return id;}
      if(cmd==='plugin:event|unlisten'){listeners.delete(args.eventId);return;}
      return null;
    }};
  });
  // 卡片断言显式等待就绪，避免额外等待整页 load。
  const pendingRequests=new Set();page.on('request',r=>pendingRequests.add(r.url()));page.on('requestfinished',r=>pendingRequests.delete(r.url()));page.on('requestfailed',r=>pendingRequests.delete(r.url()));
  try{await page.goto(url,{waitUntil:'domcontentloaded',timeout:120000});await page.waitForSelector('#vector-parts-settings');}
  catch(error){console.error('部件设置加载诊断',JSON.stringify({pending:[...pendingRequests],errors,body:await page.locator('body').innerText().catch(()=>''),serverLog}));throw error;}
  const card=page.locator('#vector-parts-settings');
  await card.getByText('检查中…',{exact:true}).first().waitFor();
  assert.equal(await card.getByRole('button',{name:'安装',exact:true}).count(),0,'检查中不得提供安装提示');
  await page.evaluate(()=>window.__partsHost.resolveStatus());
  await card.getByRole('button',{name:'安装',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__partsHost.calls.filter(c=>c.cmd==='vector_parts_install').length),0,'打开设置禁止自动安装');
  const help=card.getByRole('button',{name:'查看说明',exact:true});
  await help.click();
  const tooltip=page.getByRole('tooltip');await tooltip.waitFor();
  assert.match(await tooltip.innerText(),/国内镜像与官方是同一版本和哈希/);
  assert.doesNotMatch(await tooltip.innerText(),/尚未经实测/);
  await help.press('Escape');await page.mouse.move(0,0);
  await card.locator('.pop-trigger').click();await page.getByRole('button',{name:/国内镜像/}).click();
  await card.getByRole('button',{name:'安装',exact:true}).click();
  await page.waitForFunction(()=>!!window.__partsHost.pending);
  assert.equal(await page.evaluate(()=>window.__partsHost.calls.find(c=>c.cmd==='vector_parts_install').args.source),'mirror');
  await page.evaluate(()=>{const q=window.__partsHost;q.emit({taskId:q.pending.id,step:5,stage:'下载 model.safetensors',received:400*1024*1024,total:900*1024*1024,completed:4,steps:7});});
  await card.getByRole('progressbar').waitFor();assert.match(await card.innerText(),/400.0 MB/);
  await card.getByRole('button',{name:'取消安装',exact:true}).click();
  await card.getByRole('button',{name:'安装',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__partsHost.calls.filter(c=>c.cmd==='vector_parts_cancel').length),1);
  assert.equal(await card.getByRole('alert').count(),0,'取消安装不显示下载失败');
  await card.getByRole('button',{name:'安装',exact:true}).click();await page.waitForFunction(()=>!!window.__partsHost.pending);
  await page.evaluate(()=>window.__partsHost.finish('模型 SHA-256 校验失败'));
  await card.getByRole('alert').waitFor();assert.match(await card.getByRole('alert').innerText(),/SHA-256/);
  // 半成品可续装，切换源后仍使用原下载字节；宿主错误原样显示。
  await page.evaluate(()=>{window.__partsHost.state='notInstalled';window.vectorPartQA.store.setState({status:{state:'notInstalled',partialBytes:512*1024*1024},error:undefined});});
  await card.getByRole('button',{name:'继续安装（已下载 512.0 MB）',exact:true}).waitFor();
  await card.getByText('切换下载源会接着下，不会重头开始',{exact:true}).waitFor();
  assert.ok(await card.locator('.pop-trigger').isEnabled());
  await card.locator('.pop-trigger').click();await page.getByRole('button',{name:/官方（推荐）/}).click();
  await card.getByRole('button',{name:'继续安装（已下载 512.0 MB）',exact:true}).click();await page.waitForFunction(()=>!!window.__partsHost.pending);
  assert.equal(await page.evaluate(()=>window.__partsHost.calls.filter(c=>c.cmd==='vector_parts_install').at(-1).args.source),'official');
  const retainedError='部件模型下载失败：连接断开。已下载的部分已保留，可稍后继续，或切换下载源后继续';
  await page.evaluate(error=>window.__partsHost.finish(error),retainedError);
  await card.getByRole('alert').waitFor();assert.equal(await card.getByRole('alert').innerText(),retainedError);
  await page.evaluate(()=>window.vectorPartQA.setStatus('damaged'));assert.ok(await card.getByRole('button',{name:'修复',exact:true}).isEnabled());
  await card.getByRole('button',{name:'修复',exact:true}).click();await page.waitForFunction(()=>!!window.__partsHost.pending);
  await page.evaluate(()=>window.__partsHost.finish());await card.getByRole('button',{name:'已启用',exact:true}).waitFor();
  await card.getByRole('button',{name:'完整校验',exact:true}).click();await page.waitForFunction(()=>!!window.__partsHost.pending);
  await page.evaluate(()=>{const q=window.__partsHost;q.emit({taskId:q.pending.id,step:1,stage:'完整校验 · 200/23341',received:200,total:23341,completed:0,steps:1});});
  await card.getByRole('progressbar',{name:'部件识别完整校验进度'}).waitFor();
  assert.match(await card.innerText(),/200 \/ 23341 个文件/);
  await page.evaluate(()=>window.__partsHost.finish());await card.getByRole('button',{name:'已启用',exact:true}).waitFor();
  await card.getByRole('button',{name:'完整校验',exact:true}).click();await page.waitForFunction(()=>!!window.__partsHost.pending);
  await page.evaluate(()=>{const q=window.__partsHost;const p=q.pending;q.pending=null;q.state='damaged';p.resolve({state:'damaged',message:'文件校验失败'});});
  await card.getByText('文件损坏',{exact:true}).waitFor();
  assert.equal(await card.getByRole('button',{name:'修复',exact:true}).isEnabled(),true);
  await page.evaluate(()=>window.vectorPartQA.setStatus('installed'));
  await card.getByRole('button',{name:'完整校验',exact:true}).click();await page.waitForFunction(()=>!!window.__partsHost.pending);
  await card.getByRole('button',{name:'取消校验',exact:true}).click();
  await page.waitForFunction(()=>!window.vectorPartQA.store.getState().busy);
  assert.equal(await card.getByRole('alert').count(),0,'取消完整校验不报安装失败');
  await page.evaluate(()=>window.vectorPartQA.setStatus('installed'));
  await card.getByRole('button',{name:'卸载',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.__partsHost.calls.filter(c=>c.cmd==='vector_parts_uninstall').length),0,'卸载必须二次确认');
  await card.getByRole('button',{name:'保留',exact:true}).click();
  await card.getByRole('button',{name:'卸载',exact:true}).click();await card.getByRole('button',{name:'确认卸载',exact:true}).click();
  await card.getByRole('button',{name:'安装',exact:true}).waitFor();
  for(const theme of ['light','dark','black']){
    await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    for(const state of ['checking','notInstalled','installed','installing','damaged','needsUpdate']){
      await page.evaluate(s=>{window.vectorPartQA.setStatus(s);if(s==='installing')window.vectorPartQA.store.setState({taskId:'shots',progress:{taskId:'shots',step:5,stage:'下载 model.safetensors',received:400*1024*1024,total:900*1024*1024,completed:4,steps:7}});else window.vectorPartQA.store.setState({taskId:undefined,progress:undefined});},state);
      await page.waitForTimeout(80);await card.screenshot({path:path.join(out,`settings-${theme}-${state}.png`)});
    }
    await page.evaluate(()=>window.vectorPartQA.store.setState({status:{state:'notInstalled',partialBytes:512*1024*1024}}));
    await card.getByRole('button',{name:'继续安装（已下载 512.0 MB）',exact:true}).waitFor();
    await card.screenshot({path:path.join(out,`settings-${theme}-partial.png`)});
    await page.evaluate(()=>{window.vectorPartQA.setStatus('notInstalled');window.vectorPartQA.setMode('panel');});await page.waitForSelector('.vr-dialog');
    await page.getByRole('button',{name:/下一步：关键设置/}).click();await page.getByRole('button',{name:'未安装 · 去设置安装',exact:true}).waitFor();
    for(const state of ['checking','notInstalled','installed']){
      await page.evaluate(s=>window.vectorPartQA.setStatus(s),state);await page.waitForTimeout(80);
      if(state==='checking') { assert.equal(await page.getByRole('button',{name:'未安装 · 去设置安装',exact:true}).count(),0); await page.locator('.vr-dialog .vr-badge').getByText('检查中…',{exact:true}).waitFor(); }
      await page.locator('.vr-dialog').screenshot({path:path.join(out,`panel-${theme}-${state}.png`)});
    }
    await page.evaluate(()=>window.vectorPartQA.setStatus('notInstalled'));
    await page.getByRole('button',{name:'未安装 · 去设置安装',exact:true}).click();
    await page.waitForFunction(()=>!document.querySelector('.vr-dialog'));
    assert.equal(await page.evaluate(()=>window.vectorPartQA.ui.getState().settingsTab),'vectorParts');
    await page.evaluate(()=>window.vectorPartQA.setMode('settings'));await card.waitFor();
    await page.waitForFunction(()=>document.activeElement?.id==='vector-parts-settings');
  }
  await page.setViewportSize({width:420,height:800});await page.evaluate(()=>window.vectorPartQA.setStatus('notInstalled'));await card.screenshot({path:path.join(out,'settings-black-narrow.png')});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'窄窗口不得横向溢出');
  await page.evaluate(()=>window.vectorPartQA.store.setState({status:{state:'notInstalled',partialBytes:512*1024*1024}}));
  await card.getByRole('button',{name:'继续安装（已下载 512.0 MB）',exact:true}).waitFor();
  await card.screenshot({path:path.join(out,'settings-black-narrow-partial.png')});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'续装按钮在窄窗口不得横向溢出');
  assert.deepEqual(errors,[],'页面不得出现运行错误');
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({passed:true,screenshots:(await fs.readdir(out)).filter(f=>f.endsWith('.png')).length,calls:await page.evaluate(()=>window.__partsHost.calls.filter(c=>c.cmd.startsWith('vector_parts')).map(c=>({cmd:c.cmd,source:c.args?.source})))},null,2));
  console.log('PASS I2 UI：零自动安装、断点续装/换源/错误原文、安装进度/取消、校验错误、修复、卸载二次确认、设置定位、三主题/窄窗口截图');
}finally{await browser?.close();await server.close();await fs.writeFile(path.join(out,'vite.log'),serverLog);}
