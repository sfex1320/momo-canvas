/** 浏览器预览的持久化后端；桌面版仍由 persist.ts 使用原生 store。 */
const DB_NAME = "momo-preview";
const STORE_NAME = "json";
let database: Promise<IDBDatabase | null> | undefined;
const quotaNotified = new Set<string>();
let notifyQuota: (() => void) | undefined;

/** UI 初始化时注册；持久化模块不反向加载各 store，兼容纯 Node 的保存桩。 */
export function configureBrowserStorageNotifications(notify: () => void): void { notifyQuota = notify; }

function openDatabase(): Promise<IDBDatabase | null> {
  if (!database) database = new Promise((resolve) => {
    let unavailable = false;
    const fallback = () => { unavailable = true; resolve(null); };
    try {
      if (typeof indexedDB === "undefined") { fallback(); return; }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => { request.result.createObjectStore(STORE_NAME); };
      request.onerror = fallback;
      request.onblocked = fallback;
      request.onsuccess = () => {
        const db = request.result;
        // blocked 后若稍晚才打开成功，本会话已采用兜底，不再留下闲置连接。
        if (unavailable) { db.close(); return; }
        db.onversionchange = () => { db.close(); database = undefined; };
        resolve(db);
      };
    } catch { fallback(); }
  });
  return database;
}

function transactionValue<T>(db: IDBDatabase, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    let request: IDBRequest<T>;
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error ?? new DOMException("浏览器存储事务已中止", "AbortError"));
    try { request = run(tx.objectStore(STORE_NAME)); }
    catch (error) { tx.abort(); reject(error); }
  });
}

/** 在同一个读写事务内确认键仍为空，避免迁移的旧值盖掉并发保存的新值。 */
function migrateValue(db: IDBDatabase, key: string, value: unknown): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite"), store = tx.objectStore(STORE_NAME);
    let result = value, writeError: unknown;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(writeError ?? tx.error ?? new DOMException("旧数据迁移已中止", "AbortError"));
    const request = store.get(key);
    request.onsuccess = () => {
      if (request.result !== undefined) { result = request.result; return; }
      try { store.put(value, key); }
      catch (error) { writeError = error; tx.abort(); }
    };
  });
}

export async function loadBrowserJSON<T>(file: string, key: string): Promise<T | null> {
  const storageKey = `momo:${file}:${key}`, db = typeof indexedDB === "undefined" ? null : await openDatabase();
  if (db) {
    // 读取失败直接抛给 loadJSONChecked，不能伪装成「没存过」。
    const value = await transactionValue(db, "readonly", store => store.get(storageKey));
    if (value !== undefined) return value as T | null;
  }
  const raw = localStorage.getItem(storageKey);
  const value = raw ? JSON.parse(raw) as T : null;
  if (db && raw) {
    try {
      const migrated = await migrateValue(db, storageKey, value);
      // 只在提交成功后清理，且不删除迁移过程中被旧页面改写的键。
      if (localStorage.getItem(storageKey) === raw) localStorage.removeItem(storageKey);
      return migrated as T | null;
    } catch (error) { console.warn("[persist] legacy migration failed", file, key, error); }
  }
  return value;
}

function isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const {name, code} = error as {name?: string; code?: number};
  return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED" || code === 22 || code === 1014;
}

export async function saveBrowserJSON(file: string, key: string, value: unknown): Promise<void> {
  const storageKey = `momo:${file}:${key}`;
  try {
    // Node / 旧浏览器桩没有 IndexedDB 时保持原来的同步写入时点。
    const db = typeof indexedDB === "undefined" ? null : await openDatabase();
    if (db) await transactionValue(db, "readwrite", store => {
      try { return store.put(value, storageKey); }
      catch (error) {
        if ((error as {name?: string} | null)?.name !== "DataCloneError") throw error;
        // 函数等无法结构化克隆时退回旧存储的 JSON 语义，丢弃不可序列化字段。
        return store.put(JSON.parse(JSON.stringify(value)), storageKey);
      }
    });
    else localStorage.setItem(storageKey, JSON.stringify(value));
    quotaNotified.delete(storageKey);
  } catch (error) {
    if (isQuotaError(error) && !quotaNotified.has(storageKey)) {
      quotaNotified.add(storageKey);
      try {
        notifyQuota?.();
      } catch (notifyError) { console.warn("[persist] quota notification failed", notifyError); }
    }
    throw error;
  }
}

export type BrowserStorageStatus = { backend: "IndexedDB" | "localStorage"; usage?: number };

/** usage 是浏览器给出的当前站点估算，不当作单个画布的精确大小。 */
export async function getBrowserStorageStatus(): Promise<BrowserStorageStatus> {
  const status: BrowserStorageStatus = {backend: await openDatabase() ? "IndexedDB" : "localStorage"};
  try {
    const estimate = await navigator.storage?.estimate?.();
    if (typeof estimate?.usage === "number" && Number.isFinite(estimate.usage)) status.usage = estimate.usage;
  } catch { /* 估算不可用时仍显示实际后端。 */ }
  return status;
}
