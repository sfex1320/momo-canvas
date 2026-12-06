/** 图片背景修复下架合同：保留历史成品字段与矢量背景调整。 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const retired = [
  'src/modules/canvas/BackgroundRepairCard.tsx', 'src/modules/canvas/backgroundRepair.css',
  'src/core/backgroundRepair.ts', 'src/core/backgroundRepairRuntime.ts',
  'src/core/backgroundRepairWorker.ts', 'src/core/backgroundSmooth.ts',
  'scripts/qa/background-repair.tsx', 'scripts/qa/background-repair.html',
];
for (const file of retired) assert.equal(existsSync(file), false, `已下架图片线不保留 ${file}`);
const read = file => readFileSync(file, 'utf8');
assert.match(read('src/core/types.ts'), /backgroundRepair\?: import\('\.\/backgroundRepairLegacy'\)\.BackgroundRepairInfo/);
assert.match(read('src/core/derivedOutputFields.ts'), /'backgroundRepair'/, '旧成品字段继续登记为派生输出');
const image = read('src/modules/canvas/nodes/ImageNode.tsx');
assert.match(image, /\{[^\n]*d\.backgroundRepair[^\n]*&& <div[^>]+title=\{d\.reportDetail\}/, '旧节点继续显示原摘要与悬停详情');
assert.match(read('src/core/agentRuntime/capabilityCoverage.ts'), /'背景修复': \{ reason: '已下架/);
assert.match(read('src/core/agentRuntime/capabilityCoverage.ts'), /'模糊锐化': \{ reason: '未接入Agent\/MCP/);
const fit = read('src/core/backgroundFit.ts');
for (const name of ['fitBackground', 'renderBackground', 'renderBackground16', 'backgroundModelToSvg']) assert.match(fit, new RegExp(`export function ${name}\\(`));
assert.doesNotMatch(fit, /backgroundSmooth|export function repairBackground\(/, '拟合模块只保留矢量共用功能');
assert.doesNotMatch(read('src/modules/canvas/NodeEditMenu.tsx'), /BackgroundRepairCard|label="背景修复"/, '所有图片节点及图层组成员共用菜单均无背景修复入口');
console.log('PASS 图片背景修复下架、旧成品兼容字段与矢量背景拟合保留');
