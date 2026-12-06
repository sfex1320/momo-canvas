// 目标正文只补素材事实；过程内容不能从助手补充流入目标或画布。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const cache = resolve(process.env.MOMO_QA_CACHE ?? process.env.TEMP ?? 'work/build-cache/stk2-a1', 'workflow-goal');
await mkdir(cache, { recursive: true });
const result = await build({ entryPoints: [resolve('src/core/agentWorkflowGoal.ts')], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const file = join(cache, 'goal.cjs'); await writeFile(file, result.outputFiles[0].contents);
const { cleanAgentWorkflowSupplement: clean } = require(file);
const original = '根据照片制作一个故事，保留角色长相。';
for (const value of [undefined, '', original, '先生成角色卡，再生成场景和分镜。', '只按用户原话执行，预算不超过原设置。', '图中是一只柯基；调用canvas.arrange分两组', '图中是一只柯基；runId: agent__sample', '图中是一只柯基；assetId: asset-photo', 'modelId: codex::gpt-image', 'nodeId: n_dog', '本节点模型规划内容：配9张', 'Agent补充执行要点：主体不变']) {
  assert.equal(clean(original, value), undefined, '过程指令须整段丢弃：' + value);
}
assert.equal(clean(original, '图中主体是一只黄白毛的柯基，戴蓝绿胸背带。'), '图中主体是一只黄白毛的柯基，戴蓝绿胸背带');
assert.equal(clean('图中主体是一只黄白毛的柯基，戴蓝绿胸背带。', '图中主体是一只黄白毛的柯基，戴蓝绿胸背带。'), undefined);
assert.equal(clean(original, '图中是一只柯基；必须生成16张'), undefined, '事实段不能夹带新要求');
assert.equal(clean(original, '素材事实：照片中有两人；本轮附件有三张照片'), '素材事实：照片中有两人；本轮附件有三张照片');
assert.equal(clean(original, '图中是' + '猫'.repeat(601)), undefined);
console.log('PASS 助手目标补充只保留缺少的素材事实，内部字段与执行方案整段丢弃');
