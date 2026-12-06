import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createServer} from './qa/p13-integ-vite.mjs';

const root=process.cwd(),require=createRequire(import.meta.url),{chromium}=require(path.join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const cache=path.resolve(process.env.MOMO_QA_CACHE??path.join(root,'work/build-cache/p19-uifix/design-ui'));
const out=path.resolve(process.env.MOMO_QA_EVIDENCE??path.join(root,'docs/qa/p19/ui/design-ui'));
await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});Object.assign(process.env,{TEMP:cache,TMP:cache,TMPDIR:cache});
const port=Number(process.env.MOMO_QA_PORT??1956),origin='http://127.0.0.1:'+port;
assert(Number.isInteger(port)&&port>0&&port<=65535,'使用回归驱动分配的合法端口');
const phase=process.env.MOMO_QA_PHASE==='red'?'red':'green',checks=[],errors=[],requests=[],screenshots=[],alignment=[],themeColors={},badgeContrast=[];
const server=await createServer({root,configFile:false,cacheDir:path.join(cache,'vite'),optimizeDeps:{entries:['scripts/qa/agent-p19-design-ui.html']},server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},esbuild:{jsx:'automatic'}});
let browser;
try{
 await server.listen();browser=await chromium.launch({headless:true,executablePath:process.env.MOMO_QA_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const context=await browser.newContext({viewport:{width:840,height:1000}});
 await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.protocol==='data:')return route.continue();if(url.origin!==origin){requests.push(url.origin);return route.abort();}return route.continue();});
 const page=await context.newPage();page.setDefaultTimeout(4000);page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(origin+'/scripts/qa/agent-p19-design-ui.html',{waitUntil:'domcontentloaded',timeout:60000});await page.locator('.agent-panel').waitFor();
 const settled=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const scene=async value=>{await page.evaluate(value=>window.p19QA.setScene(value),value);await settled();};
 const patch=async (value,running)=>{await page.evaluate(([value,running])=>window.p19QA.patchMessage(value,running),[value,running]);await settled();};
 const check=async(name,fn)=>{try{await fn();checks.push({name,status:'PASS'});}catch(error){checks.push({name,status:'FAIL',error:String(error.stack??error)});}};
 const expanded=async (selector,want)=>assert.equal(await page.locator(selector).getAttribute('aria-expanded'),String(want));
 const assertVisible=async selector=>assert.equal(await page.locator(selector).isVisible(),true,selector+' 应可见');
 const assertHidden=async selector=>assert.equal(await page.locator(selector).isVisible(),false,selector+' 应收起');

 await check('任务卡、此前任务分隔行与消息列在400px和360px面板对齐',async()=>{
  for(const width of [840,360]){await page.setViewportSize({width,height:1000});await scene('paused');await page.locator('.ag-run-history>summary').click();await settled();const values=await page.evaluate(()=>{
   const left=selector=>document.querySelector(selector).getBoundingClientRect().left;
   const overflow=selector=>{const el=document.querySelector(selector);return el.scrollWidth>el.clientWidth+1;};
   return{panel:document.querySelector('.agent-panel').getBoundingClientRect().width,bubble:left('.ag-msg.assistant .ag-bubble'),card:left('[data-agent-run-id="p19-current"]'),history:left('.ag-run-history>summary'),oldCard:left('.ag-run-history .ag-run-message'),overflow:document.documentElement.scrollWidth>innerWidth,panelOverflow:overflow('.agent-panel'),messagesOverflow:overflow('.ag-msgs')};});
   alignment.push({width,...values});
  }
  await page.setViewportSize({width:840,height:1000});
  for(const values of alignment){for(const key of ['card','history','oldCard'])assert(Math.abs(values[key]-values.bubble)<=1,`${values.width}px ${key} 偏移 ${values[key]-values.bubble}px`);assert.equal(values.overflow,false);assert.equal(values.panelOverflow,false);assert.equal(values.messagesOverflow,false);}
 });
 await check('思考实时自动展开、滚动限高、正文输出及结束自动收起',async()=>{
  await scene('thinking');await assertVisible('.ag-think-body');await expanded('.ag-think-toggle',true);
  await patch({reasoning:'正在调整画面节奏。\n'.repeat(160)});const metrics=await page.locator('.ag-think-body').evaluate(el=>({height:el.clientHeight,total:el.scrollHeight,scroll:el.scrollTop}));assert(metrics.height<=240,'思考内容必须限高');assert(metrics.total>metrics.height,'长思考必须在框内滚动');assert(metrics.scroll+metrics.height>=metrics.total-2,'流式思考保持显示最新内容');
  await patch({text:'这是设计方案。'});await assertHidden('.ag-think-body');await expanded('.ag-think-toggle',false);assert.match(await page.locator('.ag-think-toggle').innerText(),/用时\s*[\d.]+\s*秒/);
  await scene('thinking');await patch({},false);await assertHidden('.ag-think-body');await expanded('.ag-think-toggle',false);
  await scene('thinking');await page.evaluate(()=>window.p19QA.useAgent.setState(s=>({messages:[{id:'history',role:'assistant',kind:'chat',text:'上一轮已完成',reasoning:'上一轮的思考',time:0},...s.messages]})));await settled();assert.equal(await page.locator('.ag-think-body').count(),1,'进行中的新一轮不能展开旧消息的思考');assert.equal(await page.locator('.ag-think-toggle').first().getAttribute('aria-expanded'),'false');assert.equal(await page.locator('.ag-think-toggle').last().getAttribute('aria-expanded'),'true');
 });
 await check('用户手动操作优先，自动阶段变化不覆盖，收起状态不进入消息数据',async()=>{
  await scene('thinking');await page.locator('.ag-think-toggle').click();await patch({reasoning:'更新后的思考'});await assertHidden('.ag-think-body');await page.locator('.ag-think-toggle').click();await patch({text:'开始输出正文'},false);await assertVisible('.ag-think-body');
  const keys=await page.evaluate(()=>Object.keys(window.p19QA.useAgent.getState().messages[0]).sort());assert.deepEqual(keys,['id','kind','reasoning','role','text','time']);
  const saved=await page.evaluate(()=>JSON.stringify(window.p19QA.useAgent.getState().messages));await page.evaluate(()=>window.p19QA.remountPanel());await settled();await assertHidden('.ag-think-body');assert.equal(await page.evaluate(()=>JSON.stringify(window.p19QA.useAgent.getState().messages)),saved,'重新挂载同一已完成消息，不持久化展开状态');
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});await page.locator('.agent-panel').waitFor();await scene('thinking');await patch({text:'已保存的正文'},false);await assertHidden('.ag-think-body');
 });
 await check('进行中步骤实时展开；结束后折叠；失败时只展开失败行且可查看全部',async()=>{
  await scene('steps-running');assert.equal(await page.locator('.ag-step:visible').count(),2);await expanded('.ag-steps-toggle',true);
  await patch({text:'完成',steps:[{id:'s1',kind:'think',text:'分析画面构图',status:'done'},{id:'s2',kind:'image',text:'生成图片',status:'done'}]},false);assert.equal(await page.locator('.ag-step:visible').count(),0);assert.match(await page.locator('.ag-steps-toggle').innerText(),/已完成\s*2\s*个步骤/);await page.locator('.ag-steps-toggle').click();assert.equal(await page.locator('.ag-step:visible').count(),2);
  await scene('steps-failed');assert.equal(await page.locator('.ag-step.error:visible').count(),1);assert.equal(await page.locator('.ag-step.done:visible').count(),0);assert.match(await page.locator('.ag-steps-toggle').innerText(),/2\s*个步骤.*1\s*个失败/);await page.locator('.ag-steps-toggle').click();assert.equal(await page.locator('.ag-step:visible').count(),2);
 });
 await check('目标完成后自动收起计划并保留成果，展开可定位真实节点，详情保留内部信息',async()=>{
  await scene('running');const plan=page.locator('[data-agent-run-id="p19-current"] details.ag-run-plan');assert.equal(await plan.getAttribute('open'),'');await plan.locator('summary').click();assert.equal(await plan.getAttribute('open'),null);await plan.locator('summary').click();assert.equal(await plan.getAttribute('open'),'');
  await page.evaluate(()=>window.p19QA.finishRun());await settled();const card=page.locator('[data-agent-run-id="p19-current"]');assert.equal(await card.locator('details.ag-run-plan').getAttribute('open'),null);assert.match(await card.locator('details.ag-run-plan>summary').innerText(),/计划\s*3\/3\s*已完成/);assert.match(await card.locator('.ag-run-status').innerText(),/已完成/);assert.equal(await card.locator('.ag-run-results').isVisible(),true);assert.equal(await card.locator('.ag-run-result img:visible').count(),3);
  await card.locator('details.ag-run-plan>summary').click();const titles=['图片 1','海报 2','图片 3'];assert.deepEqual(await plan.locator('.ag-run-plan-title').allInnerTexts(),titles,'计划使用按作品区分的短名');assert.deepEqual(await card.locator('.ag-run-results>.ag-run-result>.ag-run-result-heading>b').allInnerTexts(),titles,'成果与计划短名一致');assert(!(await plan.innerText()).includes('放大到 3840×3840'),'执行长句不进入计划标题');await page.getByRole('button',{name:'定位任务：图片 1',exact:true}).click();assert.deepEqual(await page.evaluate(()=>window.p19QA.useBoard.getState().nodes.filter(n=>n.selected).map(n=>n.id)),['result-0']);
  assert.equal(await card.locator('.ag-run-details').getAttribute('open'),null);await card.locator('.ag-run-details>summary').click();await card.locator('.ag-run-technical>summary').click();const technicalText=await card.locator('pre.ag-run-technical-text').innerText();assert.match(technicalText,/required-images/);assert.match(technicalText,/3\/8/);for(const goal of ['放大到 3840×3840','制作另一张海报','整理最终图片'])assert(technicalText.includes(goal),'技术记录逐字保留完整执行要求：'+goal);const requirements=await page.evaluate(()=>window.p19QA.useAgentRuns.getState().runs.find(r=>r.id==='p19-current').goalSupervisor.deliverables);await card.locator('.ag-run-checks>summary').click();assert.deepEqual(await card.locator('.ag-run-check').evaluateAll(rows=>rows.map(row=>row.dataset.requirementId)),requirements.map(row=>row.id),'普通检查清单逐条对应原交付要求');await card.locator('.ag-run-details>summary').click();
 });
 await check('待做、进行中、失败和带旧图的返工行不显示产物指标，只有成功行显示',async()=>{
  for(const [name,status,rework,progress] of [['待做','pending',false,undefined],['进行中','running',false,42],['失败','failed',false,undefined],['返工中','running',true,67],['进度未知','running',true,undefined]]){
   await scene('running');
   await page.evaluate(([status,rework,progressPct])=>{
    window.p19QA.useBoard.setState(s=>({nodes:s.nodes.map(n=>n.id==='result-1'?{...n,data:{...n.data,status:status==='failed'?'error':status==='running'?'running':'done',progressPct}}:n)}));
    window.p19QA.useAgentRuns.setState(s=>({runs:s.runs.map(r=>r.id==='p19-current'?{...r,tasks:r.tasks.map((t,i)=>i===1?{...t,status,attempts:[...(rework?[{id:'old-attempt',signature:'old-input',status:'done',startedAt:1000,finishedAt:4000,assetIds:['old-image']}]:[]),{id:'current-attempt',signature:'new-input',status:status==='failed'?'error':'running',startedAt:5000}],...(status==='failed'?{error:'模型连接中断'}:{})}:t)}:r)}));
   },[status,rework,progress]);await settled();
   const rows=page.locator('[data-agent-run-id="p19-current"] .ag-run-plan-item'),row=rows.nth(1);
   assert.equal(await rows.nth(0).locator('.ag-run-plan-task small').innerText(),'3840×3840','成功行仍显示真实输出尺寸');
   assert.equal(await row.locator('.ag-run-plan-task small').count(),0,name+' 不能显示旧成果指标');
   assert(!/3840|3\.0\s*秒|路径/.test(await row.innerText()),name+' 不能显示旧图尺寸、路径或用时');
   assert(!(await row.locator('button').getAttribute('title')).includes('3840×3840'),name+' 悬停提示也不能泄露旧指标');
   assert.equal(await rows.nth(2).locator('.ag-run-plan-task small').count(),0,'其他待做行也不得显示旧图指标');
   assert.equal(await row.locator('progress').count(),status==='running'?1:0,name+' 只在进行中显示进度条');
   if(status==='running')assert.equal(await row.locator('progress').getAttribute('value'),progress===undefined?null:String(progress),name+' 使用真实百分比，未知时为不确定进度');
   if(rework)assert.equal(await page.locator('[data-agent-run-id="p19-current"] .ag-run-result').count(),1,'返工旧图不能进入本轮成果');
  }
 });
 await check('三主题及360px尺寸角标有不透明底色、框内留白和至少4.5:1对比度',async()=>{
  for(const width of [840,360])for(const theme of ['light','dark','black']){
   await page.setViewportSize({width,height:1000});await scene('completed');await page.evaluate(theme=>window.p19QA.setTheme(theme),theme);await settled();
   const samples=await page.locator('[data-agent-run-id="p19-current"] .ag-run-media-size').evaluateAll(elements=>{
    const ctx=document.createElement('canvas').getContext('2d');
    const rgba=color=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data];};
    const luminance=rgb=>{const values=rgb.slice(0,3).map(v=>v/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);return values[0]*0.2126+values[1]*0.7152+values[2]*0.0722;};
    return elements.map(el=>{const css=getComputedStyle(el),fg=rgba(css.color),bg=rgba(css.backgroundColor),a=luminance(fg),b=luminance(bg),rect=el.getBoundingClientRect(),frame=el.parentElement.getBoundingClientRect();return {text:el.textContent,color:css.color,background:css.backgroundColor,foregroundAlpha:fg[3],backgroundAlpha:bg[3],contrast:(Math.max(a,b)+0.05)/(Math.min(a,b)+0.05),insets:{left:rect.left-frame.left,top:rect.top-frame.top,right:frame.right-rect.right,bottom:frame.bottom-rect.bottom}};});
   });
   badgeContrast.push({theme,width,samples});assert.equal(samples.length,3,'三个实际成果均应有尺寸角标');
   for(const sample of samples){assert.equal(sample.foregroundAlpha,255,'文字不透明');assert.equal(sample.backgroundAlpha,255,theme+' 角标底色必须不透明，避免图片影响对比度');assert(sample.contrast>=4.5,theme+' 角标对比度不足：'+sample.contrast);for(const inset of Object.values(sample.insets))assert(inset>=6,'尺寸角标应在缩略图框内留白，不能贴边');}
  }
  await page.setViewportSize({width:840,height:1000});
 });
 await check('选中图片提示出现、消失，只通过显式按钮添加本轮参考并去重',async()=>{
  await scene('selection');assert.equal(await page.getByRole('button',{name:/^引用所选 \d+ 张$/}).count(),0);
  await page.evaluate(()=>window.p19QA.select(['plain-text']));await settled();assert.equal(await page.getByRole('button',{name:/^引用所选 \d+ 张$/}).count(),0,'文本result不能当作图片');
  await page.evaluate(()=>window.p19QA.select(['result-0','result-1','plain-text']));await settled();assert.equal(await page.getByRole('button',{name:'引用所选 2 张',exact:true}).isVisible(),true);assert.equal(await page.getByText('已选 2 个节点',{exact:true}).count(),0,'独立提示行已收进工具按钮');assert.deepEqual(await page.evaluate(()=>window.p19QA.useAgent.getState().attachments),[]);await page.getByRole('button',{name:/^引用所选 \d+ 张$/}).click();assert.deepEqual(await page.evaluate(()=>window.p19QA.useAgent.getState().attachments),await page.evaluate(()=>window.p19QA.images.slice(0,2)));await page.getByRole('button',{name:/^引用所选 \d+ 张$/}).click();assert.equal(await page.evaluate(()=>window.p19QA.useAgent.getState().attachments.length),2);
  await page.evaluate(()=>window.p19QA.select([]));await settled();assert.equal(await page.getByRole('button',{name:/^引用所选 \d+ 张$/}).count(),0);
 });
 if(phase!=='red')await check('四种状态三主题与360px截图、可见区域无工程术语或横向溢出',async()=>{
  // 前一个用例主动打开了技术记录；截图检查新用户默认视图，先重置本夹具的展开偏好。
  await page.evaluate(()=>{for(const name of ['main','steps','checks','usage','technical'])localStorage.removeItem('momo.agent.details.'+name);});
  await page.setViewportSize({width:840,height:1000});
  for(const state of ['running','completed','paused','failed'])for(const theme of ['light','dark','black']){
   await scene(state);await page.evaluate(theme=>window.p19QA.setTheme(theme),theme);await settled();const card=page.locator('[data-agent-run-id="p19-current"]');await card.scrollIntoViewIfNeeded();
   const status=await card.locator('.ag-run-status').innerText();assert.match(status,state==='running'?/进行中/:state==='completed'?/已完成/:state==='paused'?/已暂停|需要你处理/:/未完成|需要你处理/);
   assert.equal(await card.locator('.ag-run-details').getAttribute('open'),null,'默认详细记录应收起');const visible=await card.innerText();assert.doesNotMatch(visible,/总控|账本|回执|候选|封存|指纹|revision|required-images/,theme+' '+state+'：内部术语只保留在详细记录。实际显示：'+visible);
   const file=`${theme}-${state}.png`;await page.screenshot({path:path.join(out,file),animations:'disabled'});screenshots.push(file);themeColors[theme]=await page.evaluate(()=>({background:getComputedStyle(document.body).backgroundColor,text:getComputedStyle(document.body).color}));
  }
  assert.equal(new Set(Object.values(themeColors).map(v=>JSON.stringify(v))).size,3,'三主题必须使用不同真实令牌');
  await page.setViewportSize({width:360,height:1000});for(const theme of ['light','dark','black']){await scene('completed');await page.evaluate(theme=>window.p19QA.setTheme(theme),theme);await settled();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.equal(await page.locator('.agent-panel').evaluate(el=>Math.round(el.getBoundingClientRect().width)),320);const file=`${theme}-narrow-360.png`;await page.screenshot({path:path.join(out,file),animations:'disabled'});screenshots.push(file);}
 });
 await check('浏览器无未处理异常，不发外网或模型请求',async()=>{assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);});
 const screenshotBytes=(await Promise.all(screenshots.map(file=>fs.stat(path.join(out,file))))).reduce((sum,file)=>sum+file.size,0);assert(screenshotBytes<20*1024*1024,'截图总量不得超过20MB');
 const result={phase,at:new Date().toISOString(),port,scope:'真实AgentPanel/AgentRunFeed+真实Store；内存任务、SVG图片；无应用/模型/原生IO',checks,pass:checks.filter(t=>t.status==='PASS').length,fail:checks.filter(t=>t.status==='FAIL').length,alignment,themeColors,badgeContrast,screenshots,screenshotBytes,errors,externalRequests:requests};
 await fs.writeFile(path.join(out,phase==='red'?'red.json':'summary.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));if(result.fail)process.exitCode=1;
}finally{await browser?.close();await server.close();}
