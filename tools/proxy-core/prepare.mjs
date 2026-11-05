// 固定版本离线资源准备；运行时不下载、不更新内核。
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const root = fileURLToPath(new URL('../..', import.meta.url));
if (!/^[gG]:[\\/]/.test(root)) throw Error('代理内核准备必须在 G 盘项目中运行');
const version = '1.19.32';
const archiveHash = '974a4d7ad69aed27aa2e8f91d61113573c14dadb14562c63e58effabf59816f0';
// 来自已核验官方压缩包中的可执行文件；仅检查字节，绝不执行外部二进制。
const binaryHash = '04f8d7fc2b314771e1ecbf15951d59f0e1cb7914503c88cfb6972ff6a824e314';
const url = `https://github.com/MetaCubeX/mihomo/releases/download/v${version}/mihomo-windows-amd64-compatible-v${version}.zip`;
const target = path.join(root, 'src-tauri/resources/proxy-core/mihomo.exe');
const cache = path.join(root, 'work/build-cache/proxy-core');
const digest = data => createHash('sha256').update(data).digest('hex');
const current = await readFile(target).catch(() => null);
if (current && digest(current) === binaryHash) {
  console.log(`mihomo v${version} 已存在且 SHA-256 正确，跳过`);
} else {
  await mkdir(cache, { recursive: true });
  const zip = path.join(cache, `mihomo-v${version}.zip`);
  let data = await readFile(zip).catch(() => null);
  if (!data || digest(data) !== archiveHash) {
    const response = await fetch(url);
    if (!response.ok) throw Error(`内核下载失败：HTTP ${response.status}`);
    data = Buffer.from(await response.arrayBuffer());
    if (digest(data) !== archiveHash) throw Error('压缩包 SHA-256 不符，已拒绝安装');
    await writeFile(zip, data);
  }
  const staging = path.join(cache, 'extracted');
  await mkdir(staging, { recursive: true });
  const run = promisify(execFile);
  // 使用原生解压；环境、临时文件全部留在 G 盘，不执行下载内容。
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Expand-Archive -LiteralPath $env:MOMO_CORE_ZIP -DestinationPath $env:MOMO_CORE_STAGE -Force'], {
    windowsHide: true,
    env: { ...process.env, TEMP: cache, TMP: cache, TMPDIR: cache, MOMO_CORE_ZIP: zip, MOMO_CORE_STAGE: staging },
  });
  const extracted = path.join(staging, `mihomo-windows-amd64-compatible.exe`);
  const bytes = await readFile(extracted);
  if (digest(bytes) !== binaryHash) throw Error('内核 SHA-256 不符，已拒绝安装');
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(extracted, target);
  await rm(extracted);
  console.log(`mihomo v${version} 已校验并准备到 ${target}`);
}
