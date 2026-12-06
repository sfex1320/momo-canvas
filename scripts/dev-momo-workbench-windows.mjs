import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, createReadStream, existsSync } from "node:fs";
import { copyFile, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const cache = join(root, "work/build-cache/momo-workbench");
const target = join(cache, "desktop-rust");
const ports = { app: 14649, verification: 14647 };
const appUrl = `http://127.0.0.1:${ports.app}`;
const isolatedId = "site.jinpengi.momo.workbench.qa";
const buildOnly = process.argv.includes("--build-only");
const rebuild = buildOnly || process.argv.includes("--build");
const verify = process.argv.includes("--verify");
const devMode = verify || process.argv.includes("--dev");
const profileName = verify ? process.env.MOMO_WORKBENCH_VERIFY_PROFILE : "preview";

function run(file, args, options) {
  const child = spawn(file, args, options);
  const finished = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(Error(`${file} 已退出（${code ?? signal}）`));
    });
  });
  return { child, finished };
}

async function digest(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

try {
  if (process.platform !== "win32") throw Error("此入口需要 Windows 和 WebView2");
  if (!profileName || (verify && !/^verify-[a-z0-9-]+$/.test(profileName))) throw Error("验证实例需要独立的 verify-* 配置目录");
  const nativeRoot = join(cache, "native-qa");
  const profile = join(nativeRoot, profileName);
  const temporary = join(profile, "tmp");
  const exports = join(profile, "exports");
  const samples = join(profile, "sample-assets");
  await mkdir(profile, { recursive: true });
  if (relative(await realpath(root), await realpath(profile)) !== join("work", "build-cache", "momo-workbench", "native-qa", profileName)) {
    throw Error("试验数据目录必须位于工作树内");
  }
  await Promise.all([temporary, exports, samples].map(dir => mkdir(dir, { recursive: true })));
  Object.assign(process.env, { TEMP: temporary, TMP: temporary, TMPDIR: temporary });

  const binary = join(target, "debug", "momo-canvas.exe");
  const buildStamp = join(nativeRoot, "preview-build.json");
  const stamp = await readFile(buildStamp, "utf8").then(JSON.parse).catch(() => null);
  const hash = stamp?.sha256 && await digest(binary).catch(() => null);
  if (rebuild || stamp?.identifier !== isolatedId || stamp?.appUrl !== appUrl || !hash || hash !== stamp.sha256) {
    const nativeConfig = JSON.parse(await readFile(join(root, "src-tauri/tauri.conf.json"), "utf8"));
    const override = {
      identifier: isolatedId,
      build: { devUrl: appUrl },
      app: {
        windows: [{ ...nativeConfig.app.windows[0], visible: false, maximized: false }],
        security: { assetProtocol: { scope: [join(nativeRoot, "**").replaceAll("\\", "/")] } },
      },
      bundle: { active: false },
    };
    console.log("正在编译 G 盘独立试验程序，首次启动可能需要几分钟。");
    await run("cargo.exe", ["build", "--locked", "--manifest-path", "src-tauri/Cargo.toml"], {
      cwd: root, stdio: "inherit", windowsHide: true,
      env: { ...process.env, CARGO_TARGET_DIR: target, TAURI_CONFIG: JSON.stringify(override) },
    }).finished;
    await writeFile(buildStamp, JSON.stringify({ identifier: isolatedId, appUrl, sha256: await digest(binary) }));
  }
  if (!buildOnly) {
    const settings = { v4: { onboarding: { version: 1, skipped: true }, theme: "black",
      save: { dir: exports, pattern: "{date}_{time}_{model}", format: "png", autoSave: false, embedMeta: true } } };
    const evidence = join(root, "work/agent-runs/momo-workbench");
    const keepExisting = error => { if (error.code !== "EEXIST") throw error; };
    await Promise.all([
      writeFile(join(profile, "settings.json"), JSON.stringify(settings), { flag: "wx" }).catch(keepExisting),
      copyFile(join(evidence, "native-poster.svg"), join(samples, "海报素材.svg"), constants.COPYFILE_EXCL).catch(keepExisting),
      copyFile(join(evidence, "timeline-fixture.webm"), join(samples, "时间线样片.webm"), constants.COPYFILE_EXCL).catch(keepExisting),
    ]);
    Object.assign(process.env, { VITE_MOMO_WORKBENCH: "1", VITE_APP_MODE: "desktop", VITE_CLOUD_API_BASE_URL: "",
      VITE_MOMO_NATIVE_QA_PROFILE: profile.replaceAll("\\", "/") });
    const { createServer, preview, build } = await import("vite");

    // 日常 CMD 预览默认走生产静态包（秒开、绝不卡在 634/636 散碎模块请求）；--verify 或 --dev 走 Vite 开发服务
    let webServer;
    if (!devMode) {
      if (!existsSync(join(root, "dist/index.html"))) {
        console.log("首次准备生产预览资源…");
        await build({ root });
      }
      webServer = await preview({
        root,
        preview: { host: "127.0.0.1", port: ports.app, strictPort: true, open: false },
      });
    } else {
      const vite = await createServer({ root, cacheDir: join(profile, "vite"),
        server: { host: "127.0.0.1", port: ports.app, strictPort: true, watch: null, hmr: false, open: false } });
      await vite.listen();
      webServer = vite;
    }

    try {
      const browserArgs = verify ? `--remote-debugging-address=127.0.0.1 --remote-debugging-port=${ports.verification} --disable-background-networking`
        : "--disable-background-networking";
      const { child, finished } = run(binary, ["--workbench-preview"], {
        cwd: profile, stdio: "inherit", windowsHide: true,
        env: { ...process.env, MOMO_WORKBENCH_QA_PROFILE: profile,
          WEBVIEW2_USER_DATA_FOLDER: join(profile, "webview2"), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: browserArgs },
      });
      console.log(`MOMO 全能工作台 · 试验版（PID ${child.pid}）\n测试素材：${samples}\n默认输出：${exports}`);
      await finished;
    } finally {
      if ("close" in webServer && typeof webServer.close === "function") {
        await webServer.close();
      } else if (webServer?.httpServer) {
        await new Promise(res => webServer.httpServer.close(res));
      }
    }
  }
} catch (error) {
  console.error(`MOMO 试验版启动失败：${error.message}`);
  process.exitCode = 1;
}
