/** Agent 离线测试共用路径：产物与历史只读夹具分开，重复运行不覆盖证据。 */
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

export function agentEvidenceDir(label = 'agent') {
  const base = resolve(process.env.MOMO_QA_EVIDENCE ?? tmpdir());
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, label.replace(/[^a-z0-9_-]/gi, '-') + '-')).replaceAll('\\', '/');
}

export function readAgentFixtureSync(path, encoding) {
  try { return readFileSync(path, encoding); }
  catch (error) {
    if (error.code === 'ENOENT') throw Object.assign(new Error('缺少夹具：' + resolve(path), { cause: error }), { code: error.code, path: error.path, errno: error.errno, syscall: error.syscall });
    throw error;
  }
}

export async function readAgentFixture(path, encoding) {
  try { return await readFile(path, encoding); }
  catch (error) {
    if (error.code === 'ENOENT') throw Object.assign(new Error('缺少夹具：' + resolve(path), { cause: error }), { code: error.code, path: error.path, errno: error.errno, syscall: error.syscall });
    throw error;
  }
}

/** 历史可执行夹具同样保留原导入；缺失只增加明确路径，不制造替代夹具。 */
export async function importAgentFixture(path) {
  const file = path instanceof URL ? fileURLToPath(path) : path;
  await readAgentFixture(file);
  return import(pathToFileURL(resolve(file)).href);
}

export function agentRuntimeImportsSource() {
  const entries = {
    derivedTask: ['AGENT_DERIVED_FIELDS', 'AGENT_DERIVED_OUTPUT_KEYS as derivedOutputKeys', 'AGENT_DERIVED_TASK_CONTEXT', 'isAgentDerivedKind', 'assertAgentDerivedFactorTarget', 'validateAgentDerivedData', 'resolveAgentEnhanceTarget', 'assertAgentSeedvrAvailable'],
    multiStepPolicy: ['agentTaskNodeKind', 'isAgentMultiStage'],
    taskDisposition: ['isAgentTaskDisposed', 'isAgentTaskDispositionProtected'],
    knownInvalidContentReview: ['agentContentReviewHasPendingResult', 'isSelectedKnownInvalidReview'],
    localExecutionScope: ['assertAgentLocalExecutionTasks', 'assertAgentLocalExecutionScopeLive', 'projectAgentLocalExecutionTaskSchema', 'freezeAgentLocalExecutionTask', 'assertAgentLocalComfyPlanInputs', 'assertAgentLocalComfyUpstream', 'assertAgentLocalComfyBudget'],
    comfyParameter: ['hasPendingAgentComfyParameterUpdate'],
    capabilityDemand: ['selectAgentCapabilityKinds', 'projectAgentCapabilityContext', 'agentCapabilityValidationHint'],
    goalContext: ['compactAgentGoalContext'],
    mediaPromptExecution: ['registerAgentMediaPromptExecution'],
    plan: ['agentGoalCanvasTasks'],
    '../mediaPromptRules': ['MEDIA_PROMPT_RULES'],
    planningPolicy: ['agentPlanningRequestError','agentPlanningInterruption','agentPlanningRejection'],
    callLimits: ['agentCallLimitPending', 'pauseAgentCallLimit', 'pauseAgentCostLimit', 'agentNeedsCostLimitConsent', 'agentCostLimitQuestion', 'decideAgentCallLimit'],
    callLimitEstimate: ['estimateAgentCallLimit', 'estimateAgentCostLimit', 'agentGenerationRequestCount'],
    imageOutputOptions: ['AGENT_IMAGE_OUTPUT_FIELDS', 'agentImageFeatures'],
  };
  return 'import {getAgentDerivedCapability,agentDerivedPaths,agentDerivedRequirements,agentDerivedOutputKind,isAgentPaidImageTask} from '+JSON.stringify(resolve('src/core/agentRuntime/derivedCapabilities/index.ts'))+';\n'+Object.entries(entries).map(([file, names]) => 'import {' + names.join(',') + '} from ' + JSON.stringify(resolve('src/core/agentRuntime', file + '.ts')) + ';').join('\n') + '\nconst agentRunModelsSignature=run=>{if(run.localExecutionScope!==undefined)throw Error("本片段测试未提供本地执行范围宿主");return agentModelsSignature();};\n';
}

/** 只补最终桩字符串实际缺少的声明；反复构建不会重复导出。 */
export function completeAgentMockExports(source, additions) {
  const ts = createRequire(resolve('package.json'))('typescript');
  const tree = ts.createSourceFile('agent-mock.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const names = new Set();
  for (const node of tree.statements) {
    if (ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause)) {
      for (const entry of node.exportClause.elements) names.add(entry.name.text);
    }
    if (ts.isExportAssignment(node)) names.add('default');
    if (!node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (node.modifiers.some(m => m.kind === ts.SyntaxKind.DefaultKeyword)) names.add('default');
    if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) names.add(node.name.text);
    if (ts.isVariableStatement(node)) for (const value of node.declarationList.declarations) if (ts.isIdentifier(value.name)) names.add(value.name.text);
  }
  for (const entry of additions) if (!names.has(entry.name)) { source += '\n' + entry.source + '\n'; names.add(entry.name); }
  return source;
}

/** React 宿主保留原 hooks；未覆盖的延迟面板一旦实际渲染仍立即拒绝。 */
export function withAgentReactMock(source) {
  return completeAgentMockExports(source, [
    { name: 'default', source: 'export default {useCallback:fn=>fn,useSyncExternalStore:(_subscribe,getSnapshot)=>getSnapshot(),useDebugValue:()=>{}};' },
    { name: 'lazy', source: 'export const lazy=()=>()=>{throw Error("本隔离宿主未覆盖延迟面板渲染")};' },
    { name: 'Suspense', source: 'export const Suspense=props=>props.children;' },
  ]);
}

/** 签名从models拆出后，两个入口必须仍指向同一个受控模型配置。 */
export function withAgentSignatureMock(mocks) {
  for (const [key, source] of Object.entries(mocks)) {
    if (!/(^|\/)models$/.test(key) || typeof source !== 'string' || !/export\s+(?:const|function)\s+agentModelsSignature\b/.test(source)) continue;
    // 模型配置/估价是受控宿主边界；未显式提供时拒绝读取，不虚构免费价格。
    mocks[key] = completeAgentMockExports(source, [{ name: 'inspectAgentModel', source: 'export const inspectAgentModel=()=>{throw Error("本隔离宿主未提供模型估价")};' }]);
    const signatureKey = key.replace(/models$/, 'modelsSignature');
    if (!(signatureKey in mocks)) mocks[signatureKey] = 'export {agentModelsSignature} from ' + JSON.stringify(key === 'models' ? './models' : key) + ';';
  }
  return mocks;
}

/** 共享图例只改变传输表示；还原每个模型的原始事实后执行既有精度断言。 */
export function expandAgentPlanningModels(payload) {
  const legend=payload.modelContextLegend;
  if(!legend||!Array.isArray(payload.models))throw Error('模型上下文缺少共享图例');
  const ref=(rows,index)=>{if(!Array.isArray(rows)||!Number.isSafeInteger(index)||index<0||index>=rows.length)throw Error('模型上下文引用越界');return rows[index];};
  return {...payload,models:payload.models.map(row=>({...row,
    costEstimate:{...ref(legend.costContexts,row.costEstimate.context),...row.costEstimate},
    ...(row.imageRequestTiers?{imageRequestTiers:{...ref(legend.imageRequestContexts,row.imageRequestTiers.context),...row.imageRequestTiers,tiers:row.imageRequestTiers.tiers.map(tier=>({...ref(legend.tierPresentations,tier.presentation),...tier}))}}:{}),
  }))};
}

/** Node 不解析 TS 内部的无扩展名 import；纯规则单元测试走与应用相同的打包解析。 */
export async function loadAgentTestModule(entry) {
  const require=createRequire(resolve('package.json'));
  const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
  const result=await build({entryPoints:[resolve(entry)],bundle:true,write:false,platform:'node',format:'cjs',loader:{'.md':'text'},logLevel:'error'});
  const module={exports:{}};
  new Function('module','exports','require',result.outputFiles[0].text)(module,module.exports,require);
  return module.exports;
}

/** 原模型纯校验使用显式测试模型端口；不读取用户配置，不运行模型或写入节点。 */
export function actualAgentImageModelGuardsSource() {
  const ts = createRequire(resolve('package.json'))('typescript'), file = resolve('src/core/agentRuntime/models.ts');
  const tree = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const names = ['freezeAgentModel', 'validateAgentImageTask'];
  const functions = names.map(name => {
    const node = tree.statements.find(item => ts.isFunctionDeclaration(item) && item.name?.text === name);
    if (!node) throw Error('缺少实际模型校验函数：' + name);
    return ts.transpileModule(node.getText(tree).replace(/^export\s+/, ''), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  }).join('\n');
  const imports = {
    'agentRuntime/multiStepPolicy': ['isAgentMultiStage'],
    'agentRuntime/derivedCapabilities/index': ['getAgentDerivedCapability', 'agentDerivedCostClass', 'isAgentPaidImageTask'],
    imageCount: ['requireImageCount'], 'agentRuntime/modelRouting': ['isAgentLocalTextModel'], modelKeys: ['modelKey'], modelMeta: ['chatCaps'],
    'agentRuntime/imageOutputOptions': ['validateAgentImageOutputModel'],
  };
  return Object.entries(imports).map(([path, symbols]) => 'import {' + symbols.map(name => name + ' as __modelRead_' + name).join(',') + '} from ' + JSON.stringify(resolve('src/core', path + '.ts').replaceAll('\\', '/')) + ';').join('\n') + `
export function createAgentImageModelGuards(ports) {
  ${Object.values(imports).flat().map(name => 'const ' + name + '=__modelRead_' + name + ';').join('\n')}
  const {exactAgentModel}=ports;
  if(typeof exactAgentModel!=='function')throw Error('静态测试宿主必须提供明确的模型端口');
  const useAgent=ports.useAgent??{getState:()=>({})},useSettings=ports.useSettings??{getState:()=>({settings:{customProtocols:[]}})};
  const providersOfRole=ports.providersOfRole??(()=>[]),flattenCard=ports.flattenCard??(()=>{throw Error('未覆盖模型目录展开')});
  ${functions}
  return {freezeAgentModel,validateAgentImageTask};
}`;
}

export async function loadAgentImageModelGuards(ports) {
  const require = createRequire(resolve('package.json')), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
  const result = await build({ stdin: { contents: actualAgentImageModelGuardsSource(), resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent' });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, require);
  return module.exports.createAgentImageModelGuards(ports);
}

/** 隔离宿主沿用已有行为；未覆盖的新协议端口只允许链接，调用必须失败。 */
export function completeAgentUnusedModule(source, entry) {
  const ts=createRequire(resolve('package.json'))('typescript'),seen=new Set(),names=new Set();
  const root=resolve('.');
  function collect(file){
    file=resolve(file);if(seen.has(file)||!file.startsWith(root+'\\')&&!file.startsWith(root+'/'))return;seen.add(file);
    const tree=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
    for(const node of tree.statements){
      if(ts.isExportDeclaration(node)&&!node.isTypeOnly){
        if(node.exportClause&&ts.isNamedExports(node.exportClause)){for(const n of node.exportClause.elements)if(!n.isTypeOnly)names.add(n.name.text);}
        else if(node.moduleSpecifier?.text.startsWith('.')){const stem=resolve(file,'..',node.moduleSpecifier.text);for(const suffix of ['','.ts','.tsx','/index.ts']){try{readFileSync(stem+suffix);collect(stem+suffix);break;}catch(e){if(!['ENOENT','EISDIR'].includes(e.code))throw e;}}}
      }
      if(!node.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword))continue;
      if((ts.isFunctionDeclaration(node)||ts.isClassDeclaration(node))&&node.name)names.add(node.name.text);
      if(ts.isVariableStatement(node))for(const d of node.declarationList.declarations)if(ts.isIdentifier(d.name))names.add(d.name.text);
    }
  }
  collect(entry);
  return completeAgentMockExports(source,[...names].map(name=>({name,source:'export const '+name+'=()=>{throw Error('+JSON.stringify('隔离宿主未覆盖端口：'+entry+'#'+name)+')};'})));
}

export function actualAgentPlanningContextSource() {
  const ts=createRequire(resolve('package.json'))('typescript'),file=resolve('src/core/agentRuntime/models.ts'),tree=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
  const node=tree.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='agentPlanningModelContext');
  if(!node)throw Error('找不到原规划模型上下文函数');
  return ts.transpileModule(node.getText(tree),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
}

/** 普通目标的总控测试只隔离本地模板宿主，种类和媒体规则仍执行生产代码。 */
export function isolateLocalGoalTemplates(build) {
  build.onResolve({filter: /^\.\/localExecutionScope$/}, args => {
    if (args.importer === resolve('src/core/agentRuntime/goalTaskScope.ts')) return {path: args.path, namespace: 'no-local-goal'};
  });
  build.onLoad({filter: /.*/, namespace: 'no-local-goal'}, () => ({contents: `
    export const agentLocalExecutionKindAllowed = run => { if (run.localExecutionScope) throw Error('本专项只提供普通目标'); return true; };
    export const agentLocalExecutionHasImageProof = () => { throw Error('本专项没有本地模板证明'); };
  ` }));
}

/** 私有 Runtime 片段没有模块 import；补入实际纯守卫，保留封存/未知审核的原行为。 */
export async function agentRuntimeFunction() {
  const require = createRequire(resolve('package.json'));
  const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
  const result = await build({
    stdin: { resolveDir: process.cwd(), contents: "export * from './src/core/agentRuntime/derivedCapabilities/index';export * from './src/core/agentRuntime/multiStepPolicy';export * from './src/core/agentRuntime/derivedTask';export {AGENT_DERIVED_OUTPUT_KEYS as derivedOutputKeys} from './src/core/agentRuntime/derivedTask';export {assertAgentGoalTaskScope,recoverAgentGoalRuns} from './src/core/agentRuntime/goalPlan';export {agentGoalTaskScope,agentGoalDerivedTaskCatalog} from './src/core/agentRuntime/goalTaskScope';export {agentGoalModelRoleAllowed} from './src/core/agentRuntime/goalModelContext';export {agentGoalFutureTaskSchema} from './src/core/agentRuntime/plan';export {agentAudioTrackContract} from './src/core/agentRuntime/audioContract';export {buildAgentOutputRecoveryReceipt} from './src/core/agentRuntime/outputRecoveryReceipts';export {assertAgentPlanningTerminal,assertAgentPlanningFinalOutput} from './src/core/agentRuntime/planningOutput';export {parseAgentLocalExecutionPolicy,createAgentLocalExecutionScope,readAgentLocalExecutionSources,agentLocalExecutionKindAllowed,agentLocalExecutionScopeSummary} from './src/core/agentRuntime/localExecutionScope';export {agentTaskExecutionScope,agentAutomaticBatchScope} from './src/core/agentRuntime/executionScope';export {isAgentTaskDisposed,isAgentTaskDispositionProtected} from './src/core/agentRuntime/taskDisposition';export {agentContentReviewHasPendingResult,isSelectedKnownInvalidReview} from './src/core/agentRuntime/knownInvalidContentReview';export {assertAgentLocalExecutionTasks,assertAgentLocalExecutionScopeLive,projectAgentLocalExecutionTaskSchema,freezeAgentLocalExecutionTask,assertAgentLocalComfyPlanInputs,assertAgentLocalComfyUpstream,assertAgentLocalComfyBudget} from './src/core/agentRuntime/localExecutionScope';export {hasPendingAgentComfyParameterUpdate} from './src/core/agentRuntime/comfyParameter';export {readCanvasNodeOutput} from './src/core/runner';export {validateWirePlan} from './src/core/aiWire';export {assertAgentContentTaskScope,agentTextExplanationContract} from './src/core/agentRuntime/content';export * as __agentTextRepairSources from './src/core/agentRuntime/textRepairSources';export * from './src/core/agentRuntime/capabilityDemand';export {compactAgentGoalContext} from './src/core/agentRuntime/goalContext';export * from './src/core/agentRuntime/callLimits';export {estimateAgentCallLimit,estimateAgentCostLimit,agentGenerationRequestCount} from './src/core/agentRuntime/callLimitEstimate';" },
    bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, require);
  Object.assign(module.exports, await loadAgentTestModule('src/core/agentRuntime/imageOutputChecks.ts'), await loadAgentTestModule('src/core/agentRuntime/imageOutputOptions.ts'));
  const factory = (...args) => {
    let body = args.pop();
    body = body.replaceAll('import("./textRepairSources")', 'Promise.resolve(__agentTextRepairSources)');
    if((args.includes('agentModelsSignature')||/\bagentModelsSignature\s*=/.test(body))&&body.includes('agentRunModelsSignature')&&!/(?:const|let|function)\s+agentRunModelsSignature\b/.test(body))body='const agentRunModelsSignature=run=>{if(run.localExecutionScope!==undefined)throw Error("本片段测试未提供本地执行范围宿主");return agentModelsSignature();};'+body;
    const names = Object.keys(module.exports).filter(name => !args.includes(name) && !new RegExp('(?:const|let|function)\\s+' + name + '\\b').test(body));
    return new Function(...names, ...args, body).bind(undefined, ...names.map(name => module.exports[name]));
  };
  return Object.assign(factory,{dependencies:module.exports});
}

/** 画布变更由真实 React Flow 纯函数处理；组件视口宿主仍由各测试控制。 */
export function withAgentFlowMock(source) {
  const flow = createRequire(resolve('package.json'))('@xyflow/react');
  globalThis.__agentTestFlowChanges = {
    applyNodeChanges: flow.applyNodeChanges,
    applyEdgeChanges: flow.applyEdgeChanges,
    addEdge: flow.addEdge,
  };
  return completeAgentMockExports(source, ['applyNodeChanges', 'applyEdgeChanges', 'addEdge'].map(name => ({
    name, source: 'export const ' + name + '=(...args)=>globalThis.__agentTestFlowChanges.' + name + '(...args);',
  })));
}
