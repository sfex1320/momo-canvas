import { sha256Hex } from "../core/vectorRebuild/hash";
import { isWebCloudApp } from "./env";
import { requireCloudSpace, useCloudSession } from "./cloudSession";

export const MAX_DIRECTORY_SOURCE_BYTES = 128 * 1024 * 1024;

export async function fingerprintDirectorySource(relativePath: string, bytes: Uint8Array) {
  if (!relativePath || relativePath.length > 2048 || /[\\:\u0000-\u001f]/u.test(relativePath)
    || relativePath.split("/").some(segment => !segment || segment === "." || segment === "..")) {
    throw Error("目录相对路径无效");
  }
  if (!bytes.length || bytes.length > MAX_DIRECTORY_SOURCE_BYTES) throw Error("目录原件为空或超过 128 MiB");
  return { relativePath, sha256: await sha256Hex(bytes) };
}

type ReadableDirectory = FileSystemDirectoryHandle & {
  values(): AsyncIterableIterator<FileSystemDirectoryHandle | FileSystemFileHandle>;
  queryPermission(options: { mode: "read" }): Promise<PermissionState>;
  requestPermission(options: { mode: "read" }): Promise<PermissionState>;
};
type DirectoryPicker = (options: { mode: "read" }) => Promise<ReadableDirectory>;
export type DirectoryEntry = { relativePath: string; file: File };
export type DirectoryBinding = { id: string; handle: ReadableDirectory };

export function directoryPicker(): DirectoryPicker | undefined {
  const picker = (window as Window & { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker;
  return typeof picker === "function" ? picker.bind(window) : undefined;
}

export function directoryAccessKey(boardId: string): string {
  if (!isWebCloudApp) return JSON.stringify(["desktop", boardId]);
  return JSON.stringify(["nas", useCloudSession.getState().user?.id, requireCloudSpace(), boardId]);
}

function directoryDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("momo-directory-sources", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("folders");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function directoryBindings(value: DirectoryBinding[] | ReadableDirectory | undefined): DirectoryBinding[] {
  if (Array.isArray(value)) return value;
  return value?.kind === "directory" ? [{ id: "legacy", handle: value }] : [];
}

export async function loadDirectories(key: string): Promise<DirectoryBinding[]> {
  const db = await directoryDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction("folders").objectStore("folders").get(key);
      request.onsuccess = () => resolve(directoryBindings(request.result));
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

export async function changeDirectory(key: string, binding: DirectoryBinding | string): Promise<DirectoryBinding[]> {
  const db = await directoryDatabase();
  try {
    return await new Promise<DirectoryBinding[]>((resolve, reject) => {
      const tx = db.transaction("folders", "readwrite");
      const store = tx.objectStore("folders");
      const request = store.get(key);
      let next: DirectoryBinding[] = [];
      request.onsuccess = () => {
        const saved = directoryBindings(request.result);
        next = typeof binding === "string" ? saved.filter(item => item.id !== binding)
          : [...saved.filter(item => item.id !== binding.id), binding];
        if (next.length) store.put(next, key);
        else store.delete(key);
      };
      tx.oncomplete = () => resolve(next);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export async function scanDirectory(root: ReadableDirectory): Promise<DirectoryEntry[]> {
  const entries: DirectoryEntry[] = [];
  async function visit(directory: ReadableDirectory, relative: string) {
    for await (const child of directory.values()) {
      if (entries.length >= 2000) break;
      const path = relative + "/" + child.name;
      if (child.kind === "directory") await visit(child as ReadableDirectory, path);
      else entries.push({ relativePath: path, file: await (child as FileSystemFileHandle).getFile() });
    }
  }
  await visit(root, root.name);
  return entries;
}
