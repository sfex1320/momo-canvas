# MOMO 智能画布 · 本地版与云上版（NAS）双端同步架构契约与规范

> **生效日期**：2026-12-02  
> **适用范围**：本仓库所有后续开发会话（含本地桌面版、NAS 线上版、Windows 本机算力引擎 `MOMO Local Bridge`）  
> **核心铁律**：**本地版与云上版单仓同源、功能同步。任何会话新增或修改本地版功能时，必须同步评估并维护云上版对应路径，严禁分叉两套仓库或遗留云上断链。**

---

## 一、双端同步开发铁律（其他会话必读）

1. **禁止绕过平台适配层新增裸 Tauri 调用**：
   - 新增或改造文件读写、对话框、HTTP 代理、持久化、本地算力/工具调用时，统一走 `src/platform/`（阶段 2 起收口完毕），按运行模式（`desktop` / `web`）分派，不在业务组件里散落新的无降级 `@tauri-apps/*` 调用。
2. **本地版永久免登录**：
   - 桌面版构建（`VITE_APP_MODE=desktop`，默认）严禁出现账号登录、团队切换、额度限制等云端门禁，保持完全本地托管、开箱即用。
   - 账号、团队、额度、云端工作区仅在线上版（`VITE_APP_MODE=web`）启用，且尽量按需动态加载，**严禁推高主包体积突破 `2,000,000` 字节门槛**（`test-p18-w4-bundle`）。
3. **新增依赖本地引擎的功能必须接入“缺引擎自动跳转标红闪烁”**：
   - 凡涉及本地 GPU 超分（DirectML + ONNX）、绿色 Python（`uv`）、ComfyUI 后台引擎、FFmpeg/本地 ASR 等功能，调用前必须先经 `ensureRuntimeReady(engineId, context)` 检查。
   - 缺失时不得仅弹晦涩报错，必须自动跳转到设置页「本地引擎与环境（`runtimeCenter`）」对应卡片，平滑滚动居中并触发**暂时性标红闪烁（3 次，~2.1s）**，支持一键镜像下载或手动指认已有目录。
4. **Rust 本地算力逻辑统一沉淀到共享核心**：
   - 桌面版（`src-tauri`）与线上版配套 Windows 托盘算力引擎（`apps/local-bridge`）共用同一份 Rust 业务内核（`crates/momo-core`），保证超分、去噪、转矢量、ComfyUI 后台托管、Python/FFmpeg 调用和环境检测在双端行为 100% 一致。
5. **模型元数据与纯函数边界**：
   - `src/core/modelMeta.ts` 等纯模块不得反向引用 Zustand store（避免破坏现有 40+ 个使用 store 桩的测试）；平台错误分类与镜像解析逻辑均保持纯函数可单测。

---

## 二、线上版（NAS）账号、团队与 API 权限契约

面向约 **10 人左右 Windows 团队**：

1. **账号与空间**：
   - 每人独立账号、独立个人额度、独立个人空间（画布/资产/模板完全隔离）。
   - 支持**团队绑定**（方案 A）：绑定后可切换进入团队共享空间（共享划拨的资产库、模板与团队画布）；**费用额度默认按发起人扣个人额度**（并可选挂载团队公共额度池）。
2. **平台托管模型 vs 用户自配模型（BYOK）隔离**：
   - 管理员在后台统一配置平台模型（服务商、Base URL、Key、代理出口、授权范围与单价）。
   - 普通用户前端**只看到按「对话 / 绘图 / 视频 / 音频」分类的虚拟模型列表与基础参数能力**；**绝不下发**真实服务商名称、Base URL、Key、代理配置或上游原始模型路由。
   - 普通用户可配置并保存自己的模型（AES-256-GCM 加密存在该用户命名空间，彼此不可见）。
3. **直白且防泄密的错误报告规范（强制）**：
   - 对平台托管模型的所有请求、运行日志、报错提示、画布元数据与导出包，**100% 剥离服务商名、中转站域名、上游模型原始 ID、渠道号、充值/账单 URL 与 Key 片段**。
   - 同时**必须用简单直白的中文明确告知用户真实业务原因**，严禁只返回模糊的“请求失败 400/429/500”。标准分类映射如下（由共享纯模块维护，后端网关与前端共用）：

| 标准错误码 | 匹配的上游/网关条件 | 给用户看的直白中文提示 |
| :--- | :--- | :--- |
| `QUOTA_EXCEEDED` | 个人或团队额度不足、达到日/月上限 | 您的当前可用额度不足，无法继续生成。请查看个人额度或联系管理员调整。 |
| `CONTENT_SAFETY_BLOCKED` | 上游返回 safety / policy / moderation / violent / nsfw / sensitive 等内容审核拦截 | 您的提示词或参考图触发了安全审核（可能涉及暴力、色情、敏感或违规内容），请修改描述或更换素材后重试。 |
| `INVALID_PROMPT_OR_PARAMS` | 提示词过长、必填参数缺失、尺寸/比例/时长不支持 | 请求参数不符合当前模型要求（如提示词过长、分辨率或时长不支持），请调整参数后重试。 |
| `MEDIA_INPUT_INVALID` | 参考图过大、格式损坏、分辨率超限、413 请求体过大 | 上传的参考图或媒体文件超出限制或格式不受支持，请压缩图片尺寸或更换格式后重试。 |
| `RATE_LIMITED` | 上游 429 限流或并发排队过载 | 当前生成人数较多，请稍等几秒后重试。 |
| `MODEL_TIMEOUT` | 生成超时或网关等待超限 | 本次生成耗时较长已超时，结果可能仍在处理中，请稍后重试或适当降低分辨率/时长。 |
| `MODEL_UNAVAILABLE` | 上游 502/503/504、渠道维护或临时故障 | 当前所选模型服务暂时繁忙或维护中，请稍后重试或切换其他模型。 |
| `ACCOUNT_DISABLED` | 账号被停用、未授权该模型或会话失效 | 您的账号暂无权限使用该模型或登录已过期，请重新登录或联系管理员。 |
| `GENERATION_FAILED` | 其他模型内部生成失败 | 生成未能完成，请微调提示词或参数后重试（如多次出现请联系管理员排查，错误编号：`{traceId}`）。 |

> 上游原始报错原文只写入 NAS 管理员审计日志（关联 `traceId`），绝不下发给普通用户浏览器。

---

## 三、中国大陆多镜像源与环境检测规范

1. **多镜像源配置（单一真源：`config/mirrors.default.json`）**：
   - 允许在设置中配置、测速、切换和新增自定义镜像源；线上版额外支持从 NAS 热拉取最新镜像清单。
   - **默认下载优先级**：
     1. **NAS 自建优先镜像**（线上版默认启用，在群晖 NAS 挂载 3–5 GB 缓存目录 `/data/mirrors`，团队内稳如内网）；
     2. **国内主流大厂/高校镜像**：
        - PyPI / Python：清华 TUNA (`pypi.tuna.tsinghua.edu.cn`) → 阿里云 (`mirrors.aliyun.com/pypi`) → 中科大 (`pypi.mirrors.ustc.edu.cn`)；
        - AI 模型权重：ModelScope 魔搭 → `hf-mirror.com`；
     3. **多路加速镜像池**（内置多个 GitHub Release / Raw 镜像，失败自动切换）；
     4. **官方源兜底**（仅在前序镜像均不可达时回退）。
   - **完整性铁律**：所有下载均支持断点续传（`.download` 临时文件），落盘前必须通过 **字节大小 + SHA-256 强制校验**，校验通过后原子重命名生效。

2. **五层无痛环境检测（已装绝不重复下载）**：
   - **L1 热端口/进程探测**：先查 `127.0.0.1:8188` 等已运行实例，直接接管复用；
   - **L2 软件托管目录**：检查 `AppData/MOMO/runtimes/` 与模型目录；
   - **L3 Windows 既有环境有界扫描**：查 `py -0p`/注册表/`PATH`/`uv`/Conda、各盘符 1–2 层 ComfyUI（含绘世/秋叶/官方便携包）以及显卡型号与显存；
   - **L4 能力级缺项体检**：已有 ComfyUI 但只缺某插件或权重时，只提示并补装缺失件；
   - **L5 手动指定目录兜底**：支持用户手动选择已有文件夹，校验通过即绑定。

3. **ComfyUI 后台静默托管（“后台可见，无前台”）**：
   - 启动参数固定带 `--disable-auto-launch` + Windows `CREATE_NO_WINDOW (0x08000000)`，不弹黑窗、不自动打开 ComfyUI 浏览器页。
   - 接入 `owned_process_cleanup.rs` Job Object 托管，退出时只清理本软件拉起的子进程，绝不误杀用户外部手动开启的实例；端口冲突自动分配空闲端口。
   - 软件内提供「后台引擎监控」视图，实时展示运行状态、显存/GPU、任务队列与滚动日志。

---

## 四、群晖 DSM 7 (DS920+) 常用部署与运维配置规范

依据已验证的群晖真机部署经验（详见 `synology-nas-deploy` 技能与 `pitfalls.md`），线上版部署固定遵守：

| 配置项 | 规范值 / 操作方式 | 原因与避坑 |
| :--- | :--- | :--- |
| **NAS 固定资产档案** | 群晖 DS920+（主机名 `PengNas`、`192.168.2.30`、SSH 用户 `sfex1320` 已配免密 SSH + 免密 sudo、DSM 7.x、`linux/amd64`） | 今后提到“NAS / 群晖”均指此台设备（严禁在任何文档/仓库中写入明文密码） |
| **线上版对外地址** | 主域名 `jinpengi.site`；通配符证书 `/usr/syno/etc/certificate/_archive/ro4n5Z/{fullchain,privkey}.pem`（覆盖 `*.jinpengi.site` 与 `jinpengi.site`）；线上反代 **`https://www.jinpengi.site:8118`** & **`https://canvas.jinpengi.site:8118`**（反代配置 `/etc/nginx/sites-enabled/zz.momo-canvas.conf`）→ 容器 `127.0.0.1:5096` | Nginx 终止 TLS + WebSocket + `client_max_body_size 512m` + `proxy_read_timeout 3600s` + `proxy_buffering off`；`apps/local-bridge` 默认白名单包含上述两个 Origin |
| **镜像推送方式** | 本机构建 → `docker save` → `scp -O` 推送离线 tar 至 `/volume1/docker/momo-canvas/` | Windows `scp` 必须带 `-O`（旧 SCP 协议），避免群晖 SFTP 路径报错；NAS 直连外网 registry 不稳 |
| **Docker 执行路径** | `/usr/local/bin/docker`（需 `sudo`） | 群晖 Container Manager 不在非登录 shell 默认 PATH，且需 sudo |
| **持久化挂载卷** | `/volume1/docker/momo-canvas/{db,storage,mirrors}` | 升级强制 `up -d --force-recreate` 不丢数据；容器非 root（uid `1000:1000`）需 `chown -R 1000:1000` |
| **DSM 反向代理** | HTTPS 域名 + 非标端口 → `http://localhost:<容器端口>` | 必须添加自定义标题 **WebSocket**（防 SSE 断流），代理超时设为 **3600 秒**，关闭缓冲并放宽上传体上限 |
| **HTTPS 证书与 DNS** | DNSPod API（凭据存 NAS `~/.acme.sh/account.conf`，`canvas.jinpengi.site` `CNAME -> www.jinpengi.site`）+ `acme.sh` DNS-01 通配符证书 + `synology_dsm` 钩子原地替换 `ro4n5Z`（`zwork-www`） | DSM 计划任务 `ID 7 (acme)` 设在每日 `12:05`（避开 NAS `02:00-08:00` 定时关机窗口），带 `PATH=/usr/syno/sbin:/usr/syno/bin:/usr/local/bin:$PATH`，全自动续期零干预 |
| **本机算力引擎安全** | 仅监听 `127.0.0.1:14310`，严格校验 NAS `Origin` 白名单 + 6 位配对码 Token + 返回 `Access-Control-Allow-Private-Network: true` | 防止其他恶意网页跨站调用本机 Python/ComfyUI（RCE 防护），同时兼容 Chrome/Edge 的 HTTPS→localhost 访问策略 |

---

## 五、五阶段实施总表

| 阶段 | 主题 | 主要产出 | 状态 |
| :--- | :--- | :--- | :--- |
| **阶段 1** | 双端共用基础设施：环境五层检测 + 大陆多镜像下载 + ComfyUI 后台可见 + 缺引擎跳转标红闪烁 | `runtime_env.rs` / `mirror_download.rs` / `comfy_launcher.rs` + `mirrorConfig.ts` / `cloudErrorCatalog.ts` / `runtimeCenter.ts` + `RuntimeCenterTab.tsx` / `ComfyBackgroundDrawer.tsx` | 已完成并通过主仓复测 |
| **阶段 2** | 前端平台适配层（`src/platform/`）解耦 + 平台/自配模型双轨隔离 + 防泄密直白错误映射 | `src/platform/{env,cloudSession,storage,files,aiGateway,localBridgeClient,index}.ts` + `persist/blobStore/http/assetFiles` 接入，桌面免登录零回归、主包 < 2MB | 已完成并通过主仓复测 |
| **阶段 3** | NAS 云端后端（Node TS/ESM + SQLite WAL + Docker）+ 10 人账号/团队/额度 + 管理员后台 + NAS 镜像源 | `apps/nas-server/**`（9/9 集成测试）+ `deploy/synology/{Dockerfile,docker-compose.yml,deploy.sh,README.md}` | 已完成并通过主仓复测 |
| **阶段 4** | Windows 本机算力引擎 `apps/local-bridge` + 安全配对/PNA + 后台 ComfyUI 安全代理 + NAS 大文件直传 | `apps/local-bridge/**`（14/14 集成测试，Origin 白名单 + 6 位配对码 + 12MiB 流式直传 SSE） | 已完成并通过主仓复测 |
| **阶段 5** | 三端协议精准对齐 + 线上版云端控制台懒加载（`CloudShell.tsx`）+ 跨进程三端真机环回联调 | `src/modules/cloud/CloudShell.tsx` + `scripts/test-stage5-e2e-cloud-bridge.mjs`（6/6 跨进程联调全绿）+ 桌面/Web 双模式 2MB 门槛构建验证 | 已完成并通过主仓复测 |

---

## 六、双端功能强制同步硬性指标与发版打包推云门禁（2026-12-03 强制生效）

> **目的**：彻底杜绝「本地桌面版已上线新功能/新算法/新模型，但云上版（网页 + `local-bridge` + NAS 镜像）漏同步或不同步」的问题。今后任何会话修改软件功能，必须逐条通过以下 **6 项硬性门禁** 才算完成。

| 序号 | 硬性同步指标 | 必须同步核验的落盘文件 | 验收标准（0 例外） |
| :---: | :--- | :--- | :--- |
| **M1** | **核心像素/AI 算法双端同源** | `src-tauri/src/**` 与 `apps/local-bridge/src/**`（共享源码或 `crates/momo-core`） | 修改超分/抑纹/去噪/防色带/转矢量等 Rust 核心算法时，`src-tauri` 与 `apps/local-bridge` 必须同轮编译并通过各自 `cargo test` |
| **M2** | **内置/可选模型双端同清单** | `models/sr/*`、`models/THIRD_PARTY_MODELS.txt`、`src-tauri/tauri.conf.json`、`src/core/localModelRegistry.ts`、`apps/nas-server/storage/mirrors.mjs` | 任何新增模型必须同步登记精确字节数、SHA-256、许可证、NAS 镜像目录中文说明及内嵌资源路径，且缺失/损坏时不得阻断主流程 |
| **M3** | **前端交互、摘要与平台层一致** | `src/core/**`、`src/platform/**`（不破坏云端 UI 与桌面免登录边界） | `tsc --noEmit` 0 报错；新增运行步骤/状态摘要在桌面端与线上版共用同一解析逻辑；主包体积继续严格 `< 2,000,000` 字节 |
| **M4** | **三端自动化测试全绿** | `src-tauri` + `apps/local-bridge` + `apps/nas-server` + 前端测试 | 不得只测本地桌面端跳过 `local-bridge` 或 `nas-server` 测试 |
| **M5** | **打包流程双轨闭环（待用户验收后触发）** | `APP/`（桌面安装包/便携包 + `local-bridge` 包）+ NAS `/volume1/docker/momo-canvas/`（Docker 镜像 + `/data/mirrors/models/`） | 用户本地上机测试确认满意后发出打包指令时，**本机创建最新桌面安装包/便携包与算力桥包，并同步推送 Docker 镜像与新增模型权重至群晖 NAS 线上环境**，确保本地软件与云上版本功能 100% 同步 |
| **M6** | **文档与交接同步留痕** | `AGENTS.md` + `docs/architecture/` + `docs/使用说明/` | 每轮实质改动必须在文档中写明双端同步覆盖面与精确文件指纹，严禁口头宣称“已同步” |
