// 守卫真正交给 Codex 的结构化输出，避免一个不支持的正则拒绝整个请求。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
async function bundle(contents, mocks = {}, forbidStores = false) {
  const result = await build({
    stdin: { contents, resolveDir: process.cwd(), loader: 'ts' },
    bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
    loader: { '.md': 'text' }, define: { 'import.meta.env.DEV': 'false' },
    plugins: [{ name: '离线运输边界', setup(builder) {
      builder.onResolve({ filter: /.*/ }, args => {
        const name = args.path.replaceAll('\\', '/').split('/').at(-1).replace(/\.tsx?$/, '');
        if (forbidStores && /(?:^|[\\/])stores(?:[\\/]|$)|(?:Store)(?:\.tsx?)?$/u.test(args.path)) throw Error('参数 schema 检查不得加载 store：' + args.path);
        if (mocks[name]) return { path: name, namespace: 'stub' };
      });
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: mocks[args.path], loader: 'ts' }));
    } }],
  });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(mod, mod.exports, require);
  return mod.exports;
}

// 识别正则语法，而不是误伤转义的反斜线或字符类中的普通字符。
function forbiddenRegexFeature(pattern) {
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') {
      const next = pattern[++i];
      if (!inClass && (/[1-9]/u.test(next ?? '') || next === 'k' && pattern[i + 1] === '<')) return '反向引用';
      continue;
    }
    if (c === '[' && !inClass) { inClass = true; continue; }
    if (c === ']' && inClass) { inClass = false; continue; }
    if (!inClass && ['(?=', '(?!', '(?<=', '(?<!'].some(token => pattern.startsWith(token, i))) return '环视';
  }
}
for (const pattern of ['(?=a)', '(?!a)', '(?<=a)b', '(?<!a)b', String.raw`(a)\1`, String.raw`(?<x>a)\k<x>`]) {
  assert.ok(forbiddenRegexFeature(pattern), `守卫必须发现不支持的构造：${pattern}`);
}
for (const pattern of [String.raw`\\1`, String.raw`\(\?=`, '[(?=]', '^[a-z]+$']) {
  assert.equal(forbiddenRegexFeature(pattern), undefined, `不能误判普通字符：${pattern}`);
  assert.doesNotThrow(() => new RegExp(pattern, 'u'));
}

const api = await bundle(`
  export { agentPlanJsonSchema } from './src/core/agentRuntime/plan.ts';
  export { agentGoalDecisionJsonSchema } from './src/core/agentRuntime/goalDecisionSchema.ts';
  export { agentTextGenerationSchema, agentTextRepairSchema } from './src/core/canvasTask/textContract.ts';
  export { agentDesignObjectGenerationSchema } from './src/core/agentRuntime/designObjectProtocol.ts';
  export { agentTextReviewSchema, agentGenericTextReviewSchema } from './src/core/agentRuntime/content.ts';
  export { agentScriptNarrativeReviewSchema } from './src/core/agentRuntime/scriptNarrativeReview.ts';
  export { agentExplanationReviewSchema } from './src/core/agentRuntime/explanationReviewScope.ts';
  export { validateCaptionSpec } from './src/core/imageCaption.ts';
`);
const mocks = {
  codexBridge: `export const codexText=async(r)=>{globalThis.__schemaRegexRequests.push(r);return {text:'{}'};};`,
  http: `export const xfetch=()=>{throw Error('禁止HTTP')};export const trimBase=s=>s;export const readErrorBody=()=>'';`,
  imageUpload: `export const prepareImageReference=async s=>s;`,
  utils: `export const shrinkForVision=async s=>s;`,
  localLlm: `export const ensureRunningFromCard=()=>{throw Error('禁止启动')};export const isLocalGgufCard=()=>false;`,
  ollama: `export const ollamaCompletionDiagnostic=()=>'';export const streamOllamaChat=()=>{throw Error('禁止Ollama')};`,
  modelMeta: `export const builtinSearchTools=()=>[];export const anthropicWebSearchTools=()=>[];`,
};
const { chatStream } = await bundle(`export {chatStream} from './src/core/services/llm.ts';`, mocks);
// 只提取真实数据声明，助手执行器及其 store/原生运行边界不参与参数检查。
const ts = require('typescript');
async function pureDeclarations(file, names) {
  const source = await readFile(file, 'utf8'), tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  return names.map(name => {
    const node = tree.statements.find(statement => ts.isVariableStatement(statement) && statement.declarationList.declarations.some(declaration => ts.isIdentifier(declaration.name) && declaration.name.text === name));
    assert.ok(node, file + ' 缺少真实参数声明 ' + name);
    return node.getText(tree).replace(/^export\s+/u, '');
  }).join('\n');
}
const presetDeclarations = await pureDeclarations('src/core/assistantPreset.ts', ['ids', 'assistantPresetSchema']);
const captionDeclarations = await pureDeclarations('src/core/imageCaption.ts', ['CAPTION_FONTS', 'CARTOON_CAPTION_FONTS', 'CAPTION_FIELDS', 'colorSchema', 'CAPTION_FIELD_SCHEMAS']);
const stickerDeclarations = await pureDeclarations('src/core/stickerPresets.ts', ['STICKER_STYLE_LIMIT', 'STICKER_SUBJECT_LIMIT']);
const presetApi = await bundle("import { gptQualities } from './src/core/modelMeta.ts';\nimport { AI_PRESETS } from './src/core/aiPresets.ts';\n" + stickerDeclarations + '\n' + captionDeclarations + '\n' + presetDeclarations + '\nexport { assistantPresetSchema, CAPTION_FIELD_SCHEMAS, AI_PRESETS };', {}, true);
assert.deepEqual(presetApi.assistantPresetSchema.properties.preset.enum, [...presetApi.AI_PRESETS.map(preset => preset.id), 'upscale', 'vectorize'], '直达参数必须覆盖真实模板与本地处理');
assert.deepEqual(presetApi.assistantPresetSchema.properties.captions.items.anyOf[1], presetApi.CAPTION_FIELD_SCHEMAS.text, '直达配字须使用真实共享文字规则');
assert.deepEqual(presetApi.assistantPresetSchema.required, ['preset']);
const text = '雨落窗前，店主打开日记。', policy = { source: '写一个雨夜故事' };
const run = { id: 'r', boardId: 'b', revision: 1, tasks: [], contentPolicy: policy,
  goalSupervisor: { enabled: true, manifestFrozen: false, originalGoal: policy.source, deliverables: [] } };
const plan = api.agentPlanJsonSchema();
const frozenRun = { ...run, goalSupervisor: { ...run.goalSupervisor, manifestFrozen: true } };
const evidence = { schemaVersion: 1, runId: 'r', boardId: 'b', revision: 1, sourceFingerprint: 'evidence', rows: [], requiredIds: [] };
const contract = { schemaVersion: 1, fixture: false, requiredCopy: [{ id: 'title', text: '标题', minFontSizePx: 16 }],
  sourceAssets: [{ id: 'photo', role: 'image', sha256: 'a'.repeat(64) }],
  variants: ['a', 'b', 'c', 'd'].map(id => ({ id, width: 800, height: 800, safePx: 32, bleedPx: 0 })) };
const repairBase = { sourceAttemptId: 'attempt', modelResponseText: JSON.stringify({ artifact: 'script',
  content: { 起因: '起因', 发展: '发展', 结果: '结果' }, references: [], environmentSoundSources: [] }),
  editableFields: ['content.发展'], instruction: '该字段严格45-55个汉字', structureVersion: 2 };
const repairRequest = { outputKind: 'script', requiredAssetIds: [], repairBase };
const constraints = ['a', 'b', 'c'].map(id => ({ id, ownerTaskId: 't', subject: 'current-text', source: { text: '原约束' }, rule: 'explicit-facts' }));
const schemas = [
  ['直达功能参数', presetApi.assistantPresetSchema],
  ['完整规划', plan],
  ['总控决定未冻结', api.agentGoalDecisionJsonSchema(run, plan, [])],
  ['总控决定冻结与工具', api.agentGoalDecisionJsonSchema(frozenRun, plan, [{ id: 'canvas.arrange' }])],
  ['总控决定完整证据', api.agentGoalDecisionJsonSchema(frozenRun, plan, [], evidence)],
  ...['script', 'character', 'scene', 'storyboard', 'style', 'prop', 'text'].map(kind =>
    [`正文生成 ${kind}`, api.agentTextGenerationSchema(kind, ['asset'], ['雨声'], 2, 300)]),
  ['正文字段返工', api.agentTextRepairSchema(repairRequest)],
  ['正文字段返工（汉字长度约束）', api.agentTextRepairSchema({ ...repairRequest, fieldLengthProtocol: 1 })],
  ['设计对象生成', api.agentDesignObjectGenerationSchema(contract, [{ postScriptName: 'TestFont' }], ['photo'])],
  ['正文审核', api.agentTextReviewSchema(text, policy)],
  ['通用正文审核', api.agentGenericTextReviewSchema(text, policy, { confirmedLength: true })],
  ['剧本叙事审核', api.agentScriptNarrativeReviewSchema(text, run)],
  ['说明审核', api.agentExplanationReviewSchema({ version: 2, constraints }, text)],
];

const caption = plan.properties.tasks.items.anyOf.find(v => v.properties.kind.const === 'imageEdit' && v.properties.data.properties.operation?.const === 'caption');
assert.ok(caption?.properties.data.properties.text?.pattern, '完整规划必须包含配字文字 schema');
const captionPattern = caption.properties.data.properties.text.pattern;
// 按旧规则比较控制字符、空白、换行、Unicode 和正文组合；本地校验保留原行为。
const previous = new RegExp(String.raw`^(?!\s*$)[^\u0000-\u0009\u000b-\u001f\u007f]*$`, 'u');
const current = new RegExp(captionPattern, 'u');
const chars = ['', ' ', '\n', '\r', '\t', '\u00a0', '\u1680', '\u2003', '\u2028', '\u2029', '\u202f', '\u3000', '\ufeff', '字', 'A', '😀', ...Array.from({ length: 32 }, (_, i) => String.fromCharCode(i)), '\x7f'];
for (const a of chars) for (const b of chars) for (const c of ['', '\n', '字']) {
  const sample = a + b + c;
  assert.equal(current.test(sample), previous.test(sample), `配字正则行为变化：${JSON.stringify(sample)}`);
}
for (const value of ['', '  ', '\n', '\u3000\n\u00a0']) assert.throws(() => api.validateCaptionSpec({ text: value }), /文字/);
for (const value of ['收到', '  字\n', '😀']) assert.doesNotThrow(() => api.validateCaptionSpec({ text: value }));

let patterns = 0;
const failures = [];
function scan(value, path) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) { value.forEach((child, i) => scan(child, `${path}[${i}]`)); return; }
  for (const [key, child] of Object.entries(value)) {
    const next = `${path}.${key}`;
    if (key === 'pattern') {
      patterns++;
      if (typeof child !== 'string') { failures.push(`${next}: pattern 不是字符串`); continue; }
      const feature = forbiddenRegexFeature(child);
      if (feature) failures.push(`${next}: 不支持${feature} ${JSON.stringify(child)}`);
      try { new RegExp(child, 'u'); } catch (error) { failures.push(`${next}: 无法以 Unicode 正则编译 ${error.message}`); }
    } else scan(child, next);
  }
}

// 真实 chatStream 的桥接边界拦截输出，覆盖严格化、判别字段排序和清洗后的 schema。
const oldFetch = globalThis.fetch;
globalThis.fetch = () => { throw Error('测试禁止网络'); };
globalThis.__schemaRegexRequests = [];
try {
  for (const [name, schema] of schemas) {
    scan(schema, `${name} / 原始`);
    await chatStream({ id: 'codex-membership', model: 'codex-chat', protocol: 'codex' }, [], { jsonSchema: schema });
    const request = globalThis.__schemaRegexRequests.at(-1);
    assert.ok(request?.outputSchema, `${name} 的 Codex 传输没有发送结构化输出 schema`);
    scan(request.outputSchema, `${name} / Codex实际发送`);
  }
} finally {
  globalThis.fetch = oldFetch;
  delete globalThis.__schemaRegexRequests;
}
assert.ok(patterns > 0, '必须实际扫描到 schema 正则');
if (failures.length) {
  for (const failure of failures) console.error(`FAIL ${failure}`);
  process.exitCode = 1;
} else console.log(`PASS ${schemas.length} 组实际 schema，检查 ${patterns} 个 pattern（含 Codex 适配后）`);
