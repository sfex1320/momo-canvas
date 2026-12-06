/**
 * 轻量持久化适配层：
 * - Tauri 环境 → tauri-plugin-store（JSON 文件存 AppData）
 * - 纯浏览器预览 → IndexedDB，不可用时 localStorage 兜底
 */
import { isWebCloudApp, nativeWorkbenchQaProfile } from "../platform/env";
import { isTauri } from "./utils";
import { loadBrowserJSON, saveBrowserJSON } from "./browserStorage";

type LazyStoreT = import("@tauri-apps/plugin-store").LazyStore;

const stores = new Map<string, LazyStoreT>();

async function getStore(file: string): Promise<LazyStoreT> {
  let s = stores.get(file);
  if (!s) {
    const { LazyStore } = await import("@tauri-apps/plugin-store");
    const path = nativeWorkbenchQaProfile ? `${nativeWorkbenchQaProfile}/${file}` : file;
    s = new LazyStore(path, { autoSave: false, defaults: {} });
    stores.set(file, s);
  }
  return s;
}

/** 读取结果：区分「文件不存在/没存过」（ok + null）与「读取失败」（!ok）——
 *  后者绝不能当成首次启动处理，否则随后的一次保存会把可能还能抢救的数据整份覆盖 */
export type LoadResult<T> = { ok: true; value: T | null } | { ok: false; reason: string };

/** 冷任务文件读取后立即关闭，释放原生插件中的整份缓存。 */
export async function releaseJSONStore(file: string): Promise<void> {
  const store = stores.get(file);
  if (!store) return;
  await store.close();
  if (stores.get(file) === store) stores.delete(file);
}

export async function loadJSONChecked<T>(file: string, key: string, options?: { fresh?: boolean; release?: boolean }): Promise<LoadResult<T>> {
  try {
    if (isTauri) {
      if (options?.fresh) await releaseJSONStore(file);
      const s = await getStore(file);
      const v = await s.get<T>(key);
      return { ok: true, value: (v as T) ?? null };
    }
    if (isWebCloudApp) return { ok: true, value: await (await import("../platform/storage")).loadCloudJSON<T>(file, key) };
    return { ok: true, value: await loadBrowserJSON<T>(file, key) };
  } catch (e) {
    console.warn("[persist] load failed", file, key, e);
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  } finally {
    if (options?.release) await releaseJSONStore(file);
  }
}

export async function loadJSON<T>(file: string, key: string): Promise<T | null> {
  const r = await loadJSONChecked<T>(file, key);
  return r.ok ? r.value : null;
}

export async function saveJSON(file: string, key: string, value: unknown, options?: { throwOnError: boolean; release?: boolean }): Promise<void> {
  try {
    if (isTauri) {
      const s = await getStore(file);
      await s.set(key, value);
      await s.save();
      return;
    }
    if (isWebCloudApp) return await (await import("../platform/storage")).saveCloudJSON(file, key, value);
    await saveBrowserJSON(file, key, value);
  } catch (e) {
    console.warn("[persist] save failed", file, key, e);
    if (isWebCloudApp || options?.throwOnError) throw e;
  } finally {
    if (options?.release) await releaseJSONStore(file);
  }
}
