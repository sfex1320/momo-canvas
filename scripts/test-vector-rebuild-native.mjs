/**
 * 矢量重建 · 真实引擎（Inkvec v0.3.1）直连验证（node 直跑）
 * 不读用户作品：脚本内合成 PNG（三色块+透明角），用原生桥完全一致的
 * 参数数组运行 src-tauri/resources/vector/inkvec.exe，校验真实 SVG 产出。
 * 运行：node scripts/test-vector-rebuild-native.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import zlib from 'node:zlib';
import {createHash} from 'node:crypto';

const ROOT = process.cwd();
const INKVEC = path.resolve('src-tauri/resources/vector/inkvec.exe');
const outDir = 'work/agent-runs/20261021-vector-rebuild/native-checks';
await fs.mkdir(outDir, { recursive: true });

const tests = [];
async function test(name, fn) {
  try { await fn(); tests.push({ name, status: 'PASS' }); }
  catch (e) { tests.push({ name, status: 'FAIL', error: String(e && e.message || e) }); }
}

/* ---- 纯 node 合成 PNG（CRC32 + zlib，无第三方依赖） ---- */
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function synthPng(w, h, pixel) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8bit RGBA
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0; // filter none
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = pixel(x, y);
      const o = y * (1 + w * 4) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

await test('Inkvec 二进制可用（-V）且 SHA256 与 runtime.json 一致', async () => {
  const v = execFileSync(INKVEC, ['-V'], { encoding: 'utf8' }).trim();
  assert.match(v, /inkvec 0\.3\.1/);
  const meta = JSON.parse(await fs.readFile('src-tauri/resources/vector/runtime.json', 'utf8'));
  assert.equal(meta.version, '0.3.1');
  assert.equal(meta.binarySHA256.length, 64);
  assert.equal(createHash('sha256').update(await fs.readFile(INKVEC)).digest('hex'), meta.binarySHA256, '必须核验真实文件字节，不只检查清单长度');
});

await test('参数数组（与原生桥一致）跑真实追踪：产出可通过结构检查的 SVG', async () => {
  // 与 src-tauri/src/vector_rebuild.rs run_inkvec 完全一致的参数集
  const pngPath = path.resolve(outDir + '/synth.png');
  const svgPath = path.resolve(outDir + '/synth.svg');
  await fs.writeFile(pngPath, synthPng(160, 160, (x, y) => {
    const dx = x - 80, dy = y - 80;
    if (dx * dx + dy * dy < 45 * 45) return [220, 30, 30, 255];
    if (x < 80) return [30, 120, 220, 255];
    if (y > 120) return [0, 0, 0, 0]; // 透明角
    return [240, 220, 40, 255];
  }));
  execFileSync(INKVEC, [
    pngPath, '-o', svgPath,
    '--mode', 'quality',
    '--max-dim', '0',
    '--no-unblock',
    '--no-soft-intake',
    '--restore', 'off',
    '--sr', 'off',
    '--native-alpha', // 未列入 --help 但实测接受（见下一条测试），原生桥显式传入
    '--no-harmonize',
    '--no-detect-strokes',
    '--min-area', '0',
    '--tau', '2.00',
    '-q',
  ], { env: { ...process.env, RAYON_NUM_THREADS: '4' }, timeout: 120_000 });
  const svg = await fs.readFile(svgPath, 'utf8');
  assert.ok(svg.startsWith('<svg'), '应产出真实 SVG');
  assert.ok(svg.includes('<path') || svg.includes('<g') || svg.includes('<rect'), '应含矢量几何');
  assert.ok(!svg.includes('data:image'), '不能内嵌栅格图');
  // 保留原输入尺寸（--max-dim 0）
  assert.match(svg, /160/);
  // 无 allowlist 违禁结构（注释里的版权 URL 先剥离；权威审计在核心快测+原生桥）
  const stripped = svg.replace(/<!--[\s\S]*?-->/g, '');
  assert.doesNotMatch(stripped.toLowerCase(), /<script|<foreignobject|<image|javascript:/);
  await fs.writeFile(outDir + '/synth-output.svg', svg);
});

await test('旗标核实：--native-alpha 未列入 --help 但被接受（原生桥显式传）；未知旗标必须报错', async () => {
  const pngPath = path.resolve(outDir + '/synth2.png');
  await fs.writeFile(pngPath, synthPng(8, 8, () => [0, 0, 0, 255]));
  // 未知旗标：必须失败（证明解析器不是无限宽容）
  let unknownFailed = false;
  try {
    execFileSync(INKVEC, [pngPath, '--definitely-not-a-flag-xyz', '-q'], { stdio: 'pipe' });
  } catch { unknownFailed = true; }
  assert.ok(unknownFailed, '未知旗标应报错');
  // --native-alpha：被接受（退出 0）。原生桥因此可以按 brief 显式传入
  execFileSync(INKVEC, [pngPath, '--native-alpha', '-q'], { stdio: 'pipe' });
});

const result = {
  at: new Date().toISOString(),
  scope: `真实 Inkvec v0.3.1 直连（${path.relative(ROOT, INKVEC)}），合成图非用户作品；未走 Tauri IPC/未验 GUI`,
  tests, pass: tests.filter(t => t.status === 'PASS').length, fail: tests.filter(t => t.status === 'FAIL').length,
};
await fs.writeFile(outDir + '/result.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
if (result.fail) process.exitCode = 1;
