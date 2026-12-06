// 分镜时长与时间码（纯模块，不依赖 store）。
//
// 单镜时长的来源依次为：有限正数的 durationSec → 旧分镜 time 文本里的时间范围 → 项目默认时长
//（默认时长本身无效时为 5 秒）。时长与连续时间码一律按整数毫秒计算，单镜最短 1 毫秒、最长 300 秒。

/** 可带时长信息的镜头：旧分镜只有 time 文本范围，新分镜另有 durationSec。 */
type TimedShot = { time?: string; durationSec?: number };

/** 单镜时长上限：300 秒（毫秒）。 */
const MAX_SHOT_MS = 300000;
/** 单镜时长下限：1 毫秒。 */
const MIN_SHOT_MS = 1;
/** 项目默认时长也无效时的兜底时长（秒）。 */
const HARD_DEFAULT_SEC = 5;

/**
 * 旧分镜的时间范围：起止两个秒数，单位（秒 / s）可省略，
 * 分隔符为半角连字符「-」、短破折号「–」或长破折号「—」。
 */
const LEGACY_RANGE_RE = /^(\d*\.?\d+)\s*(?:秒|s)?\s*[-–—]\s*(\d*\.?\d+)\s*(?:秒|s)?$/i;

/** 有限正数才当作有效时长（秒），其余返回 null。 */
function positiveSec(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/** 从旧分镜的 time 文本范围求时长（秒）；不是时间范围、数值无效或时长不为正时返回 null。 */
function legacyRangeSec(time: unknown): number | null {
  if (typeof time !== "string") return null;
  const match = LEGACY_RANGE_RE.exec(time.trim());
  if (!match) return null;
  const sec = Number(match[2]) - Number(match[1]);
  return Number.isFinite(sec) && sec > 0 ? sec : null;
}

/** 秒折成整数毫秒，并夹到单镜上下限之内。 */
function toShotMs(sec: number): number {
  return Math.min(MAX_SHOT_MS, Math.max(MIN_SHOT_MS, Math.round(sec * 1000)));
}

/** 单镜时长（整数毫秒）：durationSec → time 时间范围 → 项目默认时长 → 5 秒。 */
function shotDurationMs(shot: TimedShot | null | undefined, fallback?: number): number {
  const sec =
    positiveSec(shot?.durationSec) ?? legacyRangeSec(shot?.time) ?? positiveSec(fallback) ?? HARD_DEFAULT_SEC;
  return toShotMs(sec);
}

/** 毫秒写成秒，不带多余的末尾 0（9000 → 9，6750 → 6.75，2501 → 2.501）。 */
function formatSeconds(ms: number): string {
  const whole = Math.floor(ms / 1000);
  const frac = String(ms % 1000).padStart(3, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : String(whole);
}

/**
 * 单镜时长（秒）。优先取有限正数的 durationSec，其次从旧分镜的 time 时间范围恢复，
 * 都没有时用项目默认时长 fallback（本身无效则为 5 秒）。
 * 结果按整数毫秒取整，单镜最短 1 毫秒、最长 300 秒。
 */
export function storyboardDuration(shot: TimedShot, fallback?: number): number {
  return shotDurationMs(shot, fallback) / 1000;
}

/**
 * 按数组顺序为各镜补上时长，并从 0 秒起连续重排时间码（time 形如「0-6.75秒」）。
 * 返回新对象并保留其余字段，不改动入参；已带 durationSec 的镜头再次调用结果不变。
 */
export function timeStoryboardShots<T extends TimedShot>(items: readonly T[], fallback?: number): Array<T & { time: string; durationSec: number }> {
  let cursorMs = 0;
  return items.map((item) => {
    const startMs = cursorMs;
    const durationMs = shotDurationMs(item, fallback);
    cursorMs += durationMs;
    return {
      ...item,
      time: `${formatSeconds(startMs)}-${formatSeconds(cursorMs)}秒`,
      durationSec: durationMs / 1000,
    };
  });
}
