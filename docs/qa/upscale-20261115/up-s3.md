# up-s3：VOSR 的 FaceUpDAT 皮肤质感

在当前常驻 Rust worktree 上续做，保留任务进入时的 up-s1 / up-s2 未提交改动。没有 commit、push、切换分支、启动或重启用户软件，没有外部编码服务、真实 ComfyUI / GPU / 付费媒体请求。方案文件在此 worktree 缺失，本轮按用户明确的阶段二任务及 `../up-s2/README.md` 契约实施。

## 交付行为

- VOSR 已对齐目标尺寸和 Alpha 后，再按需执行皮肤质感，最后转换容器并入库。默认关闭时不加载质感执行模块，也不调用原生命令。
- 轻 / 中档默认强度 0.8，增益分别 1.0 / 1.3，限幅 ±4；高级强度接受 0–1，清空恢复档位默认。
- 无人脸、空皮肤区、未对齐、零强度，或本地处理抛错，均保留 VOSR 底图并完成；实际原因写入摘要和详情。错误未返回统计时显示「未返回」，不把零初值当实测。
- 所有权、信号和写回守卫覆盖原生步骤、临时落盘、裁片、格式保存及入库。取消 / 换输入 / 换画布 / 删除节点不采用迟到结果，暂存输入与原生中间成品在 finally 清理；迟到原生成功另有清理。
- 自动皮肤区之外，已交付手工蒙版。复用原有蒙版画笔的受控会话，支持画笔 / 橡皮 / 框选 / 椭圆 / Alt 减选 / 撤销；保存原图坐标并绑定源图，运行时栅格化为底图同尺寸 8 位黑白 PNG，不激活付费局部重绘。
- 节点角标使用实际结果快照；质感详情提供同一可信脸框的前后两张不超过 192px 裁片、强度 / 增益 / 限幅 / 脸数 / 皮肤像素 / RMS / 耗时。多脸场景优先展示首张实际改变像素的人脸。
- 实际应用时资产 model 为 `VOSR 2.0 + FaceUpDAT 皮肤质感（轻/中）`，未应用时仅 `VOSR 2.0`。PNG Alpha 接线保持原值。
- MCP / 助手只允许 VOSR 使用新参数；批量沿用配置字段复制规则，不复制源图专属蒙版或旧结果。请求质感但未应用产生如实 warning，不阻断 VOSR 底图交付。

## 本轮改动文件

以下是 up-s3 增量，并非整个 worktree 相对 HEAD 的总改动；任务进入前已有文件不应整文件回退。

| 文件 | 本轮内容 |
| --- | --- |
| `src/core/types.ts` | 可选档位、强度、绑定原图的蒙版引用及嵌套结果快照。 |
| `src/core/runner.ts` | 仅 VOSR 后缀签名增加参数；蒙版指纹按对象缓存；对齐后调用质感并采用实际标签与报告；其他方式清旧质感结果。 |
| `src/core/derivedOutputFields.ts` | 登记 `skinTextureResult`，避免输出被误认为输入变化。 |
| `src/core/enhanceSkinTexture.ts`（新增） | 暂存输入、原图坐标蒙版栅格化、原生接线、保底、小脸对照、报告与清理。 |
| `src/core/skinTextureLocal.ts` | 可选 `previewRect`；取消后收到原生成功时清理新成品。保留 up-s2 原包装契约。 |
| `src/core/skinTextureLocal.test.ts` | 增加取消后清理断言，79 项。 |
| `src/modules/canvas/EditPanels.tsx` | VOSR 三档、高级强度、手工区域入口和灰字说明；手工源图与运行器完全同源；迟到保存守卫。 |
| `src/modules/canvas/EditSurface.tsx` | 提取受控 `MaskPaintSurface`，旧全局蒙版保持同一交互与 DOM。 |
| `src/modules/canvas/SkinTextureControls.tsx`（新增） | 可空强度与手工皮肤蒙版弹窗，独立会话，支持 StrictMode。 |
| `src/modules/canvas/nodes/EnhanceLocalNode.tsx` | 实际质感角标、前后裁片及数值详情。 |
| `src/modules/canvas/canvas.css` | 新控件、弹窗与详情的局部样式，使用主题令牌。 |
| `src/core/localMcp/processing.ts` | 参数白名单、仅 VOSR 校验、强度范围。 |
| `src/core/agentRuntime/derivedCapabilities/enhanceLocal.ts` | fields / schema / validate / purpose 与未应用记录。 |
| `src/core/enhanceBatch.ts` | 可选质感配置复制、覆盖和校验，不复制蒙版及输出。 |
| `src-tauri/src/skin_texture.rs` | 可选可信脸框；优先实际改变的脸；环境变量驱动的完整样张 ignore 测试。 |
| `src-tauri/src/skin_texture/pixels.rs` | 仅测试构建的有效皮肤支持域 bitset，供域外改动统计。 |
| `scripts/test-enhance-engines.mjs` | 原生命令 / 文件系统替身、质感接线和 UI / 旧签名 / 旧蒙版回归；修正伪 ComfyUI 的 HTTP / WebSocket 时序。 |
| `scripts/test-enhance-skin-texture.mjs`（新增） | 质感定向入口，默认端口 1580、证据在 up-s3。 |
| `scripts/test-local-mcp-processing.mjs` | 新参数接受 / 拒绝与结果写回不误取消。 |
| `scripts/test-agent-derived-registry.mjs` | 新 fields / schema 断言。 |
| `scripts/test-agent-derived-goalrun-enhance.mjs` | 应用 / 四种跳过 / 错误 / 缺失记录的如实检查。 |
| `scripts/test-enhance-batch.mjs` | 配置复制、API 覆盖、范围与非 VOSR 拒绝。 |
| `scripts/test-enhance-batch-ui.mjs` | 等待 resize 后真实浮层边界稳定，再保留原边界断言。 |
| `scripts/fixtures/agent-paid-descriptors.json` | 同步经审查的完整派生目录快照。 |
| `docs/使用说明/MOMO超清增强-使用说明.md` | 入口、三档、强度、手工区、何时关闭、未应用原因、局部对照与限制。 |

`source-manifest.json` 保存本轮 25 个文件的最终 SHA-256。`baseline/` 是部分进入任务时的原文件快照；已有 `.cargo/config.toml`、VOSR / Comfy / 去噪等其他改动未回退。

## 实际验证、退出码

所有命令 cwd 为 `G:/Project/momo-wt/rust-1`，启动时显式设置：

```powershell
$env:TEMP='G:/Project/momo-wt/rust-1/work/build-cache/up-s3/tmp'
$env:TMP=$env:TEMP
$env:TMPDIR=$env:TEMP
```

每个浏览器测试的 `MOMO_QA_CACHE` / `MOMO_QA_EVIDENCE` 指向本目录对应子目录，端口 1580–1584；部分原有测试会将进程 TEMP 改到其 G 盘 cache，仍未写 C 盘。以下列全部实际执行的验收命令；阶段性红测 / 调试日志另保留，不重复列成功的等价迭代。

| 命令 | 结果 / 退出码 | 证据 |
| --- | --- | --- |
| `npx tsc --noEmit` | 0；只有已有 npm store-dir 环境警告 | `tsc-final-accepted.log` |
| `cargo --config 'env.TEMP.value="G:/Project/momo-wt/rust-1/work/build-cache/up-s3/tmp"' --config 'env.TMP.value="G:/Project/momo-wt/rust-1/work/build-cache/up-s3/tmp"' --config 'env.TMPDIR.value="G:/Project/momo-wt/rust-1/work/build-cache/up-s3/tmp"' check --manifest-path src-tauri/Cargo.toml --offline` | **101，环境阻塞**；写常驻 target 指纹拒绝访问，未通过全工程门禁 | `cargo-check.log` |
| `node scripts/test-enhance-skin-texture.mjs` | 0，16 项；最终宿主含 React.StrictMode | `skin-strict.log`、`skin/evidence/engines-summary.json` |
| `node scripts/test-enhance-vosr.mjs` | 0，9 项 | `vosr.log` |
| `node scripts/test-enhance-engines.mjs` | 0，44 项，随后串行运行模型重绘 25 项，均通过 | `engines-final.log`、`engines/evidence/{engines,model}-summary.json` |
| `node scripts/test-enhance-visibility.mjs` | 0，10 项 | `visibility.log`、`visibility/evidence/` |
| `node scripts/test-enhance-batch.mjs` | 0，16 项 | `interfaces/batch.log` |
| `node scripts/test-enhance-batch-ui.mjs` | 0，8 项 | `interfaces/batch-ui.log`、`interfaces/batch-ui/browser.json` |
| `node scripts/test-local-mcp-processing.mjs` | 0，含结果输出所有权断言 | `interfaces/mcp.log` |
| `node scripts/test-capability-meta.mjs` | 0，63 项；系统词 1200 字增量预算门通过 | `capability-meta.log` |
| `node scripts/test-agent-derived-registry.mjs` | 0，完整目录快照与旧 vectorize 快照通过 | `registry.log` |
| `node scripts/test-agent-derived-goalrun-enhance.mjs` | 0，29/29 | `interfaces/goalrun.log`、`interfaces/goalrun/summary.json` |
| `node --experimental-strip-types src/core/skinTextureLocal.test.ts` | 0，79 项 | `skin-local-final.log` |
| `pwsh -NoProfile -File work/build-cache/up-s3/native/build-rust-harness.ps1` | 0，实际源模块独立编译 / 链接；**不算 Cargo 门禁通过** | `native/rust-harness-build.log`、`native/rust-harness-manifest.json` |
| `work/build-cache/up-s3/native/rust-native-tests.exe --exact skin_texture::tests::applied_preview_skips_first_masked_face_and_uses_the_changed_second_face --nocapture` | 0，主代理独立运行 1 项 | `native/independent-preview.log` |
| `work/build-cache/up-s3/native/rust-native-tests.exe --exact skin_texture::pixels::tests::diagnostic_support_accumulates_selected_pixels_even_when_increment_is_zero --nocapture` | 0，主代理独立运行 1 项 | `native/independent-support.log` |
| `work/build-cache/up-s3/native/rust-native-tests.exe --exact skin_texture::tests::real_sample_from_environment --ignored --nocapture` | 0，缺必填环境变量明确跳过；**没有跑真人样张** | `native/sample-no-env.log` |
| `rustfmt --edition 2021 --check --config skip_children=true src-tauri/src/skin_texture.rs src-tauri/src/skin_texture/pixels.rs` | 0 | `rustfmt.log` |
| `git diff --check` | 0；已有换行警告 | `diff-check-final.log` |

接口分工的检查经主代理审查实际 diff、对应命令 / 日志 / 退出码后复用；主代理独立运行核心接线、取消、Alpha、旧签名、蒙版 UI 与两个原生关键单测。原生可执行文件的源码 SHA 与 `native/source-sha256.json` 一致后才采用其结果。

新增行为断言先红后绿（`skin-red2.log`、`input-red.log`、`interfaces/README.md`）。迭代中出现的图标 / Modal 属性 / 未使用导入类型错误均已修复。首次完整 engines 有一项旧 SeedVR2 阶段断言失败：伪服务在 WebSocket 尚未握手时就返回 history 完成，执行事件未发出；修正伪服务为发出执行事件后才完成，定向和最终整组通过，未改 SeedVR2 产品逻辑。批量 UI 的 resize 抢跑也只修测试等待，未改产品视觉。没有未解决的新前端 / 替身测试失败。

Cargo 拒绝访问与 up-s2 的环境阻塞一致：`src-tauri/target/debug/.fingerprint/momo-canvas-e22a8a7d169006b5/lib-momo_canvas_lib`。本轮未调整权限、清理常驻 target 或将独立 rustc 验证冒充完整 Cargo check。

## 界面证据

最终图片位于 `skin/evidence/`，包含 light / dark / black 及 640×860 窄窗口：

- [浅色面板](skin/evidence/skin-panel-light.png)、[深色面板](skin/evidence/skin-panel-dark.png)、[黑色面板](skin/evidence/skin-panel-black.png)
- [窄窗手工蒙版](skin/evidence/skin-mask-narrow.png)、[窄窗质感详情](skin/evidence/skin-details-narrow.png)
- [浏览器禁用说明](skin/evidence/skin-browser-disabled.png)
- `skin-layouts.json`：面板与浮层实测无横向溢出。

这些是合成图片与原生命令替身的真实组件截图，不是 FaceUpDAT 真人效果验收。未使用桌面电脑控制。

## 兼容、待补和清理状态

- 非 VOSR 节点签名逐字符保持旧格式；缺省关闭的旧 VOSR 签名也保持 `:vosr`。旧画布、未运行节点和旧结果可打开，结果角标依实际快照显示。
- 手工选区已经交付；组输入 / 文字混接 / 多图顺序与运行器一致，原有全局蒙版正圆 / Alt 减选 / 撤销 / 清空通过。质感关闭不调用也不加载 FaceUpDAT。
- **待沙箱外复跑：完整 Cargo check、真实照片 / 多脸 / 自动皮肤区与对齐阈值、GPU 视觉、实际桌面原生流程。** 新原生 previewRect 需要现有 Tauri 宿主重建后生效，本轮没有启动或重启软件。
- 真人样张命令见 [native/README.md](native/README.md)：`MOMO_SKIN_BASE` / `MOMO_SKIN_SOURCE` / `MOMO_SKIN_OUT_DIR` 必填，MASK / TIER / STRENGTH 可选；输出 JSON / PNG、总变动像素、有效皮肤域外变动（断言 0）、Alpha 变动（断言 0）、RMS 和阶段耗时。未设置真实样张时只打印跳过。
- 自动执行策略拒绝了删除本轮 7 个 Vite 缓存目录和独立 Rust 测试 exe / pdb 的清理命令，仅返回 `blocked by policy`；没有改工具绕过。**本轮实际释放 0 字节**，这些可再生成产物仍留在 up-s3（约 215 MiB），证据和源码记录完整保留。常驻 Rust worktree / target、共享模型 / ORT 缓存、up-s1 / up-s2 均未清理。
