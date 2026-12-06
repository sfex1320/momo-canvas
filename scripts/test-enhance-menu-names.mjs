/** 高清菜单名称、图标与分组合同；运行与预选由 test-enhance-model 覆盖。 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const menu = await readFile('src/modules/canvas/NodeEditMenu.tsx', 'utf8');
const quality = menu.split('view === "quality" ? (')[1].split(') : view === "texture"')[0];
const tools = [...quality.matchAll(/<EditTool label="([^"]+)" desc="([^"]+)" icon=\{<(\w+)/g)];
assert.deepEqual(tools.map(t => t[1]), ['本地去噪', '蒙版去纹理', '本地放大', '参考图重绘']);
assert.equal(new Set(tools.map(t => t[3])).size, 4, '四项图标应各不相同');
assert.match(quality, /applyDenoiseLocal\(id, 55\)/);
assert.match(quality, /setView\("maskedTexture"\)/);
const types = await readFile('src/core/types.ts', 'utf8');
assert.match(types, /value: 'vosr', label: 'VOSR 超分'/);
assert.match(types, /value: 'model', label: '模型重绘'/);
assert.doesNotMatch(menu, /VOSR 2\.0 · 本地超分|模型重绘（付费）|背景修复（渐变\/纯色）/);
const primary = menu.split('view === "menu" ? (')[1].split(") : view === 'cutout'")[0];
assert.match(primary, /label="模糊锐化"/);
assert.ok(primary.indexOf('label="模糊锐化"') > primary.indexOf('label="局部重绘"'));
assert.ok(primary.indexOf('label="模糊锐化"') < primary.indexOf('label="抠图"'));
assert.doesNotMatch(quality, /模糊锐化|背景修复/);
assert.doesNotMatch(menu, /BackgroundRepairCard|backgroundRepair/);
console.log('通过：高清四项与自动去噪，模糊锐化位于主菜单局部重绘后，图片背景修复已下架');
