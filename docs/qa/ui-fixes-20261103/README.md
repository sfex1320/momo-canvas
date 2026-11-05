# U1 界面修复验收 · 2026-11-03

0–6 项代码改动完成，前端类型检查、构建、Rust 离线检查及下列回归通过。**任务管理器界面对照、原生 MOMO GUI、AMD/Intel 实机仍未验证**，不能据此宣称监控已与本机任务管理器实测一致。

没有委派、提交、推送、建立分支或 worktree；没有主动启动/重启/终止 MOMO、Tauri 或 Vite。复用 `http://[::1]:1430`。用户已有开发宿主可能因 Rust 文件变更自行重编译，此行为未作为 GUI 验收。临时目录使用项目 `work/build-cache/tmp`，Cargo target 核对为 `G:/Project/momo智能画布/src-tauri/target`。没有模型付费调用或服务器操作。

## 复现、根因与行为变化

| 项目 | 根因与源码位置 | 改动与验证 |
|---|---|---|
| 0 过期断言 | `scripts/test-vector-rebuild-lifecycle.mjs:58` 仍把不透明新稿的 `flatColors` 断言为 2；基线实际为 undefined。 | 改名为“透明与不透明新稿都不注入色数，旧稿色数原样保留且重开不重复扫描”；保留透明新稿未注入、旧稿 2 原样读回、首次扫描、重开不扫描的检查，只把不透明新稿改为 undefined。最终 88/88。 |
| 1 监控采样 | `src-tauri/src/sysmon.rs:21`、`:51`、`:127`：旧逻辑由前端调用驱动 sysinfo 刷新，CPU/内存口径与 Utility/使用中不同；GPU 只有 NVML 第 0 张卡。 | 后台固定一秒采样，IPC 只读快照；CPU 优先 PDH Processor Utility；内存从物理总量排除可用和已修改页；GPU 由 DXGI 枚举并按 LUID 关联 Windows GPU Engine / GPU Adapter Memory，所有物理引擎按进程求和后取最忙者，包含 3D、Compute、Copy 等。NVML 仅补缺项，来源写入悬停信息。 |
| 1 主卡 | `src-tauri/src/sysmon.rs:76`：只取第 0 张 N 卡无法表达多适配器。真实采样还暴露两条同型号同容量适配器，一条没有有效计数器。 | 优先专用显存最大的硬件卡；容量相同时优先有计数器的记录，避免空记录覆盖主卡。悬停显示全部适配器数据及来源。缺项显示不可用，浏览器服务仍返回 null，真实监控组件不挂载。 |
| 1 按钮下沉 | `src/modules/canvas/canvas.css:5379`：`.sysmon-wrap` 的 `align-items:center` 把按钮按较高的面板垂直居中。 | 改为顶部对齐。浏览器使用真实 CSS 夹具，开关前后按钮矩形完全相同。检查了 `.gd-toolbar` / `.cf-toolbar-actions` / `.gd-side-panel` 和编辑菜单：ComfyUI 已顶部对齐、侧面板绝对定位；编辑菜单为 Portal，未发现需要修改的同类高度问题。相关工具栏三宽度断言通过。 |
| 2 高清选项 | `src/modules/canvas/NodeEditMenu.tsx:205`：长文案在按钮窄宽度时换行；旧行缺少单行约束。 | “平面拆件清理”改为“平面拆件”，四等分网格、单行等高、统一字号和间距。三主题 × 1024/1280/1440 实际编辑菜单无文字溢出。 |
| 3 箭头 | `src/modules/canvas/canvas.css:5614` 附近紧凑模型标签限宽 180px，箭头紧随标签，没有消化剩余空间；外框本来已全宽。 | `src/ui/PopSelect.tsx:176` 增加箭头语义类；`src/styles/base.css:693` 给箭头 `margin-left:auto`。统一修复 ModelPicker/PopSelect；保留工具栏按内容宽度显示的胶囊。真实扩图和参数/编辑/设置/工具栏四类夹具通过；不需改 ModelPicker 的选择语义。 |
| 4 瀑布流 | `src/modules/canvas/canvas.css:5563`：旧实现是普通 Grid，整行被最高卡撑高。 | `src/modules/canvas/ComfyConfigPanel.tsx:24` 用实测卡高排布；自动每列最小 245px、手动最小 180px，窄面板降列。长文本跨相邻两列，后续短卡回填跨列空位，DOM/键盘阅读顺序保留；布局高度不使用受入场 transform 影响的矩形。72 组几何断言检查更早可容纳空位、跨列宽度、不重叠与不溢出。 |
| 5 滑杆 | `src/modules/canvas/canvas.css:3134` 旧 `.range` 主要设置 accent-color；多个模块恢复浏览器原生 appearance，另有多套伪轨道，深色主题出现默认灰色矩形。 | `src/styles/base.css:695` 统一轨道、填充、滑块、悬停、键盘聚焦及禁用皮肤，颜色/尺寸/间距全部使用主题令牌。17 个组件文件的 32 处 range 只增加样式用的填充宽度，保留原 value/min/max/step、事件和业务逻辑。 |
| 6 批量删除 | `src/modules/shell/Titlebar.tsx:62` 只有逐张彻底删除，没有批量确认。 | 标题右侧增加一键清空/删除本页，右缘对齐网格。二次确认明确不可恢复及数量；取消不删除，确认逐张调用原 onPurge。页码收敛、原空态保留。`src/core/stores/boardStore.ts:1852` 限制只能 purge 历史记录，保护当前及打开的画布；确认期间恢复的画布会从待删除数量排除。 |

长文本跨列会改变视觉上的左右阅读顺序；DOM 和 Tab 顺序仍按原参数定义。采用空位回填来解决跨列与瀑布流的冲突，没有回退成整行网格，也没有缩短文本编辑区。

## 滑杆检查位置

完整 32 处定位、表达式与范围见 [slider-inventory.json](slider-inventory.json)。以下均只改样式属性：

| 文件 | 检查位置 |
|---|---|
| `src/modules/canvas/EditPanels.tsx` | 本地高清细节强度 |
| `src/modules/canvas/GenConfigPanel.tsx` | 创意度、视频时长 |
| `src/modules/canvas/NodeEditMenu.tsx` | 扩图四边、尺寸 MP/倍率、笔刷、标记透明度 |
| `src/modules/canvas/nodes/MultiAngleNode.tsx` | 水平环绕、俯仰、景别 |
| `src/modules/canvas/nodes/RelightNode.tsx` | 打光亮度 |
| `src/modules/canvas/PrecisionCutout.tsx` | 精细蒙版画笔 |
| `src/modules/canvas/sceneComposite/SceneEditor.tsx` | 合成画笔 |
| `src/modules/canvas/VectorRebuildPanel.tsx` | 原图叠加透明度 |
| `src/modules/canvas/VectorSmartControls.tsx` | 色数及智能矢量参数 |
| `src/modules/canvas/VectorStructuredAdjustment.tsx` | 部件点数、平滑度 |
| `src/modules/comfy/ComfyParamField.tsx` | ComfyUI 数字滑杆 |
| `src/modules/director/ThreeDPage.tsx` | 比例、光强、骨骼三轴 |
| `src/modules/director/threed/MotionPanel.tsx` | 预演时间 |
| `src/modules/director/timeline/AudioMixer.tsx` | 混音音量 |
| `src/modules/director/timeline/PostTimeline.tsx` | 时间线音量 |
| `src/modules/settings/tabs/SoundTab.tsx` | 提示音音量 |
| `src/modules/studio/post/PostStation.tsx` | 后期音量 |

三主题的 8 类 CSS 宿主夹具覆盖正常、悬停、键盘聚焦、禁用状态。轨道对面板背景最低 **3.50:1**，填充与滑块最低 **4.26:1**；逐项计算在 [browser-results.json](browser-results.json)。修前截图加载本次修改前留存的真实 CSS，修后截图加载当前 CSS；这是样式宿主夹具对比，不冒充全部原生页面截图。

| 主题 | 修前 | 修后 |
|---|---|---|
| 云白 | [修前](sliders-before-light.png) | [修后 1280](sliders-after-light-1280.png) |
| 深空蓝 | [修前](sliders-before-dark.png) | [修后 1280](sliders-after-dark-1280.png) |
| 深邃黑 | [修前](sliders-before-black.png) | [修后 1280](sliders-after-black-1280.png) |

另保存全部三主题 × 1024/1280/1440 的 `sliders-after-*`、`enhance-*`、`outpaint-*`、`comfy-*`、`history-*` 截图。代表性真实组件：[扩图](outpaint-dark-1024.png)、[高清](enhance-dark-1024.png)、[瀑布流](comfy-dark-1440.png)、[带跨列回填的实际工作流](asset-comfy/wide-auto.png)、[历史确认](history-light-1280.png)。

## 原生采样与任务管理器对照边界

真实 Windows 测试执行的是当前 `sysmon.rs` 的 Sampler，没有启动 MOMO。5 个一秒间隔样本见 [native-samples.json](native-samples.json) 和 [sysmon-test-final.log](sysmon-test-final.log)。

| 指标 | 本次真实采样 | 任务管理器界面 |
|---|---|---|
| CPU | 13.36%–15.04%，Processor Utility | **未验证** |
| 内存使用中 | 约 40.57–40.59 GiB，总物理量约 63.92 GiB | **未验证** |
| 主 GPU | RTX 5090，98.83%–100%，Windows GPU Engine | **未验证** |
| 专用显存 | 约 30.84 / 31.44 GiB，GPU Adapter Memory | **未验证** |

尝试通过电脑控制打开任务管理器时，自动审批拒绝，原文为 `Computer Use was not approved to use 任务管理器`，没有返回更具体原因。没有换工具绕过，因此不能给出任务管理器的并排差值，也没有编造误差范围。已停止桌面操作；该接口没有可用的释放方法，无法主动确认接管状态。

口径依据：[微软 CPU Utility 说明](https://learn.microsoft.com/en-us/troubleshoot/windows-client/performance/cpu-usage-exceeds-100)、[微软 GPU 任务管理器说明](https://devblogs.microsoft.com/directx/gpus-in-the-task-manager/)、[PDH 英文计数器接口](https://learn.microsoft.com/en-us/windows/win32/api/pdh/nf-pdh-pdhaddenglishcounterw)。代码使用最忙引擎而非多引擎直接相加；CPU 展示限于 0–100%。各 Windows 版本、采样时刻和任务管理器刷新速度仍可能导致差异，需要实际界面对照才能判断。

新增的只有已缓存 `windows 0.61` crate 的 Performance/DXGI feature，没有新增 crate 或修改 Cargo.lock；`cargo check --offline` 成功。AMD/Intel 走同一 DXGI/PDH 路径，**未在 AMD/Intel 硬件验证**。缺失计数器时来源明确标识备用或不可用，不宣称所有驱动支持。

## 命令与结果

所有命令均在主仓执行，TEMP/TMP/TMPDIR 指向 G 盘项目临时目录。

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | 0 错误，退出 0；[日志](tsc-final.log) |
| `npm run build` | tsc + Vite 成功，退出 0；[日志](build-final.log)。保留现有大 chunk 提示，非功能验收依据。 |
| `cargo check --offline --manifest-path src-tauri/Cargo.toml` | 退出 0；[日志](cargo-check-final.log)，现有其他模块 warnings 保留。 |
| `cargo test --offline --manifest-path src-tauri/Cargo.toml --lib sysmon::win::tests -- --nocapture` | 2/2，包含多进程/多引擎聚合、真实 Windows 采样与主卡有效值保护。未运行完整 Rust suite。 |
| `node scripts/test-vector-rebuild-lifecycle.mjs` | 88/88；[修前失败](vector-baseline.log)、[修后](vector-final.log)。 |
| `node scripts/qa/ui-fixes.mjs` | 全通过：三主题三宽度、72 组瀑布流、滑杆计算对比度、历史取消/数量/页码/空态/恢复竞态；[日志](browser-qa.log)。 |
| `node scripts/test-comfy-controls-ui.mjs` | 17/17；[日志](comfy-controls.log)。 |
| `node scripts/qa/asset-comfy-layout.mjs` | 36/36，含浏览器真实组件及隔离 Tauri IPC 拖拽协议，非原生 GUI；[结果](asset-comfy/ui.json)。本轮设置 `MOMO_QA_EVIDENCE_DIR` 定位产物。 |
| `node scripts/qa/canvas-hotkeys.mjs` | 206 条通过，退出 0；[日志](canvas-hotkeys.log)。 |
| `node scripts/test-hotkeys.mjs` | 退出 0 |
| `node scripts/test-comfy-widget-meta.mjs` | 退出 0 |
| `node scripts/test-comfy-input-map.mjs` | 退出 0 |
| `node scripts/test-comfy-branches.mjs` | 退出 0 |
| `node scripts/test-comfy-execution.mjs` | 退出 0 |
| `node scripts/test-board-explicit-revision.mjs` | 退出 0 |
| `node scripts/test-board-passive-measurement-persistence.mjs` | 退出 0 |

最后七个回归的退出状态在 [regression-results.txt](regression-results.txt)，完整日志在项目 `work/build-cache/ui-fixes-20261103/`。本轮差异的空白检查无错误。

既有资产/布局 QA 还存在过期断言：把早已改成 PopSelect 的任务字段当 textbox（[原脚本重现](asset-comfy-baseline.log)）；间距断言忽略已有“仅运行本节点”按钮；行优先断言与本次明确要求的瀑布流冲突。分别更新为读取同一个任务选项、检查实际相邻按钮间距、检查跨列/回填/顺序/列数，未改生产任务参数或运行语义。`comfy-controls.tsx` 夹具改用生产 ComfyMasonry，保留该夹具原有默认两列，生产自动模式另由新 QA 覆盖。

## 改动文件与剩余限制

完整代码/测试文件及修改前后 SHA-256 见 [changed-files.json](changed-files.json)，包括监控链路、共享选择器/样式、ComfyUI 面板、历史弹窗/store、上表 17 个滑杆组件及相关测试。源码差异审查保存在 `work/build-cache/ui-fixes-20261103/review.patch`；只纳入本次增量，原有未提交内容保留。没有业务范围外源码修改；新增范围均为本任务允许的测试、QA 和 G 盘中间产物。

未验证：MOMO 原生 GUI 的完整交互、任务管理器并排对照、AMD/Intel 实机、物理多 GPU 切换和驱动缺计数器场景。截图及浏览器 store/IPC 验证不等价于这些验收。批量删除复用原 purge 清理链，没有额外扩张到删除其他资产或当前画布。
