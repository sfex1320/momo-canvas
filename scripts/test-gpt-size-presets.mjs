// 实际生成请求的尺寸不能因 16 像素取整越过模型上限。
// 运行：node scripts/test-gpt-size-presets.mjs
import assert from 'node:assert/strict';
import { loadAgentTestModule } from './qa/agent-test-support.mjs';
const { gptSize, GPT_RATIOS, GPT_TIERS } = await loadAgentTestModule('src/core/modelMeta.ts');
assert.deepEqual(gptSize('1:1', '4K'), { w: 2880, h: 2880 });
assert.deepEqual(gptSize('16:9', '4K'), { w: 3840, h: 2160 });
assert.deepEqual(gptSize('9:16', '4K'), { w: 2160, h: 3840 });
for (const ratio of GPT_RATIOS) for (const tier of GPT_TIERS) {
  const { w, h } = gptSize(ratio, tier);
  assert.equal(w % 16, 0); assert.equal(h % 16, 0);
  assert.ok(w <= 3840 && h <= 3840);
  assert.ok(w * h <= 8294400, `${ratio} ${tier} 的 ${w}×${h} 超出像素上限`);
  assert.ok(w * h >= 655360);
}
console.log('通过：所有 GPT 比例/像素档位满足步长、边长及总像素约束；方图和横竖超清尺寸保持一致');
