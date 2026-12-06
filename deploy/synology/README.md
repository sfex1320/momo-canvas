# MOMO 画布群晖离线部署

适用 DS920+、DSM 7 和 Container Manager。在 Windows 构建并导出 linux/amd64 镜像，群晖只加载离线包。容器以 UID/GID 1000:1000 运行，通过 DSM HTTPS 反向代理提供前端和 API。

## 在 Windows 准备离线包

在含线上前端适配层的完整仓库根目录打开 PowerShell。使用 Node 24、项目兼容的 pnpm，以及运行 Linux 容器的 Docker BuildKit。项目、pnpm store、Docker Desktop 的磁盘映像和临时目录均应位于 G 盘。此镜像直接打包 Vite 的 `dist/`，前端和服务端使用同一发行版本。阶段 3 服务端可独立验收，真实画布登录、模型目录和云存储流程还需要阶段 2 前端适配就绪。

```powershell
$repo = (Get-Location).Path
if ([IO.Path]::GetPathRoot($repo) -ne 'G:\') { throw '请在 G 盘仓库根目录构建' }
$release = Join-Path $repo 'work/build-cache/synology-release'
$env:TEMP = $env:TMP = $env:TMPDIR = Join-Path $release 'tmp'
New-Item -Type Directory -Force $env:TEMP | Out-Null
$env:VITE_APP_MODE = 'web'
pnpm install --frozen-lockfile --store-dir "$repo/work/build-cache/pnpm-store"
if ($LASTEXITCODE) { throw '前端依赖安装失败' }
pnpm run build
if ($LASTEXITCODE -or !(Test-Path dist/index.html)) { throw '线上前端构建失败' }
docker build --platform linux/amd64 -f deploy/synology/Dockerfile -t momo-canvas-nas:stage3 .
if ($LASTEXITCODE) { throw 'Docker 镜像构建失败' }
docker save --output "$release/momo-canvas-nas.tar" momo-canvas-nas:stage3
if ($LASTEXITCODE) { throw '离线镜像导出失败' }
Get-FileHash "$release/momo-canvas-nas.tar" -Algorithm SHA256
```

把下例的 SSH 目标替换为有 sudo 权限的 DSM 管理员和局域网地址。离线包和脚本放在管理员的私有目录，数据盘目录由部署脚本创建。

```powershell
$nas = '部署管理员@NAS地址'
ssh $nas 'mkdir -p momo-release && chmod 700 momo-release'
scp -O "$release/momo-canvas-nas.tar" deploy/synology/docker-compose.yml deploy/synology/deploy.sh "${nas}:momo-release/"
```

## 在 NAS 启动或更新

在 NAS 的 SSH 会话执行，核对 SHA-256 与 Windows 输出一致。需要可执行 `docker compose` 的 Container Manager。脚本会检查镜像架构、准备持久化目录、设置属主、强制重建，并等待容器内 HTTP 健康检查，失败时自动打印状态与最近日志。

```sh
cd ~/momo-release
sha256sum momo-canvas-nas.tar
sudo sh deploy.sh
curl -fsS http://127.0.0.1:5096/api/health
```

默认管理员名为 `admin`。首次从管理员私有终端查看一次性初始密码，登录后改密。

```sh
sudo /usr/local/bin/docker compose -p momo-canvas -f docker-compose.yml logs nas-server
```

可在同目录创建权限为 0600 的 `.env`，通过 `MOMO_ADMIN_USER` 和 `MOMO_ADMIN_PASS` 设置首次创建管理员时使用的账号和密码。改密后可移除初始密码配置。默认主密钥保存在持久化的 `db/.master.key`，也可显式提供 `MOMO_MASTER_KEY`。备份时保存该密钥或其外部配置，恢复后才能读取已有渠道密钥。管理员日志可能带一次性密码，应限制可读权限。

Compose 将服务绑定到 NAS 回环地址。端口被占用时，在 `.env` 中设置 `MOMO_HOST_PORT=5097`，并同步修改健康探测用的宿主地址和 DSM 反代目标。容器端口保持 5096。

| 宿主位置 | 用途 |
| --- | --- |
| `/volume1/docker/momo-canvas/db` | SQLite 数据库、WAL、默认主密钥 |
| `/volume1/docker/momo-canvas/storage` | 个人和团队的素材与 Blob |
| `/volume1/docker/momo-canvas/mirrors` | NAS 优先运行环境镜像缓存，预算 5 GB |

升级前用 Compose 停止服务，备份上述三个目录、权限、部署配置和上一版离线包，再运行新版本 `deploy.sh`。回退时配套恢复对应版本的数据备份和镜像，避免新旧数据库结构不匹配。

## DSM 7 反向代理与证书

1. 在「控制面板 → 登录门户 → 高级 → 反向代理服务器」新增规则。来源为团队域名的 HTTPS 端口，例如 8443。目标为 HTTP、`127.0.0.1`、配置的宿主端口。
2. 在「自定义标题」使用「创建 → WebSocket」，保留 DSM 生成的 Upgrade/Connection 规则。向上游保留外部 Host 并设置 `X-Forwarded-Proto: https`。在高级设置把代理连接、读取和发送超时设为 3600 秒。
3. 关闭代理响应缓冲和请求体缓冲，以便 SSE 及时送达、上传直接写入磁盘。按团队最大单文件调整上传体大小，例如 5 GB。若 DSM 界面未暴露这些选项，由 NAS 管理员在对应站点的受管 nginx 配置设置 `proxy_buffering off`、`proxy_request_buffering off`、`client_max_body_size 5g` 并验证配置。DSM 更新或重新保存规则后复核实际生效的配置。
4. 在证书设置中为该反代域名绑定有效证书。采用 acme.sh 时用 DNS-01 签发通配符证书，DNS 凭据仅保存在管理员可读位置。使用 Gitee 镜像取得的脚本需确认 LF 换行；每日 DSM 计划任务的 PATH 包含 `/usr/syno/sbin:/usr/syno/bin:/usr/local/bin:$PATH`，执行本机 acme.sh 的 `--cron --home <安装目录>`，配置续期后的 DSM 证书部署钩子。核查实际对外证书的到期日。
5. 从团队工作站通过正式 HTTPS 地址访问 `/api/health`，再用团队测试账号验证登录、长连接首段与心跳、实际大小的上传和视频 Range 下载。反向代理访问日志须限制管理员读取，尤其避免对外分享带签名的直传 URL。
