import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const phase = process.argv[2] ?? 'after';
const report = JSON.parse(fs.readFileSync(process.env.MOMO_QA_BUNDLE_REPORT ?? path.join(process.env.MOMO_QA_DIST ?? `work/build-cache/p18-w4/${phase}/dist`, '../production-bundle.json'), 'utf8'));
assert.ok(report.mainBytes < 2_000_000, `主包 ${report.mainBytes} 字节，要求 < 2,000,000`);
assert.equal(report.attributionBytes, report.mainBytes, 'sourcemap 字节归属总和必须等于最终主包');
const eager = new Set(report.chunks.filter(chunk => report.startupChunks.includes(chunk.file)).flatMap(chunk => chunk.modules));
for (const file of ['src/modules/agent/AgentPanel.tsx', 'src/modules/canvas/GenConfigPanel.tsx',
  'src/modules/canvas/EditPanels.tsx', 'src/modules/canvas/MultiSelectionActionCard.tsx',
  'src/modules/canvas/BlurSharpenBar.tsx', 'src/modules/canvas/BlurSharpenPreview.tsx',
  'src/core/blurSharpen.ts', 'src/core/blurSharpenClient.ts', 'src/core/blurSharpenRuntime.ts', 'src/core/blurSharpenWorker.ts',
  'src/core/multiSelectReverse.ts', 'src/modules/canvas/sceneComposite/SceneEditor.tsx', 'src/core/voiceText.ts']) {
  assert.ok(!eager.has(file), `${file} 仍在首屏静态依赖里`);
}
assert.ok(!fs.readFileSync('src/core/capability/index.ts', 'utf8').match(/import\s.*["']\.\/builtin["']/), '能力注册表不得导入 builtin');
for (const chunk of [...report.chunks, ...report.jsAssets]) {
  const file = path.join(process.env.MOMO_QA_DIST ?? path.join('work/build-cache/p18-w4', phase, 'dist'), chunk.file);
  assert.equal(fs.statSync(file).size, chunk.bytes, `${chunk.file} 报告必须对应最终文件`);
}
assert.equal(report.chunks.length + report.jsAssets.length, report.jsFiles, 'JS 文件总数包含 Worker asset');
assert.equal([...report.chunks, ...report.jsAssets].reduce((sum, item) => sum + item.bytes, 0), report.totalJsBytes);
if (process.env.MOMO_QA_BUNDLE_BASELINE_REPORT) {
  const before = JSON.parse(fs.readFileSync(process.env.MOMO_QA_BUNDLE_BASELINE_REPORT, 'utf8'));
  assert.ok(report.mainBytes - before.mainBytes <= 3_000, `模糊锐化主包增加 ${report.mainBytes - before.mainBytes} 字节，要求不超过 3,000`);
}
console.log(`PASS 主包 ${report.mainBytes}；静态依赖 ${report.startupBytes}；按需入口和产物字节核对通过`);
