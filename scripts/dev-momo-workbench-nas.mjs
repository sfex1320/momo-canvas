import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { createApp } from "../apps/nas-server/server.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const dataDir = join(root, "work/build-cache/momo-workbench/nas-preview");
const distName = process.argv[2] ?? "nas-dist";
if (!/^[a-z0-9-]+$/.test(distName)) throw Error("预览构建须位于工作台缓存目录");
const staticDir = join(root, "work/build-cache/momo-workbench", distName);
const port = 14645;
const origin = `http://127.0.0.1:${port}`;
const username = "workbench-test";
const password = "test-password-123";
await readFile(join(staticDir, "index.html"));
await mkdir(dataDir, { recursive: true });
Object.assign(process.env, { TEMP: dataDir, TMP: dataDir, TMPDIR: dataDir });
const adminPasswordPath = join(dataDir, ".preview-admin");
try { await writeFile(adminPasswordPath, randomBytes(24).toString("hex"), { flag: "wx", mode: 0o600 }); }
catch (error) { if (error.code !== "EEXIST") throw error; }
const adminPass = await readFile(adminPasswordPath, "utf8");
const { server } = createApp({ dataDir, staticDir, adminUser: "preview-admin", adminPass, secureCookies: false });
server.listen(port, "127.0.0.1");
await once(server, "listening");

async function request(method, path, body, token) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(origin + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, json: await response.json() };
}

try {
  let account = await request("POST", "/api/auth/login", { username, password });
  if (account.status !== 200) {
    const admin = await request("POST", "/api/auth/login", { username: "preview-admin", password: adminPass });
    if (admin.status !== 200) throw Error("无法初始化隔离预览账号");
    const create = await request("POST", "/api/admin/users", { username, password, personalQuotaLimit: 0 }, admin.json.token);
    if (create.status !== 201) throw Error("无法创建测试账号");
    account = await request("POST", "/api/auth/login", { username, password });
  }
  if (account.status !== 200) throw Error("测试账号无法登录");
  const { token, user } = account.json;
  const key = `/api/workspace/${encodeURIComponent("user:" + user.id)}/store/boards.json/v1`;
  const current = await request("GET", key, undefined, token);
  if (current.status !== 200 && current.status !== 404) throw Error(`测试空间无法读取（${current.status}）`);
  if (current.json.value == null) {
    const file = join(root, "work/agent-runs/momo-workbench/browser/poster-project.json");
    const value = JSON.parse(await readFile(file, "utf8"));
    const saved = await request("PUT", key, { value, expectedRev: current.json.rev ?? 0 }, token);
    if (saved.status !== 200) throw Error("测试海报无法写入");
  }
  console.log(`MOMO NAS 试验版 ${origin}/`);
  console.log(`测试账号 ${username} / ${password}`);
} catch (error) {
  server.closeAllConnections();
  server.close();
  throw error;
}
