/** 多选执行替身：覆盖共享入口，不请求模型、不写真实资产。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const exportsByPath={
 'stores/boardStore':['useBoard'],'stores/settingsStore':['useSettings'],'stores/uiStore':['toast','pushError'],
 'utils':['isTauri','uid','buildFilename'],'services/imageSaver':['autoSaveImage','saveImageAs','saveVideoAs'],
 'services/assetFiles':['fetchBytes'],'stores/assetStore':['useAssets'],'runner':['runFlow','RUNNABLE_KINDS'],
 'quickElementRules':['withQuickLocalTask'],'nodeEdit':['applyResize','applyDenoiseLocal'],
 'runControl':['beginTask','endTask','abortNodeTasks','updateTask'],
 '@tauri-apps/plugin-dialog':['open'],'@tauri-apps/plugin-fs':['exists','mkdir','writeFile'],
};
const bundle=await build({entryPoints:['src/core/multiSelectRuntime.ts'],bundle:true,write:false,platform:'node',format:'cjs',plugins:[{name:'多选替身',setup(b){
 b.onResolve({filter:/.*/},args=>{
  const key=Object.keys(exportsByPath).find(key=>args.path===key||args.path.endsWith('/'+key));
  return key?{path:key,namespace:'替身'}:null;
 });
 b.onLoad({filter:/.*/,namespace:'替身'},args=>({contents:exportsByPath[args.path].map(name=>`export const ${name}=globalThis.__multi.${name};`).join('\n'),loader:'js'}));
}}]});
const n=(id,type,data={})=>({id,type,data,position:{x:0,y:0},measured:{width:240,height:200}});
const image=id=>n(id,'image',{src:'image:'+id,status:'done'});
function setup(nodes,edges=[],desktop=true){
 let serial=0;const listeners=new Set(),files=new Map(),calls=[],toasts=[],errors=[],tasks=new Map();
 const board={activeId:'board',nodes,edges,boards:{},insertFragment(added,links,options){assert.equal(options.expectedBoardId,'board');this.nodes.push(...added);this.edges.push(...links);}};
 const emit=()=>{for(const fn of listeners)fn(board);};
 const cfg={dir:'G:/chosen',format:'png',pattern:'{prompt}_{n}',autoSave:false,embedMeta:true};
 const env={board,cfg,calls,toasts,errors,files,tasks,emit,isTauri:desktop,uid:()=>String(++serial),buildFilename:(pattern,meta)=>pattern.replace('{prompt}',meta.prompt??'').replace('{n}',String(meta.n??1)),
  useBoard:{getState:()=>({...board}),subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);}},useSettings:{getState:()=>({settings:{save:cfg}})},
  toast:(...args)=>toasts.push(args),pushError:(...args)=>errors.push(args),
  autoSaveImage:async(src,cfg,meta)=>{calls.push(['image',src,cfg.dir,meta]);if(src==='bad')throw Error('读图失败');},
  saveImageAs:async(src)=>{calls.push(['browser-image',src]);return null;},saveVideoAs:async(src)=>{calls.push(['browser-video',src]);return null;},
  open:async()=>{calls.push(['dialog']);return 'G:/one-folder';},exists:async path=>files.has(path),mkdir:async path=>calls.push(['mkdir',path]),
  writeFile:async(path,bytes)=>{files.set(path,bytes);calls.push(['write',path]);},fetchBytes:async src=>({bytes:new TextEncoder().encode(src)}),
  useAssets:{getState:()=>({collect:async(input,guard)=>{await env.beforeCollect?.(input);guard.assertCurrent();calls.push(['asset',input]);return{id:'asset'};}})},
  RUNNABLE_KINDS:['imageGen','llmText'],
  runFlow:async(id,signal,guard)=>{signal.throwIfAborted();guard.beforeNode(id);calls.push(['run',id]);await env.onRun?.(id,signal);return true;},
  withQuickLocalTask:async(signal,fn)=>{signal.throwIfAborted();calls.push(['local-slot']);return fn();},
  applyDenoiseLocal:async(id,strength,group)=>{calls.push(['edit-group',group]);const output=image('denoise-'+id);output.data.src='denoised';board.nodes.push(output);board.edges.push({source:id,target:output.id});calls.push(['denoise',id]);},
  applyResize:async(id,params,group)=>{calls.push(['edit-group',group]);const output=board.nodes.find(row=>row.id===id);output.data.src='resized';output.data.status='done';calls.push(['resize',id,params]);},
  beginTask:(id,kind,details)=>{const ctrl=new AbortController();tasks.set(id,{ctrl,kind,details});calls.push(['begin',kind]);return ctrl.signal;},
  endTask:id=>{tasks.delete(id);calls.push(['end']);},abortNodeTasks:id=>{calls.push(['cancel',id]);},updateTask:(id,patch)=>calls.push(['progress',patch]),
 };
 globalThis.__multi=env;const module={exports:{}};new Function('module','exports','require',bundle.outputFiles[0].text)(module,module.exports,require);
 return Object.assign(env,{api:module.exports});
}
let checks=0;async function test(name,fn){await fn();checks++;console.log('PASS '+name);}
await test('多选运行复用runFlow，按依赖排序且不运行未选下游',async()=>{
 const e=setup([n('down','imageGen'),n('up','imageGen'),n('other','llmText'),n('not-selected','imageGen')],[{source:'up',target:'down'},{source:'down',target:'not-selected'}]);
 const result=await e.api.runSelectedNodes(['down','up','other']);
 assert.deepEqual(e.calls.filter(c=>c[0]==='run').map(c=>c[1]),['up','down','other']);assert.equal(result.succeeded,3);
});
await test('切换画布取消剩余所选目标',async()=>{
 const e=setup([n('a','imageGen'),n('b','imageGen')]);
 let observedSignal;e.onRun=async(id,signal)=>{observedSignal=signal;e.board.activeId='other';e.emit();};
 const result=await e.api.runSelectedNodes(['a','b']);
 assert.equal(result.cancelled,true);assert.equal(observedSignal.aborted,true);
 assert.deepEqual(e.calls.filter(c=>c[0]==='run').map(c=>c[1]),['a']);
});
await test('保存图片/视频/文本共用同一目录与命名，缺目录只询问一次',async()=>{
 const e=setup([image('a'),n('v','video',{src:'video'}),n('p','prompt',{text:'原提示词'})]);e.cfg.dir='';
 const result=await e.api.saveSelectedMedia(['a','v','p']);
 assert.equal(result.succeeded,3);assert.equal(e.calls.filter(c=>c[0]==='dialog').length,1);
 assert.equal(e.calls.find(c=>c[0]==='image')[2],'G:/one-folder');
 assert.equal(e.files.size,2);for(const path of e.files.keys())assert.ok(path.startsWith('G:/one-folder'));
 assert.ok([...e.files.keys()].some(p=>p.endsWith('.mp4')));assert.ok([...e.files.keys()].some(p=>p.endsWith('.txt')));
});
await test('保存逐项继续，失败汇总包含节点名与原因',async()=>{
 const bad=image('bad');bad.data.src='bad';bad.data.name='坏图';const e=setup([bad,image('good')]);
 const result=await e.api.saveSelectedMedia(['bad','good']);assert.equal(result.failed,1);assert.equal(result.succeeded,1);
 assert.match(e.toasts.at(-1)[0],/坏图：读图失败/);
});
await test('浏览器按现有下载降级，不调用原生目录与写盘',async()=>{
 const e=setup([image('a'),n('v','video',{src:'video'})],[],false);e.cfg.dir='';
 const result=await e.api.saveSelectedMedia(['a','v']);assert.equal(result.succeeded,2);
 assert.deepEqual(e.calls.map(c=>c[0]),['browser-image','browser-video']);assert.match(e.toasts.at(-1)[0],/已发起下载 2 个/);
});
await test('图片收录资产一次成组，排除文本和视频，guard拒绝过期源',async()=>{
 const e=setup([image('a'),image('b'),n('t','llmText',{result:'文字'}),n('v','video',{src:'video'})]);
 const result=await e.api.collectSelectedImages(['a','b','t','v']);assert.equal(result.succeeded,2);
 const assets=e.calls.filter(c=>c[0]==='asset').map(c=>c[1]);assert.equal(assets.length,2);assert.equal(assets[0].group.groupId,assets[1].group.groupId);
 assert.notEqual(assets[0].group.groupSlot,assets[1].group.groupSlot);assert.equal(assets[0].boardId,'board');
 const changed=setup([image('a')]);changed.beforeCollect=async()=>{changed.board.nodes[0].data.src='changed';};
 const rejected=await changed.api.collectSelectedImages(['a']);assert.equal(rejected.succeeded,0);assert.equal(rejected.failed,1);assert.match(rejected.errors[0].message,/原图已变化/);
});
await test('批量尺寸每项新图片和源连线，沿用本地门和原尺寸函数，不改原图',async()=>{
 const e=setup([image('a'),image('b')]),params={mode:'side',mp:1,sideRef:'long',sideLen:1024,scalePct:100};
 const result=await e.api.runSelectedLocalEdit(['a','b'],{kind:'resize',params});
 assert.equal(result.succeeded,2);assert.equal(e.board.nodes.length,4);assert.equal(e.board.edges.length,2);
 assert.equal(e.board.nodes[0].data.src,'image:a');assert.equal(e.board.nodes[1].data.src,'image:b');

 const groups=e.calls.filter(c=>c[0]==='edit-group').map(c=>c[1]);assert.equal(groups.length,2);assert.equal(groups[0].groupId,groups[1].groupId);assert.notEqual(groups[0].groupSlot,groups[1].groupSlot);assert.equal(groups[0].groupCover,true);assert.equal(groups[1].groupCover,false);
 assert.equal(e.calls.filter(c=>c[0]==='local-slot').length,2);assert.equal(e.calls.filter(c=>c[0]==='resize').length,2);assert.equal(e.tasks.size,0);
 for(const edge of e.board.edges)assert.ok(e.board.nodes.find(row=>row.id===edge.target).data.src==='resized');
});
await test('批量去噪复用新节点编辑入口并登记批次进度',async()=>{
 const e=setup([image('a'),image('b')]);const result=await e.api.runSelectedLocalEdit(['a','b'],{kind:'denoise',strength:50});
 assert.equal(result.succeeded,2);assert.deepEqual(e.calls.filter(c=>c[0]==='denoise').map(c=>c[1]),['a','b']);

 const groups=e.calls.filter(c=>c[0]==='edit-group').map(c=>c[1]);assert.equal(groups.length,2);assert.equal(groups[0].groupId,groups[1].groupId);assert.notEqual(groups[0].groupSlot,groups[1].groupSlot);assert.equal(groups[0].groupCover,true);assert.equal(groups[1].groupCover,false);
 assert.equal(e.calls.filter(c=>c[0]==='progress').length,2);assert.equal(e.tasks.size,0);
});
delete globalThis.__multi;
console.log(`多选执行 ${checks} 项通过`);
