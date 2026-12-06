import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createServer} from './qa/p13-integ-vite.mjs';
const require=createRequire(import.meta.url),{chromium}=require(path.join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p19-paid/ui'),out=path.resolve(process.env.MOMO_QA_EVIDENCE??'docs/qa/p19/paid/ui');await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});Object.assign(process.env,{TEMP:cache,TMP:cache,TMPDIR:cache});
const port=Number(process.env.MOMO_QA_PORT??2195),origin='http://127.0.0.1:'+port,errors=[],external=[],shots=[],colors={};assert(Number.isInteger(port)&&port>=1024&&port<=65535&&(port<1761||port>1860));
const server=await createServer({root:process.cwd(),configFile:false,cacheDir:path.join(cache,'vite'),optimizeDeps:{entries:['scripts/qa/p19-paid-ui.html']},server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},esbuild:{jsx:'automatic'}});
let browser;
try{
await server.listen();browser=await chromium.launch({headless:true,args:['--explicitly-allowed-ports='+port],executablePath:process.env.MOMO_QA_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe'});const page=await browser.newPage({viewport:{width:1400,height:820}});
await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==origin){external.push(u.origin);return route.abort();}return route.continue();});page.on('pageerror',e=>errors.push(String(e)));
await page.goto(origin+'/scripts/qa/p19-paid-ui.html',{waitUntil:'commit',timeout:120000});await page.waitForFunction(()=>window.p19PaidUI?.ready,{},{timeout:90000});await page.waitForFunction(()=>[...document.images].every(i=>i.complete));
assert.equal(await page.locator('.react-flow__node-imageEdit').count(),3);for(const id of['outpaint','inpaint','textEdit','enhance','relight','multiAngle'])assert.equal(await page.locator('[data-id="'+id+'"] .img-main').count(),1);
assert.equal(await page.locator('[data-id="outpaint"] button').getByText('重新处理').count(),1);assert.equal(await page.locator('[data-id="outpaint"] button[title*="本次付费"]').isDisabled(),true);
for(const theme of['light','dark','black']){
await page.evaluate(theme=>window.p19PaidUI.setTheme(theme),theme);colors[theme]=await page.evaluate(()=>({bg:getComputedStyle(document.body).backgroundColor,text:getComputedStyle(document.body).color}));
await page.setViewportSize({width:1400,height:820});await page.evaluate(()=>window.p19PaidUI.edits());await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));let file='edits-'+theme+'.png';await page.screenshot({path:path.join(out,file),animations:'disabled'});shots.push(file);
await page.setViewportSize({width:1400,height:1250});await page.evaluate(()=>window.p19PaidUI.models());await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));file='models-'+theme+'.png';await page.screenshot({path:path.join(out,file),animations:'disabled'});shots.push(file);
}
assert.equal(new Set(Object.values(colors).map(JSON.stringify)).size,3);
await page.setViewportSize({width:360,height:1100});for(const id of['outpaint','inpaint','textEdit','enhance','relight','multiAngle']){await page.evaluate(id=>window.p19PaidUI.focus(id),id);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));const file='narrow-'+id+'.png';await page.screenshot({path:path.join(out,file),animations:'disabled'});shots.push(file);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await fs.writeFile(path.join(out,'summary.json'),JSON.stringify({exitCode:0,shots,colors,errors,external,scope:'六类真实节点组件；内存图片夹具，无模型/原生应用'},null,2));console.log('PASS six paid result nodes; three themes and 360px; no external requests');
}finally{await browser?.close();await server.close();}
