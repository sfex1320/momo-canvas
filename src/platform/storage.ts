import { cloudApiBaseUrl } from "./env";
import { checkCloudSnapshot, requireCloudSpace, useCloudSession } from "./cloudSession";

type Rev = number | string;
const revisions = new Map<string, Rev>();
useCloudSession.subscribe((state, previous) => {
  if (state.user !== previous.user || state.activeSpaceId !== previous.activeSpaceId) revisions.clear();
});

function readRevision(value: unknown): Rev {
  if ((typeof value === "number" && Number.isSafeInteger(value) && value >= 0) ||
      (typeof value === "string" && value.length > 0)) return value;
  throw Error("云端未返回有效版本号，请重新载入工作区");
}

function isPersonalSettings(file: string) {
  return file === "settings.json" || file === "settings.backup.json";
}

function isPrivateAssistantHistory(file: string) {
  return file === "assistant-history.json" || file === "codex-history.json"
    || /^(?:assistant|codex)-thread-[A-Za-z0-9_-]{1,128}\.json$/.test(file);
}

// 浏览器没有 DPAPI。旧设置页的明文凭证不能进入通用 JSON 存储。
function settingsReplacer(key: string, value: unknown) {
  if (/^(apiKey|apiToken|password|secret)$/i.test(key) && value) {
    throw Error("云端普通设置不能保存凭证，请通过个人模型配置保存密钥");
  }
  return value;
}

function location(file: string, key: string) {
  const space = requireCloudSpace();
  const user = useCloudSession.getState().user;
  for (const part of [file, key]) {
    if (!part || part === "." || part === "..") throw Error("工作区存储名称无效");
  }
  // 账号设置、转发配置和备份都属于个人，切到团队画布也不能共享。
  const owner = isPersonalSettings(file) || isPrivateAssistantHistory(file) ? "user:" + user!.id : space;
  const url = cloudApiBaseUrl() + "/api/workspace/" + encodeURIComponent(owner) +
    "/store/" + encodeURIComponent(file) + "/" + encodeURIComponent(key);
  const check = () => {
    if (requireCloudSpace() !== space || useCloudSession.getState().user !== user) throw Error("工作区已切换，请重新载入");
  };
  return { url, check };
}

export async function loadCloudJSON<T>(file: string, key: string): Promise<T | null> {
  if (!useCloudSession.getState().initialized) await useCloudSession.getState().bootstrap();
  const { url, check } = location(file, key);
  const response = await fetch(url, { credentials: "include", cache: "no-store", redirect: "error" });
  check();
  if (response.status === 404) { revisions.set(url, 0); return null; }
  if (!response.ok) throw Error("无法读取云端工作区，请检查登录状态和空间权限");
  const record = await response.json();
  check();
  revisions.set(url, readRevision(record.rev));
  return record.value ?? null;
}

export async function saveCloudJSON(file: string, key: string, value: unknown): Promise<void> {
  if (!useCloudSession.getState().initialized) await useCloudSession.getState().bootstrap();
  const { url, check } = location(file, key);
  checkCloudSnapshot(value);
  // 未读过的键只允许创建。不能临时获取最新版本后拿旧的本地内容覆盖。
  const rev = revisions.get(url) ?? 0;
  const response = await fetch(url, {
    method: "PUT", credentials: "include", redirect: "error", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ value, expectedRev: rev, rev }, isPersonalSettings(file) ? settingsReplacer : undefined),
  });
  check();
  if (response.status === 409) throw Error("保存冲突：云端内容已被修改，请重新载入并合并改动");
  if (!response.ok) throw Error("云端保存失败，请检查登录状态和工作区权限");
  const record = await response.json();
  check();
  revisions.set(url, readRevision(record.rev));
}
