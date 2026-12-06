// 使用原多阶段生成器，模拟模板子节点在实际提交前被用户修改。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), ts = require('typescript');
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/multi/submit-guard'); await fs.mkdir(out, { recursive: true });
// 抽取的执行函数新增测试服务商纯判定；使用真实实现，不放行任何执行边界。
const mockPolicyModule = { exports: {} };
new Function('module', 'exports', ts.transpile(await fs.readFile('src/core/mockProviderPolicy.ts', 'utf8'), { target: 99, module: ts.ModuleKind.CommonJS }))(mockPolicyModule, mockPolicyModule.exports);
const { isMockCard } = mockPolicyModule.exports;
const source = await fs.readFile('src/core/agentRuntime/multiStepRunner.ts', 'utf8'), ast = ts.createSourceFile('multiStepRunner.ts', source, 99, true), declaration = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'createAgentMultiImageGenerator'); assert(declaration);
let code = declaration.getText(ast); const legacy = process.env.MOMO_QA_MULTI_LEGACY_CHILD_GUARD === '1';
if (legacy) { const before = code; code = code.replace('assertCurrent: () => { originalLedger.assertCurrent(); check(); }', 'assertCurrent: () => originalLedger.assertCurrent()'); assert.notEqual(code, before); }
let changed = false, submitted = 0, actualRequests = 0, guardCalls = 0;
const card = { id: 'original', model: 'original-image', protocol: 'openai', name: '原绘画模型' };
const env = { isMockCard, agentMultiRequestCount: () => 1, exactAgentModel: () => card, agentFingerprint: JSON.stringify, unitPriceFor: () => ({ perImage: 1 }), estimateCost: () => 1, budgetGate: () => ({}), assetToDataUrl: async s => s, imageDims: async () => null, familyMaxRef: () => 4, imageFamily: () => 'generic', resolveImageSize: () => ({ size: '32x32', aspect: '1:1' }), useUsage: { getState: () => ({ record() {} }) }, errMsg: e => e.message,
  generateImage: async (_card, req) => { changed = true; req.imageRequests.assertCurrent(); actualRequests++; throw Error('不应真正派发图片'); },
};
const generator = new Function('exports', ...Object.keys(env), ts.transpile(code, { target: 99, module: ts.ModuleKind.CommonJS }) + '\nreturn createAgentMultiImageGenerator;')({}, ...Object.values(env));
const policy = { boardId: 'board', submitted: false, assertCurrent() {}, async submit() { submitted++; this.submitted = true; this.imageRequests = { assertCurrent() {}, owner: { boardId: 'board' } }; } };
let error;
try { await generator('template', { agentCapability: 'creativePreset', modelId: 'original::original-image' }, policy)({ prompt: '原模板提示词', slot: 'template' }, () => { guardCalls++; if (changed) throw Error('模板子节点已被修改'); }); } catch (e) { error = e.message; }
const summary = { legacy, submitted, actualRequests, guardCalls, error }; await fs.writeFile(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
assert.equal(submitted, 1, '父步骤意图保留，不退款或伪造未提交'); assert.equal(actualRequests, 0, '实际提交边界必须重新检查模板子节点'); assert.match(error, /模板子节点已被修改/);
console.log('PASS 模板子节点修改在实际提交前被原图片守卫拒绝，未派发模型');
