import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';

// 执行真实服务及 runner 函数；外部协议与持久层均隔离，不联网、不运行模型、不写用户配置。
const require=createRequire(import.meta.url),{build,transform}=createRequire(require.resolve('vite/package.json'))('esbuild');
const saved=new Map(['fetch','WebSocket','FileReader','window','__comfyBranchHarness','__comfyBranchRunner','__comfyBranchPersist'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1cAAAAASUVORK5CYII=','base64');
const schema={
 MockModel:{input:{required:{model_name:[['模型甲','模型乙'],{}]}}},
 MockEncoder:{input:{required:{clip:['CLIP',{}],text:['STRING',{multiline:true}]}}},
 MockSampler:{input:{required:{model:['MODEL',{}],positive:['CONDITIONING',{}],width:['INT',{min:1,max:8192}],height:['INT',{min:1,max:8192}]}}},
 SaveImage:{input:{required:{images:['IMAGE',{}],filename_prefix:['STRING',{}]}},output_node:true},
 LoadImage:{input:{required:{image:['STRING',{}]}}},
 MockImagePass:{input:{required:{image:['IMAGE',{}]}}},
};
const fixtures=new Map();let sequence=0;
function fixture(extra={}){const host=`http://offline-branch-${++sequence}.invalid`,state={host,promptId:`branch-${sequence}`,requests:[],submissions:[],extraOutputs:undefined,outputs:undefined,...extra};fixtures.set(host,state);return state;}
globalThis.fetch=async()=>{throw Error('分支回归禁止真实联网');};
globalThis.WebSocket=class {constructor(url){assert.ok(fixtures.has(new URL(url.replace(/^ws/,'http')).origin));}close(){}};
globalThis.FileReader=class {readAsDataURL(blob){void blob.arrayBuffer().then(b=>{this.result=`data:${blob.type};base64,${Buffer.from(b).toString('base64')}`;this.onload?.();},e=>{this.error=e;this.onerror?.(e);});}};
globalThis.__comfyBranchHarness={async fetch(input,init={}){
 init.signal?.throwIfAborted();const url=new URL(String(input)),state=fixtures.get(url.origin);assert.ok(state,'只允许协议替身地址');state.requests.push(url.pathname);
 if(url.pathname==='/object_info')return Response.json(schema);
 if(url.pathname==='/prompt'){const body=JSON.parse(init.body);state.submissions.push(body.prompt);return Response.json({prompt_id:state.promptId});}
 if(url.pathname==='/upload/image')return Response.json({name:'上传图.png',subfolder:'',type:'input'});
 if(url.pathname===`/history/${state.promptId}`){const wf=state.submissions.at(-1),outputs=state.outputs??Object.fromEntries(Object.entries(wf).filter(([,n])=>n.class_type==='SaveImage').map(([id])=>[id,{images:[{filename:`分支_${id}.png`,type:'output'}]}]));return Response.json({[state.promptId]:{status:{status_str:'success'},outputs:{...outputs,...state.extraOutputs}}});}
 if(url.pathname==='/view')return new Response(bytes,{headers:{'content-type':'image/png'}});
 throw Error(`不允许的协议请求 ${url.pathname}`);
}};
const dependencyPlugin={name:'隔离外部通道',setup(b){
 b.onResolve({filter:/services\/http$|^\.\/http$/},()=>({path:'http',namespace:'branch-stub'}));
 b.onResolve({filter:/modules\/comfy\/wfGraph$/},()=>({path:'graph',namespace:'branch-stub'}));
 b.onResolve({filter:/stores\/settingsStore$/},()=>({path:'settings',namespace:'branch-stub'}));
 b.onResolve({filter:/stores\/comfyStore$/},()=>({path:'empty-store',namespace:'branch-stub'}));
 b.onResolve({filter:/stores\/uiStore$/},()=>({path:'ui',namespace:'branch-stub'}));
 b.onResolve({filter:/\/persist$/},()=>({path:'persist',namespace:'branch-stub'}));
 b.onLoad({filter:/.*/,namespace:'branch-stub'},({path})=>({loader:'js',contents:{
  http:`export const trimBase=u=>u.replace(/\\/+$/,'');export const xfetch=(...args)=>globalThis.__comfyBranchHarness.fetch(...args);export const readErrorBody=async r=>(await r.text()).slice(0,400);`,
  graph:`export const zhNode=n=>n._meta?.title??n.class_type;export const zhInput=i=>i;`,
  settings:`export const useSettings={getState:()=>({settings:{comfy:{host:''}}})};`,
  'empty-store':`export const useComfy={getState:()=>({})};`,
  ui:`export const toast=()=>{};`,
  persist:`export const loadJSON=async()=>structuredClone(globalThis.__comfyBranchPersist.value);export const saveJSON=async(file,key,value)=>{globalThis.__comfyBranchPersist.value=structuredClone(value);};`,
 }[path]}));
}};
async function bundle(entry,plugins=[dependencyPlugin]){const built=await build({entryPoints:[entry],bundle:true,platform:'node',format:'cjs',write:false,packages:'external',logLevel:'silent',plugins});const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);return module.exports;}
const service=await bundle('src/core/services/comfy.ts');
const {runComfyTemplate,extractVariantWorkflow,effectiveParams}=service;
const p=(nodeId,input,value,kind='text')=>({key:`${nodeId}.${input}`,nodeId,input,value,kind,label:input});
function workflow(shared=false){return {
 '1':{class_type:'MockModel',inputs:{model_name:'模型甲'}},
 '2':{class_type:'MockEncoder',inputs:{clip:['1',1],text:'A原提示词'}},
 '3':{class_type:'MockSampler',inputs:{model:['1',0],positive:['2',0],width:64,height:64}},
 '4':{class_type:'SaveImage',inputs:{images:['3',0],filename_prefix:'A'}},
 ...(shared?{}:{'11':{class_type:'MockModel',inputs:{model_name:'模型乙'}},'12':{class_type:'MockEncoder',inputs:{clip:['11',1],text:'B原提示词'}}}),
 '13':{class_type:'MockSampler',inputs:{model:[shared?'1':'11',0],positive:[shared?'2':'12',0],width:96,height:96}},
 '14':{class_type:'SaveImage',inputs:{images:['13',0],filename_prefix:'B'}},
};}
function template(shared=false){const wf=workflow(shared),a=[p('2','text','A默认提示词'),p('3','width',64,'number')],b=[p(shared?'2':'12','text','B默认提示词'),p('13','width',96,'number')];return {
 id:'branch-fixture',name:'单文件双分支',workflow:wf,params:[...a,...b],outputNodeId:'4',createdAt:1,
 variants:[{id:'default',name:'海报',color:'blue',nodeIds:['3','4'],sharedNodeIds:['1','2'],outputNodeIds:['4'],params:a,slots:[]},{id:'branch_b',name:'另一套',color:'green',nodeIds:shared?['13','14']:['11','12','13','14'],sharedNodeIds:shared?['1','2']:[],outputNodeIds:['14'],params:b,slots:[]}],
};}
function ids(wf){return Object.keys(wf).sort((a,b)=>Number(a)-Number(b));}
const passed=[],failed=[];
async function test(name,run){try{await run();passed.push(name);}catch(error){failed.push({name,error});console.error(`失败：${name}\n${error.stack}`);}}
try{
 await test('输出改变后只提交选定输出的祖先，归属范围不夹带兄弟链',async()=>{
  const tpl=template(true);tpl.variants[0].nodeIds=Object.keys(tpl.workflow);
  assert.deepEqual(ids(extractVariantWorkflow(tpl,'default').wf),['1','2','3','4']);
  const state=fixture();await runComfyTemplate(state.host,tpl,{}, {variantId:'default'});assert.deepEqual(ids(state.submissions[0]),['1','2','3','4']);
  tpl.variants[0].outputNodeIds=['14'];const second=fixture();await runComfyTemplate(second.host,tpl,{}, {variantId:'default'});assert.deepEqual(ids(second.submissions[0]),['1','2','13','14']);
 });
 await test('两条完全独立链分别提交、参数隔离且原模板只读',async()=>{
  const tpl=template(),before=structuredClone(tpl),a=fixture(),b=fixture();
  const resultA=await runComfyTemplate(a.host,tpl,{'2.text':'海报A','12.text':'不得串入B','3.width':128},{variantId:'default'});
  const resultB=await runComfyTemplate(b.host,tpl,{'12.text':'海报B','2.text':'不得串入A','13.width':256},{variantId:'branch_b'});
  assert.deepEqual(ids(a.submissions[0]),['1','2','3','4']);assert.deepEqual(ids(b.submissions[0]),['11','12','13','14']);
  assert.equal(a.submissions[0]['2'].inputs.text,'海报A');assert.equal(a.submissions[0]['3'].inputs.width,128);
  assert.equal(b.submissions[0]['12'].inputs.text,'海报B');assert.equal(b.submissions[0]['13'].inputs.width,256);
  assert.deepEqual(resultA.imageOutputs.map(o=>o.nodeId),['4']);assert.deepEqual(resultB.imageOutputs.map(o=>o.nodeId),['14']);assert.deepEqual(tpl,before);
 });
 await test('共享模型与编码器时，分支参数同键也独立回填',async()=>{
  const tpl=template(true),before=structuredClone(tpl);
  for(const [variantId,text,width,target]of [['default','第一套',160,'3'],['branch_b','第二套',320,'13'],['default','第一套继续',192,'3']]){
   const state=fixture();await runComfyTemplate(state.host,tpl,{'2.text':text,[`${target}.width`]:width},{variantId});
   assert.deepEqual(ids(state.submissions[0]),variantId==='default'?['1','2','3','4']:['1','2','13','14']);assert.equal(state.submissions[0]['2'].inputs.text,text);assert.equal(state.submissions[0][target].inputs.width,width);
  }
  assert.deepEqual(tpl,before);
 });
 await test('仅选择输出就能补依赖，不必逐个手勾模型节点',async()=>{
  const tpl=template(true);tpl.variants[1].nodeIds=[];const state=fixture();await runComfyTemplate(state.host,tpl,{}, {variantId:'branch_b'});assert.deepEqual(ids(state.submissions[0]),['1','2','13','14']);
 });
 await test('显式无效/无输出/部分缺失输出在提交前拒绝，不回退整图',async()=>{
  const tpl=template(),state=fixture();await assert.rejects(runComfyTemplate(state.host,tpl,{}, {variantId:'missing'}),/分支.*不存在|分支.*已删除/);assert.equal(state.submissions.length,0);
  const empty=template();empty.variants[1].outputNodeIds=[];await assert.rejects(runComfyTemplate(state.host,empty,{}, {variantId:'branch_b'}),/没有指定输出/);
  const missing=template();missing.variants[1].outputNodeIds=['14','404'];await assert.rejects(runComfyTemplate(state.host,missing,{}, {variantId:'branch_b'}),/输出.*不存在/);
 });
 await test('多个选定输出全部回传，兄弟结果与视频不混入',async()=>{
  const tpl=template(true);tpl.variants[0].outputNodeIds=['4','14'];const state=fixture({extraOutputs:{'999':{images:[{filename:'不属于分支.png',type:'output'}],text:['不属于分支的文字'],videos:[{filename:'不属于分支.mp4',type:'output'}]}}});
  const result=await runComfyTemplate(state.host,tpl,{}, {variantId:'default'});assert.deepEqual(result.imageOutputs.map(o=>o.nodeId),['4','14']);assert.deepEqual(result.texts,[]);assert.deepEqual(result.videos,[]);
 });
 await test('选定输出未返回结果时不能把诊断文字/其他输出当成功',async()=>{
  const state=fixture({outputs:{'2':{text:['仅诊断，不能当出图']},'14':{images:[{filename:'另一套.png',type:'output'}]}}});await assert.rejects(runComfyTemplate(state.host,template(),{}, {variantId:'default'}),/选定输出|指定输出/);assert.equal(state.requests.filter(p=>p==='/view').length,0);
 });
 await test('有效参数只展示选定输出链，已保存定义不被裁剪修改',async()=>{
  const tpl=template(true);tpl.variants[0].nodeIds=Object.keys(tpl.workflow);tpl.variants[0].params=[...tpl.variants[0].params,...tpl.variants[1].params];const before=structuredClone(tpl);
  assert.deepEqual(effectiveParams(tpl,'default').map(p=>p.key),['2.text','3.width']);assert.deepEqual(tpl,before);
 });
 await test('别的分支缺插件不会干扰选定链；选到缺插件的链才报告',async()=>{
  const tpl=template();tpl.workflow['13'].class_type='另一分支未安装插件';const state=fixture();await runComfyTemplate(state.host,tpl,{}, {variantId:'default'});assert.deepEqual(ids(state.submissions[0]),['1','2','3','4']);
  const missing=fixture();await assert.rejects(runComfyTemplate(missing.host,tpl,{}, {variantId:'branch_b'}),/未安装节点类型/);assert.equal(missing.submissions.length,0);
 });
 await test('选定输出被忽略时在提交前拦截，不先启动其它节点',async()=>{
  const tpl=template();tpl.variants[0].disabledNodes=['4'];const state=fixture();await assert.rejects(runComfyTemplate(state.host,tpl,{}, {variantId:'default'}),/输出.*忽略|输出.*不可用/);assert.equal(state.submissions.length,0);
 });
 await test('另一分支的图片映射不会抢走当前分支的上游图片',async()=>{
  const tpl=template();tpl.workflow={
   '1':{class_type:'LoadImage',inputs:{image:'A占位.png'}},'3':{class_type:'MockImagePass',inputs:{image:['1',0]}},'4':{class_type:'SaveImage',inputs:{images:['3',0],filename_prefix:'A'}},
   '11':{class_type:'LoadImage',inputs:{image:'B占位.png'}},'13':{class_type:'MockImagePass',inputs:{image:['11',0]}},'14':{class_type:'SaveImage',inputs:{images:['13',0],filename_prefix:'B'}},
  };tpl.variants[0].params=[p('1','image','','image')];tpl.variants[1].params=[p('11','image','','image')];
  const image=`data:image/png;base64,${bytes.toString('base64')}`,state=fixture();await runComfyTemplate(state.host,tpl,{}, {variantId:'default',upstreamImages:[image],imageSlotMap:{'11.image':image}});
  assert.equal(state.submissions[0]['1'].inputs.image,'上传图.png');assert.deepEqual(ids(state.submissions[0]),['1','3','4']);assert.equal(state.requests.filter(p=>p==='/upload/image').length,1);
 });
 await test('有明确default时缺省只执行default，无default多分支需先选择',async()=>{
  const tpl=template(true),state=fixture();await runComfyTemplate(state.host,tpl,{},{});assert.deepEqual(ids(state.submissions[0]),['1','2','3','4']);
  tpl.variants[0].id='branch_a';const missing=fixture();await assert.rejects(runComfyTemplate(missing.host,tpl,{},{}),/选择.*分支/);assert.equal(missing.submissions.length,0);
 });
 await test('UI可无异常读取明确default/唯一分支，坏id不伪装已选择',async()=>{
  const tpl=template();assert.equal(service.findVariant(tpl)?.id,'default');assert.equal(service.findVariant(tpl,'deleted'),undefined);
  tpl.variants=[tpl.variants[1]];assert.equal(service.findVariant(tpl)?.id,'branch_b');
 });
 await test('旧无variants与单default无指定输出继续兼容',async()=>{
  const tpl=template();delete tpl.variants;const state=fixture();await runComfyTemplate(state.host,tpl,{},{});assert.deepEqual(ids(state.submissions[0]),ids(tpl.workflow));
  tpl.variants=[{id:'default',name:'默认',color:'blue',nodeIds:[],outputNodeIds:[],params:tpl.params}];const normalized=fixture();await runComfyTemplate(normalized.host,tpl,{},{});assert.deepEqual(ids(normalized.submissions[0]),ids(tpl.workflow));
 });
 await test('模板包导出导入保留多个分支和各自共享参数默认值',async()=>{
  const io=await bundle('src/modules/comfy/templateIO.ts'),tpl=template(true),before=structuredClone(tpl);const restored=io.templatesFromJson(JSON.parse(io.packTemplates([tpl])))[0];assert.deepEqual(restored.variants,before.variants);assert.deepEqual(restored.workflow,before.workflow);
 });
 await test('真实模板store保存及重新加载不丢多个分支',async()=>{
  globalThis.window={setTimeout,clearTimeout};globalThis.__comfyBranchPersist={value:[]};
  const storePlugin={...dependencyPlugin,setup(b){dependencyPlugin.setup(b);}};
  const first=await bundle('src/core/stores/comfyStore.ts',[storePlugin]),tpl=template(true);await first.useComfy.getState().init();first.useComfy.getState().upsert(tpl);await new Promise(r=>setTimeout(r,350));
  assert.deepEqual(globalThis.__comfyBranchPersist.value[0].variants,tpl.variants);
  const second=await bundle('src/core/stores/comfyStore.ts',[storePlugin]);await second.useComfy.getState().init();assert.deepEqual(second.useComfy.getState().templates[0].variants,tpl.variants);
 });
 // 对真实 runComfy 函数源码做 TS 变换，隔离其它节点的宿主依赖；服务仍使用上面的真实实现。
 const runnerSource=await readFile('src/core/runner.ts','utf8'),ts=require('typescript');
 const ast=ts.createSourceFile('runner.ts',runnerSource,ts.ScriptTarget.Latest,true),decl=ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text==='runComfy');assert.ok(decl);
 const names=['useBoard','useComfy','useSettings','collectUpstream','taskSignal','upd','releaseLocalGpuIfOccupied','isTauri','runComfyTemplate','effectiveParams','resolveComfyVariantId','loadComfyRuntime','comfyOutputRoots','useComfyRuntime','pushHistory','useAssets','useUi','collectToLibrary','maybeAutoSave','toast','pushError','isAbortError','errMsg'];
 const runnerCompiled=await transform(`const {${names.join(',')}}=globalThis.__comfyBranchRunner;\n${decl.getText(ast)}`,{loader:'ts',format:'cjs'});
 function runner(tpl,data){const state=fixture(),board={nodes:[{id:'node',type:'comfy',data:{status:'idle',results:[],...data}}]},runs=[];globalThis.__comfyBranchRunner={
  useBoard:{getState:()=>board},useComfy:{getState:()=>({templates:[tpl]})},useSettings:{getState:()=>({settings:{comfy:{host:state.host}}})},collectUpstream:()=>({texts:[],images:[],videos:[]}),taskSignal:()=>new AbortController().signal,upd:(_,p)=>Object.assign(board.nodes[0].data,p),releaseLocalGpuIfOccupied:async()=>runs.push('gpu'),isTauri:false,runComfyTemplate,effectiveParams,resolveComfyVariantId:service.resolveComfyVariantId,pushHistory:()=>{},useAssets:{getState:()=>({collect:async()=>undefined})},useUi:{getState:()=>({addGallery:()=>{}})},collectToLibrary:()=>{},maybeAutoSave:async()=>{},toast:()=>{},pushError:()=>{},isAbortError:e=>e?.name==='AbortError',errMsg:e=>e instanceof Error?e.message:String(e),
 };const module={exports:{}};new Function('module','exports',runnerCompiled.code)(module,module.exports);return {state,board,runs,run:()=>module.exports.runComfy('node')};}
 await test('画布真实入口不会把无效分支改回默认并偷偷运行',async()=>{const env=runner(template(),{templateId:'branch-fixture',variantId:'deleted',paramsByVariant:{deleted:{'2.text':'旧参数'}}});await env.run();assert.equal(env.state.submissions.length,0);assert.equal(env.board.nodes[0].data.status,'error');assert.equal(env.board.nodes[0].data.variantId,'deleted');assert.equal(env.runs.length,0);});
 await test('画布真实入口明确default读取default参数记忆，选B读取B记忆',async()=>{const tpl=template(true),mem={default:{'2.text':'default参数'},branch_b:{'2.text':'B参数'}};for(const [variantId,expected,keys]of [[undefined,'default参数',['1','2','3','4']],['branch_b','B参数',['1','2','13','14']]]){const env=runner(tpl,{templateId:tpl.id,variantId,params:{'2.text':'错误旧残留'},paramsByVariant:mem});await env.run();assert.equal(env.board.nodes[0].data.status,'done');assert.equal(env.state.submissions[0]['2'].inputs.text,expected);assert.deepEqual(ids(env.state.submissions[0]),keys);}});
 console.log(`通过：${passed.length} 组单文件多分支回归；失败：${failed.length}。外部协议与持久层均为隔离替身，没有真实 ComfyUI/模型请求。`);for(const name of passed)console.log(`  ✓ ${name}`);
 if(failed.length)process.exitCode=1;
}finally{for(const [key,descriptor]of saved){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}}
