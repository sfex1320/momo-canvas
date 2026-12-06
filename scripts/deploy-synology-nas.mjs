#!/usr/bin/env node
/**
 * MOMO 智能画布线上版 · 群晖 PengNas (192.168.2.30) 全自动一键构建与部署脚本
 * 固定档案：PengNas (192.168.2.30) / 用户 sfex1320 / 线上端口 8118 -> 容器 127.0.0.1:5096
 * 用法：node scripts/deploy-synology-nas.mjs [--skip-build] [--skip-nginx]
 */
import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const NAS_HOST = process.env.MOMO_NAS_HOST || "192.168.2.30";
const NAS_USER = process.env.MOMO_NAS_USER || "sfex1320";
const NAS_DIR = "/volume1/docker/momo-canvas";
const IMAGE_TAG = "momo-canvas-nas:latest";
const skipBuild = process.argv.includes("--skip-build");
const skipNginx = process.argv.includes("--skip-nginx");

function runSsh(remoteCmd, timeout = 180_000) {
  return execFileSync("ssh", [
    "-o", "BatchMode=yes",
    "-o", "ConnectTimeout=10",
    `${NAS_USER}@${NAS_HOST}`,
    remoteCmd,
  ], { encoding: "utf8", timeout, stdio: ["ignore", "pipe", "pipe"] });
}

function main() {
  if (!skipBuild) {
    console.log("==> 1/6 构建线上版前端 (VITE_APP_MODE=web)...");
    execSync("npm run build", {
      cwd: ROOT,
      stdio: "inherit",
      env: { ...process.env, VITE_APP_MODE: "web" },
    });
    const assetsDir = path.join(ROOT, "dist", "assets");
    const indexJs = fs.readdirSync(assetsDir)
      .filter((f) => /^index-.*\.js$/.test(f))
      .map((f) => ({ f, size: fs.statSync(path.join(assetsDir, f)).size }))
      .sort((a, b) => b.size - a.size)[0];
    if (!indexJs || indexJs.size >= 2_000_000) {
      throw new Error(`主包体积超限或缺失: ${JSON.stringify(indexJs)}`);
    }
    console.log(`    前端构建完成，主包 ${indexJs.f}: ${indexJs.size} 字节 (< 2,000,000)`);
  }

  console.log("==> 2/6 打包最小构建上下文 tar...");
  const stageDir = path.join(ROOT, "work", "nas-deploy-stage");
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });
  const tarPath = path.join(stageDir, "momo-canvas-context.tar.gz");
  execFileSync("tar", [
    "-czf", tarPath,
    "--exclude=apps/nas-server/test",
    "dist",
    "apps/nas-server",
    "config/mirrors.default.json",
    "deploy/synology",
  ], { cwd: ROOT, stdio: "inherit" });
  const tarSizeMb = (fs.statSync(tarPath).size / 1024 / 1024).toFixed(2);
  console.log(`    上下文包就绪：${tarSizeMb} MB`);

  console.log(`==> 3/6 推送到群晖 ${NAS_USER}@${NAS_HOST}:${NAS_DIR} (scp -O)...`);
  runSsh(`sudo -n mkdir -p ${NAS_DIR}/src ${NAS_DIR}/db ${NAS_DIR}/storage ${NAS_DIR}/mirrors && sudo -n chown -R ${NAS_USER}:users ${NAS_DIR}/src`);
  execFileSync("scp", [
    "-O",
    "-o", "BatchMode=yes",
    tarPath,
    `${NAS_USER}@${NAS_HOST}:${NAS_DIR}/src/momo-canvas-context.tar.gz`,
  ], { stdio: "inherit" });

  console.log("==> 4/6 在群晖原地构建 linux/amd64 Docker 镜像并启动容器...");
  const buildAndUp = [
    "set -eu",
    `DOCKER=/usr/local/bin/docker`,
    `cd ${NAS_DIR}/src`,
    `rm -rf dist apps config deploy`,
    `tar -xzf momo-canvas-context.tar.gz`,
    `cp deploy/synology/docker-compose.yml ${NAS_DIR}/docker-compose.yml`,
    `cp deploy/synology/zz.momo-canvas.conf ${NAS_DIR}/zz.momo-canvas.conf`,
    `BASE_IMG=$(sudo -n "$DOCKER" images -q node:24-slim | head -n 1)`,
    `if [ -z "$BASE_IMG" ]; then BASE_IMG=$(sudo -n "$DOCKER" images -q c469fbffcbb0 | head -n 1); fi`,
    `if [ -z "$BASE_IMG" ]; then BASE_IMG=node:22-alpine; fi`,
    `echo "使用群晖本地 Node 基础镜像: $BASE_IMG"`,
    `sudo -n "$DOCKER" build --build-arg BASE_IMAGE="$BASE_IMG" -f deploy/synology/Dockerfile -t ${IMAGE_TAG} .`,
    `sudo -n chown -R 1000:1000 ${NAS_DIR}/db ${NAS_DIR}/storage ${NAS_DIR}/mirrors`,
    `cd ${NAS_DIR}`,
    `sudo -n "$DOCKER" compose -p momo-canvas -f docker-compose.yml up -d --force-recreate --no-build --pull never`,
    `CID=$(sudo -n "$DOCKER" compose -p momo-canvas -f docker-compose.yml ps -q nas-server)`,
    `i=0; while [ "$i" -lt 45 ]; do ST=$(sudo -n "$DOCKER" inspect --format '{{.State.Status}}/{{.State.Health.Status}}' "$CID"); echo "容器状态: $ST"; case "$ST" in running/healthy) break;; exited/*|dead/*|*/unhealthy) sudo -n "$DOCKER" logs --tail=80 "$CID"; exit 1;; esac; i=$((i+1)); sleep 2; done`,
    `curl -fsS http://127.0.0.1:5096/api/health`,
    `echo ""`,
    `echo "=== 最近容器日志 ==="`,
    `sudo -n "$DOCKER" logs --tail=20 "$CID" 2>&1 || true`,
  ].join("\n");
  console.log(runSsh(buildAndUp, 240_000));

  if (!skipNginx) {
    console.log("==> 5/6 安装群晖 Nginx 8118 HTTPS 反代配置并热重载...");
    const nginxCmd = [
      "set -eu",
      `sed -i 's/\\r$//' ${NAS_DIR}/zz.momo-canvas.conf`,
      `sudo -n cp ${NAS_DIR}/zz.momo-canvas.conf /etc/nginx/sites-enabled/zz.momo-canvas.conf`,
      `sudo -n chmod 644 /etc/nginx/sites-enabled/zz.momo-canvas.conf`,
      `sudo -n /usr/bin/nginx -t`,
      `sudo -n /usr/syno/bin/synosystemctl reload nginx || sudo -n /usr/bin/nginx -s reload`,
      `sleep 2`,
      `netstat -tln 2>/dev/null | grep -E ':(5096|8118)[[:space:]]' || true`,
    ].join("\n");
    console.log(runSsh(nginxCmd, 60_000));
  }

  console.log("==> 6/6 验证群晖本机与域名 HTTPS 连通性...");
  const verifyCmd = [
    "set -eu",
    `curl -fsSk --resolve www.jinpengi.site:8118:127.0.0.1 https://www.jinpengi.site:8118/api/health`,
    `echo ""`,
    `curl -fsSk --resolve canvas.jinpengi.site:8118:127.0.0.1 https://canvas.jinpengi.site:8118/ | grep -o '<title>[^<]*</title>' | head -n 1`,
  ].join("\n");
  console.log(runSsh(verifyCmd, 30_000));

  // 清理临时 staging 目录
  fs.rmSync(stageDir, { recursive: true, force: true });
  console.log("✅ 部署全部完成！");
}

main();
