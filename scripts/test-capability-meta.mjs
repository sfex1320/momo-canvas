// 真实定义与注册副作用；仅将执行依赖替换为拒绝调用的离线边界，绝不执行能力。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
const root=process.cwd(),out=path.resolve(process.env.MOMO_QA_EVIDENCE??process.env.TEMP??'work/build-cache/qa/capability-meta'),require=createRequire(import.meta.url);
const ts=require('typescript'),esbuild=createRequire(require.resolve('vite/package.json'))('esbuild');
await fs.mkdir(out,{recursive:true});
// 同时阻断 fetch 和 Node 网络入口，连本机服务也不连接。
const deny=()=>{throw Error('能力目录测试禁止网络、模型与执行依赖调用');};
globalThis.fetch=deny;globalThis.WebSocket=class{constructor(){deny();}};
for(const [module,names] of [['node:http',['request','get']],['node:https',['request','get']],['node:net',['connect','createConnection']],['node:tls',['connect']],['node:dgram',['createSocket']]])for(const name of names)require(module)[name]=deny;
syncBuiltinESMExports();
const files=['capability/index','capability/types','capability/precondition','assistantPreset','assistantSvgDraw','svgDrawInput','canvasPsdTool','pricing','mockProviderPolicy','modelMeta','modelKeys','aiPresets','stickerPresets','mediaPromptRules','imageCaption','services/imageResult','sanitizeSvg','capability/builtin','capability/mcp','canvasTask/capabilities','poster/planner','agentRuntime/goalSupervisorHost','agentRuntime/goalContext',
  ...['workbenchTools','assetTools','conversationGroupTools','conversationMediaTools','conversationComfyReferenceTools','conversationRecoveryTools','conversationParameterTools','conversationDesign'].map(n=>'agentRuntime/'+n)];
const real=new Set(files.map(n=>path.resolve(root,'src/core',n+'.ts'))),boundaries=new Map();
const target=(file,spec)=>path.resolve(path.dirname(file),spec+(path.extname(spec)?'':spec.endsWith('capability')?'/index.ts':'.ts'));
for(const file of real){const source=ts.createSourceFile(file,await fs.readFile(file,'utf8'),ts.ScriptTarget.Latest,true);for(const node of source.statements){
  if(!ts.isImportDeclaration(node)||node.importClause?.isTypeOnly)continue;
  const spec=node.moduleSpecifier.text,key=target(file,spec);if(real.has(key))continue;
  const names=boundaries.get(key)??new Set();boundaries.set(key,names);
  if(node.importClause?.name)names.add('default');
  for(const item of node.importClause?.namedBindings?.elements??[])if(!item.isTypeOnly)names.add((item.propertyName??item.name).text);
}}
const special={
  // Host导入时只登记收起回调，不执行它；实际等待仍使用下方拒绝调用的默认桩。
  registerAgentLedgerSettler:'()=>{}',
  useSettings:'{getState:()=>({settings:{mcp:{servers:[{id:"offline",name:"离线桩",enabled:true,url:"http://invalid.test"}]},pricing:{overrides:{}}}})}',
  create:'init=>{let state;const set=fn=>{state={...state,...fn(state)}};state=init(set);return{getState:()=>state}}',
  connectMcpServer:'async()=>({tools:[{name:"probe",description:"离线注册样本",inputSchema:{type:"object",properties:{}}}]})',
  resetMcpSession:'()=>{}',toObjectSchema:'value=>value',
  getAgentRun:'()=>globalThis.__capMetaRun',
  useAgent:'{getState:()=>({conversationId:"meta-conversation",messages:[{id:"meta-user",role:"user",text:"圆形图标",images:[]},{id:"meta-assistant",role:"assistant"}]})}',
  resolveModelCard:'()=>globalThis.__capMetaCard',
  useBoard:'{getState:()=>({loaded:true,activeId:"meta-board",boards:{"meta-board":{}},archived:{},nodes:[],edges:[]})}',
  createAgentAssetHandleHost:'()=>({})',
  assertAgentLocalExecutionScopeLive:'()=>{}',assertAgentLocalExecutionTool:'()=>{}',assertAgentLocalExecutionToolArgs:'()=>{}',assertAgentGoalTaskScope:'()=>{}',
  agentGoalProhibitedKinds:'()=>new Set()',
  agentGoalContinuationStage:'run=>({action:run.goalContinuationWindow.action})',
  agentGoalReadOutputInputSchema:'{type:"object",properties:{taskId:{type:"string"}}}',
};
const built=await esbuild.build({stdin:{contents:"import './src/core/capability/builtin';import './src/core/poster/planner';export * from './src/core/capability/index';export {assistantPresetCapability,assistantPresetSchema,validateAssistantPreset,runAssistantPreset} from './src/core/assistantPreset';export {assistantSvgDrawCapability,assistantSvgDrawSchema,validateAssistantSvgDraw} from './src/core/assistantSvgDraw';export {canvasPsdExportTool} from './src/core/canvasPsdTool';export {AI_PRESETS} from './src/core/aiPresets';export {CAPTION_FIELD_SCHEMAS} from './src/core/imageCaption';export {syncMcpCapabilities} from './src/core/capability/mcp';export {createAgentGoalSupervisorPorts} from './src/core/agentRuntime/goalSupervisorHost';",resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'离线注册边界',setup(b){
  b.onResolve({filter:/.*/},a=>{
    if(a.kind==='dynamic-import')return{path:a.path,namespace:'禁止动态执行'};
    if(!a.importer)return;
    const key=target(a.importer,a.path);if(real.has(key))return{path:key};
    if(real.has(a.importer)){assert(boundaries.has(key),'未声明的静态边界：'+key);return{path:key,namespace:'离线依赖'};}
  });
  b.onLoad({filter:/.*/,namespace:'禁止动态执行'},()=>({contents:'throw Error("目录测试禁止动态执行");'}));
  b.onLoad({filter:/.*/,namespace:'离线依赖'},a=>({contents:[...boundaries.get(a.path)].map(name=>name==='default'?'export default "离线规则";':`export const ${name}=${special[name]??'()=>{throw Error("禁止调用执行依赖：'+name+'")}'};`).join('\n')}));
}}]});
const bundle=path.join(out,'registration.mjs');await fs.writeFile(bundle,built.outputFiles[0].text);
const api=await import(pathToFileURL(bundle).href+'?v='+Date.now());await api.syncMcpCapabilities();
const all=api.listCapabilities().sort((a,b)=>a.id.localeCompare(b.id)),assistant=api.agentToolCatalog();
const ids=values=>values.map(c=>c.id).sort();
const legacy=assistant.filter(c=>c.risk==='read'||['assets.reuse','assets.organize','canvas.arrange'].includes(c.id));
const descriptors=values=>values.map(({meta:_meta,brief:_brief,...c})=>Object.fromEntries(Object.entries(c).filter(([,v])=>typeof v!=='function'))).sort((a,b)=>a.id.localeCompare(b.id));
// 三项新增能力逐项独立核对；原目录全部ID与描述散列仍逐字核对旧快照。
const addedId='canvas.run_preset',svgId='canvas.draw_svg',psdId='canvas.export_psd',addedIds=[addedId,svgId,psdId],withoutAdded=values=>values.filter(c=>!addedIds.includes(c.id));
const snapshotOf=(registered,visible)=>({allIds:ids(registered),assistantIds:ids(visible),goalIds:ids(legacy),assistantDescriptorHash:createHash('sha256').update(JSON.stringify(descriptors(visible))).digest('hex')});
const currentSnapshot=snapshotOf(all,assistant),snapshot=snapshotOf(withoutAdded(all),withoutAdded(assistant));
const fixture=path.join(root,'scripts/fixtures/capability-meta-baseline.json');
if(process.argv.includes('--record-baseline')){assert(all.every(c=>!c.meta),'只能从改动前无元数据的生产注册记录基线');await fs.mkdir(path.dirname(fixture),{recursive:true});await fs.writeFile(fixture,JSON.stringify(snapshot,null,2)+'\n');console.log('已记录改动前真实注册目录：',snapshot);process.exit(0);}
let passed=0;
const baseline=JSON.parse(await fs.readFile(fixture,'utf8'));
await fs.writeFile(path.join(out,'descriptor-snapshot.json'),JSON.stringify({snapshot,currentSnapshot,descriptors:descriptors(assistant)},null,2));
assert.deepEqual(snapshot,baseline,'除明确新增的canvas.run_preset、canvas.draw_svg和canvas.export_psd外，全注册/助手目录的非元数据字段须逐字保持原完整快照');passed++;
assert.deepEqual(currentSnapshot.allIds,[...baseline.allIds,...addedIds].sort(),'全注册目录只增加三项已审查能力');
assert.deepEqual(currentSnapshot.assistantIds,[...baseline.assistantIds,...addedIds].sort(),'助手目录只增加三项已审查能力');
for(const addedId of addedIds){assert.equal(all.filter(c=>c.id===addedId).length,1);assert.equal(assistant.filter(c=>c.id===addedId).length,1);}passed++;
console.log('PASS 原助手完整ID/描述散列不变，仅新增三项已审查能力：'+assistant.length);
assert.deepEqual(assistant.filter(c=>c.brief!==undefined).map(c=>[c.id,c.brief]).sort((a,b)=>a[0].localeCompare(b[0])),[['canvas.draw_svg','用对话模型绘制矢量图'],['comfy.run_template','运行工作流模板'],['comfy.template_list','查询工作流模板']],'两个工作流能力与矢量绘制提供精确的简短用途');
// 使用真实目录和生产提示词构造函数，验证普通对话仍能发现全部可用工具。
const engineSource=ts.createSourceFile('agentEngine.ts',await fs.readFile(path.join(root,'src/core/agentEngine.ts'),'utf8'),ts.ScriptTarget.Latest,true);
const promptNodes=engineSource.statements.filter(node=>ts.isVariableStatement(node)
  ?node.declarationList.declarations.some(d=>/^AGENT_(?:SYSTEM|[A-Z_]+_RULES)$/.test(d.name.getText(engineSource)))
  :ts.isFunctionDeclaration(node)&&node.name?.text==='agentSystemForTurn');
const promptCode=ts.transpileModule(promptNodes.map(node=>node.getFullText(engineSource)).join('\n')+'\n;globalThis.__capMetaPrompt=agentSystemForTurn;', {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
new Function('agentToolHint',promptCode)(api.agentToolHint);
const systemForTurn=globalThis.__capMetaPrompt;delete globalThis.__capMetaPrompt;
const mcp=api.getCapability('mcp__offline__probe');assert(mcp);
api.unregisterCapability('mcp__offline__probe');
const baselinePrompt=systemForTurn('用我那个 H3 工作流跑一下',[],[],[]);
const contextSuffix='\n【本对话原持久任务（只认真实ID）】[]\n【本对话待审原提案（只认原ID，恢复须新确认）】[]';
console.log('测量：系统词 '+baselinePrompt.length+'，含空上下文 '+(baselinePrompt+contextSuffix).length);
api.registerCapability(mcp);
// 插入一个真实 MCP 适配器产生的定义，仅给离线样本增加参数以验证下一轮传递。
api.registerCapability({...mcp,inputSchema:{type:'object',properties:{query:{type:'string',description:'查询内容'}},required:['query']}});
const simple=systemForTurn('用我那个 H3 工作流跑一下',[],[],[]);
const lines=simple.split('\n');
for(const cap of api.agentToolCatalog()){
  const matches=lines.filter(line=>line.replace(/^-\s*/, '').startsWith(cap.id+'：'));
  assert.equal(matches.length,1,cap.id+' 须在普通对话中出现一次');
  if(!['canvas.run_preset','canvas.node_list'].includes(cap.id)){
    const purpose=matches[0].slice(matches[0].indexOf('：')+1);
    assert.ok(purpose.trim()&&[...purpose].length<=16,cap.id+' 索引必须有至多16字用途');
    assert.doesNotMatch(purpose,/（参数：|查询内容|"properties"/u,cap.id+' 首轮不应展开参数');
  }
}
assert.match(simple,/comfy\.run_template：运行工作流模板/u);
assert.match(simple,/comfy\.template_list：查询工作流模板/u);
assert.match(simple,/mcp__offline__probe：[^\n]*离线注册样本/u);
assert.doesNotMatch(simple,/comfy\.run_template：[^\n]*参数：template/u);
assert.doesNotMatch(simple,/mcp__offline__probe：[^\n]*查询内容/u);
const afterCall=systemForTurn('用我那个 H3 工作流跑一下',[],[],[],['mcp__offline__probe']);
assert.match(afterCall,/mcp__offline__probe[^\n]*查询内容/u,'工具被调用后下一轮须提供真实完整参数 schema');
assert.match(afterCall,/mcp__offline__probe[^\n]*"required":\["query"\]/u);
const comfyInvalid=await api.executeCapability('comfy.run_template',{}, {channel:'assistant'});
assert.equal(comfyInvalid.kind,'error');assert.equal(comfyInvalid.phase,'validate');assert.match(comfyInvalid.error,/template/u);
const comfyDetails=systemForTurn('用我那个 H3 工作流跑一下',[],[],[],['comfy.run_template']);
assert.match(comfyDetails,/comfy\.run_template[^\n]*"required":\["template"\]/u,'本地工具参数校验失败后须给出其真实 schema');

assert.doesNotMatch(afterCall,/comfy\.run_template：[^\n]*参数：template/u,'未调用工具仍不得展开');
api.unregisterCapability('mcp__offline__probe');
const noMcp=systemForTurn('用我那个 H3 工作流跑一下',[],[],[]);

console.log('工具索引系统词字符数（含空任务和提案上下文）：'+(noMcp+contextSuffix).length+'，构造函数：'+noMcp.length);
assert.ok((noMcp+contextSuffix).length<=2765+1200,'无 MCP 与联网、无原任务时系统词增量不能超过1200字符');
api.registerCapability(mcp);passed++;
console.log('PASS 普通对话完整极简索引及已调用工具按需展开');
const direct=api.getCapability(addedId),presetIds=api.AI_PRESETS.map(row=>row.id);
assert.equal(direct,api.assistantPresetCapability,'必须登记真实的直达能力定义，不能用执行桩冒充');
assert.equal(direct.inputSchema,api.assistantPresetSchema);assert.equal(direct.validate,api.validateAssistantPreset);assert.equal(direct.run,api.runAssistantPreset);
assert.deepEqual(direct.meta,{category:'generate',costClass:'api',output:'canvas',landsOnCanvas:true});
assert.deepEqual(descriptors([direct]),[{
  id:addedId,title:'运行创意功能',description:`单张附图直达，subject写外观改动。表情包一次生图、本地拆分配字，模型不画字；captions逐字保留原配字，按指定风格（如拟声词）自拟每格≤6字。preset：${api.AI_PRESETS.map(row=>row.id+'（'+row.label+'）').join('、')}、upscale（本地4k/8k）、vectorize（矢量）。background=transparent/key；modelId默认助手绘画模型，重名写「服务商名::型号」；quality=auto/high/medium/low，2.5/2.6另有max/xhigh。`,
  risk:'spend',agentSpendAllowed:true,validationIsPure:true,inputSchema:{type:'object',properties:{
    preset:{type:'string',enum:[...presetIds,'upscale','vectorize']},
    expressions:{type:'array',maxItems:16,items:{type:'string',minLength:1,maxLength:40}},
    captions:{type:'array',maxItems:16,items:{anyOf:[{type:'string',const:''},api.CAPTION_FIELD_SCHEMAS.text]}},
    captionPosition:{type:'string',enum:['bottom','top']},captionStyle:{type:'string',enum:['default','cartoon']},
    style:{type:'string',maxLength:60,description:'画风关键特点，最多60字'},subject:{type:'string',maxLength:160,description:'角色外观与改动要求，建议160字以内；较长描述自动整理'},background:{type:'string',enum:['transparent','key']},
    modelId:{type:'string',minLength:1,maxLength:300,description:'可填服务商名::型号或型号名；同名型号有多家时写服务商名::型号'},
    quality:{type:'string',enum:['auto','max','xhigh','high','medium','low'],description:'画质；max/xhigh仅GPT Image 2.5/2.6，其他GPT可选auto/high/medium/low'},target:{type:'string',enum:['4k','8k']},
  },required:['preset']},
}],'新能力的风险、参数和描述须精确符合本轮合同');
for(const field of ['validate','estimate','confirm','run','verify'])assert.equal(typeof direct[field],'function',field+' 必须保留真实执行信封接口');
const checkPatterns=value=>{if(!value||typeof value!=='object')return;for(const [key,child]of Object.entries(value)){if(key==='pattern')assert(!/\(\?[=!<]|\\[1-9]|\\k[<{]/.test(child),'直达Schema不允许环视或反向引用');else checkPatterns(child);}};
checkPatterns(direct.inputSchema);
const sample={preset:'ai-sticker9',captions:['收到'],captionStyle:'cartoon',subject:'柯基',style:'卡通'};
assert.deepEqual(direct.validate(sample),sample,'真实纯参数校验无需触碰执行边界');
for(const raw of [{preset:'invented'},{preset:'upscale',target:'16k'},{preset:'vectorize',captions:['收到']},{preset:'ai-sticker9',style:'风'.repeat(61)},{...sample,prompt:'内部长提示词'}])assert.throws(()=>direct.validate(raw),'非法直达参数必须拒绝');
passed++;console.log('PASS 新直达能力真实定义/完整短参数Schema/风险与元数据');
// 新工具必须沿真实定义核验风险与确认；只读状态和真实纯计价不触发模型或执行。
const svg=api.getCapability(svgId),svgArgs={brief:'蓝色圆形图标',size:'512x512',style:'扁平'};
assert.equal(svg,api.assistantSvgDrawCapability);assert.equal(svg.inputSchema,api.assistantSvgDrawSchema);assert.equal(svg.validate,api.validateAssistantSvgDraw);
assert.equal(svg.risk,'spend');assert.equal(svg.agentSpendAllowed,true);assert.equal(svg.validationIsPure,true);
assert.deepEqual(svg.meta,{category:'generate',costClass:'api',output:'canvas',landsOnCanvas:true});
assert.equal(svg.inputSchema.properties.brief.maxLength,400);assert.deepEqual(svg.validate(svgArgs),svgArgs);
assert.equal(svg.validate({brief:'图'.repeat(400)}).brief,'图'.repeat(400),'助手SVG入口接受400字边界');
assert.equal(svg.validate({brief:'蓝色杯身。'+'白色把手。'.repeat(80)+'背景透明。'}).brief,'蓝色杯身。白色把手。背景透明。','助手入口确定性整理超长要求');
assert.throws(()=>svg.validate({brief:'图'.repeat(400)+'<svg/>'}),'助手入口必须检查压缩前完整原文');
for(const raw of [{brief:''},{brief:'图标',prompt:'伪造代码'},{brief:'图标',style:'风'.repeat(81)},{brief:'图标',size:'0x512'},{brief:'图标',palette:['蓝色']}])assert.throws(()=>svg.validate(raw));
checkPatterns(svg.inputSchema);
for(const [id,protocol,wanted] of [['meta-api','openai','inline'],['meta-codex','codex','immediate'],['momo-test','mock','immediate']]){
  globalThis.__capMetaCard={id,model:'gpt-5',name:'离线对话模型',protocol};
  const context={channel:'assistant',boardId:'meta-board',assistantTurn:{conversationId:'meta-conversation',userMessageId:'meta-user',messageId:'meta-assistant',images:[]}};
  const policy=svg.confirm('assistant',svgArgs,context);assert.equal(policy.type,wanted);
  if(wanted==='inline')assert.match(policy.prompt,/对话Token计费/);
  const estimate=svg.estimate(svgArgs,context);assert.equal(estimate.billing,id==='momo-test'?'test':protocol==='codex'?'subscription':undefined);
}
delete globalThis.__capMetaCard;passed++;
const psd=api.getCapability(psdId);assert.equal(psd,api.canvasPsdExportTool);assert.equal(psd.risk,'write');assert.equal(psd.validationIsPure,true);
assert.deepEqual(psd.meta,{category:'asset',costClass:'free-local',output:'asset',landsOnCanvas:true});
assert.deepEqual(psd.confirm('assistant',{}),{type:'none'});assert.deepEqual(psd.confirm('mcp',{}),{type:'none'});
assert.deepEqual(psd.validate({title:'秋日海报'}),{title:'秋日海报'});assert.deepEqual(psd.validate({}),{});
assert.deepEqual(psd.validate({nodeIds:['image','text'],title:' 秋日海报 '}),{nodeIds:['image','text'],title:'秋日海报'});
for(const raw of [{path:'G:/other.psd'},{nodeIds:[]},{nodeIds:['image','image']},{nodeIds:['']},{title:'  '}])assert.throws(()=>psd.validate(raw));
for(const def of [svg,psd])for(const field of ['validate','confirm','run'])assert.equal(typeof def[field],'function');
passed++;console.log('PASS SVG与PSD真实定义、风险、元数据、纯参数校验和各通道确认');
const categories=['read','generate','edit','layout','asset','director','recovery','external'],costs=['none','free-local','subscription','api'],outputs=['text','image','video','audio','canvas','asset','none'];
for(const c of all){assert(c.meta,c.id+' 缺少meta');assert(categories.includes(c.meta.category),c.id+' category非法');assert(costs.includes(c.meta.costClass),c.id+' costClass非法');assert(c.meta.output===undefined||outputs.includes(c.meta.output),c.id+' output非法');assert(c.meta.landsOnCanvas===undefined||typeof c.meta.landsOnCanvas==='boolean');assert(c.meta.goalCallable===undefined||c.meta.goalCallable===true);if(c.source==='mcp'){assert.equal(c.meta.category,'external');assert.equal(c.meta.costClass,'none');}passed++;console.log(`${c.id} → ${c.meta.category}/${c.meta.costClass}；${c.meta.output??'未声明'}；落画布=${c.meta.landsOnCanvas??'未声明'}`);}
assert.equal(typeof api.agentGoalToolCatalog,'function','缺少总控目录入口');
const goals=api.agentGoalToolCatalog();assert.deepEqual(ids(goals),ids(legacy));assert.deepEqual(ids(goals),baseline.goalIds);passed++;
for(const id of ids(assistant))console.log(`${id}：旧=${legacy.some(c=>c.id===id)} 新=${goals.some(c=>c.id===id)}`);
// 检查生产Host的普通目录、有限续接目录和内置reader均真实追加展示字段。
const run=globalThis.__capMetaRun={id:'meta-run',boardId:'meta-board',conversationId:'meta-conversation',goal:'原目标',tasks:[],questions:[],goalSupervisor:{toolReceipts:[]}};
const host=api.createAgentGoalSupervisorPorts(run.id,1000),catalog=host.toolCatalog();
assert.deepEqual(ids(catalog),[...baseline.goalIds,'goal.read_output','goal.read_capability'].sort());
for(const c of catalog){const expected=['goal.read_output','goal.read_capability'].includes(c.id)?{category:'read',costClass:'none'}:api.getCapability(c.id).meta;assert.equal(c.category,expected.category,c.id);assert.equal(c.costClass,expected.costClass,c.id);}passed++;
run.goalContinuationWindow={action:'preview'};const continuation=host.toolCatalog();assert.deepEqual(ids(continuation),['canvas.arrange']);assert.equal(continuation[0].category,'layout');assert.equal(continuation[0].costClass,'free-local');passed++;
run.goalContinuationWindow.action='complete';assert.deepEqual(host.toolCatalog(),[]);delete run.goalContinuationWindow;passed++;
const probes=[['api','spend','api',true,false],['local','spend','free-local',true,true],['subscription','spend','subscription',true,false],['none','spend','none',true,false],['write','write','none',false,false],['hidden','read','none',true,false],['spend-hidden','spend','free-local',true,false]];
try{for(const [name,risk,costClass,goalCallable,expected] of probes){const id='test.meta.'+name;api.registerCapability({id,title:id,description:id,risk,agentCallable:name==='hidden'?false:undefined,agentSpendAllowed:name==='spend-hidden'?undefined:true,meta:{category:'read',costClass,...(goalCallable?{goalCallable:true}:{})},inputSchema:{type:'object',properties:{}},validate:deny,confirm:deny,run:deny});assert.equal(api.agentGoalToolCatalog().some(c=>c.id===id),expected,id);passed++;}
  assert.equal((await host.executeTool(run,'test.meta.local',{},new AbortController().signal)).kind,'blocked','发现本地spend能力也不得改变Host原执行闸');passed++;
}
finally{for(const [name]of probes)api.unregisterCapability('test.meta.'+name);}
assert.deepEqual(ids(api.agentToolCatalog()),[...baseline.assistantIds,...addedIds].sort());assert.deepEqual(ids(api.agentGoalToolCatalog()),baseline.goalIds,'新增付费直达功能不得扩入原总控目录');passed++;
await fs.writeFile(path.join(out,'metadata.json'),JSON.stringify(all.map(c=>({id:c.id,risk:c.risk,...c.meta})),null,2)+'\n');
console.log(`PASS capability-meta：${passed}项；真实能力${all.length}，助手${assistant.length}，总控${goals.length}；原目录逐项相同，仅新增直达功能；临时能力已注销。`);
