const { agentEvidenceDir, readAgentFixture } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import {inflateSync} from 'node:zlib';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:"export * from './src/core/agentRuntime/goalPlan.ts';export * from './src/core/agentRuntime/goalDelivery.ts';export * from './src/core/agentRuntime/assetTools.ts';export * from './src/core/agentRuntime/reusedAssetEvidence.ts';export {validateAgentRunRecords} from './src/core/agentRuntime/store.ts';export {recoverAgentRuns} from './src/core/agentRuntime/plan.ts';export {agentRunEnhanceRequirements} from './src/core/agentRuntime/enhanceRequirementEvidence.ts'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
const fixture=()=>{const goal='编写剧本，复用已有资产到画布，规范排版整个画布';const text={id:'script',nodeId:'script-node',kind:'llmText',status:'succeeded',outputFingerprint:'text',outputAssetIds:[],quality:[],attempts:[{id:'a',status:'done',textOutput:'实际正文'}]};const run={id:'run',boardId:'board',conversationId:'conversation',mode:'autonomous',goal,questions:[],tasks:[text],goalSupervisor:{enabled:true,manifestFrozen:true,deliverables:[{id:'full-goal',kind:'goal',sourceText:goal,required:true},{id:'assets',kind:'assets',sourceText:'复用已有资产到画布',minCount:1,required:true}],toolReceipts:[]}};return{run,text};};
const fake=fixture();assert.equal(api.verifyAgentGoalCompletion(fake.run,[{deliverableId:'full-goal',taskIds:['script'],evidence:'正文'},{deliverableId:'assets',taskIds:['script'],evidence:'用正文假覆盖资产'}]).ok,false,'只成功正文不得冒充真实复用资产');
console.log('PASS 复用资产不能被正文假覆盖');
const out=agentEvidenceDir('reused-asset-delivery');await fs.mkdir(out,{recursive:true});
const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP3UAAAAASUVORK5CYII=','base64'),file=path.join(out,'source.png');await fs.writeFile(file,bytes);
const url=()=>`data:image/png;base64,${bytes.toString('base64')}`,asset={id:'old-asset',kind:'image',name:'已有素材',path:file,mime:'image/png',size:bytes.length,source:'import',boardId:'board',agentRun:{runId:'old-run',taskId:'old-task',attemptId:'old-attempt'}},originalOwner=structuredClone(asset.agentRun);
const state={conversationId:'conversation',board:{loaded:true,activeId:'board',nodes:[],edges:[]},assets:{loaded:true,items:[asset],trash:[],folders:[]}};
const signal=new AbortController().signal,ctx={channel:'assistant',boardId:'board',signal},tools=api.createAgentAssetTools({read:async()=>state,peek:()=>state,sourceUrl:a=>a.path,resolveSource:async()=>url(),reuse:(a,position,before,asText,source)=>{before();state.board.nodes.push({id:'reused-node',type:'image',position,data:{src:source,status:'idle'}});return 'reused-node';},organize:()=>{throw Error('未授权整理')}});
const exec=async(id,args)=>{const t=tools.find(t=>t.id===id);return t.run(t.validate(args),ctx);};
const search=await exec('assets.search',{}),result={kind:'done',...await exec('assets.reuse',{handle:search.data.assets[0].handle})};
assert.match(result.data.receipt.sourceHash,/^[a-f0-9]{64}$/);assert(!JSON.stringify(result.data.receipt).includes('data:image'),'回执不存原始图像编码');assert.deepEqual(asset.agentRun,originalOwner);
const f=fixture();f.run.goalSupervisor.toolReceipts=[{id:'reuse-1',tool:'assets.reuse',status:'intent'}];api.bindReusedAssetReceipt(f.run,'reuse-1',result);f.run.goalSupervisor.toolReceipts[0]={...f.run.goalSupervisor.toolReceipts[0],status:'done',result};
const coverage=[{deliverableId:'full-goal',taskIds:['script'],evidence:'实际正文'},{deliverableId:'assets',taskIds:[],toolReceiptIds:['reuse-1'],evidence:'真实assets.reuse回执'}];
assert.equal(api.verifyAgentGoalCompletion(f.run,coverage).ok,true,'原样复用不伪造DAG任务也能覆盖');
const ports={current:()=>({boardId:state.board.activeId,conversationId:state.conversationId,nodes:state.board.nodes,assets:state.assets.items}),readBytes:async p=>fs.readFile(p),dataUrl:async p=>`data:image/png;base64,${(await fs.readFile(p)).toString('base64')}`,dimensions:async image=>{const b=Buffer.from(image.split(',')[1],'base64');let at=8,idat=[];while(at<b.length){const size=b.readUInt32BE(at),kind=b.toString('ascii',at+4,at+8);if(kind==='IDAT')idat.push(b.subarray(at+8,at+8+size));at+=12+size;}assert(inflateSync(Buffer.concat(idat)).length>0);return{w:b.readUInt32BE(16),h:b.readUInt32BE(20)}}};
const proof=await api.verifyReusedAssetEvidence(f.run,'reuse-1',signal,ports);assert.equal(proof.qualityScope,'exact-source-only');assert.equal(proof.byteLength,bytes.length);assert(!('taskId'in proof));assert(!('attemptId'in proof));
// 真实as:text能力回执只能满足原文明示的提示词复用，不得降格图片/泛资产要求。
const promptAsset={...asset,id:'with-prompt',name:'蓝底红圆',prompt:'原图片提示词'},promptState={conversationId:'conversation',board:{loaded:true,activeId:'board',nodes:[],edges:[]},assets:{loaded:true,items:[promptAsset],trash:[],folders:[]}},promptTools=api.createAgentAssetTools({read:async()=>promptState,peek:()=>promptState,sourceUrl:a=>a.path,reuse:(a,position,before,asText)=>{before();assert.equal(asText,true);promptState.board.nodes.push({id:'prompt-ref',type:'prompt',position,data:{text:a.prompt,workbenchAssetId:a.id}});return'prompt-ref'},organize:()=>{}}),invokePrompt=async(id,args)=>{const def=promptTools.find(t=>t.id===id);return def.run(def.validate(args),ctx);};
const promptSearch=await invokePrompt('assets.search',{}),promptResult={kind:'done',...await invokePrompt('assets.reuse',{handle:promptSearch.data.assets[0].handle,as:'text'})},promptRun=fixture().run;promptRun.goalSupervisor.toolReceipts=[{id:'prompt-tool',tool:'assets.reuse',status:'intent'}];api.bindReusedAssetReceipt(promptRun,'prompt-tool',promptResult);promptRun.goalSupervisor.toolReceipts[0]={...promptRun.goalSupervisor.toolReceipts[0],status:'done',result:promptResult};
const promptPorts={...ports,current:()=>({boardId:'board',conversationId:'conversation',nodes:promptState.board.nodes,assets:promptState.assets.items})},promptCoverage=[coverage[0],{deliverableId:'assets',taskIds:[],toolReceiptIds:['prompt-tool'],evidence:'真实as:text回执'}];
for(const [source,expected]of [['复用图片资产“蓝底红圆”到画布',false],['复用资产“蓝底红圆”到画布',false],['复用已有提示词到画布',true]]){
 promptRun.goal+='；'+source;promptRun.goalSupervisor.deliverables[1].sourceText=source;
 assert.equal(api.verifyAgentGoalCompletion(promptRun,promptCoverage).ok,expected,'S1须按原始要求固定复用类型');
 const checked=await api.verifyGoalDelivery({run:promptRun,requirements:[{id:'assets',description:'复用指定资产',source,kind:'text',taskIds:[],toolReceiptIds:['prompt-tool'],minCount:1,requireFile:false,requireQuality:true}],artifacts:[],qualityReports:[],signal},{inspectFile:async()=>({exists:false}),readCurrentSource:async()=>'',inspectReusedAsset:(run,id,s)=>api.verifyReusedAssetEvidence(run,id,s,promptPorts)});
 assert.equal(checked.complete,expected,'S3不得从as:text回包反推图片合同为text');
}
// 最后一次digest完成时不可变换源，不能让旧引用通过最终CAS。
const nativeDigest=crypto.subtle.digest.bind(crypto.subtle);let digestCalls=0;
Object.defineProperty(crypto.subtle,'digest',{configurable:true,value:async(...args)=>{digestCalls++;return nativeDigest(...args)}});
await api.verifyReusedAssetEvidence(f.run,'reuse-1',signal,ports);const lastDigest=digestCalls;delete crypto.subtle.digest;
for(const target of ['node','asset']){
 digestCalls=0;const savedNodes=state.board.nodes,savedAssets=state.assets.items;
 Object.defineProperty(crypto.subtle,'digest',{configurable:true,value:async(...args)=>{const value=await nativeDigest(...args);digestCalls++;if(digestCalls===lastDigest){if(target==='node')state.board.nodes=state.board.nodes.map(n=>({...n,data:{...n.data,src:'不可变替换后的其他图'}}));else state.assets.items=state.assets.items.map(a=>({...a,name:'不可变替换后的其他资产'}));}return value}});
 try{await assert.rejects(api.verifyReusedAssetEvidence(f.run,'reuse-1',signal,ports),`最后digest处替换${target}必须拒绝`);}finally{delete crypto.subtle.digest;state.board.nodes=savedNodes;state.assets.items=savedAssets;}
}
const requirement={id:'assets',description:'原样复用已有素材',source:'复用已有资产到画布',taskIds:[],toolReceiptIds:['reuse-1'],kind:'image',minCount:1,requireFile:true,requireQuality:true};
const delivery=()=>api.verifyGoalDelivery({run:f.run,requirements:[requirement],artifacts:[],qualityReports:[],signal},{inspectFile:async()=>{throw Error('不应绕过原样来源核对')},readCurrentSource:async()=>{throw Error('不得假造task来源')},inspectReusedAsset:(run,id,s)=>api.verifyReusedAssetEvidence(run,id,s,ports)});
assert.equal((await delivery()).complete,true);assert.equal((await delivery()).items[0].reusedAssets[0].assetId,asset.id);
for(const field of ['conversationId','boardId','id']){const other=structuredClone(f.run);other[field]='foreign';await assert.rejects(api.verifyReusedAssetEvidence(other,'reuse-1',signal,ports));}
state.conversationId='other';await assert.rejects(api.verifyReusedAssetEvidence(f.run,'reuse-1',signal,ports));state.conversationId='conversation';
asset.deletedAt=1;assert.equal((await delivery()).complete,false);delete asset.deletedAt;
asset.name='被更改';await assert.rejects(api.verifyReusedAssetEvidence(f.run,'reuse-1',signal,ports));asset.name='已有素材';
state.board.nodes[0].data.src=url()+'changed';assert.equal((await delivery()).complete,false);state.board.nodes[0].data.src=url();
await fs.writeFile(file,Buffer.from('file changed'));assert.equal((await delivery()).complete,false);await fs.writeFile(file,bytes);
requirement.minCount=2;assert.equal((await delivery()).complete,false);requirement.minCount=1;
f.run.goal+='；复用“已有素材”到画布；复用“其他素材”到画布';requirement.source='复用“已有素材”到画布';assert.equal((await delivery()).complete,true);requirement.source='复用“其他素材”到画布';assert.equal((await delivery()).complete,false,'明确指定的原资产不能被另一素材替代');requirement.source='复用已有资产到画布';
const duplicate=structuredClone(f.run);duplicate.goalSupervisor.toolReceipts.push({...duplicate.goalSupervisor.toolReceipts[0],id:'reuse-2',result:{...result,data:{...result.data,receipt:{...result.data.receipt,toolReceiptId:'reuse-2'}}}});duplicate.goalSupervisor.deliverables[1].minCount=2;assert.equal(api.verifyAgentGoalCompletion(duplicate,[coverage[0],{...coverage[1],toolReceiptIds:['reuse-1','reuse-2']}]).ok,false,'重复引用同资产不能凑数量');
requirement.source='复用已有资产到画布并改成绿色';f.run.goal+=requirement.source;assert.equal((await delivery()).complete,false,'源相同不能替代额外语义修改的审核');
console.log('PASS 真实能力复用、原归属保留、taskless交付、错误归属/版本/节点/原文件拒绝、去重计数、语义边界');
// questions 在类型中必填，但空任务旧账本能通过载入校验，恢复也不补齐；读要求不得崩溃或补造问答。
const legacy={schemaVersion:1,id:'legacy-missing-questions',boardId:'legacy-board',goal:'复用已有素材',mode:'autonomous',status:'paused',revision:1,createdAt:1,updatedAt:1,summary:'旧空计划',assumptions:[],tasks:[],limits:{maxCalls:1,maxCost:0,maxRetries:0,maxParallel:1,perModelParallel:1,timeoutMs:10000,allowUnknownCost:false},events:[],applied:false};
api.validateAgentRunRecords([legacy]);const recovered=api.recoverAgentRuns([legacy])[0];assert(!Object.hasOwn(recovered,'questions'),'恢复不能伪造历史问答');assert.deepEqual(api.agentRunEnhanceRequirements(recovered),[],'已合法载入的旧空账本缺 questions 时仍可读取放大要求');
const legacyEnhance={...recovered,goal:'把原图用免费本地放大到4K'};assert.deepEqual(api.agentRunEnhanceRequirements(legacyEnhance),api.agentRunEnhanceRequirements({...legacyEnhance,questions:[]}),'缺字段只能按无问答读取，不能漏掉原文放大约束');
console.log('PASS 旧空任务账本缺 questions：真实载入/恢复保持原记录，放大要求与空问答一致');
const rawModels=await fs.readFile('src/core/agentRuntime/models.ts','utf8'),ts=require('typescript'),tree=ts.createSourceFile('models.ts',rawModels,99,true),fn=tree.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='agentPlanningModelContext');assert(fn);
const projectionModule={exports:{}};new Function('module','exports',ts.transpile(fn.getText(tree),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}))(projectionModule,projectionModule.exports);
const contextFixturePaths=['work/agent-runs/20261027-autonomy-native-acceptance/supervisor-context-fixture.json'];let realFixture;for(const candidate of contextFixturePaths){try{realFixture=JSON.parse(await fs.readFile(candidate,'utf8'));break;}catch{}}assert(realFixture,'需要本次真实原生配置的脱敏目录快照');const original=structuredClone(realFixture.observation),compressed=projectionModule.exports.agentPlanningModelContext(original.models);
const hostSource=await fs.readFile('src/core/agentRuntime/goalSupervisorHost.ts','utf8'),hostTree=ts.createSourceFile('host.ts',hostSource,99,true),comfyFn=hostTree.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='agentGoalComfyContext');assert(comfyFn);
const comfyModule={exports:{}};new Function('module','exports',ts.transpile(comfyFn.getText(hostTree),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}))(comfyModule,comfyModule.exports);
const comfy=comfyModule.exports.agentGoalComfyContext(original.comfyTemplates),restoreComfy=comfy.comfyTemplates.map(t=>({id:t.id,...(t.paramsRef!==undefined?{params:comfy.comfyTemplateContext.parameterSets[t.paramsRef]}:{}),...(t.variants?{variants:t.variants.map(v=>({id:v.id,...(v.paramsRef!==undefined?{params:comfy.comfyTemplateContext.parameterSets[v.paramsRef]}:{})}))}:{})}));assert.deepEqual(restoreComfy,original.comfyTemplates);
const next={...original,...compressed,...comfy},originalLength=JSON.stringify({observation:original,tools:realFixture.tools}).length,compressedLength=JSON.stringify({observation:next,tools:realFixture.tools}).length;
assert(originalLength>60000);assert(compressedLength<60000);assert.deepEqual(compressed,realFixture.compressedModelContext);assert.deepEqual(next.tasks,original.tasks);
await fs.writeFile(path.join(out,'real-context-size.json'),JSON.stringify({models:original.models.length,originalLength,compressedLength,sameModelCount:compressed.models.length===original.models.length,sameTasks:true,sameTools:true},null,2));
console.log(`PASS 真实配置无损模型目录投影：${originalLength}→${compressedLength}字符，${original.models.length}模型、正文与工具不删减`);
