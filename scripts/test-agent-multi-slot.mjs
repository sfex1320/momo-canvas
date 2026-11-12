// 原gatedFlight与实际单步policy；一份生成名额下拆件不能在外层重复占位。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
const require = createRequire(import.meta.url), ts = require('typescript'), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-multi/slot'), out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/multi/slot');
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(out, { recursive: true }); Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const source = await fs.readFile('src/core/runner.ts', 'utf8'), ast = ts.createSourceFile('runner.ts', source, 99, true), fn = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'gatedFlight'); assert(fn);
let code = fn.getText(ast); const legacy = process.env.MOMO_QA_MULTI_LEGACY_SLOT === '1';
if (legacy) { const old = code; code = code.replace('policy.strict && cur?.data.agentCapability === "parts" ? () => {} : await acquireSlot(signal)', 'await acquireSlot(signal)'); assert.notEqual(code, old); }
const built = await build({ stdin: { contents: "export {CanvasRunnerPolicy,canvasNodeFlight} from './src/core/canvasTask/runnerPolicy';", resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const module = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require); const api = module.exports;
let occupied = false, acquired = 0;
const board = { activeId: 'board', boards: { board: {} }, archived: {}, nodes: [{ id: 'parts', type: 'imageEdit', data: { agentCapability: 'parts', status: 'idle' } }], updateData(id, patch) { Object.assign(this.nodes.find(n => n.id === id).data, patch); } };
const env = { canvasNodeFlight: api.canvasNodeFlight, useBoard: { getState: () => board, subscribe: () => () => {} }, runnerWriteScopes: new Map(), apimartVideoWriteScopes: new WeakMap(), beginTask: () => new AbortController().signal, taskSignal: () => undefined, abortNode: () => { throw Error('未请求停止'); }, endTask() {}, sigOf: () => 'original', assertRunnerWrite() {}, isAbortError: () => false, errMsg: e => String(e.message), acquireSlot: async () => { if (occupied) throw Error('唯一生成名额已被外层占用，内部拆件无法继续'); occupied = true; acquired++; return () => { occupied = false; }; } };
const loaded = new Function(...Object.keys(env), ts.transpile(code, { target: 99, module: 99 }) + '\nreturn gatedFlight;')(...Object.values(env));
const policy = new api.CanvasRunnerPolicy('board', async () => {});
const result = await loaded('imageEdit', async (_id, p) => { const release = await env.acquireSlot(); try { await p.submit(); p.outputs = ['actual-part.png']; p.completed = true; } finally { release(); } }, 'parts', policy).promise;
const summary = { legacy, acquired, occupied, result, sourceSha256: createHash('sha256').update(source).digest('hex') }; await fs.writeFile(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
assert.equal(result.status, 'done', '拆件模型队列只占一份生成名额，不能被外层阻塞'); assert.equal(acquired, 1); assert.equal(occupied, false);
console.log('PASS 单一生成名额下原gatedFlight与拆件队列可完成，且已释放名额');
