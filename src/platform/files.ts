import { cloudApiBaseUrl, isWebCloudApp } from "./env";
import { requireCloudSpace } from "./cloudSession";

function workspaceUrl(spaceId: string): string {
  if (!isWebCloudApp || requireCloudSpace() !== spaceId) throw Error("当前工作空间已切换，请重新打开素材。");
  return cloudApiBaseUrl() + "/api/workspace/" + encodeURIComponent(spaceId);
}

function blobUrl(hash: string, spaceId: string): string {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(hash)) throw Error("画布文件引用无效。");
  return workspaceUrl(spaceId) + "/blobs/" + hash;
}

async function checkedFetch(url: string, init?: RequestInit): Promise<Response> {
  const result = await fetch(url, { ...init, credentials: "include", redirect: "error" });
  if (result.ok) return result;
  if (result.status === 401 || result.status === 403) throw Error("登录已过期或没有此工作空间的访问权限。");
  if (result.status === 413) throw Error("文件超过工作空间的上传上限。");
  if (result.status === 404) throw Error("工作空间中的文件不存在。");
  throw Error("云端文件读写失败，请检查网络后重试。");
}

export async function putCloudBlob(hash: string, content: string, spaceId = requireCloudSpace()): Promise<void> {
  await checkedFetch(blobUrl(hash, spaceId), { method: "PUT", body: content });
  workspaceUrl(spaceId);
}

export async function getCloudBlob(hash: string, spaceId = requireCloudSpace()): Promise<string> {
  const content = await (await checkedFetch(blobUrl(hash, spaceId))).text();
  workspaceUrl(spaceId);
  return content;
}

/** 只接受本云端的规范资产地址，媒体元素可直接发起 Range 请求。 */
export function resolveCloudAssetUrl(path: string): string | null {
  if (!isWebCloudApp) return null;
  const base = cloudApiBaseUrl();
  const origin = base || globalThis.location?.origin;
  const relative = origin && path.startsWith(origin + "/") ? path.slice(origin.length) : path;
  const match = /^\/api\/workspace\/([^/?#\\]+)\/assets\/([A-Za-z0-9_-]+)$/.exec(relative);
  if (!match) return null;
  try {
    const space = decodeURIComponent(match[1]);
    if (!/^(user|team):[^/\\?#%\s]+$/.test(space)) return null;
    return base + "/api/workspace/" + encodeURIComponent(space) + "/assets/" + match[2];
  } catch {
    return null;
  }
}

export async function uploadCloudAsset(blob: Blob, _filename: string, spaceId = requireCloudSpace()): Promise<string> {
  const response = await checkedFetch(workspaceUrl(spaceId) + "/assets", {
    method: "POST", headers: { "Content-Type": blob.type || "application/octet-stream" }, body: blob,
  });
  const data = await response.json();
  const id: unknown = data?.assetId ?? data?.id;
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]+$/.test(id)) throw Error("云端返回的资产编号无效。");
  workspaceUrl(spaceId);
  return "/api/workspace/" + encodeURIComponent(spaceId) + "/assets/" + id;
}

export async function readCloudAsset(path: string): Promise<Blob> {
  const url = resolveCloudAssetUrl(path);
  if (!url) throw Error("云端资产地址无效。");
  const spaceId = requireCloudSpace();
  if (!url.startsWith(workspaceUrl(spaceId) + "/assets/")) throw Error("素材属于其他工作空间。");
  const result = await (await checkedFetch(url)).blob();
  workspaceUrl(spaceId);
  return result;
}
