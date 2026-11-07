/**
 * 画布大数据外置存储 — 巨型 dataURL（4K 图等）不再内联进 boards.json。
 * 持久化时把超过阈值的 data: 字符串替换为 momoblob:<hash> 引用、内容写入
 * AppData/blobs/<hash>.txt；载入时回填。否则画布每次改动（拖动/打字都会触发
 * 防抖保存）都要全量序列化几十 MB JSON 再走 IPC 落盘，主线程反复被卡——
 * 这就是「放入 4K 图后整个画布开始抖动/掉帧」的根源。
 * 浏览器预览模式不外置（localStorage 保持原状）。
 */
import { isTauri } from "./utils";

/** 超过该字符数的 data: 字符串才外置（≈150KB 文件） */
const BIG = 200_000;
const REF_PREFIX = "momoblob:";

/** 两份索引共用字符预算；保守按各自持有的原文长度计费（同文双索引计两份）。 */
const BLOB_CACHE_CHAR_BUDGET = 256 * 1024 * 1024;
type CacheEntry = { map: Map<string, CacheEntry>; key: string; value: string; chars: number };
const hashCache = new Map<string, CacheEntry>();
const contentCache = new Map<string, CacheEntry>();
const cacheLRU = new Set<CacheEntry>();
let cacheChars = 0;
function cached(map: Map<string, CacheEntry>, key: string): string | undefined {
  const entry = map.get(key);
  if (!entry) return undefined;
  cacheLRU.delete(entry); cacheLRU.add(entry);
  return entry.value;
}
function cache(map: Map<string, CacheEntry>, key: string, value: string, chars: number): void {
  const old = map.get(key);
  if (old) { cacheLRU.delete(old); cacheChars -= old.chars; map.delete(key); }
  if (chars > BLOB_CACHE_CHAR_BUDGET) return;
  const entry = { map, key, value, chars };
  map.set(key, entry); cacheLRU.add(entry); cacheChars += chars;
  while (cacheChars > BLOB_CACHE_CHAR_BUDGET) {
    const first = cacheLRU.values().next().value!;
    cacheLRU.delete(first); first.map.delete(first.key); cacheChars -= first.chars;
  }
}
/** 本会话已确认写到磁盘的 hash */
const written = new Set<string>();
const writing = new Map<string, Promise<void>>();

let dirCache: string | null = null;
async function blobsDir(): Promise<string> {
  if (dirCache) return dirCache;
  const { appDataDir, join } = await import("@tauri-apps/api/path");
  const { mkdir, exists } = await import("@tauri-apps/plugin-fs");
  const dir = await join(await appDataDir(), "blobs");
  if (!(await exists(dir))) await mkdir(dir, { recursive: true });
  dirCache = dir;
  return dir;
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

async function ensureWritten(hash: string, content: string): Promise<void> {
  if (written.has(hash)) return;
  let pending = writing.get(hash);
  if (!pending) {
    pending = (async () => {
      const { writeTextFile, exists } = await import("@tauri-apps/plugin-fs");
      const { join } = await import("@tauri-apps/api/path");
      const path = await join(await blobsDir(), `${hash}.txt`);
      if (!(await exists(path))) await writeTextFile(path, content);
      written.add(hash);
      cache(contentCache, hash, content, content.length);
    })();
    writing.set(hash, pending);
  }
  try { await pending; } finally { if (writing.get(hash) === pending) writing.delete(hash); }
}

async function readBlob(hash: string): Promise<string | undefined> {
  const hit = cached(contentCache, hash);
  if (hit !== undefined) return hit;
  try {
    const { readTextFile } = await import("@tauri-apps/plugin-fs");
    const { join } = await import("@tauri-apps/api/path");
    const content = await readTextFile(await join(await blobsDir(), `${hash}.txt`));
    cache(contentCache, hash, content, content.length);
    written.add(hash);
    return content;
  } catch {
    return undefined; // 文件丢失：对应图片显示为空，不炸画布
  }
}

/** 深走结构：字符串命中条件时经 fn 替换（异步），其余原样拷贝 */
async function walk(v: unknown, fn: (s: string) => Promise<unknown>, textConversion=false): Promise<unknown> {
  if (typeof v === "string") return fn(v);
  if (Array.isArray(v)) {
    const out = new Array(v.length);
    for (let i = 0; i < v.length; i++) out[i] = await walk(v[i], fn);
    return out;
  }
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) {
      if(textConversion&&k==='rendered')continue;
      out[k] = await walk(val, fn, k==='textConversion');
    }
    return out;
  }
  return v;
}

type BlobSnapshot = { value: unknown; pending: { content: string; put: (ref: string) => void }[]; children: BlobSnapshot[]; done?: Promise<unknown>; publish?: () => void };
const boardSnapshots = new WeakMap<object, BlobSnapshot>();

/** 当刻同步复制容器；未知大字符串留占位，异步阶段只读待办，不再读源状态。 */
function capture(v: unknown, root = false, captured = new WeakMap<object, BlobSnapshot>()): BlobSnapshot {
  const snapshot: BlobSnapshot = { value: undefined, pending: [], children: [] };
  const copy = (value: unknown, put: (v: unknown) => void, top = false, boards = false, textConversion = false): void => {
    if (typeof value === "string") {
      if (!isTauri || value.length < BIG || !value.startsWith("data:")) { put(value); return; }
      const hash = cached(hashCache, value);
      if (hash && written.has(hash)) { put(REF_PREFIX + hash); return; }
      put(undefined);
      snapshot.pending.push({ content: value, put });
      return;
    }
    if (Array.isArray(value)) {
      const out = new Array(value.length); put(out);
      for (let i = 0; i < value.length; i++) copy(value[i], v => { out[i] = v; });
    } else if (value && typeof value === "object") {
      const out: Record<string, unknown> = {}; put(out);
      for (const [key, val] of Object.entries(value)) {
        if(textConversion&&key==='rendered')continue;
        if (boards && val && typeof val === "object") {
          let child = boardSnapshots.get(val) ?? captured.get(val);
          if (!child) {
            const ready = capture(val, false, captured); child = ready; captured.set(val, ready);
            // 跨保存只复用成功结果，避免旧失败 Promise 连带拒绝已排队的 strict 快照。
            ready.publish = () => { boardSnapshots.set(val, ready); };
          }
          out[key] = child.value; snapshot.children.push(child);
        } else copy(val, v => { out[key] = v; }, false, top && (key === "boards" || key === "archived"), key === "textConversion");
      }
    } else put(value);
  };
  copy(v, value => { snapshot.value = value; }, root);
  return snapshot;
}

function finish(snapshot: BlobSnapshot): Promise<unknown> {
  return snapshot.done ??= (async () => {
    // 先让调用方完成状态发布与序号更新，再开始编码/hash/写盘。
    await Promise.resolve();
    try {
      for (const child of snapshot.children) await finish(child);
      for (const item of snapshot.pending) {
        let hash = cached(hashCache, item.content);
        if (!hash) { hash = await sha256Hex(item.content); cache(hashCache, item.content, hash, item.content.length); }
        await ensureWritten(hash, item.content);
        item.put(REF_PREFIX + hash);
      }
      snapshot.publish?.();
      return snapshot.value;
    } finally { snapshot.pending = []; snapshot.children = []; snapshot.publish = undefined; }
  })();
}

/** 保存前同步隔离、异步落盘；同引用的不可变画布直接复用外置树。浏览器仅复制容器。 */
export async function externalizeBoards<T>(shape: T, ready?: () => Promise<void>): Promise<T> {
  const snapshot = capture(shape, true);
  await ready?.();
  return await finish(snapshot) as T;
}

/** 载入后调用：momoblob 引用 → 原文（文件缺失回填 undefined） */
export async function hydrateBoards<T>(shape: T): Promise<T> {
  if (!isTauri) return await walk(shape, async s=>s) as T;
  return (await walk(shape, async (s) => {
    if (!s.startsWith(REF_PREFIX)) return s;
    const content = await readBlob(s.slice(REF_PREFIX.length));
    if (content !== undefined) cache(hashCache, content, s.slice(REF_PREFIX.length), content.length);
    return content;
  })) as T;
}

/* ---------------- 内存 map 版（.momoflow 分享包用：不落盘，内容收进 payload.assets） ----------------
   与磁盘版同前缀同 hash：导出时把节点 data 里的大 data: 替换成 momoblob:<hash>、内容进 map；
   导入时从 map 回填。复刻 externalizeBoards/hydrateBoards 的 walk 逻辑，只是目标是 JSON 内嵌而非磁盘文件。 */

/** 把结构里的大 data: 字符串替换成 momoblob:<hash>，内容收进 assets map；返回脱壳后的结构与 assets */
export async function externalizeToMap<T>(shape: T, assets: Map<string, string>): Promise<T> {
  return (await walk(shape, async (s) => {
    if (s.length < BIG || !s.startsWith("data:")) return s;
    let hash = cached(hashCache, s);
    if (!hash) {
      hash = await sha256Hex(s);
      cache(hashCache, s, hash, s.length);
    }
    assets.set(hash, s);
    return REF_PREFIX + hash;
  })) as T;
}

/** 把结构里的 momoblob:<hash> 用 assets map 回填成原文；map 里没有则保留引用（导入端宽容跳过） */
export async function hydrateFromMap<T>(shape: T, assets: Record<string, string>): Promise<T> {
  return (await walk(shape, async (s) => {
    if (!s.startsWith(REF_PREFIX)) return s;
    const hash = s.slice(REF_PREFIX.length);
    return assets[hash] ?? s;
  })) as T;
}

/** 启动清理：删掉 blobs 目录里已不被 boards.json 引用的文件（画布删图后回收磁盘） */
export async function gcBlobs(shape: unknown): Promise<void> {
  if (!isTauri) return;
  try {
    const used = new Set<string>();
    const scan = (v: unknown) => {
      if (typeof v === "string") {
        if (v.startsWith(REF_PREFIX)) used.add(v.slice(REF_PREFIX.length));
        return;
      }
      if (Array.isArray(v)) for (const x of v) scan(x);
      else if (v && typeof v === "object") for (const x of Object.values(v)) scan(x);
    };
    scan(shape);
    const { readDir, remove } = await import("@tauri-apps/plugin-fs");
    const { join } = await import("@tauri-apps/api/path");
    const dir = await blobsDir();
    for (const ent of await readDir(dir)) {
      if (!ent.isFile || !ent.name.endsWith(".txt")) continue;
      const hash = ent.name.slice(0, -4);
      if (!used.has(hash)) await remove(await join(dir, ent.name));
    }
  } catch (e) {
    console.warn("[blobStore] gc failed", e);
  }
}
