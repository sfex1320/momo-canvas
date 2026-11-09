# P17-A3 模型重绘并入超清放大

## 已实现

- 在 `EnhanceLocalData` 增加可选方式 `model`、节点级绘画模型和侧重；不改 Settings。
- 将 `nodeEdit.ts` 的增强请求构造提取为共享函数，复用原 `enhanceInstruct` 与家族尺寸规则，面板预告和 runner 共用。原位增强函数已删除。
- `runEnhanceLocal` 通过统一预算闸后单次调用模型，成功/失败分别记账；目标超模型上限时复用现有本地管线，浏览器只出模型上限内结果并说明。
- 保留底栏控件位置；在高级参数显示模型与侧重，增加自定义目标和灰字提示；编辑菜单只新建、连线、选中，不运行。
- 新测试用离线绘画/IPC 桩验收边界、预算、失败、取消、入口、旧节点；`engines` 统一入口会继续执行新模型测试，不需要修改回归驱动和全套缓存策略。
- 三主题与窄窗截图覆盖方式下拉、模型参数和结果，证据统一放本目录。所有临时文件在 `work/build-cache/p17-a3`。

## 入口和倍率规则

编辑 → 高清 → 模型重绘的 2× / 4× 按原图长边精确相乘，匹配 3840 / 7680 / 15360 时存为 4K / 8K / 16K，其余存自定义长边。新节点预选模型方式与原侧重，用户点击底栏「增强」后才发请求。

## 调用方核查

`rg -n 'applyEnhance|enhanceInstruct' src scripts`：修改前 `applyEnhance` 的唯一产品调用方为 `NodeEditMenu.tsx`；助手、能力层、MCP 无调用。已删除 `applyEnhanceInner` 与 `applyEnhance`，由 `buildEnhanceModelRequest` 和放大 runner 承接。`scripts/qa/edit-resolution.mjs` 的桩名称、已知过期的 `run-task-coverage.json` 是历史符号，不是产品调用方；未扩大范围重建该全仓审计清单。

## 文件清单

- `src/core/types.ts`：只改 `EnhanceLocalData` 的可选字段。
- `src/core/runner.ts`：新增模型分支和内部辅助函数，复用原本地管线、取消与资产质量门禁。
- `src/core/nodeEdit.ts`：共享请求构造，删除原位增强执行入口。
- `src/core/enhanceEstimate.ts`：共用目标长边、倍率换算；旧印刷稿缺 DPI 时仍按 300 处理。
- `src/modules/canvas/EditPanels.tsx`：第四种方式、模型/侧重、自定义长边和路线提示。
- `src/modules/canvas/NodeEditMenu.tsx`：按倍率创建并选择下游节点，不运行。
- `src/modules/canvas/nodes/EnhanceLocalNode.tsx`：方式名称及已付费后停止/失败的摘要。
- `src/modules/canvas/canvas.css`：仅增加新长边输入框的宽度规则，避免 5 位像素数被裁切；原有控件位置不动。
- `scripts/test-enhance-model.mjs`：模型、预算、取消、菜单、兼容和布局验收。
- `scripts/test-enhance-{engines,seedvr,visibility}.mjs`、`scripts/qa/no-listen-server.mjs`：可选的内存 HTTP/WS 测试传输；原业务断言保留，engines 尊重传入的缓存目录。
- `docs/使用说明/MOMO超清增强-使用说明.md`、本目录：说明和证据。

没有修改 Settings、依赖、Rust、AGENTS.md 或用户数据；`.cargo/config.toml` 是工作区预置改动，未触碰。不提交、不推送。

## 端口与测试传输

系统保留 TCP 1761–1860（[原始清单](port-exclusions.txt)），首次监听 1820 返回 `EACCES`。没有更换端口、改系统设置或提升权限。新增可选 `--no-listen`：Playwright 在进程内把 HTTP/WS 请求交给原 Vite/ComfyUI 伪服务处理器，继续使用原业务断言，外网请求为 0。逻辑 QA 地址使用 1820–1825，实际不监听端口。

静态 `--bundle-check` 的调度规划至少需要 12 个逻辑端口槽，使用 1820–1879 的规划范围；该模式只打包，不启动服务或执行断言，也没有监听这些端口。

初次测试因端口无法启动，未把基础设施失败当作功能失败。随后增加不监听端口的测试方式，并用 `--baseline-red` 读取 `f97265c` 的原 runner：测试明确失败于「模型调用 0 次，应为 1 次」（[红灯记录](red-test.log)，预期退出码 1）。新实现已由同一行为测试通过。

## 验证结果

各命令最终退出码与源码哈希见 [汇总](summary.json)。所有测试全速运行，编译/临时目录均在本工作区 G 盘。

| 命令 | 断言范围 | 最终退出码 |
| --- | --- | --- |
| `node scripts/test-enhance-engines.mjs --no-listen` | 原三种方式 15 项，随后执行新增模型测试 | 0 |
| `test-enhance-model.mjs --no-listen`（由 engines 接续） | 24 项，见 [逐项结果](engines/model-summary.json) | 0 |
| `node scripts/test-enhance-seedvr.mjs --no-listen` | 28 项离线协议、缩放、空白与取消 | 0 |
| `node scripts/test-enhance-visibility.mjs --no-listen` | 10 项真实节点/面板检查 | 0 |
| `node scripts/test-enhance-vector.mjs` | 16 项离线矢量检查 | 0 |
| `node scripts/test-enhance-vector-precheck.mjs` | 本工作区已有 8 张夹具的快速预检 | 0 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 全套静态打包预检；完整统计见 [报告](bundle/bundle-check/summary.json) | 0 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p17-a3/dist` | tsc + Vite 前端构建 | 0 |
| `git diff --check` | 空白/格式 | 0 |

业务实测（绘画/原生均为桩，不代表模型质量或推理速度）：

| 场景 | 请求 / 后续行为 |
| --- | --- |
| 512×384 目标，模型实际返回 400×300 | 一次模型请求、零本地超分，真实像素无振铃对齐为 512×384，记成功 1 次 |
| 4:3 的 8K 目标 | GPT 请求 3312×2496，模型后接一次本地 IPC，输入字节来自模型结果，最终 7680×5760，只记模型成功 1 次 |
| 单次/日预算拦截，或拒绝预算确认 | 零请求、零记账 |
| 模型失败 / 取消请求 | 一次请求、一次失败记录，不重试、不接本地、不入库 |
| 模型成功后本地失败、停止本地或停止对齐 | 保留模型成功 1 次，不重复记失败，不自动再次请求 |
| 浏览器 8K 目标 | 保留模型返回的真实 400×300，明确「预览上限」，无原生 IPC |
| 菜单 320px 长边 ×2 / 1920px 长边 ×4 | 分别为自定义 640px / 8K；新节点选中，调用数 0 |
| 窄窗 760px | 底栏宽 728px，scrollWidth 728px；参数浮层右缘约 600.4px，无横向溢出 |

## 截图

均为真实组件加离线生成桩；摘要中接近零的模型耗时不是实际推理基准。

| 主题/窗口 | 方式下拉 | 模型参数 | 结果摘要 |
| --- | --- | --- | --- |
| 云白 1440×960 | [方式](engines/model-engines-light.png) | [参数](engines/model-params-light.png) | [摘要](engines/model-result-light.png) |
| 深空蓝 1440×960 | [方式](engines/model-engines-dark.png) | [参数](engines/model-params-dark.png) | [摘要](engines/model-result-dark.png) |
| 深邃黑 1440×960 | [方式](engines/model-engines-black.png) | [参数](engines/model-params-black.png) | [摘要](engines/model-result-black.png) |
| 窄窗 760×780 | [方式](engines/model-engines-narrow.png) | [参数](engines/model-params-narrow.png) | [摘要](engines/model-result-narrow.png) |

[浏览器超限提示](engines/model-browser-limited.png)；原三方式截图保留在 `engines/`，旧报告兼容截图在 `visibility/`。

## 已验证范围与未执行

没有真实付费模型请求、真实 GPU 推理或真实 ComfyUI 请求；没有启动/重启 MOMO 或原生桌面 GUI 验收。模型实际画质、服务商实际返回上限、真实桌面 TIFF/本地两段实机效果未在本任务验证。未跑整套业务回归；静态预检中的不支持项和部分覆盖项按原报告保留，不能当成业务断言已通过。

清理未完成：自动审批审查拒绝了限定在本工作区内的旧证据删除命令（工具返回 `rejected: blocked by policy`，未提供更细原因）。已停止清理，未换命令或工具绕过；`work/build-cache/p17-a3` 和重复的早期证据均保留，释放空间为 0。保留量见汇总；共享依赖、夹具和预置 `.cargo/config.toml` 未动。
