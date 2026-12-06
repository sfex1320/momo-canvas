// 真实费用、重试及 Agent 图片账本专项；存储与传输边界隔离，零远端模型调用。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const root = process.cwd(), require = createRequire(import.meta.url);
const inside = value => {
  const resolved = path.resolve(value), relative = path.relative(root, resolved);
  assert(relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative), '验收产物必须留在本工作区：' + resolved);
  return resolved;
};
const cache = inside(process.env.MOMO_QA_CACHE ?? 'work/build-cache/stk3-m');
const evidence = inside(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/stk/stk3-m/billing');
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
await fs.mkdir(cache, { recursive: true });
await fs.mkdir(evidence, { recursive: true });

const cases = [], stateKey = '__momoMockProviderBillingQA';
assert.equal(globalThis[stateKey], undefined, '同一进程不得并发运行费用专项');
const q = globalThis[stateKey] = { settings: null, resolved: [], saved: [], networkAttempts: 0 };
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => { q.networkAttempts++; throw Error('费用专项禁止网络请求'); };
const realCard = { id: 'paid-provider', protocol: 'openai', role: 'image', name: '真实协议隔离卡', model: 'gpt-image-2.6-flare', baseUrl: 'https://never-request.invalid', apiKey: '' };
const mockCard = { ...realCard, id: 'momo-test', protocol: 'mock', name: '本机样图隔离卡' };
q.fallbackCard = { ...realCard, id: 'paid-backup', model: 'gpt-image-2.6-sunburst' };
const resetSettings = () => {
  q.settings = {
    pricing: { overrides: { 'gpt-image': { perImage: 99, perVideoSec: 99 } } },
    budget: { dailyCap: 1, perRunCap: 2, confirmOverCost: 0.5 },
    retry: { submitMax: 3, idempotentMax: 0, backoffBaseMs: 1, backoffMaxMs: 1, fallbackImage: 'paid-backup::gpt-image-2.6-sunburst', fallbackVideo: 'paid-backup::gpt-image-2.6-sunburst' },
  };
  q.resolved = [];
};
resetSettings();
async function test(name, run) {
  const started = Date.now();
  try { await run(); cases.push({ name, passed: true, durationMs: Date.now() - started }); console.log('PASS ' + name); }
  catch (error) { cases.push({ name, passed: false, durationMs: Date.now() - started, error: String(error.stack ?? error) }); console.error('FAIL ' + name + ': ' + error.message); }
}

let api;
try {
  await test('费用、预算、用量、重试与图片账本使用真实实现，只隔离配置存储和传输', async () => {
    const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
    const core = path.join(root, 'src/core');
    const ports = new Map([
      [path.join(core, 'stores/settingsStore'), `export const useSettings={getState:()=>({settings:globalThis.${stateKey}.settings})};export const resolveModelCard=(role,key)=>{const q=globalThis.${stateKey};q.resolved.push({role,key});return q.fallbackCard;};`],
      [path.join(core, 'persist'), `export const loadJSON=async()=>null;export const saveJSON=async(file,key,value)=>{globalThis.${stateKey}.saved.push({file,key,value:structuredClone(value)});};`],
      [path.join(core, 'services/http'), `export const xfetch=async()=>{globalThis.${stateKey}.networkAttempts++;throw Error('费用专项禁止HTTP传输');};`],
    ]);
    const built = await build({
      stdin: { resolveDir: root, contents: [
        "export { estimateCost, unitPriceFor } from './src/core/pricing';",
        "export { budgetGate } from './src/core/capability/budget';",
        "export { useUsage } from './src/core/stores/usageStore';",
        "export { runGenWithFallback } from './src/core/retry';",
        "export { agentImageDispatch } from './src/core/services/imageRequestDispatch';",
        "export * from './src/core/agentRuntime/imageRequestLedger';",
        "export { isMockCard } from './src/core/mockProviderPolicy';",
      ].join('\n'), loader: 'ts' },
      bundle: true, write: false, platform: 'node', format: 'cjs', logLevel: 'silent', loader: { '.md': 'text' },
      plugins: [{ name: '费用专项的配置与外部边界', setup(build) {
        build.onResolve({ filter: /^\./ }, args => {
          const target = path.resolve(args.resolveDir, args.path).replace(/\.tsx?$/u, '');
          if (ports.has(target)) return { path: target, namespace: 'mock-billing-port' };
        });
        build.onLoad({ filter: /.*/, namespace: 'mock-billing-port' }, args => ({ contents: ports.get(args.path), loader: 'js', resolveDir: core }));
      } }],
    });
    const module = { exports: {} };
    new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
    api = module.exports;
    await api.useUsage.getState().init();
    assert.equal(api.useUsage.getState().loaded, true);
    assert.equal(q.networkAttempts, 0);
  });

  if (api) {
    const clearUsage = () => api.useUsage.setState({ rows: {}, loaded: true });
    await test('用户单价覆盖为99元时，测试图片和视频仍为0元，真实卡估价保持生效', () => {
      resetSettings();
      assert.equal(api.unitPriceFor(mockCard.model).perImage, 99);
      assert.equal(api.estimateCost(mockCard.model, { images: 3, videoSec: 5 }, mockCard), 0);
      assert.equal(api.estimateCost(realCard.model, { images: 3 }, realCard), 297);
      assert.equal(api.estimateCost(realCard.model, { videoSec: 5 }, realCard), 495);
    });
    await test('已超日预算仍能免费测试，真实卡的日预算和单次上限继续阻挡', () => {
      resetSettings(); clearUsage();
      api.useUsage.getState().record(realCard, { ok: true, images: 1 });
      assert.equal(api.useUsage.getState().todayCost(), 99);
      assert.deepEqual(api.budgetGate(0, '本机测试', { billing: 'test' }), {});
      assert.match(api.budgetGate(1, '真实生成').block, /日预算上限/);
      q.settings.budget.dailyCap = 0;
      assert.match(api.budgetGate(3, '真实生成').block, /单次上限/);
      assert.deepEqual(api.budgetGate(0, '本机测试', { billing: 'test' }), {});
      q.settings.budget.perRunCap = 0;
      assert.match(api.budgetGate(1, '真实生成').confirm, /预估花费/);
    });
    await test('测试成功失败都累计调用，失败次数保留，成功图片及视频花费始终0元', () => {
      resetSettings(); clearUsage();
      api.useUsage.getState().record(mockCard, { ok: true, images: 2, videoSec: 5, durMs: 12 });
      api.useUsage.getState().record(mockCard, { ok: false, durMs: 13 });
      const rows = api.useUsage.getState().rows, keys = Object.keys(rows);
      assert.equal(keys.length, 1);
      assert.match(keys[0], /\|momo-test\|/);
      assert.deepEqual({ calls: rows[keys[0]].calls, fails: rows[keys[0]].fails, images: rows[keys[0]].images, videoSec: rows[keys[0]].videoSec, estCost: rows[keys[0]].estCost }, { calls: 2, fails: 1, images: 2, videoSec: 5, estCost: 0 });
      assert.equal(api.useUsage.getState().todayCost(), 0);
      const range = api.useUsage.getState().rangeUsage(1);
      assert.equal(range.total, 0);
      assert.equal(range.rows[0].calls, 2);
      assert.equal(range.rows[0].fails, 1);
    });
    await test('历史测试记录的错误费用不进入日预算和总花费，但调用次数照常保留', () => {
      resetSettings(); clearUsage();
      api.useUsage.getState().record(mockCard, { ok: true, images: 1 });
      const rows = structuredClone(api.useUsage.getState().rows), key = Object.keys(rows)[0];
      rows[key].estCost = 500;
      api.useUsage.setState({ rows });
      api.useUsage.getState().record(realCard, { ok: true, images: 1 });
      assert.equal(api.useUsage.getState().todayCost(), 99);
      const range = api.useUsage.getState().rangeUsage(1);
      assert.equal(range.total, 99);
      assert.equal(range.rows[0].cost, 99);
      assert.equal(range.rows[0].calls, 2);
      api.useUsage.getState().record(mockCard, { ok: false });
      assert.equal(api.useUsage.getState().rows[key].estCost, 0);
      assert.equal(api.useUsage.getState().rows[key].calls, 2);
      assert.equal(api.useUsage.getState().rows[key].fails, 1);
    });
    await test('测试生图和测试视频的瞬时失败只执行一次，不自动重试或解析真实备用卡', async () => {
      for (const role of ['image', 'video']) {
        resetSettings(); let executions = 0;
        const before = structuredClone(q.settings);
        await assert.rejects(api.runGenWithFallback(role, { ...mockCard, role }, undefined, async card => {
          executions++; assert.equal(card.protocol, 'mock'); throw Error('服务商内部错误（503）：模拟失败');
        }), /模拟失败/);
        assert.equal(executions, 1, role + ' 不得自动重试');
        assert.deepEqual(q.resolved, [], role + ' 不得读取或切换真实备用模型');
        assert.deepEqual(q.settings, before);
      }
    });
    await test('第一次测试失败保留给报错界面，用户再次运行才成功，仍不调用真实模型', async () => {
      resetSettings(); let executions = 0;
      const execute = async card => { assert.equal(card.protocol, 'mock'); if (++executions === 1) throw Error('服务商内部错误（503）：首次模拟失败'); return 'local-test-output'; };
      await assert.rejects(api.runGenWithFallback('image', mockCard, undefined, execute), /首次模拟失败/);
      assert.equal(executions, 1);
      const result = await api.runGenWithFallback('image', mockCard, undefined, execute);
      assert.equal(executions, 2);
      assert.equal(result.result, 'local-test-output');
      assert.equal(result.card.id, 'momo-test');
      assert.equal(result.usedFallback, false);
      assert.equal(q.resolved.length, 0);
    });
    await test('对照真实卡仍保留原备用模型行为，测试模式未改变其他服务商重试规则', async () => {
      resetSettings(); q.settings.retry.submitMax = 0;
      const executed = [];
      const result = await api.runGenWithFallback('image', realCard, undefined, async card => {
        executed.push(card.id);
        if (card.id === realCard.id) throw Error('服务商内部错误（503）：隔离失败');
        return 'isolated-paid-protocol-output';
      });
      assert.deepEqual(executed, ['paid-provider', 'paid-backup']);
      assert.equal(q.resolved.length, 1);
      assert.equal(result.usedFallback, true);
    });

    const ledgerRun = () => ({
      id: 'mock-billing-run', boardId: 'mock-billing-board', revision: 1, status: 'running', planningCalls: 1,
      authorization: { revision: 1 }, limits: { maxCalls: 2, maxCost: 0, allowUnknownCost: false },
      tasks: [{ id: 'image', nodeId: 'image-node', kind: 'imageGen', status: 'running', data: { modelId: 'momo-test::fixture', count: 2 }, attempts: [{ id: 'attempt-1', status: 'submitted', estimatedCost: 0, startedAt: 1 }] }],
    });
    function dispatchPorts(initial) {
      let run = initial;
      const events = [], output = [], attemptId = 'attempt-1';
      const hooks = {
        assertCurrent() { assert.equal(run.authorization.revision, run.revision); },
        beforeRequest: async descriptor => {
          events.push('intent');
          assert.equal(descriptor.protocol, 'mock');
          assert.equal(descriptor.requestedImages, 2);
          run = api.appendAgentImageRequest(run, 'image', attemptId, { ...descriptor, estimatedCost: 0 }, 'mock-request-1', 2);
          return 'mock-request-1';
        },
        received: async (id, count) => { events.push('received'); run = api.recordAgentImageResponse(run, 'image', attemptId, id, count, 3); },
        progress: async (id, count, complete) => { events.push('progress'); run = api.recordAgentImageProgress(run, 'image', attemptId, id, count, complete, 3); },
        accepted: async (id, ids) => { run = api.recordAgentImageProviderTasks(run, 'image', attemptId, id, ids, 3); },
        failed: async (id, code) => { events.push('failed'); run = api.failAgentImageRequest(run, 'image', attemptId, id, code, 4); },
      };
      const collect = async (id, images, offset) => {
        assert.equal(offset, output.length); output.push(...images); events.push('assets');
        run = api.registerAgentImageRequestAssets(run, 'image', attemptId, id, output.map((_, index) => 'mock-asset-' + index), 4);
      };
      return { hooks, collect, events, output, get run() { return run; } };
    }
    const localDispatch = ports => api.agentImageDispatch(ports.hooks, 'mock', 2, 'mock://momo-test/images', { method: 'POST', body: JSON.stringify({ model: 'fixture', prompt: '费用专项', n: 2, size: '32x32' }) }, ports.collect);
    await test('测试协议走真实图片派发守卫和持久账本，两张图只占一笔请求且费用0', async () => {
      const ports = dispatchPorts(ledgerRun()), dispatch = await localDispatch(ports);
      assert.equal(api.agentCallsWithImageRequests(ports.run), 2);
      await dispatch.guard.beforeDispatch(); dispatch.guard.assertDispatch(); dispatch.guard.onDispatch();
      await dispatch.complete(['local-image-1', 'local-image-2']);
      assert.deepEqual(ports.events, ['intent', 'received', 'assets']);
      assert.deepEqual(ports.output, ['local-image-1', 'local-image-2']);
      const receipt = ports.run.tasks[0].attempts[0].imageRequests[0];
      assert.equal(receipt.protocol, 'mock'); assert.equal(receipt.status, 'done');
      assert.equal(receipt.requestedImages, 2); assert.equal(receipt.outputCount, 2); assert.equal(receipt.assetIds.length, 2);
      assert.equal(api.agentCallsWithImageRequests(ports.run), 2);
      assert.equal(api.agentCostWithImageRequests(ports.run), 0);
      api.validateAgentImageRequests([ports.run]);
      await assert.rejects(dispatch.guard.beforeDispatch(), /已消费|重复提交/);
      await assert.rejects(dispatch.complete(['local-image-3']), /重复写回|缺本笔派发/);
    });
    await test('免费测试仍受原maxCalls限制，失败账本不退还次数，也不伪造完成结果', async () => {
      const ports = dispatchPorts(ledgerRun()), dispatch = await localDispatch(ports);
      await dispatch.guard.beforeDispatch(); dispatch.guard.assertDispatch(); dispatch.guard.onDispatch();
      await dispatch.fail('request-error');
      assert.equal(ports.run.tasks[0].attempts[0].imageRequests[0].status, 'unknown');
      assert.equal(ports.output.length, 0);
      assert.equal(api.agentCallsWithImageRequests(ports.run), 2);
      assert.equal(api.agentCostWithImageRequests(ports.run), 0);
      api.validateAgentImageRequests([ports.run]);
      const next = structuredClone(ports.run);
      next.tasks[0].attempts.push({ id: 'attempt-2', status: 'submitted', estimatedCost: 0, startedAt: 5 });
      const unchanged = JSON.stringify(next);
      assert.throws(() => api.appendAgentImageRequest(next, 'image', 'attempt-2', { protocol: 'mock', requestSha256: 'a'.repeat(64), requestedImages: 2, estimatedCost: 0 }, 'mock-request-2', 6), /请求次数上限/);
      assert.equal(JSON.stringify(next), unchanged, '拒绝后不得补造新请求或覆盖旧失败记录');
      assert.equal(api.agentCallsWithImageRequests(next), 3, '新attempt仍占用次数，零费用不能将调用变免费次数');
    });
    const ts = require('typescript');
    const runnerSource = await fs.readFile(path.join(root, 'src/core/runner.ts'), 'utf8');
    const runnerAst = ts.createSourceFile('runner.ts', runnerSource, ts.ScriptTarget.Latest, true);
    const originalFunction = (ast, name) => {
      const declaration = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
      assert(declaration, '必须使用实际函数：' + name);
      return declaration;
    };
    const loadFunction = (declaration, ast, environment, transform = source => source) => {
      const code = ts.transpileModule(transform(declaration.getText(ast)), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
      return new Function('exports', ...Object.keys(environment), code + '\nreturn ' + declaration.name.text + ';')({}, ...Object.values(environment));
    };
    await test('全部运行的真实费用估计传递模型卡，测试图片、角色卡及视频不会被用户单价覆盖收费', () => {
      resetSettings();
      const declaration = originalFunction(runnerAst, 'estimateNodeCost');
      for (const [card, multiplier] of [[mockCard, 0], [realCard, 99]]) {
        const estimate = loadFunction(declaration, runnerAst, { resolveModelCard: () => card, estimateCost: api.estimateCost });
        const nodes = [
          { id: 'image', type: 'imageGen', data: { count: 3 } },
          { id: 'character', type: 'charCard', data: { deliverables: ['正面', '侧面', '背面', '特写'] } },
          { id: 'video', type: 'videoGen', data: { duration: '5', parallel: 2 } },
        ];
        assert.equal(estimate('image', nodes), 3 * multiplier);
        assert.equal(estimate('character', nodes), 4 * multiplier);
        assert.equal(estimate('video', nodes), 10 * multiplier);
      }
    });
    await test('Agent创意模板的真实执行函数为整图子节点、父结果和全部新切片保留测试来源，真实卡清除旧标识', async () => {
      const source = await fs.readFile(path.join(root, 'src/core/agentRuntime/multiStepRunner.ts'), 'utf8');
      const ast = ts.createSourceFile('multiStepRunner.ts', source, ts.ScriptTarget.Latest, true);
      const declaration = originalFunction(ast, 'executeAgentMultiNode');
      for (const [card, expected] of [[mockCard, true], [realCard, false]]) {
        const collected = [], parent = { id: 'parent', type: 'imageGen', position: { x: 0, y: 0 }, data: { agentCapability: 'creativePreset', presetId: 'fixture', modelId: card.id + '::' + card.model, resultTestModel: !expected } };
        const board = {
          nodes: [parent, { id: 'source', type: 'image', data: { src: 'source' } }], edges: [],
          addNode(type, position, data) { this.nodes.push({ id: 'child', type, position, data: { ...data, resultTestModel: !expected } }); return 'child'; },
          updateData(id, patch) { const node = this.nodes.find(row => row.id === id); assert(node); node.data = { ...node.data, ...patch }; },
        };
        const policy = { strict: true, submitted: true, boardId: 'board', assertCurrent() {}, async submit() { this.submitted = true; } };
        const capability = { maxOutputs: 2, assetName: '模板切片', fields: ['presetId', 'modelId'], validate() {} };
        const environment = {
          isAgentMultiStage: kind => kind === 'creativePreset', useBoard: { getState: () => board }, getAgentDerivedCapability: () => capability,
          parameters: (_kind, data) => ({ presetId: data.presetId, modelId: data.modelId }), agentFingerprint: JSON.stringify,
          createAgentMultiImageGenerator: () => async () => ({ src: 'generated-sheet', w: 64, h: 64 }), exactAgentModel: () => card,
          isMockCard: api.isMockCard, imageFamily: () => 'generic', transparentBackgroundSupport: () => ({ supported: false }), grsaiGptRoute: value => value,
          upstreamNode: () => 'source', assetToDataUrl: async value => value, stable: (_asset, src) => src,
          useAssets: { getState: () => ({ items: [], collect: async input => { collected.push(input); return { id: 'slice-' + collected.length, path: input.src }; } }) },
          importWire: async () => ({ applyWirePlan() {} }),
          importPreset: async () => ({ runAgentCreativePreset: async (_input, ports) => {
            const imageData = { prompt: '模板原词', modelId: card.id + '::' + card.model };
            const child = await ports.prepareImageGen(imageData), result = await ports.generate(imageData, child);
            assert.deepEqual(result.outputs, ['generated-sheet']);
            return { outputs: [{ src: 'new-slice-a', w: 32, h: 32 }, { src: 'new-slice-b', w: 32, h: 32 }], facts: {}, report: '模板完成' };
          } }),
        };
        // 仅将模板像素处理与连线两个执行边界改为注入端口；来源写回及最终收录仍执行原函数。
        const execute = loadFunction(declaration, ast, environment, text => {
          assert(text.includes("await import('./multiStepPreset')") && text.includes("await import('../aiWire')"));
          return text.replace("await import('./multiStepPreset')", 'await importPreset()').replace("await import('../aiWire')", 'await importWire()');
        });
        await execute('parent', 'creativePreset', policy, { texts: [], images: ['source'] });
        assert.equal(board.nodes.find(node => node.id === 'child').data.resultTestModel, expected);
        assert.equal(board.nodes.find(node => node.id === 'parent').data.resultTestModel, expected);
        assert.equal(collected.length, 2);
        assert(collected.every(input => input.testModel === (expected ? true : undefined)), '每个新切片必须显式携带实际生成来源');
        assert.equal(policy.completed, true);
      }
    });
    await test('模型重绘及接续本地放大的真实结果表达式与收录参数传递测试来源，真实模型与重跑清除旧标识', async () => {
      const declaration = originalFunction(runnerAst, 'runEnhanceLocal'), updates = [], collections = [];
      const property = (object, name) => object.properties.find(item => ts.isPropertyAssignment(item) && item.name.getText(runnerAst).replace(/^['"]|['"]$/g, '') === name)?.initializer;
      const walk = node => {
        if (ts.isCallExpression(node) && node.expression.getText(runnerAst) === 'upd' && ts.isObjectLiteralExpression(node.arguments[1])) updates.push(node.arguments[1]);
        if (ts.isCallExpression(node) && node.expression.getText(runnerAst) === 'collectToLibrary' && ts.isObjectLiteralExpression(node.arguments[2])) collections.push(node.arguments[2]);
        ts.forEachChild(node, walk);
      };
      walk(declaration);
      const direct = updates.find(object => property(object, 'resultEngine')?.getText(runnerAst) === "'model'");
      const continued = updates.find(object => property(object, 'resultEngine')?.getText(runnerAst) === 'engine');
      const reset = updates.find(object => property(object, 'status')?.getText(runnerAst) === '"running"' && property(object, 'result')?.getText(runnerAst) === 'undefined');
      const directCollect = collections.find(object => property(object, 'prompt')?.getText(runnerAst).includes('模型重绘 ·'));
      const continuedCollect = collections.find(object => property(object, 'prompt')?.getText(runnerAst).includes("redraw ? '模型重绘 → 本地放大'"));
      assert(direct && continued && reset && directCollect && continuedCollect, '必须检查模型重绘的全部真实完成路径');
      const evaluate = (object, name, card, redraw) => {
        const expression = property(object, name); assert(expression, '缺少实际来源字段：' + name);
        return new Function('isMockCard', 'card', 'redraw', 'return (' + expression.getText(runnerAst) + ');')(api.isMockCard, card, redraw);
      };
      assert.equal(evaluate(reset, 'resultTestModel'), undefined);
      const seen = [], collect = loadFunction(originalFunction(runnerAst, 'collectToLibrary'), runnerAst, {
        uid: () => 'fixed-group', nodeLibraryCollections: new Map(),
        useAssets: { getState: () => ({ collect: async input => { seen.push(input); return { id: 'asset', path: input.src }; } }) },
      });
      for (const [card, expected] of [[mockCard, true], [realCard, false]]) {
        const redraw = { card };
        assert.equal(evaluate(direct, 'resultTestModel', card, redraw), expected);
        assert.equal(evaluate(continued, 'resultTestModel', card, redraw), expected);
        for (const object of [directCollect, continuedCollect]) {
          const testModel = evaluate(object, 'testModel', card, redraw);
          assert.equal(testModel, expected ? true : undefined);
          await Promise.all(collect('image', ['local-output'], { nodeId: 'enhance', model: card.model, testModel }));
          assert.equal(seen.at(-1).testModel, expected ? true : undefined, '共享收录函数不得丢失来源字段');
        }
      }
      assert.equal(evaluate(continued, 'resultTestModel', realCard, undefined), false);
      assert.equal(evaluate(continuedCollect, 'testModel', realCard, undefined), undefined);
    });
    await test('取消后的测试生成不执行任何样图回调，整个专项没有网络尝试', async () => {
      resetSettings(); const controller = new AbortController(); controller.abort(); let executed = 0;
      await assert.rejects(api.runGenWithFallback('image', mockCard, controller.signal, async () => { executed++; return 'unexpected'; }), error => error.name === 'AbortError');
      assert.equal(executed, 0);
      assert.equal(q.networkAttempts, 0);
    });
    // 真实用量模块的去抖落盘定时器自然结束，只写到上面的内存存储端口。
    await new Promise(resolve => setTimeout(resolve, 1600));
    assert(q.saved.length > 0, '真实用量记录应沿原持久化入口保存');
  }
} finally {
  globalThis.fetch = originalFetch;
  delete globalThis[stateKey];
}

const sourceFiles = ['src/core/pricing.ts', 'src/core/capability/budget.ts', 'src/core/stores/usageStore.ts', 'src/core/retry.ts', 'src/core/services/imageRequestDispatch.ts', 'src/core/agentRuntime/imageRequestLedger.ts', 'src/core/mockProviderPolicy.ts', 'src/core/runner.ts', 'src/core/agentRuntime/multiStepRunner.ts'];
export const billingReport = {
  at: new Date().toISOString(), pass: cases.filter(row => row.passed).length, fail: cases.filter(row => !row.passed).length,
  networkAttempts: q.networkAttempts, actualPaidModelCalls: 0, cases,
  sources: await Promise.all(sourceFiles.map(async file => ({ file, sha256: createHash('sha256').update(await fs.readFile(path.join(root, file))).digest('hex') }))),
};
await fs.writeFile(path.join(evidence, 'mock-provider-billing.json'), JSON.stringify(billingReport, null, 2) + '\n');
if (billingReport.fail) process.exitCode = 1;
console.log(`测试服务商费用专项：${billingReport.pass} 通过 / ${billingReport.fail} 失败；网络尝试 ${billingReport.networkAttempts}`);
