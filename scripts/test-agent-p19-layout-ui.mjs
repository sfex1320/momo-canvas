// P19：真实分区/节点组件、前后几何及三主题截图；不初始化桌面工程或模型。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createServer} from './qa/p13-integ-vite.mjs';
const root=process.cwd(),require=createRequire(import.meta.url),{chromium}=require(path.join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const cache=path.resolve(process.env.MOMO_QA_CACHE??path.join(root,'work/build-cache/p19-layout/ui')),out=path.resolve(process.env.MOMO_QA_EVIDENCE??path.join(cache,'evidence'));
await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});Object.assign(process.env,{TEMP:cache,TMP:cache,TMPDIR:cache});
const port=Number(process.env.MOMO_QA_PORT??1915),origin='http://127.0.0.1:'+port,measureOnly=process.argv.includes('--measure-only'),cycle=process.argv.includes('--cycle');
const server=await createServer({root,configFile:false,cacheDir:path.join(cache,'vite'),optimizeDeps:{entries:['scripts/qa/agent-p19-layout.html']},server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},esbuild:{jsx:'automatic'}});
const errors=[],requests=[],screenshots=[],themeColors={};let browser;
const measure=page=>page.evaluate(()=>{
  const box=el=>{const b=el.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height,bottom:b.bottom,right:b.right};};
  const examples=[];
  for(const kind of ['before','after']){
    const root=document.querySelector(`[data-case="${kind}"]`),node=root.querySelector(`.react-flow__node[data-id="${kind}_result_0"]`),head=node.querySelector('.mnode-head'),toolbar=node.querySelector('.mnode-toolbar'),parentId=window.p19LayoutQA[kind].find(n=>n.id==='result_0').parentId,group=root.querySelector(`.react-flow__node[data-id="${kind}_${parentId}"]`),groupHead=group.querySelector('.gn-head'),scale=node.getBoundingClientRect().width/320;
    const g=box(groupHead),h=box(head),t=box(toolbar),n=box(node);
    examples.push({kind,zoom:scale,groupHeader:g,memberTitle:h,memberBody:n,toolbar:t,cssPixels:{groupHeaderHeight:g.height/scale,memberTitleHeight:h.height/scale,memberTitleTopOffset:(h.y-n.y)/scale,toolbarHeight:t.height/scale,toolbarTopOffset:(t.y-n.y)/scale,headerToMemberTitle:(h.y-g.bottom)/scale}});
  }
  return examples;
});
try{
 await server.listen();browser=await chromium.launch({headless:true,executablePath:process.env.MOMO_QA_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const context=await browser.newContext({viewport:{width:1600,height:1490}});
 await context.route('**/*',route=>{const u=new URL(route.request().url());if(!['http:','https:'].includes(u.protocol)||u.origin===origin)return route.continue();requests.push(u.origin);return route.abort();});
 const page=await context.newPage();page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(origin+'/scripts/qa/agent-p19-layout.html'+(measureOnly?'?baseline=1':cycle?'?cycle=1':''),{waitUntil:'domcontentloaded',timeout:120000});
 await page.locator('[data-case="after"] .react-flow__node').first().waitFor();
 await page.waitForFunction(()=>[...document.querySelectorAll('.react-flow__viewport')].every(v=>getComputedStyle(v).transform!=='none'));
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const dimensions=await measure(page);console.log(JSON.stringify({dimensions,errors,externalRequests:requests},null,2));
 if(measureOnly){await fs.writeFile(path.join(out,'baseline-measurements.json'),JSON.stringify({dimensions,errors,externalRequests:requests},null,2));await page.locator('[data-case="before"]').screenshot({path:path.join(out,'baseline.png'),animations:'disabled'});assert.deepEqual(errors,[]);}
 else{
  const proof=await page.evaluate(()=>({groupsBefore:window.p19LayoutQA.before.filter(n=>n.type==='group').length,groupsAfter:window.p19LayoutQA.after.filter(n=>n.type==='group').length,sections:window.p19LayoutQA.sections.map(s=>({title:s.title,groupId:s.groupId,bounds:s.bounds})),nested:window.p19LayoutQA.after.filter(n=>n.type==='group'&&n.parentId).length,records:window.p19LayoutQA.after.filter(n=>n.id.startsWith('record_')).map(n=>({id:n.id,parentId:n.parentId}))}));
  assert.equal(proof.groupsBefore,8);assert.equal(proof.groupsAfter,3);assert.equal(proof.nested,0);assert(proof.records.every(n=>!n.parentId));assert.equal(proof.sections[1].bounds.x,proof.sections[2].bounds.x);assert(proof.sections[1].bounds.y<proof.sections[2].bounds.y);
  if(cycle){assert.equal(proof.sections[0].bounds.x,proof.sections[1].bounds.x);assert(proof.sections[0].bounds.y<proof.sections[1].bounds.y);await page.locator('.ag-run-feed [role="status"]').filter({hasText:'有 1 条回连线无法避开'}).waitFor();proof.cycleStatus=await page.locator('.ag-run-feed [role="status"]').filter({hasText:'有 1 条回连线无法避开'}).textContent();}
  assert(dimensions.find(m=>m.kind==='after').cssPixels.headerToMemberTitle>=6,'组头与外置成员标题必须留出实际渲染空隙');
  await page.locator('[data-case="after"] .react-flow__node[data-id="after_result_0"] .mnode').hover();
  await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('[data-case="after"] .react-flow__node[data-id="after_result_0"] .mnode-toolbar')).opacity)===1);
  const activeDimensions=await measure(page);
  const active=activeDimensions.find(m=>m.kind==='after');assert((active.toolbar.y-active.groupHeader.bottom)/active.zoom>=6,'成员悬停工具条也必须避开组头');
  await page.mouse.move(0,0);
  const group=page.locator('[data-case="after"] .react-flow__node-group').first(),hint=group.locator('.gn-hint');
  assert.equal(await hint.evaluate(el=>{const s=getComputedStyle(el);return s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)>0;}),false,'Ctrl提示默认隐藏');
  await group.locator('.gn-head').hover();
  await page.waitForFunction(el=>Number(getComputedStyle(el).opacity)===1,await hint.elementHandle());
  assert.equal(await hint.evaluate(el=>{const s=getComputedStyle(el);return s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)>0;}),true,'悬停显示Ctrl提示');
  await page.mouse.move(0,0);
  await group.locator('.gn-head').click();
  await page.waitForFunction(()=>!!document.querySelector('[data-case="after"] .group-node.sel'));
  await page.mouse.move(0,0);
  assert.equal(await hint.evaluate(el=>{const s=getComputedStyle(el);return s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)>0;}),true,'选中显示Ctrl提示');
  await page.locator('[data-case="after"] .react-flow__pane').click({position:{x:5,y:5}});await page.mouse.move(0,0);
  const setTheme=async theme=>{await page.evaluate(theme=>window.p19LayoutQA.setTheme(theme),theme);await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));};
  for(const theme of ['light','dark','black']){await setTheme(theme);const file=theme+'-before-after.png';await page.screenshot({path:path.join(out,file),fullPage:true,animations:'disabled'});screenshots.push(file);themeColors[theme]=await page.evaluate(()=>({background:getComputedStyle(document.body).backgroundColor,text:getComputedStyle(document.body).color}));}
  assert.equal(new Set(Object.values(themeColors).map(v=>JSON.stringify(v))).size,3,'三主题实际令牌必须不同');
  await page.setViewportSize({width:390,height:1400});await setTheme('light');await page.evaluate(()=>window.p19LayoutQA.fitAll());await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'窄窗口页面不能横向溢出');
  const narrow='light-narrow-before-after.png';await page.screenshot({path:path.join(out,narrow),fullPage:true,animations:'disabled'});screenshots.push(narrow);
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);await fs.writeFile(path.join(out,'summary.json'),JSON.stringify({proof,dimensions,activeDimensions,themeColors,screenshots,errors,externalRequests:requests,exitCode:0},null,2));console.log('PASS P19 三主题与窄窗口排版前后、真实组件间距和提示显隐');
 }
}catch(error){await fs.writeFile(path.join(out,'failure.json'),JSON.stringify({error:String(error),errors,externalRequests:requests},null,2));throw error;}finally{await browser?.close();await server.close();}
