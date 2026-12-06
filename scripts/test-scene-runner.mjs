import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname,basename,sep} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
// 使用真实 runner、场景状态/绑定/提示词/运行时；只隔离桌面存储、像素编码及外部模型服务。
const q=globalThis.__sceneRunnerQA={loadAgentRuns:async()=>{},useAgentRuns:{getState:()=>({runs:[]})}},noop=()=>{};
const listeners=new Set();
const state={activeId:'board',archived:{},boards:{board:{nodes:[],edges:[]}},nodes:[],edges:[],updateData(id,patch){this.nodes=this.nodes.map(n=>n.id===id?{...n,data:{...n.data,...patch}}:n);for(const listener of listeners)listener(this);}};
const card={id:'provider',model:'test-image',name:'测试模型',protocol:'openai'};
Object.assign(q,{
  useBoard:{getState:()=>state,subscribe:fn=>{listeners.add(fn);return ()=>listeners.delete(fn);}},NODE_LABEL:{sceneComposite:'智能合成',imageGen:'生图'},
  outPortType:type=>['image','imageGen','sceneComposite'].includes(type)?'image':type==='group'?'any':'text',
  resolveModelCard:()=>card,modelKey:(a,b)=>`${a}::${b}`,
  useSettings:{getState:()=>({settings:{save:{autoSave:false},retry:{submitMax:0,backoffBaseMs:1,backoffMaxMs:1}}})},
  useAssets:{getState:()=>({collect:async input=>({id:'asset',path:input.src})})},
  useUi:{getState:()=>({addGallery:noop})},usePromptHist:{getState:()=>({record:noop})},useUsage:{getState:()=>({record:noop})},
  budgetGate:()=>({}),estimateCost:()=>0,brandPrompt:(_id,p)=>`品牌词：${p}`,creativityPhrase:()=> '创意度附加词',
  imageFamily:()=> 'gpt',familyMaxCount:()=>1,gptSize:()=>({w:8,h:8}),
  // GPT Image 2.6 能力判断：本测试的模型不是 2.6，新参数一律不发送（与真实 filterGptImageOptions 对非 2.6 的结果一致）。
  grsaiGptRoute:c=>c,gptImage26Features:()=>({gif:false,svg:false,complexity:false,reason:'测试模型不是 GPT Image 2.6'}),
  filterGptImageOptions:()=>({request:{}}),gptImageOutputOptions:()=>({}),imageResultDimensions:()=>null,isSvgImageResult:()=>false,
  imageDims:async()=>({w:8,h:8}),imageSizeNotice:()=>undefined,
  errMsg:e=>e instanceof Error?e.message:String(e),isTauri:false,uid:()=> '生成ID',
  isTransientError:()=>false,isRetryableStatus:()=>false,parseJsonLoose:JSON.parse,assetUrl:s=>s,
  renderScene:async data=>{q.events.push('render');q.rendered=data;return {src:'新合成图',width:8,height:8};},
  generateImage:async(_card,req)=>{q.events.push('request');q.requests.push(req);return ['模型结果'];},
  pushError:(...args)=>q.errors.push(args),toast:noop,
});
globalThis.window={confirm:()=>true};
const dir=await mkdtemp(join(tmpdir(),'momo-scene-runner-'));
try {
  const realFiles=new Set(['mockProviderPolicy.ts','runner.ts','imageAutoSize.ts','retry.ts','runControl.ts','runnerPolicy.ts','errorText.ts','state.ts','bindings.ts','prompt.ts','runtime.ts','analysis.ts','jobs.ts','background.ts','fusion.ts','modelImages.ts','surface.ts','geometry.ts','continuity.ts','fingerprint.ts','imageKey.ts','disconnect.ts']);
  const entry=join(dir,'entry.ts');
  await writeFile(entry,`export * from ${JSON.stringify(resolve('src/core/runner.ts'))}; export * from ${JSON.stringify(resolve('src/core/sceneComposite/state.ts'))}; export * from ${JSON.stringify(resolve('src/core/sceneComposite/prompt.ts'))};`);
  const built=await build({entryPoints:[entry],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'隔离外部依赖',setup(b){
    b.onResolve({filter:/.*/},async a=>{
      if(!a.importer||!realFiles.has(basename(a.importer))||a.path==='zustand')return;
      const target=resolve(dirname(a.importer),a.path.endsWith('.ts')?a.path:a.path+'.ts');
      // 共享类型模块的运行时导出为纯值/纯函数，直接复用，避免 type import 遮蔽后续导出。
      if(target===resolve('src/core/types.ts'))return;
      if(a.path.startsWith('.')&&realFiles.has(basename(target)))return;
      const src=await readFile(a.importer,'utf8');
      const matched=[...src.matchAll(/import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+["']([^"']+)["']/g)].find(m=>m[2]===a.path);
      const names=target.endsWith("agentRuntime"+sep+"store.ts")?["loadAgentRuns","useAgentRuns"]:matched?.[1].split(',').map(s=>s.trim()).filter(s=>s&&!s.startsWith('type ')).map(s=>s.split(/\s+as\s+/)[0])??[];
      // 运行时 `const {a,b}=await import('./x')` 也要给出同名替身，否则动态导入只拿到静态 import 的名字。
      const dynamic=[...src.matchAll(/\{\s*((?:[\w$]+(?:\s*:\s*[\w$]+)?\s*,\s*)*[\w$]+(?:\s*:\s*[\w$]+)?)\s*,?\s*\}\s*=\s*await\s+import\(\s*["']([^"']+)["']\s*\)/g)].filter(m=>m[2]===a.path).flatMap(m=>m[1].split(',').map(s=>s.trim().split(/\s*:\s*/)[0]).filter(Boolean));
      for(const name of dynamic)if(!names.includes(name))names.push(name);
      return {path:`${target}#${names.join(',')}`,namespace:'mock',pluginData:names};
    });
    b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.pluginData.map(n=>`export const ${n}=globalThis.__sceneRunnerQA.${n}??(()=>{});`).join('\n'),loader:'js'}));
  }}]});
  const file=join(dir,'runner.cjs');await writeFile(file,built.outputFiles[0].contents);const r=require(file);
  const node=(id,type,data,y=0,parentId)=>({id,type,data,position:{x:0,y},...(parentId?{parentId}:{})});
  const get=id=>state.nodes.find(n=>n.id===id);
  const edge=(source,target)=>({id:`${source}-${target}`,source,target});
  function reset(group=false) {
    Object.assign(q,{events:[],requests:[],errors:[],rendered:undefined});
    const background={src:'背景图',label:'背景',nodeId:'bg',slot:'main'},source={src:'素材图',label:'素材',nodeId:'material',slot:'main'};
    const scene=r.normalizeScene({background,layers:[r.createSceneLayer(source)],inputsBound:true,autoAnalyze:false,status:'done',result:'旧合成图',promptExtra:'保留地面纹理'});
    scene.outputKey=r.sceneSignature(scene);scene.outputPrompt=r.buildScenePrompt(scene);
    state.nodes=[node('bg','image',{src:'背景图'},-200),node('material','image',{src:'素材图'},-100),node('extra','image',{src:'其他参考图',name:'其他.png'},0,group?'group':undefined),node('scene','sceneComposite',scene,20,group?'group':undefined),node('text','prompt',{text:'上游文字'},40),node('gen','imageGen',{status:'idle',prompt:'仅调整光照',imageOperation:'edit',count:1,parallel:1,size:'default'},100)];
    if(group)state.nodes.push(node('group','group',{},0));
    state.edges=[edge('bg','scene'),edge('material','scene'),edge('text','gen'),...(group?[edge('group','gen')]:[edge('scene','gen'),edge('extra','gen')])];
  }
  for(const group of [false,true]) {
    reset(group);
    assert.deepEqual(r.collectUpstream('gen').images,['其他参考图','旧合成图']);
    assert.deepEqual(r.collectImageRefsFor('gen').map(i=>i.src),r.collectUpstream('gen').images);
    const preview=r.imagePromptInput('gen');assert.ok(preview.startsWith('仅调整光照'));assert.ok(preview.includes('参考图2的合成说明'));assert.ok(preview.includes('保留地面纹理'));assert.ok(!preview.includes('品牌词'));assert.ok(!preview.includes('创意度附加词'));
    await r.runFlow('gen');assert.deepEqual(q.events,['request'],'新鲜场景直接复用：'+JSON.stringify(q.errors));assert.equal(q.requests[0].operation,'edit');assert.equal(q.requests[0].prompt,preview);assert.deepEqual(q.requests[0].refImages,['其他参考图','旧合成图']);
    reset(group);get('gen').data.useScenePrompt=false;assert.equal(r.imagePromptInput('gen'),'仅调整光照');await r.runFlow('gen');assert.equal(q.requests[0].prompt,'仅调整光照');assert.deepEqual(q.requests[0].refImages,['其他参考图','旧合成图'],'关闭说明不移除图像');
    reset(group);get('gen').data.prompt='';get('gen').data.useScenePrompt=false;assert.equal(r.imagePromptInput('gen'),'上游文字');
  }
  for(const group of [false,true]){
    reset(group);get('scene').data.outputBackgroundReference='背景图';
    assert.deepEqual(r.collectUpstream('gen').images,['其他参考图','旧合成图','背景图']);
    assert.deepEqual(r.collectImageRefsFor('gen').map(i=>i.src),r.collectUpstream('gen').images);
    assert.match(r.collectImageRefsFor('gen')[2].label,/原场景/);
    const text=r.imagePromptInput('gen');assert.match(text,/参考图2是唯一/);assert.match(text,/参考图3是合成前/);
    await r.runFlow('gen');assert.deepEqual(q.requests[0].refImages,['其他参考图','旧合成图','背景图']);assert.equal(q.requests[0].prompt,text);
    get('gen').data.useScenePrompt=false;const rolesOnly=r.imagePromptInput('gen');assert.match(rolesOnly,/参考图3是合成前/,'关闭融合描述仍需保留实际双图角色');assert.doesNotMatch(rolesOnly,/合成说明/);
  }
  console.log('通过：主合成稿与原背景辅助参考在直连/组内审阅和实际请求顺序一致');
  console.log('通过：直连/组内图像顺序一致，合成说明正确编号，编辑请求与审阅同源，说明开关不影响图像。');
  reset();get('scene').data.layers[0].quad[0][0]+=.01;
  assert.deepEqual(r.collectUpstream('gen').images,['其他参考图']);assert.deepEqual(r.collectImageRefsFor('gen').map(i=>i.src),['其他参考图']);assert.ok(!r.imagePromptInput('gen').includes('合成说明'));
  await r.runFlow('gen');assert.deepEqual(q.events,['render','request'],'模型请求必须在场景更新之后');assert.deepEqual(q.requests[0].refImages,['其他参考图','新合成图','背景图']);assert.equal(get('scene').data.outputKey,r.sceneSignature(get('scene').data));
  console.log('通过：几何改动立即阻断旧图传递，工作流先重建场景后请求模型。');
  for(const group of [false,true]) {
    reset(group);get('material').data.src='替换后的素材';
    assert.deepEqual(r.collectUpstream('gen').images,['其他参考图']);assert.deepEqual(r.collectImageRefsFor('gen').map(i=>i.src),['其他参考图']);
    await r.runFlow('gen');assert.deepEqual(q.events,['render','request']);assert.equal(q.rendered.layers[0].source.src,'替换后的素材');assert.deepEqual(q.requests[0].refImages,['其他参考图','新合成图','背景图']);
    assert.equal(q.requests[0].prompt,r.imagePromptInput('gen'));
  }
  console.log('通过：直连和组内素材替换都先绑定新素材并更新场景，提交说明仍与输入审阅一致。');
  for(const change of [()=>{state.edges=state.edges.filter(e=>e.source!=='material');},()=>{state.nodes=state.nodes.filter(n=>n.id!=='bg');},()=>{get('material').data.ignored=true;}]) {
    reset();change();assert.deepEqual(r.collectUpstream('gen').images,['其他参考图']);assert.deepEqual(r.collectImageRefsFor('gen').map(i=>i.src),['其他参考图']);await r.runFlow('gen');assert.equal(q.requests.length,0,'缺失来源不得越过场景失败调用模型');assert.equal(q.events.length,0);assert.equal(get('scene').data.status,'error');
  }
  reset();get('bg').data.src='另一张背景';assert.deepEqual(r.collectUpstream('gen').images,['其他参考图']);await r.runFlow('gen');assert.equal(q.requests.length,1);assert.equal(q.rendered.background.src,'另一张背景');assert.deepEqual(q.events,['render','request']);
  console.log('通过：来源缺失不传旧结果；自由合成换背景先更新合成，再传下游。');
} finally {
  // 仅清理由 mkdtemp 创建、已核实位于系统临时目录内的测试目录。
  assert.ok(resolve(dir).startsWith(resolve(tmpdir())+sep));await rm(dir,{recursive:true,force:true});delete globalThis.__sceneRunnerQA;
}
