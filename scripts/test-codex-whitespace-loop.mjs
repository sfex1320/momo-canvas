// 禁网流式桩：验证真实 Codex 对话路径的取消、快速失败和计时清理。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd(), cache = path.resolve(process.env.TEMP ?? 'work/build-cache/p19-keyorder2');
const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? cache);
await mkdir(evidence, { recursive: true });
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const state = globalThis.__codexWhitespaceTest = { bridge: undefined, networkCalls: 0 };
const originalFetch = globalThis.fetch;
globalThis.fetch = () => { state.networkCalls++; throw Error('本检查禁止真实网络'); };
const mocks = {
  codexBridge: `export const codexText=(request,signal,onEvent)=>globalThis.__codexWhitespaceTest.bridge(request,signal,onEvent);`,
  http: `export const xfetch=()=>{throw Error('禁止HTTP')};export const trimBase=s=>s;export const readErrorBody=()=>'';`,
  // GIF/SVG 转换由真实浏览器用例覆盖；本桩只保留既有静态参考，不接执行入口。
  imageUpload: "export const prepareImageReference=async s=>{const lower=s.toLowerCase(),path=lower.split('?')[0].split('#')[0];if(lower.startsWith('data:image/gif')||lower.startsWith('data:image/svg+xml')||path.endsWith('.gif')||path.endsWith('.svg'))throw Error('本用例禁止执行 GIF/SVG 转换');return s;};",
  utils: `export const shrinkForVision=async s=>s;`,
  localLlm: `export const ensureRunningFromCard=()=>{throw Error('禁止启动服务')};export const isLocalGgufCard=()=>false;`,
  ollama: `export const ollamaCompletionDiagnostic=()=>'';export const streamOllamaChat=async(_card,_msgs,opts)=>{globalThis.__codexWhitespaceTest.ollama=opts;return {text:'原响应',reasoning:''};};`,
  modelMeta: `export const builtinSearchTools=()=>[];export const anthropicWebSearchTools=()=>[];`,
};
const built = await build({ stdin: { contents: "export {chatStream} from './src/core/services/llm.ts';", resolveDir: root, loader: 'ts' },
  bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', define: { 'import.meta.env.DEV': 'false' },
  plugins: [{ name: '隔离原生模型端口', setup(b) {
    b.onResolve({ filter: /.*/ }, a => { const name = a.path.replaceAll('\\', '/').split('/').at(-1).replace(/\.tsx?$/, ''); if (Object.hasOwn(mocks, name)) return { path: name, namespace: 'offline' }; });
    b.onLoad({ filter: /.*/, namespace: 'offline' }, a => ({ contents: mocks[a.path], loader: 'ts' }));
  } }],
});
const mod = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require);
const { chatStream } = mod.exports;
const card = { id: 'membership', model: 'test', protocol: 'codex' };
const schema = { type: 'object', additionalProperties: false, required: ['ok'], properties: { ok: { type: 'boolean' } } };
const code = 'CODEX_STRUCTURED_OUTPUT_WHITESPACE_LOOP', message = '模型输出陷入空白循环，已停止等待';
const flush = () => new Promise(resolve => setImmediate(resolve));
const cases = [];

// 仅替换时钟与计时器，20 秒路径无需真实等待；生产代码没有测试专用参数。
async function clocked(fn) {
  const oldNow = Date.now, oldSet = globalThis.setTimeout, oldClear = globalThis.clearTimeout;
  let now = 100_000, sequence = 0;
  const timers = new Map();
  Date.now = () => now;
  globalThis.setTimeout = (callback, delay) => { const id = ++sequence; timers.set(id, { at: now + delay, callback }); return id; };
  globalThis.clearTimeout = id => timers.delete(id);
  const clock = { timers, advance: async ms => {
    const until = now + ms;
    while (true) {
      const next = [...timers].sort((a, b) => a[1].at - b[1].at).find(([, value]) => value.at <= until);
      if (!next) break;
      now = next[1].at; timers.delete(next[0]); next[1].callback(); await flush();
    }
    now = until;
  } };
  try { await fn(clock); }
  finally { Date.now = oldNow; globalThis.setTimeout = oldSet; globalThis.clearTimeout = oldClear; }
}

async function start({ chunks = [], final = chunks.join(''), hold = false, ignoreAbort = false, options = {} } = {}) {
  const probe = { request: undefined, signal: undefined, canceled: 0, finished: false, error: undefined, result: undefined };
  state.bridge = (request, signal, onEvent) => {
    probe.request = request; probe.signal = signal; probe.emit = delta => onEvent({ delta });
    return new Promise((resolve, reject) => {
      const abort = () => { probe.canceled++; if (!ignoreAbort) reject(signal.reason); };
      signal.addEventListener('abort', abort, { once: true });
      probe.finish = (text = final) => { signal.removeEventListener('abort', abort); resolve({ text }); };
      probe.fail = error => { signal.removeEventListener('abort', abort); reject(error); };
      if (signal.aborted) abort();
      for (const delta of chunks) probe.emit(delta);
      if (!hold) probe.finish();
    });
  };
  probe.pending = chatStream(card, [{ role: 'user', text: '输出结果' }], { system: '原系统提示', jsonSchema: schema, ...options })
    .then(result => { probe.finished = true; probe.result = result; }, error => { probe.finished = true; probe.error = error; });
  await flush();
  return probe;
}
async function check(name, fn) {
  try { await fn(); cases.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { cases.push({ name, passed: false, error: String(error), stack: error.stack }); console.error('FAIL ' + name + ': ' + error.stack); }
}
function assertLoop(probe, raw) {
  assert(probe.finished, '必须立即结束等待');
  assert.equal(probe.error?.code, code);
  assert.equal(probe.error?.message, message);
  assert.equal(probe.error?.modelResponseText, raw);
  assert.equal(probe.canceled, 1);
  assert.equal(probe.signal.aborted, true);
}

try {
  await check('跨流片段累计到 400 个空白即取消，保留原输出和独立错误码', () => clocked(async clock => {
    const controller = new AbortController(), raw = '{"ok":' + ' '.repeat(199) + '\n\t'.repeat(100) + '\r';
    const probe = await start({ chunks: ['{"ok":', ' '.repeat(199), '\n\t'.repeat(100), '\r'], options: { signal: controller.signal } });
    await probe.pending; assertLoop(probe, raw);
    assert.equal(controller.signal.aborted, false, '局部取消不得污染调用方信号');
    assert.equal(clock.timers.size, 0);
  }));
  await check('399 个空白仍可完成正常 JSON；非空白会清零连续计数', () => clocked(async clock => {
    const raw = '{' + ' '.repeat(399) + '"ok"' + '\n'.repeat(399) + ':true}';
    const probe = await start({ chunks: ['{', ' '.repeat(399), '"ok"', '\n'.repeat(399), ':true}'] });
    await probe.pending; assert.equal(probe.error, undefined); assert.deepEqual(JSON.parse(probe.result.text), { ok: true });
    assert.equal(probe.canceled, 0); assert.equal(clock.timers.size, 0);
    assert.equal(raw.replace(/\s/g, ''), '{"ok":true}');
  }));
  await check('同一增量内的 400 连续空白也拦截，不因后续字符漏检', () => clocked(async clock => {
    const raw = '{' + ' '.repeat(400) + '"ok":true}';
    const probe = await start({ chunks: [raw] }); await probe.pending; assertLoop(probe, raw); assert.equal(clock.timers.size, 0);
  }));
  await check('少量空白持续至最后正文后 20 秒即取消，不依赖桥接返回', () => clocked(async clock => {
    const probe = await start({ chunks: ['{"ok":'], hold: true, ignoreAbort: true });
    try {
      await clock.advance(19_000); probe.emit(' \n'); await clock.advance(999); assert.equal(probe.finished, false);
      await clock.advance(2); assertLoop(probe, '{"ok": \n'); assert.equal(clock.timers.size, 0);
    } finally { probe.finish(); await probe.pending; }
  }));
  await check('首片只有空白时同样受 20 秒保护', () => clocked(async clock => {
    const probe = await start({ chunks: [' \t'], hold: true, ignoreAbort: true });
    try { await clock.advance(20_001); assertLoop(probe, ' \t'); }
    finally { probe.finish(); await probe.pending; }
    assert.equal(clock.timers.size, 0);
  }));
  await check('等候新正文期间计时重新起算，空白定时器不会累积', () => clocked(async clock => {
    const probe = await start({ chunks: ['{', ' '], hold: true });
    try {
      await clock.advance(15_000); probe.emit('"ok":'); await clock.advance(10_000); probe.emit('\n');
      await clock.advance(9_999); assert.equal(probe.finished, false);
      probe.emit('true}'); probe.finish('{ "ok":\ntrue}'); await probe.pending;
      assert.equal(probe.error, undefined); assert.deepEqual(JSON.parse(probe.result.text), { ok: true });
      assert.equal(probe.canceled, 0); assert.equal(clock.timers.size, 0);
      await clock.advance(30_000); assert.equal(probe.canceled, 0);
    } finally { probe.finish(); await probe.pending; }
  }));
  await check('一直没有输出或正文后无空白，不当成空白循环', () => clocked(async clock => {
    for (const chunks of [[], ['{"ok":']]) {
      const probe = await start({ chunks, hold: true });
      try { await clock.advance(60_000); assert.equal(probe.finished, false); assert.equal(probe.canceled, 0); }
      finally { probe.finish('{"ok":true}'); await probe.pending; }
      assert.equal(clock.timers.size, 0);
    }
  }));
  await check('停顿后同一增量带少量前导换行和新正文，不误判为空白流', () => clocked(async clock => {
    const probe = await start({ chunks: ['{"ok":'], hold: true });
    try {
      await clock.advance(30_000); probe.emit('\n true}'); probe.finish('{"ok":\n true}'); await probe.pending;
      assert.equal(probe.error, undefined); assert.deepEqual(JSON.parse(probe.result.text), { ok: true });
      assert.equal(probe.canceled, 0); assert.equal(clock.timers.size, 0);
    } finally { probe.finish(); await probe.pending; }
  }));
  await check('正常单行和少量换行完成，附加紧凑提示且保留系统要求', () => clocked(async clock => {
    for (const raw of ['{"ok":true}', '{\n  "ok": true\n}']) {
      const probe = await start({ chunks: [raw.slice(0, 3), raw.slice(3)] }); await probe.pending;
      assert.equal(probe.error, undefined); assert.deepEqual(JSON.parse(probe.result.text), { ok: true });
      assert.equal(probe.request.system, '原系统提示\n\n只输出单行紧凑 JSON，不要缩进或换行');
      assert.equal(probe.canceled, 0); assert.equal(clock.timers.size, 0);
    }
  }));
  await check('主动停止保留原 AbortError，取消后的空白不得覆盖停止原因', () => clocked(async clock => {
    const controller = new AbortController(), reason = new DOMException('用户停止', 'AbortError');
    const probe = await start({ chunks: ['{ '], hold: true, options: { signal: controller.signal } });
    controller.abort(reason); await probe.pending;
    probe.emit(' '.repeat(500)); await clock.advance(30_000);
    assert.equal(probe.error, reason); assert.equal(probe.error.code === code, false); assert.equal(probe.canceled, 1); assert.equal(clock.timers.size, 0);
  }));
  await check('真正超时和网络失败保留原错误，并清理空白定时器', () => clocked(async clock => {
    const controller = new AbortController(), timeout = new DOMException('真实请求超时', 'TimeoutError');
    const timed = await start({ chunks: ['{ '], hold: true, options: { signal: controller.signal } });
    controller.abort(timeout); await timed.pending; assert.equal(timed.error, timeout); assert.equal(clock.timers.size, 0);
    const network = new Error('连接中断'), disconnected = await start({ chunks: ['{ '], hold: true });
    disconnected.fail(network); await disconnected.pending; assert.equal(disconnected.error, network); assert.equal(disconnected.canceled, 0); assert.equal(clock.timers.size, 0);
  }));
  await check('无 schema 的 Codex 对话及 Ollama 不附加提示、不检测空白', () => clocked(async clock => {
    const probe = await start({ chunks: [' '.repeat(500)], options: { jsonSchema: undefined } }); await probe.pending;
    assert.equal(probe.result.text, ' '.repeat(500)); assert.equal(probe.error, undefined); assert.equal(probe.canceled, 0);
    assert.equal(probe.request.system, '原系统提示'); assert.equal(clock.timers.size, 0);
    await chatStream({ ...card, protocol: 'ollama', baseUrl: 'http://invalid.test' }, [], { system: '原系统提示', jsonSchema: schema });
    assert.equal(state.ollama.system, '原系统提示'); assert.deepEqual(state.ollama.jsonSchema, schema);
  }));
  assert.equal(state.networkCalls, 0);
} finally { globalThis.fetch = originalFetch; }
const summary = { at: new Date().toISOString(), pass: cases.filter(c => c.passed).length, fail: cases.filter(c => !c.passed).length, cases, networkCalls: state.networkCalls, actualModelCalls: 0 };
await writeFile(path.join(evidence, 'whitespace-loop.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary));
if (summary.fail) process.exitCode = 1;
