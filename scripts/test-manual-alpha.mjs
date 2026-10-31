import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const path = new URL('../src/core/manualAlpha.ts', import.meta.url);
const helpers = existsSync(path) ? await import(path.href) : {};
assert.equal(typeof helpers.createManualAlpha, 'function', '直接手绘模式需要可独立验证的原像素恢复入口');
assert.equal(typeof helpers.paintManualAlpha, 'function', '直接手绘模式需要不依赖模型的笔刷');
const { createManualAlpha, paintManualAlpha } = helpers;

const source = { width: 3, height: 2, data: new Uint8ClampedArray([
  100, 20, 30, 255, 40, 150, 60, 128, 7, 8, 9, 0,
  60, 70, 200, 255, 210, 100, 30, 64, 12, 34, 56, 200,
]) };
const snapshot = new Uint8ClampedArray(source.data);
const prior = { width: 3, height: 2, data: new Uint8ClampedArray([
  1, 1, 1, 0, 2, 2, 2, 32, 3, 3, 3, 255,
  4, 4, 4, 255, 5, 5, 5, 200, 6, 6, 6, 100,
]) };

// 已有结果只能改变透明度；RGB 回到可用原像素，半透明度不超过源图上限。
const edited = createManualAlpha(source, prior);
assert.deepEqual(Array.from(edited.data), [
  100, 20, 30, 0, 40, 150, 60, 32, 7, 8, 9, 0,
  60, 70, 200, 255, 210, 100, 30, 64, 12, 34, 56, 100,
]);

paintManualAlpha(edited, source, [0.5, 0.5], [0.5, 0.5], 0.4, true);
assert.deepEqual(Array.from(edited.data.slice(0, 4)), [100, 20, 30, 255], '保留笔恢复可用原像素');
paintManualAlpha(edited, source, [1.5, 0.5], [1.5, 0.5], 0.4, true);
assert.equal(edited.data[7], 128, '保留笔不能把半透明边缘膨胀成全不透明');
paintManualAlpha(edited, source, [2.5, 0.5], [2.5, 0.5], 0.4, true);
assert.equal(edited.data[11], 0, '保留笔不能凭空恢复源图不存在的像素');

const deleted = createManualAlpha(source);
paintManualAlpha(deleted, source, [0.5, 0.5], [0.5, 0.5], 0.4, false);
assert.deepEqual(Array.from(deleted.data), [
  100, 20, 30, 0, 40, 150, 60, 128, 7, 8, 9, 0,
  60, 70, 200, 255, 210, 100, 30, 64, 12, 34, 56, 200,
], '删除笔只清透明度，不改颜色或相邻像素');
paintManualAlpha(deleted, source, [0.5, 0.5], [0.5, 0.5], 0.4, true);
assert.deepEqual(deleted.data, snapshot, '同一手绘会话删除后可恢复原像素');

const continuous = createManualAlpha(source);
paintManualAlpha(continuous, source, [0.5, 1.5], [2.5, 1.5], 0.4, false);
assert.deepEqual(Array.from(continuous.data), [
  100, 20, 30, 255, 40, 150, 60, 128, 7, 8, 9, 0,
  60, 70, 200, 0, 210, 100, 30, 0, 12, 34, 56, 0,
], '快速拖动笔刷时中间像素不能漏画');

const clipped = createManualAlpha(source);
paintManualAlpha(clipped, source, [-5, 0.5], [0.5, 0.5], 0.4, false);
assert.equal(clipped.data[3], 0);
assert.equal(clipped.data[7], 128, '画外笔刷需裁切，不能误改同排其它像素');
assert.equal(clipped.data.length, 24);
assert.deepEqual(source.data, snapshot, '手绘不得破坏恢复用的原像素');
assert.throws(() => createManualAlpha(source, { width: 1, height: 1, data: new Uint8ClampedArray(4) }), /尺寸/);
assert.throws(() => paintManualAlpha(clipped, source, [NaN, 0], [0, 0], 1, false), /笔刷/);
console.log('通过：直接手绘蒙版原 RGB、半透明边缘、删除与恢复、源 Alpha 上限、连续拖动和越界保护。');
