import { themeCursorDeclaration } from "./src/core/cursorTheme";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [react()],
  // 首次依赖扫描只取软件入口，避免历史验收页与隔离副本拖慢原生冷启动。
  // 其他开发页仍可按需发现依赖，不关闭 Vite 的依赖发现。
  optimizeDeps: { entries: ["index.html"] },
  // 仅替换 CSS 指针外观，保留每个组件原有的交互语义与系统回退。
  css: { postcss: { plugins: [{ postcssPlugin: "momo-cursor-theme", Declaration(decl: { prop: string; value: string }) {
    if (decl.prop === "cursor") decl.value = themeCursorDeclaration(decl.value);
  } }] } },
  build: {
    rollupOptions: { output: { manualChunks(id) {
      if (!id.includes("node_modules")) return;
      if (/\/three\//.test(id)) return "vendor-three";
      if (/\/(react|react-dom|scheduler|zustand|use-sync-external-store)\//.test(id)) return "vendor-react";
      if (/\/@xyflow\//.test(id)) return "vendor-flow";
      if (/\/ag-psd\//.test(id)) return "vendor-psd";
    } } },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  //    注意：本机另一个项目（弹宠）也用 Tauri 默认 1420，MOMO 固定在 14300，两项目可同时开发
  server: {
    port: 14300,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 14301,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**", "**/work/**"],
    },
  },
}));
