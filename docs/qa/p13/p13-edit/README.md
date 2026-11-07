# P13-W10：多框缩放与②③④差量撤销

已完成两项功能及本轮必要验收。7 个指定脚本、tsc 和生产构建均退出 0。工作由本工作区内的 Codex 直接完成；未委派、未提交或推送、未启动 MOMO、未请求真实模型。

## 根因与改法

- 旧版仅主选中有四角，缺少多框缩放。现在外包框显示八手柄，所有未锁定选择共享仿射变换；先共同夹紧比例，再经 `clampPosterPlanBox` 校验每件，避免逐件夹紧引起相对位置漂移。锁件保留原值并提示数量。
- 指针预览只改局部临时状态，松手一次写回；Esc / pointercancel 恢复起始框和选择。角手柄默认自由，Shift 锁比例，Alt 中心缩放；边手柄只动单轴。手柄命中优先于修饰键选框。
- 历史沿用字段差量，增加步骤归属与 `assembly` 差量；组装仅记录本组节点/连线及其守卫，不增加整表快照。③文字、字体、颜色、误识别、蒙版和逐件描述/参数，④顺序、显隐、组装、位置与缩放均可撤销/重做。
- 已组装件的颜色修改会自动刷新原生文字与图层组；这次刷新合入同一步颜色历史。撤销同步恢复颜色和组内字层，其他件迟到的新结果保留。OCR、重绘和去字任务本身不写历史。
- 后台结果沿用 `partResultGuard`；目标变化就跳过。其他步骤的人工编辑只更新旧历史未拥有字段的守卫，避免把人工校对误判为后台覆盖。`mergeOcrPending` 原放行规则保留。
- 大图片叶节点直接比较引用/值，替代守卫中的整对象 JSON 序列化。历史按节点在模块内存保存，校验画布、源图与 job；关闭重开保留，换源清空，运行时重建不恢复。读取草稿期间的快捷键不消费历史。
- 组装缓存旧脚本首次测到 P95 17.0ms，基线同场景 18.7ms。CPU 剖析确认选层会重建十行 JSX；现在复用未变化行，外部回调经 ref 读取最新入口，避免陈旧闭包。另修正了撤销独显后再次 Alt 独显无效。

## 常量与边界

- 历史：②③④的撤销与重做合计最多 50 步；方向键 500ms 合并；文字同一焦点内 700ms 停顿分段，失焦立即分段。
- 手势：普通拖动阈值 3 CSS px，修饰键框内点击容差 6 CSS px；每件最小尺寸为原图 1 像素；保持画布内共同边界。
- 快捷键：Ctrl/Cmd+Z、Ctrl/Cmd+Shift+Z、Ctrl+Y 按当前步骤操作；输入框、文本域及可编辑内容交给原生撤销；忙碌、报价和手势中不消费历史。
- `quickElementFingerprint` 输入、本机结果就绪规则、原位导出/Worker 核心和 `backgroundSession` 均逐文件与基线核对不变，详见 `summary.json` 的 `unchanged`。

## 重新实测

| 项目 | 基线 / 改前 | 最终值 | 门槛 |
| --- | --- | --- | --- |
| 多选八手柄 | 0 个（断言失败） | 8 个，真实鼠标测试通过 | 8 个 |
| ③文案撤销 | 仍为 Baseline，未恢复 Hello | 文案/字体/颜色等均往返正确 | 差量撤销 |
| 选择/移动处理帧 P95 | — | 7.7ms（478 帧） | ≤16ms |
| 多框缩放处理帧 P95 | 旧版无此能力 | 4.5ms（321 帧，最大 9.9ms） | ≤16ms |
| 真实任务撤销/重做 | 4,398,237 字节、6 件 | P95 3.8ms，最大 5.7ms（31 次） | 单次 ≤50ms |
| 4K 十件选层/参考切换 P95 | 18.7ms | 5.9ms | ≤16ms |
| 组内文字选择 P95 | — | 4.0ms | ≤16ms |

撤销测量从产品 capture 监听器之前开始，在产品处理之后的 capture 监听器结束，并 flush React / 读取布局；覆盖 stopPropagation，未把采样提前到实际撤销之前。真实任务采样期间超过 50ms 的 longtask 为 0。选择与缩放沿用同显示帧输入至 React 提交/布局的工作量之和，排除 vsync 空闲。

基线负向对照本轮重新运行：两脚本分别以缺少八手柄、③文案未恢复而退出 1，属于预期 RED，见 `baseline/`。早期组装缓存失败原始报告保留在 `before/assembly-cache.json`，没有降低断言。

## 测试结果

| 命令 / 脚本 | 数量 | 退出码 |
| --- | --- | --- |
| `node scripts/test-parts-selection-runtime.mjs` | 40 | 0 |
| `node scripts/test-parts-undo-steps-runtime.mjs` | 22 | 0 |
| `node scripts/test-parts-popover-runtime.mjs` | 27 | 0 |
| `node scripts/test-parts-merge-text.mjs` | 37 | 0 |
| `node scripts/test-parts-layer-groups-runtime.mjs` | 9 | 0 |
| `node scripts/test-parts-assembly-cache-runtime.mjs` | 19 | 0 |
| `node scripts/test-parts-panel-perf-runtime.mjs` | 7 个场景 | 0 |
| `tsc`（构建首段） | 全项目 | 0 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p13-edit/dist` | 生产构建 | 0 |

附加性能统计仍有差距：P10 弹窗开关 P95 21.8ms、运行中切换预览 P95 62.2ms，超过 16ms。原脚本对这两项未设退出门禁；其单行更新、进度只刷新状态栏等门禁通过。本任务多框缩放 ≤16ms、单次撤销 ≤50ms 已达标；未调整任何旧断言。

构建仍有分块大小、动静态导入混用及继承的 npm store-dir 配置提示；无编译错误。产物在 `work/build-cache/p13-edit/dist/`。

旧回归脚本的断言未改。`run-p13-edit-regressions.mjs` 在本任务缓存中复制运行入口，仅替换旧的缓存/证据路径，反向替换逐字校验，并记录原文件和运行副本 SHA-256；Popover 由它启动隔离 Vite。全部使用 1470，watch 忽略 work/docs/src-tauri，依赖入口有界。原始日志在 `work/build-cache/p13-edit/*-final.log`。

## 改动文件

- `src/modules/canvas/PosterPlanOverlay.tsx`
- `src/modules/canvas/QuickElementsPanel.tsx`
- `src/modules/canvas/parts/AssembleStep.tsx`
- `src/modules/canvas/parts/AssemblyLayers.tsx`
- `src/modules/canvas/parts/PartItemPopover.tsx`
- `src/modules/canvas/parts/PartSheetTextControls.tsx`
- `src/modules/canvas/parts/PartTextControls.tsx`
- `src/modules/canvas/quickElements.css`
- `scripts/test-parts-selection-runtime.mjs`
- `scripts/test-parts-undo-steps-runtime.mjs`
- `scripts/run-p13-edit-regressions.mjs`
- `docs/qa/p13/p13-edit/`：本 README、汇总、基线/失败与最终 JSON、精选截图。

## 证据与限制

[汇总 JSON](summary.json) · [选择结果](selection/selection-runtime.json) · [撤销结果](undo-steps/undo-steps-runtime.json) · [旧回归汇总](regressions/summary.json)

[浅色多框](selection/resize-light.png) · [深色多框](selection/resize-dark.png) · [黑色多框](selection/resize-black.png)

证据仅保留六张关键截图。旧回归 JSON 保留实际采集时的完整截图清单；未收录图片按相同相对路径移到 `work/build-cache/p13-edit/qa-screenshots/`，映射见 `screenshot-archive.json`。真实用户夹具只读使用，未复制到证据或 Git。

所有交互为真实 React 组件和隔离 Chromium 的鼠标/键盘事件；桌面 IPC、OCR、LaMa 和模型边界使用离线桩。未验证原生 MOMO 手感、真实 OCR/LaMa 或 Photoshop GUI。必需脚本与构建均退出 0，附加性能未达项已按原始统计列出。

指定暂存命令被沙箱拒绝：工作树 Git 索引在工作区外。之后仅用只读 diff 审阅，没有尝试替换索引或提升权限；未提交、未推送。
