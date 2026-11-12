// 离线 current 夹具：保留 P18 排版背景，放大回执由真实完成核验入口重新生成。
// PNG 为合成线稿及其最近邻放大；不读取 P18 的真实资产，不运行模型/原生放大，也不冒称视觉质量验收。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';

const root = process.cwd(), require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const work = resolve(root, 'work/build-cache/p19-intfix4/derived');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/intfix4/derived');
await Promise.all([mkdir(work, { recursive: true }), mkdir(evidence, { recursive: true })]);
const legacyPath = 'scripts/fixtures/agent-real-derived-run-layout.json';
const legacyBytes = await readFile(resolve(root, legacyPath));
const fixture = JSON.parse(legacyBytes), sha = bytes => createHash('sha256').update(bytes).digest('hex');
const table = Array.from({ length: 256 }, (_, n) => { for (let j = 0; j < 8; j++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
const crc = bytes => { let n = 0xffffffff; for (const b of bytes) n = table[(n ^ b) & 255] ^ n >>> 8; return (n ^ 0xffffffff) >>> 0; };
const chunk = (name, bytes) => { const type = Buffer.from(name), size = Buffer.alloc(4), checksum = Buffer.alloc(4); size.writeUInt32BE(bytes.length); checksum.writeUInt32BE(crc(Buffer.concat([type, bytes]))); return Buffer.concat([size, type, bytes, checksum]); };
const png = (w, h, sample) => {
  const header = Buffer.alloc(13); header.writeUInt32BE(w); header.writeUInt32BE(h, 4); header[8] = 8; header[9] = 6;
  const pixels = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const at = y * (w * 4 + 1) + 1 + x * 4, value = sample(x, y); pixels[at] = pixels[at + 1] = pixels[at + 2] = value; pixels[at + 3] = 255; }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
};
const decode = bytes => {
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20), data = [];
  for (let at = 8; at < bytes.length;) { const length = bytes.readUInt32BE(at), type = bytes.toString('ascii', at + 4, at + 8), body = bytes.subarray(at + 8, at + 8 + length); assert.equal(crc(bytes.subarray(at + 4, at + 8 + length)), bytes.readUInt32BE(at + 8 + length)); if (type === 'IDAT') data.push(body); at += length + 12; }
  const pixels = inflateSync(Buffer.concat(data)); assert.equal(pixels.length, (w * 4 + 1) * h);
  for (let y = 0; y < h; y++) assert.equal(pixels[y * (w * 4 + 1)], 0);
  return { w, h, pixels };
};
const sourceBytes = png(849, 849, (x, y) => Math.abs(x - y) < 4 || x > 200 && x < 650 && (Math.abs(y - 200) < 4 || Math.abs(y - 650) < 4) ? 20 : 245);
const decodedSource = decode(sourceBytes);
const outputBytes = png(3840, 3840, (x, y) => decodedSource.pixels[Math.floor(y * 849 / 3840) * (849 * 4 + 1) + 1 + Math.floor(x * 849 / 3840) * 4]);
const sourcePath = 'fixture://p19-intfix4/derived/source.png', outputPath = 'fixture://p19-intfix4/derived/upscale.png';
const paths = new Map([[sourcePath, resolve(work, 'source.png')], [outputPath, resolve(work, 'upscale.png')]]);
await Promise.all([writeFile(paths.get(sourcePath), sourceBytes), writeFile(paths.get(outputPath), outputBytes)]);
const reads = [], dimensions = new Map();
const read = async src => { assert(paths.has(src), '只允许本夹具的 G 盘合成 PNG'); const bytes = await readFile(paths.get(src)); reads.push({ source: src, sha256: sha(bytes), byteLength: bytes.length }); return bytes; };
globalThis.__p19DerivedFixtureHost = {
  fetchBytes: async src => ({ bytes: await read(src), mime: 'image/png' }),
  assetToDataUrl: async src => `data:image/png;base64,${(await read(src)).toString('base64')}`,
  imageDims: async src => { const bytes = src.startsWith('data:image/png;base64,') ? Buffer.from(src.split(',')[1], 'base64') : await read(src), key = sha(bytes); if (!dimensions.has(key)) { const { w, h } = decode(bytes); dimensions.set(key, { w, h }); } return dimensions.get(key); },
};
const bundled = await build({ stdin: { resolveDir: root, contents: "export {reviewAgentDerivedOutput} from './src/core/agentRuntime/derivedOutputHost';export * from './src/core/agentRuntime/derivedQuality';export {agentFingerprint} from './src/core/agentRuntime/fingerprint';" }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', plugins: [{ name: '隔离文件和图片解码边界', setup(b) {
  b.onResolve({ filter: /(?:^|[\\/])(?:assetFiles|imageInfo)(?:\.ts)?$/ }, a => ({ path: a.path.includes('assetFiles') ? 'files' : 'dimensions', namespace: 'p19-derived-host' }));
  b.onLoad({ filter: /.*/, namespace: 'p19-derived-host' }, a => ({ loader: 'js', contents: a.path === 'files' ? 'export const fetchBytes=(...args)=>globalThis.__p19DerivedFixtureHost.fetchBytes(...args);export const assetToDataUrl=(...args)=>globalThis.__p19DerivedFixtureHost.assetToDataUrl(...args);' : 'export const imageDims=(...args)=>globalThis.__p19DerivedFixtureHost.imageDims(...args);' }));
} }] });
const mod = { exports: {} }; new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(mod, mod.exports, require);
const api = mod.exports, run = fixture.run, task = run.tasks.find(t => t.kind === 'enhanceLocal'), attempt = task.attempts.at(-1);
const signature = api.agentFingerprint({ fixture: 'p19-intfix4-current', sourceSha256: sha(sourceBytes), inputs: task.inputs, data: task.data });
const nodeData = { ...task.data, status: 'done', result: outputPath, resultW: 3840, resultH: 3840, productionReady: true, qualityGate: 'passed', report: '离线合成 PNG 完成输入；最近邻放大，非本地模型质量验收' };
const outputFingerprint = api.agentDerivedNodeOutputFingerprint(nodeData);
const asset = { id: 'p19-intfix4-offline-upscale', kind: 'image', path: outputPath, mime: 'image/png', boardId: run.boardId, nodeId: task.nodeId, agentRun: { runId: run.id, taskId: task.id, attemptId: attempt.id } };
attempt.status = 'submitted'; attempt.signature = signature; task.inputSignature = signature;
let verifyCalls = 0;
const result = await api.reviewAgentDerivedOutput({ run, task, node: { id: task.nodeId, type: task.kind, position: { x: 0, y: 0 }, data: nodeData }, result: { status: 'done', outputs: [outputPath], assetIds: [asset.id], quality: [] }, assets: [asset], source: sourcePath, signature, outputFingerprint, signal: new AbortController().signal, verify: () => { verifyCalls++; assert.equal(attempt.status, 'submitted'); assert.equal(attempt.signature, signature); assert.equal(task.inputSignature, signature); } });
assert(result.derived && result.derived.checks.every(q => q.passed || q.severity === 'warning'));
assert(result.derived.checks.some(q => q.rule === 'derived-upscale' && q.passed));
Object.assign(attempt, { status: 'done', assetIds: [asset.id], outputFingerprint, derived: result.derived });
Object.assign(task, { status: 'succeeded', outputAssetIds: [asset.id], outputFingerprint, quality: result.quality });
fixture.board.nodes.find(n => n.id === task.nodeId).data = nodeData;
fixture._fixture = { kind: 'offline-current-proof-on-p18-layout', sourceFixture: legacyPath, sourceSha256: sha(legacyBytes), generator: 'scripts/qa/p19-intfix4-derived-fixture.mjs', productFunction: 'reviewAgentDerivedOutput', productCallPath: ['src/core/agentRuntime/bridge.ts', 'src/core/agentRuntime/derivedOutputHost.ts', 'agentDerivedOutputChecks', 'enhanceLocalCapability.outputChecks'], boundary: '仅替换受限文件读取和 PNG 解码；校验函数及规则均为产品代码', limitation: '只验证 current 检查/上下文/归档协议；P18 实际资产和生命周期历史未重新验收，不证明模型放大质量或 P18 真实完成', input: { source: { path: sourcePath, w: 849, h: 849, sha256: sha(sourceBytes) }, output: { path: outputPath, w: 3840, h: 3840, sha256: sha(outputBytes) }, nodeData, signature, outputFingerprint }, result: { checks: result.derived.checks, facts: result.derived.facts, verifyCalls, reads } };
assert(api.agentDerivedEvidenceCurrent(run, task), '产品完成回执仍须通过 current 证明门禁');
const output = 'scripts/fixtures/agent-real-derived-run-layout-current.json';
await writeFile(resolve(root, output), JSON.stringify(fixture) + '\n');
await writeFile(resolve(evidence, 'current-fixture-generation.json'), JSON.stringify(fixture._fixture, null, 2) + '\n');
assert.equal(sha(await readFile(resolve(root, legacyPath))), sha(legacyBytes), '旧 P18 夹具不得改写');
delete globalThis.__p19DerivedFixtureHost;
console.log(JSON.stringify({ output, sourceSha256: sha(legacyBytes), generatedChecks: result.derived.checks.map(q => ({ rule: q.rule, passed: q.passed })), verifyCalls }, null, 2));
