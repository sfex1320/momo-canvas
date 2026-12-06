/** P13 后台浏览器：仅本工作区 HTTP 与 data/blob，不连接模型或桌面宿主。 */
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import http from 'node:http';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
export const cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-text');
export const evidence=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/p13-text-harness");
export async function report(name,value){await mkdir(evidence,{recursive:true});await writeFile(join(evidence,name+'.json'),JSON.stringify(value,null,2));}
export async function browserQA(source,work,{plugins=[],worker=false}={}){
 await mkdir(cache,{recursive:true});for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=cache;
 const bundle=await build({stdin:{contents:source,resolveDir:process.cwd(),loader:'tsx'},bundle:true,platform:'browser',format:'esm',write:false,loader:{'.md':'text','.css':'empty'},define:{'import.meta.env.DEV':'false'},plugins});
 const workerCode=worker?await build({entryPoints:['src/core/partsPixelWorker.ts'],bundle:true,platform:'browser',format:'esm',write:false}):undefined;
 const fontWorker=await build({entryPoints:['src/core/partsFontMatch.ts'],bundle:true,platform:'browser',format:'esm',write:false});
 const server=http.createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/'?'text/html; charset=utf-8':'text/javascript');res.end(req.url==='/'?'<meta charset="utf-8"><div id="root"></div><script type="module" src="/qa.js"></script>':req.url==='/partsPixelWorker.ts'?workerCode?.outputFiles[0].text:req.url==='/partsFontMatch.ts'?fontWorker.outputFiles[0].text:bundle.outputFiles[0].text);});
 const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
 let browser;const errors=[];
 try{await new Promise(r=>server.listen(Number(process.env.MOMO_QA_PORT??1462),'127.0.0.1',r));browser=await chromium.launch({headless:true});const context=await browser.newContext({permissions:['local-fonts']}),page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));const origin=`http://127.0.0.1:${server.address().port}`;
  await page.route('**/*',r=>r.request().url().startsWith(origin)||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());
  await page.goto(origin, { timeout: 120000 });await page.waitForFunction(()=>!!window.qa);const result=await work(page);if(errors.length)throw Error(errors.join('\n'));return result;
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
}
export const fixtureRoot=resolve('work/build-cache/parts-fixtures');
export async function fixture(name){return 'data:image/png;base64,'+(await readFile(join(fixtureRoot,name))).toString('base64');}
export async function realJob(){return JSON.parse(await readFile(join(fixtureRoot,'real-20261106/job.fixture.json'),'utf8'));}
