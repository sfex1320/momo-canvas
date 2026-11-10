/** 旧元素重绘/改字走真实 nodeEdit，仅生图函数返回本地桩；逐像素对照冻结旧算法。 */
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright')),ts=require('typescript');
const dir=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/test-node-edit-chroma-runtime');await mkdir(dir,{recursive:true});
const frozen=await readFile('docs/qa/parts-workflow-20261104/p9b/before/source/src/core/maskCanvas.ts','utf8');
const legacy=ts.transpileModule(frozen.slice(frozen.indexOf('export async function chromaKey('),frozen.indexOf('/** 透明图层')).replace('export async function','async function'),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
import {createServer} from './qa/p13-integ-vite.mjs';
const qaServer=await createServer({root:process.cwd(),configFile:false,cacheDir:(process.env.MOMO_QA_CACHE??process.env.TEMP)+'/vite',esbuild:{jsx:'automatic'},optimizeDeps:{entries:[],noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','zustand','zustand/shallow','zustand/react/shallow','nanoid','@xyflow/react','ag-psd','jszip','pdf-lib','pdfjs-dist','opencc-js','opencc-js/t2cn']},server:{host:'::1',port:Number(process.env.MOMO_QA_PORT??1430),strictPort:true,hmr:false,open:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
await qaServer.listen();
const origin=`http://[::1]:${process.env.MOMO_QA_PORT??1430}`,browser=await chromium.launch({headless:true}),page=await browser.newPage(),checks=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));page.setDefaultNavigationTimeout(120000);
await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());
await page.route('**/src/core/imageGeneration.ts*',r=>r.fulfill({contentType:'text/javascript',body:`export async function generateImage(card,req){window.chromaCalls.push({model:card.model,prompt:req.prompt,n:req.n});return [window.chromaFixture];}`}));
try{
 await page.goto(`${origin}/scripts/qa/quick-elements.html`);await page.waitForFunction(()=>window.qeQA?.job());
 await page.addScriptTag({content:`async function loadImg(src){const i=new Image();i.src=src;await i.decode();return i;}function canvasOf(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return [c,c.getContext('2d')];}${legacy};window.legacyKey=chromaKey;`});
 for(const [action,role,connected]of [['redraw','subject',true],['redraw','text',false],['retouch','text',false]]){
  const result=await page.evaluate(async({action,role,connected})=>{
   const q=window.qeQA;q.reset();const c=document.createElement('canvas');c.width=c.height=80;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,80,80);x.fillStyle='#186445';x.fillRect(10,10,60,60);x.fillStyle='#fff';x.fillRect(30,30,20,20);x.fillStyle='#dedede';x.fillRect(0,20,11,1);
   window.chromaFixture=c.toDataURL();window.chromaCalls=[];q.useBoard.getState().updateData('qa-source',{elemMeta:{role,text:'原字',box:[0,0,1,1]}});
   const expected=await legacyKey(window.chromaFixture,{key:[255,255,255],tolerance:36,soft:24,...(action==='redraw'?{edgeConnected:connected}:{})});
   const edit=await import('/src/core/nodeEdit.ts');if(action==='redraw')await edit.redrawElementImage('qa-source','保持设计');else await edit.retouchElementText('qa-source','新字');
   const node=q.useBoard.getState().nodes.find(n=>n.id==='qa-source');return {equal:node.data.src===expected,status:node.data.status,text:node.data.elemMeta.text,calls:window.chromaCalls,error:node.data.error};
  },{action,role,connected});
  assert.equal(result.status,'done',result.error);assert.equal(result.equal,true,'旧调用应与冻结算法逐像素相同');assert.equal(result.calls.length,1);assert.equal(result.calls[0].n,1);if(action==='retouch')assert.equal(result.text,'新字');
  checks.push(`${action}/${role} 与旧色键输出一致、仅一次桩请求`);console.log(`通过：${checks.at(-1)}`);
 }
 assert.deepEqual(errors,[]);checks.push('浏览器无未捕获异常');console.log('通过：浏览器无未捕获异常');
}finally{await browser.close();await qaServer.close();await writeFile(join(dir,'results.json'),JSON.stringify({checks,errors},null,2));}
console.log(`旧元素色键调用 ${checks.length} 项通过`);
