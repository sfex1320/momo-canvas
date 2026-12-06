import { isWebCloudApp } from "../platform/env";

export interface UiDisplayPrefs {
  uiScale: number;
  iconSize: "sm" | "md" | "lg";
  density: "compact" | "comfortable" | "spacious";
}

export const UI_SCALES = isWebCloudApp
  ? [0.75, 0.85, 0.9, 1, 1.1, 1.2, 1.35]
  : [0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.25, 1.3];

export const DEFAULT_UI_DISPLAY: UiDisplayPrefs = isWebCloudApp
  ? { uiScale: 1, iconSize: "md", density: "compact" }
  : { uiScale: 1, iconSize: "md", density: "comfortable" };

const baseKey = isWebCloudApp ? "momo.ui.display.v4" : "momo.ui.display.v1";
let activeAccountId: string | null = null;
let current = DEFAULT_UI_DISPLAY;

function storageKey() {
  if (!isWebCloudApp) return baseKey;
  return activeAccountId ? `${baseKey}:${activeAccountId}` : `${baseKey}:guest`;
}

function normalize(value: Partial<UiDisplayPrefs> | null): UiDisplayPrefs {
  return {
    uiScale: value?.uiScale && UI_SCALES.includes(value.uiScale) ? value.uiScale : DEFAULT_UI_DISPLAY.uiScale,
    iconSize: value?.iconSize === "md" || value?.iconSize === "sm" || value?.iconSize === "lg" ? value.iconSize : DEFAULT_UI_DISPLAY.iconSize,
    density: value?.density === "comfortable" || value?.density === "compact" || value?.density === "spacious" ? value.density : DEFAULT_UI_DISPLAY.density,
  };
}

export function readUiDisplayPrefs() { return current; }

function render(value: UiDisplayPrefs) {
  current = value;
  const root = document.documentElement;
  root.dataset.uiDensity = value.density;
  root.style.setProperty("--ui-scale", String(value.uiScale));
  // 图标小/中/大拉出清晰可感的跨度，调控立即生效
  root.style.setProperty("--ui-icon-scale", String({ sm: 0.78, md: 1, lg: 1.32 }[value.iconSize]));
  window.dispatchEvent(new Event("momo:ui-display"));
}

/** 线上版按登录账号隔离界面缩放与图标大小记忆 */
export function setUiDisplayAccountScope(accountId?: string | null) {
  const next = accountId ? String(accountId) : null;
  if (next === activeAccountId) return;
  activeAccountId = next;
  applyUiDisplayPrefs();
}

export function applyUiDisplayPrefs() {
  try { render(normalize(JSON.parse(localStorage.getItem(storageKey()) ?? "null"))); }
  catch { render(DEFAULT_UI_DISPLAY); }
}

export function setUiDisplayPrefs(change: Partial<UiDisplayPrefs>) {
  const next = normalize({ ...current, ...change });
  try { localStorage.setItem(storageKey(), JSON.stringify(next)); } catch { /* 禁用存储时仍可在当前页面预览。 */ }
  render(next);
  return next;
}

export function subscribeUiDisplayPrefs(listener: () => void) {
  window.addEventListener("momo:ui-display", listener);
  return () => window.removeEventListener("momo:ui-display", listener);
}

export function syncUiDisplayPrefs(event: StorageEvent) {
  if (event.storageArea === localStorage && (!event.key || event.key === storageKey())) applyUiDisplayPrefs();
}
