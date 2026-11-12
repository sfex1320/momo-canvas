# P19 MCP：本机处理能力

工作区 `G:/Project/momo-wt/p19-mcp`，基线 `948e1d76`。图片编辑及视频放大沿用 `derivedCapabilities` 的参数、schema 和中文校验。本轮没有改 Rust、回归策略或预期失败登记；未安装依赖、提交、推送、启动或重启 MOMO，也未读取 AppData 或发送真实模型请求。

## 改动

- `src/core/localMcp/processing.ts`、`tasks.ts`：开放裁剪、改尺寸、切图、关键词抠图和视频放大的创建与运行；检查来源和参数。抠图冻结识图对话模型，任务卡提示可能产生的费用，每次审阅最多一次识图调用；SAM 不可用直接报告。视频使用既有严格派生执行和结果检查，保留原视频和未通过检查的结果。分区放大仍须显式设置 `enhanceLocal.engine=hybrid`。
- `requestId` 会话内防重；输入、运行链及设置在审阅期间冻结，运行开始后若出现未经审阅的新节点则停止。正常结果字段不会误判为输入变化。切图返回全部图片并保持顺序；缺少合格检查证明时不报成功。
- `src/core/runner.ts` 支持为工作流中的单个节点选择既有严格执行入口，仍使用原顺序、停止和结果判断。`src/core/localMcp/tools.ts` 从登记表生成参数说明，工作区模型列表增加对话模型；`runtime.ts` 和设置页说明、任务结果摘要同步更新。
- 更新 MCP 使用说明和创作助手能力清单；扩展 `scripts/test-local-mcp-processing.mjs`、`scripts/test-local-mcp.mjs`、`scripts/test-run-flow-outcome.mjs` 和 `scripts/qa/local-mcp.mjs`。

## 验证

临时文件放在本工作区的 `work/build-cache/p19-mcp`，QA 端口限定 2140–2159。回归驱动实际读取起点变量 `MOMO_QA_PORT`，因此同时设置该变量和 `MOMO_QA_PORT_START/END`。截图使用无头浏览器隔离状态：[云白说明](ui/help-light-850.png)、[深空蓝说明](ui/help-dark-850.png)、[深邃黑说明](ui/help-black-850.png)、[窄窗口结果](ui/results-black-520.png)。PNG、JSON 和日志命中项目 `.gitignore`，主仓合并证据时需显式纳入。

| 命令或检查 | 退出码与结果 |
| --- | --- |
| `node scripts/test-local-mcp-processing.mjs` | 0；参数、来源、审阅、防重、费用提示、不可用环境、模型失败与未知结果、输出不合格、输入及运行链变化 |
| `node scripts/test-local-mcp.mjs` | 0；原有 MCP 审阅、防重、输入冻结及节点查询 |
| `node scripts/test-run-flow-outcome.mjs` | 0；原有运行结果判断，以及替换节点执行入口的顺序和失败收尾 |
| `node scripts/test-agent-derived-cutout.mjs` | 0；隔离 SAM 和识图调用 |
| `node scripts/test-agent-derived-video.mjs` | 0；44 项视频参数、帧数、音轨和交付检查，隔离 ComfyUI/FFmpeg |
| `node scripts/test-agent-derived-runner.mjs` | 0；22 项严格派生执行器检查 |
| `scripts/qa/local-mcp.mjs`，隔离 Vite/浏览器 | 0；云白、深空蓝、深邃黑及 1200/850/520 窗口；截图见 `ui/` |
| `node scripts/run-p13-integ.mjs --family=mcp --skip-build` | **1**；处理和运行时两项通过，`test-local-mcp-http.mjs` 因本工作区没有 `src-tauri/target/debug/deps` 报 `ENOENT`，未编译或执行 HTTP 协议测试 |
| `node scripts/run-p13-integ.mjs --family=mcp --bundle-check` | 0；2 项通过，HTTP 入口无法静态预检，不代表 HTTP 测试通过 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0；507 项可静态检查的入口通过、180 项不支持静态预检，另有 83 项通过但仅部分覆盖；耗时约 17 分钟 |
| `npx --no-install tsc --noEmit` | 0 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-mcp/dist` | 0；保留 Vite 大块和混合导入提示 |

原版拒绝 `imageEdit/crop`；新增测试先复现该错误，再验证创建与运行成功。六片切图曾只返回一片，修正后返回六片且顺序一致；缺少 `productionReady` 证明曾被当作成功，修正后会要求检查。另以桩复现审阅前和执行前新增未完成上游，以及其他任务在执行入口入队的竞争，均须阻止未经审阅的识图调用或认领其他任务。

既有断言没有放宽。设置页复制指令断言增加新能力和收费提示；截图滚动位置改为显示新增结果，原有矢量结果断言仍保留。旧 MCP 测试桩仅补充新增导入；工作流测试在原断言之外增加执行入口和收尾检查。

## 主仓／桌面版补验

在已有授权环境中打开目标画布并启用本机 MCP。每项先查询工作区，用唯一 `requestId` 创建节点，在 MOMO 审阅后再提交运行并再次审阅；失败或结果未知不自动重试。

1. 裁剪：对横图说“居中裁成 16:9”。预期新节点保留原图，结果比例正确；查询返回实际尺寸，检查原图对应区域像素。
2. 改尺寸：说“长边改为 2048 像素”。预期新节点长边为 2048、比例正确；超过安全范围应明确拒绝。
3. 切图：说“切成 2 行 3 列”。结果节点和 MCP 查询应各有六张、顺序一致；核对分界与原图像素，重复 `requestId` 返回原任务。
4. 抠图：说“保留人物，去掉背景”。核对审阅卡上的实际识图模型、费用提示及一次调用限制；在已授权额度内执行，检查透明通道和主体。SAM 缺失时应明确报错，不换模型或算法。
5. 视频放大：说“将这段视频放大到短边 720，保留音轨”。本机 ComfyUI 和 SeedVR2 就绪时核对实际尺寸、完整帧数和原音轨；关掉服务应报明确错误。无法核实时保留结果待检查。
6. 实验方式：仅在用户明确要求后传 `enhanceLocal.engine=hybrid`，核对是否实际退回本地；普通请求不得自动选择。

请在主仓现有 Rust 编译依赖就绪后补跑 MCP 家族中的 HTTP 协议测试。该测试目前调用 `LocalServer::start(0)`，会由系统分配随机端口，不能保证落在本任务的 2140–2159；须在主仓先处理端口分配或按主仓获准的端口范围执行。本轮因缺少依赖，在监听前即失败。桌面真实 SAM/Python、ComfyUI、GPU、模型和音轨链路本轮均未实跑。没有要求增删预期失败或排除登记。

## 临时文件

已保存本目录中的截图、汇总和关键错误日志。自动审批审查以策略阻止为由拒绝递归删除 `work/build-cache/p19-mcp`；该目录仍保留，按文件逻辑大小约 50.82 MiB，本轮释放 0 MiB。没有改动或删除 node_modules。
