import assert from 'node:assert/strict';
import { getBezierPath, Position } from '@xyflow/react';
import { EDGE_CUT_BUTTON_SIZE, findVisibleEdgeCutPosition, findVisibleEdgeCutPositions } from '../../src/modules/canvas/edgeCutPlacement.ts';

const edge = (sourceX, sourceY, targetX, targetY, sourcePosition = Position.Right, targetPosition = Position.Left) => {
  const [path, x, y] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  return { path, preferred: { x, y } };
};

const clearOf = (point, rectangle) => {
  const gap = EDGE_CUT_BUTTON_SIZE / 2; // 28px 可见按钮的一半
  return point.x < rectangle.x - gap || point.x > rectangle.x + rectangle.width + gap
    || point.y < rectangle.y - gap || point.y > rectangle.y + rectangle.height + gap;
};

{
  const { path, preferred } = edge(0, 0, 600, 0);
  assert.deepEqual(findVisibleEdgeCutPosition(path, preferred, []), preferred, '无遮挡时保留原中点');
  assert.deepEqual(findVisibleEdgeCutPositions(path, preferred, []), [preferred], '无遮挡时只有一个中间剪刀');

  const middle = { x: 250, y: -35, width: 100, height: 70 };
  const endpoints = [
    { x: -50, y: -35, width: 50, height: 70 },
    { x: 600, y: -35, width: 50, height: 70 },
  ];
  const moved = findVisibleEdgeCutPosition(path, preferred, [...endpoints, middle]);
  assert.ok(moved && moved.x > 0 && moved.x < 600, '按钮仍应在两端之间的连线上');
  assert.equal(moved.y, 0, '水平连线上的按钮不应漂到线外');
  assert.ok([...endpoints, middle].every((rect) => clearOf(moved, rect)), '完整热区应避开所有节点');
  const bothSides = findVisibleEdgeCutPositions(path, preferred, [...endpoints, middle]);
  assert.equal(bothSides.length, 2, '中间一个节点应让其左右两段线各有剪刀');
  assert.ok(bothSides[0].x < middle.x && bothSides[1].x > middle.x + middle.width);
  assert.ok(bothSides.every((point) => [...endpoints, middle].every((rect) => clearOf(point, rect))));

  const second = { x: 100, y: -35, width: 80, height: 70 };
  const multi = findVisibleEdgeCutPosition(path, preferred, [...endpoints, second, middle]);
  assert.ok(multi && [...endpoints, second, middle].every((rect) => clearOf(multi, rect)), '多个遮挡节点时仍有可点击的可见线段');
  assert.equal(findVisibleEdgeCutPositions(path, preferred, [...endpoints, second, middle]).length, 3, '两个中间节点形成三段可见线，每段各有剪刀');

  const shortGap = { ...middle, x: second.x + second.width + 27 };
  assert.equal(findVisibleEdgeCutPositions(path, preferred, [...endpoints, second, shortGap]).length, 2, '27px 间隙短于 28px 按钮，不放剪刀');
  const enoughGap = { ...middle, x: second.x + second.width + 29 };
  assert.equal(findVisibleEdgeCutPositions(path, preferred, [...endpoints, second, enoughGap]).length, 3, '29px 间隙能放下 28px 按钮，不能被采样漏掉');

  const blockers = [70, 170, 270, 370].map((x) => ({ x, y: -35, width: 40, height: 70 }));
  assert.equal(findVisibleEdgeCutPositions(path, preferred, [...endpoints, ...blockers]).length, 5, '多个中间节点使每个足够宽的露线段都有剪刀');

  assert.equal(
    findVisibleEdgeCutPosition(path, preferred, [{ x: -30, y: -50, width: 660, height: 100 }]),
    null,
    '整条线被覆盖时隐藏剪断按钮',
  );
  assert.deepEqual(findVisibleEdgeCutPositions(path, preferred, [{ x: -30, y: -50, width: 660, height: 100 }]), []);
}

{
  const { path, preferred } = edge(0, 0, 550, 260);
  const blocker = { x: preferred.x - 55, y: preferred.y - 55, width: 110, height: 110 };
  const point = findVisibleEdgeCutPosition(path, preferred, [blocker]);
  assert.ok(point && clearOf(point, blocker), '弯曲连线的按钮应避开中间节点');
  assert.notDeepEqual(point, preferred, '弯曲连线不能继续使用被挡住的中点');
  const curved = findVisibleEdgeCutPositions(path, preferred, [blocker]);
  assert.ok(curved.length >= 2 && curved.every((p) => clearOf(p, blocker)), '弯曲连线的每段安全间隙都可放剪刀');
}

// 多个节点任意重叠时，以水平直线上的真实露线长度独立核对每段的按钮数量。
{
  const { path, preferred } = edge(0, 0, 600, 0);
  let seed = 137;
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  for (let trial = 0; trial < 160; trial++) {
    const rects = [{ x: -50, y: -35, width: 50, height: 70 }, { x: 600, y: -35, width: 50, height: 70 }];
    for (let i = 0, count = 1 + Math.floor(random() * 6); i < count; i++) {
      rects.push({ x: 10 + random() * 540, y: -35, width: 10 + random() * 70, height: 70 });
    }
    const ranges = rects.map((rect) => [Math.max(0, rect.x), Math.min(600, rect.x + rect.width)]).sort((a, b) => a[0] - b[0]);
    let cursor = 0, expected = 0;
    for (const [start, end] of ranges) {
      if (start - cursor > EDGE_CUT_BUTTON_SIZE) expected++;
      cursor = Math.max(cursor, end);
    }
    if (600 - cursor > EDGE_CUT_BUTTON_SIZE) expected++;
    const points = findVisibleEdgeCutPositions(path, preferred, rects);
    assert.equal(points.length, expected, `第 ${trial + 1} 组随机遮挡应逐段放置`);
    assert.ok(points.every((point) => rects.every((rect) => clearOf(point, rect))), `第 ${trial + 1} 组剪刀不能压到节点`);
  }
}

console.log('连线按钮可见位置：无遮挡、单/多节点、27/29px 临界间隙、完全遮挡、曲线连接均通过');
