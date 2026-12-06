const native = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const mode = import.meta.env?.VITE_APP_MODE;
export function cloudApiBaseUrl(): string {
  return (import.meta.env?.VITE_CLOUD_API_BASE_URL ?? "").trim().replace(/\/+$/, "");
}

// 没有云端配置的浏览器仍是免登录的本地预览。
export const APP_MODE: "desktop" | "web" =
  !native && (mode === "web" || (!mode && cloudApiBaseUrl())) ? "web" : "desktop";
export const isDesktopApp = APP_MODE === "desktop";
export const isWebCloudApp = APP_MODE === "web";
export const nativeWorkbenchQaProfile: string | undefined = native && import.meta.env?.DEV
  ? import.meta.env.VITE_MOMO_NATIVE_QA_PROFILE || undefined
  : undefined;

export function getPlatformCapabilities() {
  return {
    authRequired: isWebCloudApp,
    teamWorkspaces: isWebCloudApp,
    managedModels: isWebCloudApp,
    localBridgeRequiredForHeavy: isWebCloudApp,
    nativeDesktopIntegrations: native,
  };
}
