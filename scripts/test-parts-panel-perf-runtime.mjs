/** P10c2：仅 QA 页注入 DevTools hook；真实面板交互，模型和秒级进度使用本地桩。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join,relative} from 'node:path';
import {createServer} from './qa/p13-integ-vite.mjs';
import {createServer as createPortProbe} from 'node:net';

const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const phase=process.env.MOMO_QA_PHASE??'after',root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??process.env.TEMP??'work/build-cache/p10c2/panel-perf','panel-perf');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-panel-perf-runtime"),port=Number(process.env.MOMO_QA_PORT??1434),origin=`http://[::1]:${port}`;
assert.ok(['before','after'].includes(phase),'MOMO_QA_PHASE 必须为 before 或 after');
for(const key of ['TEMP','TMP','TMPDIR'])assert.match(process.env[key]??'',/^G:[\\/]/i,key+' 必须在 G 盘');
await mkdir(cache,{recursive:true});await mkdir(evidence,{recursive:true});
await new Promise((accept,reject)=>{const s=createPortProbe();s.once('error',reject);s.listen(port,'::1',()=>s.close(accept));});
const hook=`(() => {
 const stats={components:{},instances:{},roots:0};
 const previous=new WeakMap();
 const visit=(f,path,old,next)=>{if(!f)return;next.set(path,f);const t=f.type,raw=t?.displayName??t?.name??t?.type?.displayName??t?.type?.name,n=raw?.replace(/^(PartRow|PartsStatusBar|PartsStepToolbar|PartsListToolbar|PartsPreview)\\d+$/,'$1');
  if(f!==old.get(path)&&n&&[0,11,15].includes(f.tag)&&(f.flags&1)){stats.components[n]=(stats.components[n]??0)+1;const id=f.memoizedProps?.item?.id??f.key??'';const key=n+(id?':'+id:'');stats.instances[key]=(stats.instances[key]??0)+1;}
  let i=0;for(let c=f.child;c;c=c.sibling)visit(c,path+'/'+(c.key??i++),old,next);
 };
 window.__panelCommits=stats;
 window.__REACT_DEVTOOLS_GLOBAL_HOOK__={supportsFiber:true,inject:()=>1,onCommitFiberRoot:(_,r)=>{stats.roots++;const next=new Map();visit(r.current,'root',previous.get(r)??new Map(),next);previous.set(r,next);},onCommitFiberUnmount:()=>{}};
})();`;
const harness=`import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {QuickElementsPanel} from '/src/modules/canvas/QuickElementsPanel';
import {useBoard} from '/src/core/stores/boardStore';
import {useUi} from '/src/core/stores/uiStore';
import {useSettings} from '/src/core/stores/settingsStore';
import {DEFAULT_SETTINGS} from '/src/core/types';
import {quickElementFingerprint} from '/src/core/quickElementRules';
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';
const sheet=document.createElement('canvas');sheet.width=3840;sheet.height=2160;const ctx=sheet.getContext('2d');
const pixels=ctx.createImageData(sheet.width,sheet.height);let seed=0x12345678;
for(let p=0;p<pixels.data.length;p+=4){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;const v=(seed>>>28)*16;pixels.data[p]=pixels.data[p+1]=pixels.data[p+2]=v;pixels.data[p+3]=255;}
ctx.putImageData(pixels,0,0);const src=sheet.toDataURL('image/png');sheet.width=sheet.height=1;
const small=document.createElement('canvas');small.width=small.height=64;const sc=small.getContext('2d');sc.fillStyle='#247746';sc.fillRect(4,4,56,56);const resultSrc=small.toDataURL();
let draft={version:1,id:'panel-perf-job',boardId:'panel-perf-board',sourceNodeId:'panel-perf-source',sourceSrc:src,sourceSize:{width:3840,height:2160},requirements:'保持形状',revision:1,config:{resolution:'original',quality:'auto',view:'original'},items:Array.from({length:10},(_,n)=>({id:'part-'+n,name:'部件 '+(n+1),role:'decoration',description:'保持原形',selected:true,status:'done',box:[.04+(n%5)*.19,.1+Math.floor(n/5)*.48,.14,.32]}))};
draft={...draft,items:draft.items.map(i=>({...i,result:{src:resultSrc,rawSrc:resultSrc,width:64,height:64,alpha:{kind:'transparent',message:'真实透明底',transparentFraction:.2,visibleFraction:.8},inputFingerprint:quickElementFingerprint(draft,i),meetsTarget:true,method:'redraw'}}))};
const nodes=[{id:'panel-perf-source',type:'image',position:{x:0,y:0},data:{src,status:'done',quickElementJob:draft}}];
useBoard.setState({activeId:draft.boardId,loaded:false,nodes,edges:[],boards:{[draft.boardId]:{meta:{id:draft.boardId,name:'P10c2 隔离性能',createdAt:1,updatedAt:1},nodes,edges:[]}},archived:{}});
useSettings.setState({settings:{...DEFAULT_SETTINGS,models:{providers:[{id:'qa',name:'本地桩',baseUrl:'http://127.0.0.1:1',apiKey:'qa-only',models:{image:{protocol:'codex',models:['gpt-image-2.5']}}}],defaults:{image:'qa::gpt-image-2.5'}}}});
useUi.setState({quickElementStep:3});document.documentElement.dataset.theme='light';
createRoot(document.getElementById('root')).render(<QuickElementsPanel nodeId='panel-perf-source' onClose={()=>{}} onPoster={()=>{}}/>);
const q=window.panelQA={job:()=>useBoard.getState().nodes[0].data.quickElementJob,useBoard,useUi,progressTicks:0,sourceBytes:src.length,frames:[],active:false,raf:0};
function frame(){q.raf++;requestAnimationFrame(frame);}requestAnimationFrame(frame);
// 从真实输入事件开始，到 React 同步提交及样式/布局计算结束；按显示帧合并主线程工作量，不含等待 vsync 的空闲时间。
const starts=new WeakMap(),finished=new WeakSet(),events=['pointerdown','pointermove','pointerup','click'];
for(const type of events)window.addEventListener(type,e=>{if(q.active&&e.target?.closest?.('.qe-dialog,.qe-popover'))starts.set(e,{start:performance.now(),raf:q.raf});},true);
const finishEvent=e=>{const point=starts.get(e);if(!point||finished.has(e))return;finished.add(e);const {start,raf}=point;
 queueMicrotask(()=>{if(!q.active)return;flushSync(()=>{});document.querySelector('.qe-dialog')?.getBoundingClientRect();document.querySelectorAll('.qe-task,.qe-popover').forEach(e=>e.getBoundingClientRect());
  let f=q.frames.at(-1);if(!f||f.raf!==raf){f={raf,workMs:0,events:0};q.frames.push(f);}f.workMs+=performance.now()-start;f.events++;
 });
};
q.start=()=>{for(const type of events)for(const el of [document.getElementById('root'),document.body]){el.removeEventListener(type,finishEvent);el.addEventListener(type,finishEvent);}q.frames=[];const s=window.__panelCommits;s.components={};s.instances={};s.roots=0;q.active=true;};
q.finish=()=>{q.active=false;return {components:{...window.__panelCommits.components},instances:{...window.__panelCommits.instances},rootCommits:window.__panelCommits.roots,frames:q.frames};};
`;
await writeFile(join(cache,'harness.tsx'),harness);
await writeFile(join(cache,'index.html'),`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"/><script>${hook}</script></head><body><div id="root"></div><script type="module" src="./harness.tsx"></script></body></html>`);
const server=await createServer({configFile:false,root,cacheDir:join(cache,'vite-cache'),esbuild:{jsx:'automatic'},optimizeDeps:{entries:[join(cache,'harness.tsx')]},server:{host:'::1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/src-tauri/**','**/docs/**','**/work/**']}},logLevel:'error'});
const errors=[],blocked=[],scenarios=[],result={phase,sourceSize:{width:3840,height:2160},items:10,port,reactHook:'onCommitFiberRoot + PerformedWork function fibers',frameMetric:'每个显示帧内，输入事件到 React 提交和强制布局的主线程工作量之和（ms；排除等待 vsync）',errors,blocked,scenarios};let browser;
const summary=samples=>{const a=samples.map(f=>f.workMs).sort((a,b)=>a-b),n=a.length;return {median:n?(a[Math.floor((n-1)/2)]+a[Math.ceil((n-1)/2)])/2:0,p95:n?a[Math.ceil(n*.95)-1]:0,max:n?a.at(-1):0,count:n};};
try{
 await server.listen();browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(12000);
 page.on('pageerror',e=>errors.push(e.message));page.on('crash',()=>errors.push('Chromium renderer crash'));
 await page.route('**/*',r=>{const u=r.request().url();if(u.startsWith(origin+'/')||/^(data:|blob:)/.test(u))return r.continue();blocked.push(u);return r.abort();});
 await page.route('**/src/core/quickElements.ts',r=>r.fulfill({contentType:'text/javascript',body:`export * from '/src/core/quickElements.ts?qa-real';import {beginTask,endTask} from '/src/core/runControl.ts';export async function runQuickElements(job,ids,kind,report){const q=window.panelQA,signal=beginTask('quick-elements:'+job.id,'隔离重绘',{nodeId:job.sourceNodeId,boardId:job.boardId,editor:'quick'});return new Promise(resolve=>{report('重绘 1/10：部件 1 · 已用 0 秒');const timer=setInterval(()=>{q.progressTicks++;report('重绘 1/10：部件 1 · 已用 '+q.progressTicks+' 秒');},1000);q.stop=()=>{clearInterval(timer);endTask('quick-elements:'+job.id,signal,{cancelled:true});resolve(job);};});}export function stopQuickElements(){window.panelQA.stop?.();}`}));
 await page.goto(origin+'/'+relative(root,join(cache,'index.html')).replaceAll('\\','/'),{timeout:180000});
 await page.waitForFunction(()=>window.panelQA&&document.querySelectorAll('.qe-task').length===10&&document.querySelector('.qe-image-stage img')?.complete);
 const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const popup=()=>page.getByRole('dialog',{name:/构件设置/}),trigger=()=>page.getByRole('button',{name:'设置构件：部件 1',exact:true});
 const measure=async(name,action)=>{await settle();await page.evaluate(()=>window.panelQA.start());await action();await settle();const s=await page.evaluate(()=>window.panelQA.finish());s.name=name;s.frameMs=summary(s.frames);scenarios.push(s);console.log(name+' '+JSON.stringify({components:s.components,frameMs:s.frameMs}));return s;};
 // 首次模块加载与字体/图片解码不混进稳定交互帧；改前改后使用完全相同的预热。
 await trigger().click();await popup().waitFor();await page.keyboard.press('Escape');await settle();
 await measure('popover-open-close',async()=>{for(let n=0;n<12;n++){await trigger().click();await popup().waitFor();await trigger().click();assert.equal(await popup().count(),0);}});
 await measure('check-one',async()=>{await page.locator('.qe-task input').nth(4).click();});
 assert.equal(await page.locator('.qe-task input').nth(4).isChecked(),false);
 await page.getByRole('button',{name:'全选',exact:true}).click();
 await measure('drag-check-ten',async()=>{
  const rows=page.locator('.qe-task input'),first=await rows.first().boundingBox();await page.mouse.move(first.x+first.width/2,first.y+first.height/2);await page.mouse.down();
  for(let n=1;n<10;n++){const r=await rows.nth(n).boundingBox();await page.mouse.move(r.x+r.width/2,r.y+r.height/2);await settle();}await page.mouse.up();
 });
 assert.equal(await page.locator('.qe-task input:checked').count(),0);
 await measure('select-all-invert',async()=>{for(let n=0;n<10;n++){await page.getByRole('button',{name:'全选',exact:true}).click();await page.getByRole('button',{name:'反选',exact:true}).click();}});
 await measure('shift-range-selection',async()=>{await page.locator('.qe-task-name').first().click();for(let n=1;n<10;n++){const row=page.locator('.qe-task-name').nth(n);await row.click({modifiers:['Shift']});}assert.equal(await page.locator('.qe-task.merge-selected').count(),10);});
 await page.keyboard.press('Escape');await page.getByRole('button',{name:'全选',exact:true}).click();await page.locator('.qe-task-name').first().click();
 const cdp=await page.context().newCDPSession(page);await cdp.send('HeapProfiler.enable');await cdp.send('HeapProfiler.collectGarbage');result.heapBefore=(await cdp.send('Runtime.getHeapUsage')).usedSize;
 await page.getByRole('button',{name:'批量重绘',exact:true}).click();await page.waitForFunction(()=>window.panelQA.progressTicks>=1);
 await measure('progress-only-five-seconds',async()=>{const target=await page.evaluate(()=>window.panelQA.progressTicks+5);await page.waitForFunction(target=>window.panelQA.progressTicks>=target,target,{timeout:10000});});
 await measure('interact-during-progress',async()=>{for(let n=0;n<12;n++){await page.getByRole('button',{name:n%2?'原图与范围':'当前素材',exact:true}).click();await page.waitForTimeout(110);}});
 await page.getByRole('button',{name:'停止任务',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.qe-footer')?.textContent.includes('停止任务'));
 await cdp.send('HeapProfiler.collectGarbage');result.heapAfter=(await cdp.send('Runtime.getHeapUsage')).usedSize;result.heapDelta=result.heapAfter-result.heapBefore;
 if(phase==='after')for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await trigger().click();await popup().waitFor();await settle();await page.screenshot({path:join(cache,theme+'.png'),animations:'disabled'});await page.keyboard.press('Escape');}
 result.sourceBytes=await page.evaluate(()=>window.panelQA.sourceBytes);
 const one=scenarios.find(s=>s.name==='check-one'),progress=scenarios.find(s=>s.name==='progress-only-five-seconds');
 const progressRowWork=phase==='before'?(progress.components.QuickElementsPanel??0)*10:(progress.components.PartRow??0);
 result.targets={interactionP95:scenarios.filter(s=>['popover-open-close','check-one','drag-check-ten'].includes(s.name)).every(s=>s.frameMs.p95<=16),singleRow:one.components.PartRow===1,progressRows:progressRowWork===0,progressPanel:(progress.components.QuickElementsPanel??0)===0,progressStatus:(progress.components.PartsStatusBar??0)>=5};
 assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
 if(phase==='after'){assert.equal(result.targets.singleRow,true,'单次勾选只提交一行');assert.equal(result.targets.progressRows,true,'秒级进度不得提交行');assert.equal(result.targets.progressPanel,true,'秒级进度不得提交父面板');assert.equal(result.targets.progressStatus,true,'状态栏须显示每秒进度');}
 result.sourceHash=createHash('sha256').update(await readFile('src/modules/canvas/QuickElementsPanel.tsx')).digest('hex');
}catch(e){result.failure=e.stack;process.exitCode=1;}finally{if(browser)await browser.close();await server.close();await writeFile(join(evidence,`panel-perf-${phase}.json`),JSON.stringify(result,null,2));console.log(JSON.stringify({phase,targets:result.targets,failure:result.failure,heapDelta:result.heapDelta}));}
