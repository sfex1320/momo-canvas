/**
 * 分镜重排（纯函数，无依赖）：把分镜节点 `nodeId` 的第 `from` 个镜头挪到第 `to` 个槽位。
 *
 * - 时间段标签按槽位留在原位：新第 i 槽的 `time` 仍是原第 i 槽的 `time`，其余字段跟着镜头走；
 *   原本没有 `time` 的槽位也不会凭空多出标签。
 * - 只改这条分镜发出的连线：规范的 `shot-N` 端口改指镜头的新槽位，下游仍引用原来的那个镜头；
 *   其他节点的连线、空端口、写法不规范或超出镜头范围的端口原样保留。
 * - 不改动传入的数组和记录；没受影响的记录保持原引用。
 * - `from`、`to` 不是整数、越界，或两者相同（没有改动）时返回 `undefined`。
 */

/** 分镜记录的最低形状：`time` 是时间段标签，按槽位保留；其余字段随镜头移动。 */
interface StoryboardShotLike {
  time?: unknown;
}

/** 连线的最低形状：只读出发节点与出发端口，其余字段原样带回。 */
interface StoryboardEdgeLike {
  source: string;
  sourceHandle?: string | null;
}

/** 分镜节点每个槽位的输出端口名：`shot-` 加槽位下标。 */
const SHOT_PORT_PATTERN = /^shot-(\d+)$/;

function hasOwn(record: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

/** 下标是否是有效的镜头槽位。 */
function isSlot(index: number, count: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < count;
}

/** 解析规范的 `shot-N` 端口并返回槽位下标；写法不规范或指向不存在的槽位时返回 undefined。 */
function slotOfPort(handle: unknown, count: number): number | undefined {
  if (typeof handle !== "string") return undefined;
  const match = SHOT_PORT_PATTERN.exec(handle);
  if (!match) return undefined;
  const slot = Number(match[1]);
  // 只认规范写法：shot-07、shot-+1 这类不是任何一个槽位的端口名
  if (`shot-${slot}` !== handle || slot >= count) return undefined;
  return slot;
}

/** 把 `shot` 放进 `slotShot` 原来的槽位：沿用该槽位的时间段标签，其余字段不动。 */
function withSlotTime<T extends StoryboardShotLike>(shot: T, slotShot: T): T {
  if (shot === slotShot) return shot;
  const next: T = { ...shot };
  if (hasOwn(slotShot, "time")) next.time = slotShot.time;
  else delete next.time;
  return next;
}

export function reorderStoryboard<TShot extends StoryboardShotLike, TEdge extends StoryboardEdgeLike>(
  nodeId: string,
  shots: readonly TShot[],
  edges: readonly TEdge[],
  from: number,
  to: number,
): { shots: TShot[]; edges: TEdge[] } | undefined {
  const count = shots.length;
  if (!isSlot(from, count) || !isSlot(to, count) || from === to) return undefined;

  // 新槽位 → 原下标：下标序列抽掉 from 后，把 from 插到 to
  const originalOfSlot = shots.map((_, slot) => slot).filter(slot => slot !== from);
  originalOfSlot.splice(to, 0, from);

  // 原下标 → 新槽位
  const slotOfOriginal = new Map<number, number>();
  originalOfSlot.forEach((original, slot) => {
    slotOfOriginal.set(original, slot);
  });

  const nextShots = originalOfSlot.map((original, slot) => withSlotTime(shots[original]!, shots[slot]!));
  const nextEdges = edges.map((edge): TEdge => {
    if (edge.source !== nodeId) return edge;
    const original = slotOfPort(edge.sourceHandle, count);
    const slot = original === undefined ? undefined : slotOfOriginal.get(original);
    if (slot === undefined || slot === original) return edge;
    return { ...edge, sourceHandle: `shot-${slot}` };
  });
  return { shots: nextShots, edges: nextEdges };
}

export function removeStoryboardShot<TShot extends StoryboardShotLike, TEdge extends StoryboardEdgeLike>(
  nodeId: string, shots: readonly TShot[], edges: readonly TEdge[], index: number,
): { shots: TShot[]; edges: TEdge[] } | undefined {
  if (!isSlot(index, shots.length)) return undefined;
  const nextEdges = edges.flatMap((edge): TEdge[] => {
    if (edge.source !== nodeId) return [edge];
    const slot = slotOfPort(edge.sourceHandle, shots.length);
    if (slot === index) return [];
    return slot !== undefined && slot > index ? [{ ...edge, sourceHandle: `shot-${slot - 1}` }] : [edge];
  });
  return { shots: shots.filter((_, slot) => slot !== index), edges: nextEdges };
}
