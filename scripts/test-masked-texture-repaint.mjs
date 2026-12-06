import path from 'node:path';
import assert from 'node:assert/strict';
import {writeFile, mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {chromium}=require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const root=process.cwd(), core=path.join(root,'src/core');
const input=process.env.MOMO_MASKTEX_SRC || path.join(core,'maskedTextureRepaint.ts');
const stubs = new Map(Object.entries({
  'stores/settingsStore': "export const useSettings={getState:()=>({settings:window.q.settings})};export const describeModelSelection=()=>window.q.selection,resolveModelCard=()=>window.q.card;",
  'stores/usageStore': "export const useUsage={getState:()=>({loaded:true,todayCost:()=>0,record:(_card,opts)=>window.q.usage.push(opts)})};",
  'stores/boardStore': "export const useBoard={getState:()=>window.q.board};",
  nodeImages: "export const nodeMainImage=node=>node?.src;",
  runControl: "export const acquireSlot=async signal=>{signal.throwIfAborted();window.q.slots++;return ()=>--window.q.slots;};",
  imageGeneration: `export const generateImage=async (card,req)=>{const q=window.q;q.requests.push({card,req});if(q.pause)await new Promise(r=>q.resume=r);if(q.fail)throw Error('模型拒绝');return [q.result];};`,
}));
// 使用生产请求构造、预算、定价和像素函数，只替换用户状态、调度槽及模型发送。
const bundled=await build({entryPoints:[input],bundle:true,platform:'browser',globalName:'api',format:'iife',write:false,define:{'import.meta.env.DEV':'false'},plugins:[{name:'offline',setup(b){
 b.onResolve({filter:/^\./},a=>{
   const base=a.importer===input?core:a.resolveDir, resolved=path.resolve(base,a.path);
   const key=path.relative(core,resolved).replaceAll('\\','/');
   if(stubs.has(key))return {path:key,namespace:'stub'};
   if(a.importer===input)return {path:resolved+'.ts'};
 });
 b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs.get(a.path)}));
}}]});
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage();await page.route('**/*',r=>r.abort());await page.setContent('<!doctype html>');
 await page.evaluate(()=>{window.__TAURI_INTERNALS__={};});
 await page.addScriptTag({content:bundled.outputFiles[0].text});
 const checks=await page.evaluate(async()=>{
   const checks=[],check=(label,ok)=>{if(!ok)throw Error(label);checks.push(label);};
   const canvas=document.createElement('canvas');canvas.width=64;canvas.height=32;
   const ctx=canvas.getContext('2d');ctx.fillStyle='#123456';ctx.fillRect(0,0,64,32);
   const src=canvas.toDataURL();ctx.clearRect(0,0,64,32);ctx.fillStyle='white';ctx.fillRect(5,5,1,1);
   const mask=await new Promise(resolve=>canvas.toBlob(resolve));
   const getAlpha = async (url,x,y)=>{const image=new Image();image.src=url;await image.decode();
     const c=document.createElement('canvas');c.width=64;c.height=32;const cx=c.getContext('2d');cx.drawImage(image,0,0);return cx.getImageData(x,y,1,1).data[3];};
   const q=window.q={settings:{pricing:{overrides:{}},budget:{},customProtocols:[]},selection:{source:'default'},card:{id:'a',name:'A',model:'gpt-image-2',protocol:'openai',baseUrl:'https://fixture.invalid'},board:{activeId:'board',loaded:true,boards:{board:{}},archived:{},nodes:[{id:'source',src}],edges:[]},requests:[],usage:[],slots:0,result:src};
   const run=(signal=new AbortController().signal)=>api.repaintMaskedTexture('source',src,mask,signal,src);
   const rejects=async (fn,pat)=>{let message='';try{await fn();}catch(e){message=String(e);}if(!pat.test(message))throw Error('预期 '+pat+'，实际 '+message);};
   const info=api.getMaskedTextureRepaintInfo();check('默认模型和预估费用',info.available&&info.cost==='预计 ¥0.12'&&info.label.includes('gpt-image-2'));
   q.selection.source='fallback';check('缺失默认模型时禁用',!api.getMaskedTextureRepaintInfo().available);
   await rejects(run,/默认绘画模型/);q.selection.source='default';
   q.settings.budget.perRunCap=.02;await rejects(run,/单次上限/);check('预算拒绝时零提交零记账',!q.requests.length&&!q.usage.length&&q.slots===0);
   q.settings.budget={confirmOverCost:.03};window.confirm=()=>false;await rejects(run,/取消/);check('取消费用确认零提交',!q.requests.length&&!q.usage.length);
   q.settings.budget={};const result=await run();const req=q.requests[0].req;
   check('返回可持久使用的候选',result===src&&q.board.nodes.length===1);
   check('原图与柔化参考在位、单图单次编辑',req.n===1&&req.singleSubmit&&req.operation==='edit'&&req.refImages[0]===src&&req.refImages.length===2&&req.prompt.includes('图2'));
   check('原生蒙版在单像素选区透明，外部不透明',await getAlpha(req.mask,5,5)===0&&await getAlpha(req.mask,2,2)===255);
   check('成功写入用量并释放调度槽',q.usage.length===1&&q.usage[0].ok&&q.usage[0].images===1&&q.slots===0);
   q.card={...q.card,protocol:'codex',model:'codex-image'};check('会员显示额度',api.getMaskedTextureRepaintInfo().cost.includes('会员'));
   await run();const codex=q.requests.at(-1).req;check('会员原图＋红色选区＋柔化参考',!codex.mask&&codex.refImages.length===3&&codex.refImages[0]===src&&codex.refImages[1]!==src&&codex.prompt.includes('图3'));
   q.card={...q.card,protocol:'custom:one',model:'vendor'};const proto={id:'one',name:'one',role:'image',submit:{url:'https://fixture.invalid',body:'{"prompt":"{{prompt}}","image":"{{image}}"}'}};q.settings.customProtocols=[proto];
   check('无法发送选区的单图模板禁用',!api.getMaskedTextureRepaintInfo().available);
   proto.submit.body='{"prompt":"{{prompt}}","image":"{{image}}","mask":"{{mask}}"}';await run();
   check('单图真蒙版模板保留选区',q.requests.at(-1).req.mask&&q.requests.at(-1).req.refImages.length===1);
   q.fail=true;const previous=q.requests.length;await rejects(run,/模型拒绝/);check('失败仅提交一次并记录失败',q.requests.length===previous+1&&q.usage.at(-1).ok===false&&q.slots===0);q.fail=false;
   const ctrl=new AbortController();ctrl.abort();await rejects(()=>run(ctrl.signal),/AbortError/);check('提前取消零提交',q.requests.length===previous+1);
   const late=new AbortController();q.pause=true;const active=run(late.signal);while(!q.resume)await new Promise(r=>setTimeout(r,5));
   await rejects(run,/正在进行/);late.abort();q.resume();await rejects(()=>active,/AbortError/);
   check('双击仅一笔，取消后拒绝迟到候选，已返回产出仍记账',q.requests.length===previous+2&&q.usage.at(-1).ok&&q.slots===0);
   return checks;
 });
 assert.ok(checks.length>=14);console.log(checks.map(s=>'PASS '+s).join('\n'));
 if(process.env.MOMO_QA_EVIDENCE){await mkdir(process.env.MOMO_QA_EVIDENCE,{recursive:true});await writeFile(path.join(process.env.MOMO_QA_EVIDENCE,'masked-texture-repaint.json'),JSON.stringify({checks,modelRequests:0},null,2));}
}finally{await browser.close();}
