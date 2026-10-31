/** 画布坐标中的节点占位矩形。 */
export interface EdgeCutObstacle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface EdgeCutPoint {
  x: number;
  y: number;
}

type Cubic = [EdgeCutPoint, EdgeCutPoint, EdgeCutPoint, EdgeCutPoint];

/** 与 .edge-cut / .edge-cut-btn 的实际宽度一致；可见间隙大于此值即可放下剪刀。 */
export const EDGE_CUT_BUTTON_SIZE = 28;
const EPSILON = 1e-8;

const distance = (a: EdgeCutPoint, b: EdgeCutPoint) => Math.hypot(a.x - b.x, a.y - b.y);

/** React Flow 的 getBezierPath 在当前边类型中生成一段 M… C… 三次贝塞尔曲线。 */
function readCubic(path: string): Cubic | null {
  if (!/^M\s*[-+.\deE,\s]+C\s*[-+.\deE,\s]+$/.test(path)) return null;
  const values = path.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g)?.map(Number);
  if (!values || values.length !== 8 || values.some((value) => !Number.isFinite(value))) return null;
  return [
    { x: values[0], y: values[1] },
    { x: values[2], y: values[3] },
    { x: values[4], y: values[5] },
    { x: values[6], y: values[7] },
  ];
}

function pointOnCubic([a, b, c, d]: Cubic, t: number): EdgeCutPoint {
  const u = 1 - t;
  return {
    x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
    y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y,
  };
}

function blocks(point: EdgeCutPoint, obstacle: EdgeCutObstacle, padding: number): boolean {
  return point.x >= obstacle.x - padding && point.x <= obstacle.x + obstacle.width + padding
    && point.y >= obstacle.y - padding && point.y <= obstacle.y + obstacle.height + padding;
}

/**
 * 求三次贝塞尔单坐标与矩形边界的交点。先按导数极值切成单调段，再二分求根；
 * 比固定间距采样可靠，29px 的可见间隙也不会因为采样点刚好错开而漏掉。
 */
function boundaryRoots(curve: Cubic, axis: "x" | "y", boundary: number): number[] {
  const [p0, p1, p2, p3] = curve.map((point) => point[axis]);
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 3 * p0 - 6 * p1 + 3 * p2;
  const c = -3 * p0 + 3 * p1;
  const d = p0 - boundary;
  const at = (t: number) => ((a * t + b) * t + c) * t + d;
  const stops = [0, 1];
  if (Math.abs(a) < EPSILON) {
    if (Math.abs(b) > EPSILON) stops.push(-c / (2 * b));
  } else {
    const discriminant = b * b - 3 * a * c;
    if (discriminant >= 0) {
      const root = Math.sqrt(discriminant);
      stops.push((-b - root) / (3 * a), (-b + root) / (3 * a));
    }
  }
  const ordered = [...new Set(stops.filter((t) => t >= 0 && t <= 1))].sort((x, y) => x - y);
  const roots: number[] = [];
  for (let i = 0; i < ordered.length - 1; i++) {
    let left = ordered[i], right = ordered[i + 1];
    let fLeft = at(left), fRight = at(right);
    if (Math.abs(fLeft) < EPSILON) roots.push(left);
    if (Math.abs(fRight) < EPSILON) roots.push(right);
    if (fLeft * fRight >= 0) continue;
    for (let step = 0; step < 42; step++) {
      const middle = (left + right) / 2;
      const fMiddle = at(middle);
      if (fLeft * fMiddle <= 0) { right = middle; fRight = fMiddle; }
      else { left = middle; fLeft = fMiddle; }
    }
    roots.push((left + right) / 2);
  }
  return roots.filter((t) => t > EPSILON && t < 1 - EPSILON);
}

type Interval = [number, number];

/** 把每个节点与曲线重叠的参数区间合并。padding 为按钮半宽时，求的是按钮中心不可落入的区间。 */
function blockedIntervals(curve: Cubic, obstacles: readonly EdgeCutObstacle[], padding: number): Interval[] {
  const blocked: Interval[] = [];
  for (const obstacle of obstacles) {
    const left = obstacle.x - padding, right = obstacle.x + obstacle.width + padding;
    const top = obstacle.y - padding, bottom = obstacle.y + obstacle.height + padding;
    const cuts = [0, 1,
      ...boundaryRoots(curve, "x", left), ...boundaryRoots(curve, "x", right),
      ...boundaryRoots(curve, "y", top), ...boundaryRoots(curve, "y", bottom),
    ].sort((a, b) => a - b);
    for (let i = 0; i < cuts.length - 1; i++) {
      const start = cuts[i], end = cuts[i + 1];
      if (end - start <= EPSILON) continue;
      if (blocks(pointOnCubic(curve, (start + end) / 2), obstacle, padding)) blocked.push([start, end]);
    }
  }
  blocked.sort((a, b) => a[0] - b[0]);
  const merged: Interval[] = [];
  for (const interval of blocked) {
    const last = merged[merged.length - 1];
    if (last && interval[0] <= last[1] + EPSILON) last[1] = Math.max(last[1], interval[1]);
    else merged.push([...interval]);
  }
  return merged;
}

function visibleIntervals(blocked: readonly Interval[]): Interval[] {
  const visible: Interval[] = [];
  let start = 0;
  for (const [a, b] of blocked) {
    if (a - start > EPSILON) visible.push([start, a]);
    start = Math.max(start, b);
  }
  if (1 - start > EPSILON) visible.push([start, 1]);
  return visible;
}

/** 用弧长定位区间中点，并返回该段长度。 */
function arcMiddle(curve: Cubic, start: number, end: number, controlLength: number): { point: EdgeCutPoint; length: number } {
  const steps = Math.max(8, Math.min(512, Math.ceil(controlLength * (end - start))));
  const lengths = [0];
  let previous = pointOnCubic(curve, start);
  for (let i = 1; i <= steps; i++) {
    const point = pointOnCubic(curve, start + (end - start) * i / steps);
    lengths.push(lengths[i - 1] + distance(previous, point));
    previous = point;
  }
  const total = lengths[steps];
  const middle = total / 2;
  let index = 0;
  while (index < steps - 1 && lengths[index + 1] < middle) index++;
  const span = lengths[index + 1] - lengths[index];
  const fraction = span > 0 ? (middle - lengths[index]) / span : 0;
  return { point: pointOnCubic(curve, start + (end - start) * (index + fraction) / steps), length: total };
}

/** 每一段露出的线各放一个剪刀；短于按钮宽度的间隙不放。 */
export function findVisibleEdgeCutPositions(
  path: string,
  preferred: EdgeCutPoint,
  obstacles: readonly EdgeCutObstacle[],
  buttonSize = EDGE_CUT_BUTTON_SIZE,
): EdgeCutPoint[] {
  const curve = readCubic(path);
  if (!curve) return obstacles.some((obstacle) => blocks(preferred, obstacle, buttonSize / 2)) ? [] : [preferred];
  const xs = curve.map((point) => point.x);
  const ys = curve.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const nearby = obstacles.filter((obstacle) =>
    obstacle.x - buttonSize / 2 <= maxX && obstacle.x + obstacle.width + buttonSize / 2 >= minX
    && obstacle.y - buttonSize / 2 <= maxY && obstacle.y + obstacle.height + buttonSize / 2 >= minY,
  );
  if (!nearby.length) return [preferred];
  const controlLength = distance(curve[0], curve[1]) + distance(curve[1], curve[2]) + distance(curve[2], curve[3]);
  const raw = visibleIntervals(blockedIntervals(curve, nearby, 0)).map(([start, end]) => ({
    start, end, length: arcMiddle(curve, start, end, controlLength).length,
  }));
  const safe = visibleIntervals(blockedIntervals(curve, nearby, buttonSize / 2));
  return safe.flatMap(([start, end]) => {
    const middle = (start + end) / 2;
    if (!raw.some((segment) => segment.start <= middle && middle <= segment.end && segment.length > buttonSize)) return [];
    const point = arcMiddle(curve, start, end, controlLength).point;
    return nearby.some((obstacle) => blocks(point, obstacle, buttonSize / 2)) ? [] : [point];
  });
}

/** 兼容旧的单位置调用；画布实际使用上面的多位置结果。 */
export function findVisibleEdgeCutPosition(
  path: string,
  preferred: EdgeCutPoint,
  obstacles: readonly EdgeCutObstacle[],
  buttonSize = EDGE_CUT_BUTTON_SIZE,
): EdgeCutPoint | null {
  return findVisibleEdgeCutPositions(path, preferred, obstacles, buttonSize)[0] ?? null;
}
