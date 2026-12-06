import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {existsSync,statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const isolatedRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),projectRoot=existsSync(path.join(isolatedRoot,'package.json'))?isolatedRoot:path.resolve(isolatedRoot,'../../../..');
const taskRoot=existsSync(path.join(isolatedRoot,'package.json'))?path.join(projectRoot,'work/agent-runs/20261027-autonomy-native-acceptance'):path.dirname(isolatedRoot);
const evidenceRoot=existsSync(path.join(isolatedRoot,'work/native-negative-fixture.json'))?path.join(isolatedRoot,'work'):path.join(taskRoot,'isolated-negative-image-reconcile/work');
const require=createRequire(path.join(projectRoot,'package.json')),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const entry=path.join(isolatedRoot,'src/core/agentRuntime/goalPlan.ts'),fingerprint=path.join(projectRoot,'src/core/agentRuntime/fingerprint.ts');
const baselineRed=process.argv.includes('--baseline-red');
const mocks={
 // 否定图片规则不执行PSD；阻止新增惰性分支引入保存、字体和规划执行器。
 psdExportHost:'export const inspectAgentPsdExport=()=>{throw Error("本否定图片专项未开放PSD文件操作")};export const executeAgentPsdExport=inspectAgentPsdExport;export const reviewAgentPsdExport=inspectAgentPsdExport;export const exportCanvasPsd=inspectAgentPsdExport;',
 derivedNodeHost:'export const readAgentNewDerivedFacts=async()=>{throw Error("本否定图片专项不执行音频、配音或人工派生检查")};',
 multiStepParts:'export const inspectAgentPartsFile=async()=>{throw Error("本测试不检查拆件导出文件")};',
 derivedVideo:'export const inspectAgentDerivedVideo=async()=>{throw Error("本测试未开放视频本地检查")};',
 store:`export const loadAgentRuns=async()=>{throw Error('禁止生产Store')};export const getAgentRun=()=>{throw Error('禁止生产Store')};export const changeAgentRun=async()=>{throw Error('禁止生产Store')};export const useAgentRuns={getState:()=>({runs:[]})};`,
 boardStore:`export const useBoard={getState:()=>({loaded:false,nodes:[]})};`,agentStore:`export const useAgent={getState:()=>({conversationId:''})};`,assetStore:`export const useAssets={getState:()=>({items:[]})};`,
 models:`export {agentFingerprint} from ${JSON.stringify(fingerprint)};export const agentModelsSignature=()=>{throw Error('禁止读取生产模型配置')};export const exactAgentModel=()=>{throw Error('禁止读取生产模型配置')};`,
 runtime:`export const withAgentGoalRunOwnership=async()=>{throw Error('禁止生产Runtime')};export const reworkAgentGoalTask=async()=>{throw Error('禁止生产Runtime')};export const recoverAgentOriginalGoalTask=async()=>{throw Error('禁止生产Runtime')};`,goalSupervisorHost:`export const continueAgentGoalSupervision=async()=>{throw Error('禁止生产执行')};`,
 assetFiles:`export const localAssetPath=()=>undefined;export const fetchBytes=async()=>{throw Error('禁止生产文件接口')};export const assetToDataUrl=async()=>{throw Error('禁止生产文件接口')};`,imageInfo:`export const imageDims=async()=>{throw Error('禁止生产图片接口')};`,
 bridge:`export const agentTaskSignature=()=>'';export const agentTaskOutputFingerprint=()=>'';`,llm:`export const chatStream=async()=>{throw Error('禁止调用模型')};`,pricing:`export const estimateCost=()=>0;export const unitPriceFor=()=>({});`,comfy:`export const pingComfy=async()=>{throw Error('禁止外部服务')};export const queryComfyJob=async()=>{throw Error('禁止外部服务')};`,
};
const entries=['goalPlan','goalNegativeImage','goalDelivery','goalLifecycleHost','reusedAssetEvidence','fingerprint'];
const bundled=await build({stdin:{contents:entries.map(n=>`export * from './src/core/agentRuntime/${n}.ts';`).join('\n'),resolveDir:isolatedRoot},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent',plugins:[{name:'只隔离Store与外部边界，纯规则和Host保留生产实现',setup(b){b.onResolve({filter:/.*/},a=>{const name=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.tsx?$/,'');if(mocks[name])return {path:name,namespace:'boundary'};if(!a.path.startsWith('.'))return;const local=path.resolve(a.resolveDir||(a.importer&&a.importer!=='<stdin>'?path.dirname(a.importer):isolatedRoot),a.path);const relative=path.relative(projectRoot,local),overlay=path.join(isolatedRoot,relative);if(!relative.startsWith('..')&&relative.startsWith('src'))for(const ext of ['','.ts','.tsx'])if(existsSync(overlay+ext)&&statSync(overlay+ext).isFile())return {path:overlay+ext};for(const ext of ['','.ts','.tsx'])if(existsSync(local+ext)&&statSync(local+ext).isFile())return {path:local+ext};const isolatedRelative=path.relative(isolatedRoot,local);if(isolatedRelative!=='..'&&!isolatedRelative.startsWith('..'+path.sep)&&!path.isAbsolute(isolatedRelative)){const main=path.join(projectRoot,isolatedRelative);for(const ext of ['','.ts','.tsx'])if(existsSync(main+ext)&&statSync(main+ext).isFile())return {path:main+ext};}});b.onLoad({filter:/goalPlan\.ts$/},async a=>baselineRed?{contents:await fs.readFile(path.join(evidenceRoot,'goalPlan.ts.before'),'utf8'),loader:'ts'}:undefined);b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:mocks[a.path],loader:'ts',resolveDir:projectRoot}));}}]});const module={exports:{}};new Function('module','exports','require',bundled.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
// 同一真实历史run也包含在本轮已复制的只读原件中，不生成替代账本。
const legacyFixture=path.join(evidenceRoot,'native-negative-fixture.json'),fixture=existsSync(legacyFixture)?legacyFixture:path.join(projectRoot,'work/build-cache/agent-native-fixtures/agent-runtime.json');
const snapshot=JSON.parse(await fs.readFile(fixture,'utf8')),native=(snapshot.runs??snapshot.v1).find(r=>r.id==='agent_0b0XV_tlVNafIw');
assert(native);const frozen=structuredClone(native.goalSupervisor.deliverables);assert(frozen.some(d=>d.id==='images-12'&&d.sourceText==='不重新导入或生成图片'));
assert(!api.inferAgentGoalDeliverables(native.goal).some(d=>d.kind==='image'&&d.sourceText==='不重新导入或生成图片'),'真实原文否定句不可推为正向image');
assert.deepEqual(native.goalSupervisor.deliverables,frozen);
console.log('PASS 真实原文新推导不再把否定句推为正向image，冻结行未修改');
