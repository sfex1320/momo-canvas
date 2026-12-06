import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const port = Number(process.argv[2] ?? 14641);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("请指定有效的本机预览端口");
const cache = fileURLToPath(new URL(`../work/build-cache/momo-workbench/preview-${port}/`, import.meta.url));
await mkdir(cache, { recursive: true });
Object.assign(process.env, {
  TEMP: cache, TMP: cache, TMPDIR: cache,
  VITE_MOMO_WORKBENCH: "1",
  VITE_APP_MODE: "desktop",
  VITE_CLOUD_API_BASE_URL: "",
});

const { createServer } = await import("vite");
const server = await createServer({
  root,
  cacheDir: cache,
  server: { host: "127.0.0.1", port, strictPort: true, hmr: false, open: false },
});
await server.listen();
server.printUrls();
