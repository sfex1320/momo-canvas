/** P13 隔离浏览器夹具：产品组件与核心真实运行，仅模型边界为可控桩。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {createServer} from './p13-integ-vite.mjs';
export async function recognitionHarness(name) {
  for(const key of ['TEMP','TMP','TMPDIR'])assert.match(process.env[key]??'',/^G:[\\/]/i);
  const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
  const cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-recognize',name),dir=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/p13-recognition-harness");
  await mkdir(cache,{recursive:true});await mkdir(dir,{recursive:true});
  const raw=JSON.parse(await readFile('work/build-cache/parts-fixtures/real-20261106/job.fixture.json','utf8'));
  // 不复制图片编码和渲染产物；语义、名称、坐标逐字取自真实任务。
  const items=raw.items.map(({id,name,role,description,spec,text,box})=>({id,name,role,description,spec,text,box,selected:true,status:'idle'}));
  await writeFile(join(cache,'index.html'),'<!doctype html><html lang="zh-CN" data-theme="light"><meta charset="utf-8"><div id="root"></div><script type="module" src="./harness.tsx"></script></html>');
  await writeFile(join(cache,'harness.tsx'),`import '/scripts/qa/quick-elements';
import * as rules from '/src/core/quickElementRules';import * as prompt from '/src/core/partsPrompt';import {useRunTasks} from '/src/core/runControl';
const q=window.qeQA;Object.assign(q,{rules,prompt,useRunTasks,fixture:${JSON.stringify(items)},modelCalls:[],modelMode:'auto'});
q.reply=(tag='新模型')=>q.job().items.map((i,n)=>({index:n+1,name:tag+'构件'+(n+1),role:'decoration',appearance:'当前框中的图形',colors:'原配色',shape:'当前轮廓',material:'平涂',text:'',completion:'按当前范围补全',extra:''}));
q.seedRecognition=async(fixture=false)=>{q.reset();let j=await q.seed();q.useSettings.setState(s=>({settings:{...s.settings,models:{...s.settings.models,providers:s.settings.models.providers.map(p=>({...p,models:{...p.models,chat:{protocol:'openai',models:['gpt-4o','gpt-4.1']}}}))}}}));
j=q.engine.editQuickElements(j,{items:fixture?structuredClone(q.fixture):j.items.map((i,n)=>({...i,name:'部件 '+(n+1),description:''}))});q.useUi.setState({quickElementStep:2});return j;};
q.idle=()=>!q.engine.quickElementsBusy(q.job().id)&&!q.useRunTasks.getState().tasks['quick-panel:qa-source'];
`);
  const port=Number(process.env.MOMO_QA_PORT??1461),origin=`http://[::1]:${port}`;
  const server=await createServer({configFile:false,root:process.cwd(),cacheDir:join(cache,'vite-cache'),esbuild:{jsx:'automatic'},optimizeDeps:{entries:[join(cache,'harness.tsx')]},server:{host:'::1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
  await server.listen();const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],checks=[],failures=[],metrics={};
  page.setDefaultTimeout(12000);page.setDefaultNavigationTimeout(180000);page.on('pageerror',e=>{errors.push(e.message);console.error('浏览器错误：'+e.message);});
  await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());
  await page.route('**/src/core/services/llm.ts*',r=>r.fulfill({contentType:'text/javascript',body:`export const OPTIMIZE_SYSTEM='';export const prepareVisionMessages=async m=>m;export const chatOnce=()=>{throw Error('不允许其他对话');};export const chatPromptResult=chatOnce;export async function chatStream(card,msgs,opts){const q=window.qeQA,c={model:card.model,text:msgs[0].text,aborted:false};q.modelCalls.push(c);opts.signal.addEventListener('abort',()=>c.aborted=true,{once:true});
if(q.modelMode==='failure')throw Error('桩模型识别失败');return new Promise(resolve=>{c.finish=(tag='新模型')=>resolve({text:JSON.stringify({elements:opts.system.includes('"box"')?[{...q.reply(tag)[0],box:[.1,.1,.2,.3]}]:q.reply(tag)})});if(q.modelMode!=='defer')c.finish(card.model);});}` }));
  await page.route('**/src/core/imageGeneration.ts*',r=>r.fulfill({contentType:'text/javascript',body:"export async function generateImage(){throw Error('P13 禁止真实生图');}"}));
  await page.goto(origin+'/'+relative(process.cwd(),join(cache,'index.html')).replaceAll('\\','/'));await page.waitForFunction(()=>window.qeQA?.seedRecognition&&window.qeQA.job());
  const check=async(label,fn)=>{try{await fn();checks.push(label);console.log('通过：'+label);}catch(e){failures.push({label,error:String(e.stack??e)});throw e;}};
  const seed=async(fixture=false)=>{await page.evaluate(f=>window.qeQA.seedRecognition(f),fixture);await page.locator('.qe-dialog[data-parts-step="2"]').waitFor();await page.waitForFunction(()=>window.qeQA.idle());};
  const close=async()=>{await writeFile(join(dir,name+'-results.json'),JSON.stringify({passed:checks.length,checks,errors,failures,metrics},null,2));await browser.close();await server.close();};
  return {page,dir,checks,errors,metrics,check,seed,close};
}
