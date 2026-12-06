import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createServer} from "./qa/p13-integ-vite.mjs";
const root=process.cwd(),require=createRequire(import.meta.url),{chromium}=require(path.join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const cache=path.resolve(process.env.MOMO_QA_CACHE??path.join(root,'work/build-cache/p18-g2')),out=process.env.MOMO_QA_EVIDENCE??path.join(cache,'ui');await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});
Object.assign(process.env,{TEMP:cache,TMP:cache,TMPDIR:cache});
const errors=[],requests=[],screenshots=[],themeColors={};
const port=Number(process.env.MOMO_QA_PORT??1890);const origin='http://127.0.0.1:'+port;
const server=await createServer({root,configFile:false,cacheDir:path.join(cache,'vite-ui'),optimizeDeps:{entries:['scripts/qa/agent-p18-g2.html']},server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},esbuild:{jsx:'automatic'}});
let browser;
try{
 await server.listen();browser=await chromium.launch({headless:true,executablePath:process.env.MOMO_QA_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const context=await browser.newContext({viewport:{width:960,height:980}});
 await context.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==origin){requests.push(u.origin);return route.abort();}return route.continue();});
 const page=await context.newPage();page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(origin+'/scripts/qa/agent-p18-g2.html',{waitUntil:'domcontentloaded',timeout:120000});await page.locator('.ag-run-results').waitFor();
 const proof=await page.evaluate(()=>window.g2QA.proof);assert.deepEqual(proof,{applies:1,applied:true,changed:true,restored:true,onlyOneUndo:true});
 const old=page.locator('.ag-run-old-versions');assert.equal(await old.getAttribute('open'),null);assert.equal(await page.locator('.ag-run-result-old').count(),3);
 assert.equal(await page.locator('.ag-run-results>.ag-run-result').count(),3);
 const setTheme=theme=>page.evaluate(theme=>{window.g2QA.setTheme(theme);return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));},theme);
 for(const theme of ['light','dark','black']){await setTheme(theme);const file=theme+'-collapsed.png';await page.screenshot({path:path.join(out,file),fullPage:true,animations:'disabled'});screenshots.push(file);assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),theme);themeColors[theme]=await page.evaluate(()=>({background:getComputedStyle(document.body).backgroundColor,text:getComputedStyle(document.body).color}));}
 assert.equal(new Set(Object.values(themeColors).map(c=>JSON.stringify([c.background,c.text]))).size,3,'三主题须实际应用不同令牌');
 await page.locator('.ag-run-details > summary').click();assert.equal(await page.locator('.ag-run-details').getAttribute('open'),'','详细记录展开后才能访问旧版本');const technical=page.locator('.ag-run-technical');await technical.locator('summary').first().click();assert.equal(await technical.getAttribute('open'),'','旧版本归入技术记录，展开后保留原查看与定位能力');await old.locator('summary').first().click();
 const oldVersionTitle='文本创作 · 人物小传原稿 · 第 1 版';
 const oldVersion=old.getByRole('button',{name:'定位成果：'+oldVersionTitle,exact:true});
 assert.equal(await oldVersion.count(),1,'旧版本定位入口必须保留完整短标题与第 1 版');
 await oldVersion.click();assert.deepEqual(await page.evaluate(()=>window.g2QA.useBoard.getState().nodes.filter(n=>n.selected).map(n=>n.id)),['character-old']);
 const expanded='black-expanded.png';await page.screenshot({path:path.join(out,expanded),fullPage:true,animations:'disabled'});screenshots.push(expanded);
 await page.setViewportSize({width:360,height:900});for(const theme of ['light','dark','black']){await setTheme(theme);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);const file=theme+'-narrow.png';await page.screenshot({path:path.join(out,file),fullPage:true,animations:'disabled'});screenshots.push(file);}
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);await fs.writeFile(path.join(out,'summary.json'),JSON.stringify({proof,screenshots,themeColors,errors,externalRequests:requests,exitCode:0},null,2));console.log('PASS 三主题实际令牌、展开旧版、旧版定位、360px 窄窗口及真实 Store 一次撤销');
}catch(error){await fs.writeFile(path.join(out,'failure.json'),JSON.stringify({error:String(error),errors,externalRequests:requests},null,2));throw error;}finally{await browser?.close();await server.close();}
