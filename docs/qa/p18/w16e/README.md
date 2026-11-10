# P18-W16e：非 Agent 测试收尾与行为判定

本任务本人完成；仅使用当前工作区和已提供的只读依赖，没有外部 Agent、子 Agent、Codex CLI、提交或推送。基线树为 `d51f68e2fc156262f920359d88e18851187913b7`。未改 AGENTS.md、Rust、账户或模型配置，未启动 MOMO、真实 Python/ComfyUI/GPU 或付费生成；没有生产构建。

33 项名单最终：**21 项退出 0**（本次修复 20 项，给定基线已修复 1 项）；3 项依要求缺构建产物明确退出 1；5 项契约/旧期望保留待裁定；2 项因原生依赖或历史树缺失退出 1；2 项按任务限制未执行（null）。没有删除、skip、降低断言或把缺环境计为通过。完整表见下方及 [matrix.json](matrix.json)。

## 产品代码与界面

只改 `src/core/canvasTask/execution.ts` 两行状态投影：暂停且仍有 unknown/submitted 尝试的画布方案显示「受阻」，阶段及悬停提示说明提交结果待核对；已知结果的暂停仍保持「已取消」。不改账本、不重新提交、不自动采用或取消任务。同步新增 [画布任务恢复说明](../../../使用说明/MOMO画布任务恢复-使用说明.md)。

原失败测试红灯 1 → 修复后 0；现有恢复/幂等/无模型断言保留，新增七种状态边界及只读检查。原任务中心组件＋真实投影函数 AST 的隔离浏览器验收共 6 项退出 0，无页面异常。截图为 [云白](ui/light-1280.png)、[深空蓝](ui/dark-1280.png)、[深邃黑](ui/black-1280.png)，窄窗为 [云白 480](ui/light-480.png)、[深空蓝 480](ui/dark-480.png)、[深邃黑 480](ui/black-480.png)。控件布局没有修改；截图不代表原生 MOMO 重启验收。

## 四项行为判定

1. **恢复状态：按回归修复。** `git log -S cancelled` 和实际 diff 定位至 `13ae4fbc`：此前非运行/待复核任务统一 blocked，该次检查点将所有 paused 改为 cancelled。提交说明没有这项产品决策，AGENTS 也没有允许把未知提交展示为已取消的规定。仅恢复未知提交的 blocked 投影，已知暂停展示不动。
2. **Comfy 图片/视频：保留待裁定。** `git log -S _readLocal` / `git log -L 83,96:src/core/comfyOutput.ts` 定位至 `3292f9e8`，是首次检查点收录，没有说明取消本机恢复的决策。实现中的“同名文件缺原 job/字节证明”有明确安全动机，但源码注释不足以替代任务要求的提交说明/AGENTS 依据。方案 A：正式确认 HTTP-only，再严格断言不读取本机端口；好处是避免旧同名文件冒充，代价是服务离线/Origin 受限时无法用显式目录恢复。方案 B：恢复显式本机端口；好处是恢复旧离线合同，代价是必须补足原 job/文件归属证明与取消/时限边界，不能只凭同名文件。该归属影响不适合在测试收尾中盲目恢复，产品和断言均未改。
3. **APIMart：当前声明与实际请求一致，尾帧旧期望待裁定。** 实际是 firstFrame=forwarded、lastFrame=forwarded、referenceImages=first-only、video/refAudio=dropped。独立使用原模板＋变量构造器＋presetVideoParameters＋render 核验：首帧、首尾帧接受；单/双参考图模式、参考视频、参考音频被 strict 拒绝，HTTP 为 0。**没有证据表明多参考图被全部转发。** 尾帧适配首次见于 `3292f9e8`，提交说明及 AGENTS 未说明该功能决定。方案 A：确认保留既有首尾帧路线，仅更新尾帧期望并严格核对双帧角色/顺序，继续拒绝参考图；代价是需要正式产品依据。方案 B：撤回尾帧适配以匹配旧测试；代价是破坏已有上传生命周期路线及其通过的隔离测试。没有擅选，也没有将请求转发冒称真实后端支持。详见 [离线请求证据](apimart-contract.json)。
4. **P11-W6 host diagnostic：建议退役常规回归用途，保留历史脚本。** `0e45d1dd` 首次加入；[当时说明](../../parts-workflow-20261104/p11-w6/README.md)明确用于证明 W4 前后同一个旧节点身份＋稀疏画布夹具错误，脚本还要求两套历史实现都抛 `reading 'some'`。这不是当前正确行为合同，更新为当前源码会改变诊断目的；缺历史树时也不能稳定运行。建议由 Claude 从常规发现名单退役、需要历史复核时手动带完整树执行。本轮脚本保留原样，未删除或改 skip。

全部历史命令、退出码与原输出保存于 [history.json](history.json)。

## 另两项旧断言

- `test-capability-meta.mjs`：ID 集合一致，原 pin `f3040c…`，当前 `82f9d5…`；重建 `13ae4fbc^` 为 `bf25aa…`，也不能复现 pin。实际当前/历史描述差异是 `assets.search` 与 `canvas.arrange`（含 validationIsPure），见 [逐字段差异](capability-descriptor-diff.json)。只修证据输出、保存真实快照，未重录 hash。
- `test-codex-strict-adapter.mjs`：新依赖已接真实模块，41 项通过；仍有 1 项要求接受重复 wait 选项。P18 G2 的实施及使用说明明确要求规范化后拒重，但该函数在给定基线树中尚未进入已提交历史，`git log -S assertDistinctAgentGoalOptions` 无记录。按本任务“提交说明或 AGENTS 才更新期望”的限定，保留原断言，建议主仓补足依据后改为严格拒重断言；未撤回 G2 产品校验。

## 验证

| 命令/范围 | 退出码 | 实测 |
| --- | ---: | --- |
| 名单内直接测试 | 各见表 | 21 通过，10 退出 1，2 未执行；其中 3 个退出 1 为指定的缺产物处理 |
| `test-canvas-subscription-regressions.mjs --match=^scripts/(?!test-agent-)` | 0 | 全部 42 项非 Agent 回归；不以筛选结果冒称 Agent 整套通过 |
| `test-group-toolbar-regressions.mjs` | 0 | 五项入口均通过 |
| `test-p10d3-regressions.mjs` | 0 | 九项全部通过 |
| 打包后 `projectWorkspace.test.ts` | 0 | 验证自注册加载器兼容临时输出目录，原测试断言全部执行 |
| `npx --no-install tsc --noEmit` | 0 | 无 TS 错误；仅现有 npm store-dir 提示 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 只跑 1 次，162 静态链接通过、0 失败、23 未覆盖、11 部分覆盖，918.9 秒；不等于真实执行这些测试 |
| 原投影/任务中心三主题与窄窗 | 0 | 6 项，无页面异常，无原生应用操作 |

构建依赖三项均实测缺产物退出 1，消息明确指出缺失路径、前置动作和变量，不自动构建、不将缺产物判为测试成功。Worker 指定 `MOMO_QA_DIST`；W4 面板同时指定对应 `MOMO_QA_BUNDLE_REPORT`。本工作区没有生产 dist，正向 Worker/面板验收交主仓，不复述为本轮通过。

## 结论表

| 测试名 | 失败原因 | 类别 | 处理 | 修后退出码 |
| --- | --- | --- | --- | ---: |
| `src/core/directorIsolation.test.ts` | Node 直接执行不能解析生产模块的无扩展名 TS 导入、TSX 和 ?raw 资源。 | 测试基础设施问题 | 各测试先注册现有 TS/Vite 资源加载器，再动态导入真实模块；混合 type import 保留。加载器路径以工作区为准，兼容测试被打包到临时目录。 | 0 |
| `src/core/scriptIngest.test.ts` | Node 直接执行不能解析生产模块的无扩展名 TS 导入、TSX 和 ?raw 资源。 | 测试基础设施问题 | 各测试先注册现有 TS/Vite 资源加载器，再动态导入真实模块；混合 type import 保留。加载器路径以工作区为准，兼容测试被打包到临时目录。 | 0 |
| `src/core/services/comfyVideoSpec.test.ts` | Node 直接执行不能解析生产模块的无扩展名 TS 导入、TSX 和 ?raw 资源。 | 测试基础设施问题 | 各测试先注册现有 TS/Vite 资源加载器，再动态导入真实模块；混合 type import 保留。加载器路径以工作区为准，兼容测试被打包到临时目录。 | 0 |
| `src/core/services/videoGenBodies.test.ts` | Node 直接执行不能解析生产模块的无扩展名 TS 导入、TSX 和 ?raw 资源。 | 测试基础设施问题 | 各测试先注册现有 TS/Vite 资源加载器，再动态导入真实模块；混合 type import 保留。加载器路径以工作区为准，兼容测试被打包到临时目录。 | 0 |
| `src/core/studio/projectAssetRouter.test.ts` | Node 直接执行不能解析生产模块的无扩展名 TS 导入、TSX 和 ?raw 资源。 | 测试基础设施问题 | 各测试先注册现有 TS/Vite 资源加载器，再动态导入真实模块；混合 type import 保留。加载器路径以工作区为准，兼容测试被打包到临时目录。 | 0 |
| `src/core/studio/projectWorkspace.test.ts` | Node 直接执行不能解析生产模块的无扩展名 TS 导入、TSX 和 ?raw 资源。 | 测试基础设施问题 | 各测试先注册现有 TS/Vite 资源加载器，再动态导入真实模块；混合 type import 保留。加载器路径以工作区为准，兼容测试被打包到临时目录。 | 0 |
| `src/core/studio/specCapability.test.ts` | Node 直接执行不能解析生产模块的无扩展名 TS 导入、TSX 和 ?raw 资源。 | 测试基础设施问题 | 各测试先注册现有 TS/Vite 资源加载器，再动态导入真实模块；混合 type import 保留。加载器路径以工作区为准，兼容测试被打包到临时目录。 | 0 |
| `test-apimart-frame-upload-lifecycle.mjs` | P18 runner 新增的 Worker 工厂包含 import.meta.url，CommonJS VM 无法解析。 | 测试基础设施问题 | 仅将 VM 内 import.meta.url 替换为该真实源文件 URL；未执行的 Worker 仍无可用端口，原上传、预算、归属与迟到写回断言不变。 | 0 |
| `test-asset-preview-runtime.mjs` | 脚本依赖外部 Vite 服务；独立运行时连接被拒。节点改字另遇到 ag-psd 未预构建的 CJS/ESM 导出错误。 | 测试基础设施问题 | 各脚本自行启动并关闭独立 Vite，使用当前 QA 端口、G 盘缓存、watch 排除项；显式预构建真实依赖。原交互、尺寸、像素及单请求断言保留。 | 0 |
| `test-canvas-job-recovery.mjs` | 13ae4fbc 将所有 paused 投影成 cancelled，连应用中断后仍有 unknown/submitted 的任务也显示已取消。提交说明没有这项行为决策。 | 产品缺陷 | 最小修复状态投影：paused 且含 unknown/submitted 时为 blocked，并给出待核对阶段提示；已知结果的暂停仍 cancelled。原 blocked 期望保留，新增七种状态/尝试边界、只读及不重复投影检查。 | 0 |
| `test-canvas-subscription-regressions.mjs` | 公共快捷键 VM 夹具没有动态 import 端口；P18 W4 将语音入口改成按需加载后，接线检查抛 ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING。 | 测试基础设施问题 | 只修改公共辅助 scripts/qa/canvas-hotkeys-scopes.mjs：AST 将 import 语法接到仅允许 voiceChat 的隔离端口，等待真实 Promise 微任务；单次调用和长按保护断言不变。三条入口的完整非 Agent 相关回归通过。 | 0 |
| `test-capability-meta.mjs` | 目录 ID 集合一致，但描述与 validationIsPure 已改变，旧非元数据描述 hash 不匹配。 | 测试期望过时（待裁定） | 仅修证据输出并保存真实目录快照。定位差异为 assets.search 与 canvas.arrange；13ae4fbc^ 重建 hash 也不等于旧 pin，不能盲目重录。G2 提供当前排版说明，但未取得旧 pin 的完整可追溯基线及所需提交/AGENTS 依据，原 hash 断言保留。 | 1 |
| `test-codex-strict-adapter.mjs` | 补齐 G1 依赖后暴露旧断言：仍要求 parseDecision 接受重复 wait 选项；当前 G2 明确拒绝重复。 | 测试期望过时（待裁定） | 已补真实 derivedTask 及 assertDistinctAgentGoalOptions 声明；41 项通过，旧缺口断言仍失败。G2 说明及使用说明有明确拒重描述，但 git log -S 在已提交历史中无此函数，未取得本任务限定的提交说明/AGENTS 依据，故保留原期望。 | 1 |
| `test-codex-structured-output.mjs` | 切片执行 plan 的真实声明时，遗漏 G1 的 AGENT_DERIVED_FIELDS 与相关新依赖。 | 测试基础设施问题 | 补入真实无 Store 依赖的 derivedTask 模块，不复制常量。 | 0 |
| `test-comfy-controls-ui.mjs` | 脚本依赖外部 Vite 服务；独立运行时连接被拒。节点改字另遇到 ag-psd 未预构建的 CJS/ESM 导出错误。 | 测试基础设施问题 | 各脚本自行启动并关闭独立 Vite，使用当前 QA 端口、G 盘缓存、watch 排除项；显式预构建真实依赖。原交互、尺寸、像素及单请求断言保留。 | 0 |
| `test-comfy-output-recovery.mjs` | 测试要求显式本机文件恢复，当前下载器保留本机回调参数但完全不调用，仅走 HTTP/view。视频原 27 项为 22 通过、5 失败。 | 产品缺陷（待裁定） | git log -S / -L 定位到 3292f9e8；该提交只写检查点收录，不能证明契约决定。源码明确担忧同名旧文件缺少原 job 证明。恢复本机回退会影响结果归属安全，维持现状又破坏旧离线恢复合同，无法安全定为单纯期望过时；按“判断不了不改”保留产品和断言，待 Claude 裁定。 | 1 |
| `test-comfy-text-mapping-ui.mjs` | 脚本依赖外部 Vite 服务；独立运行时连接被拒。节点改字另遇到 ag-psd 未预构建的 CJS/ESM 导出错误。 | 测试基础设施问题 | 各脚本自行启动并关闭独立 Vite，使用当前 QA 端口、G 盘缓存、watch 排除项；显式预构建真实依赖。原交互、尺寸、像素及单请求断言保留。 | 0 |
| `test-comfy-video-recovery.mjs` | 测试要求显式本机文件恢复，当前下载器保留本机回调参数但完全不调用，仅走 HTTP/view。视频原 27 项为 22 通过、5 失败。 | 产品缺陷（待裁定） | git log -S / -L 定位到 3292f9e8；该提交只写检查点收录，不能证明契约决定。源码明确担忧同名旧文件缺少原 job 证明。恢复本机回退会影响结果归属安全，维持现状又破坏旧离线恢复合同，无法安全定为单纯期望过时；按“判断不了不改”保留产品和断言，待 Claude 裁定。 | 1 |
| `test-director-audio-title-render.mjs` | 本工作区缺 src-tauri/target/debug/deps 及对应 .fingerprint 原生依赖。 | 依赖本机环境或真实服务 | 保持测试，实际前置读取即退出 1；未调用 rustc、ffmpeg 或改 Rust，由主仓补验。 | 1 |
| `test-enhance-hybrid-worker.mjs` | 本工作区没有所需正式 dist、独立 Worker 或与 dist 对应的 W4 构建报告。 | 依赖本机环境或真实服务 | 按专项要求只增加明确的缺产物诊断与退出 1，不构建、不跳过、不改原 Worker/面板断言；支持 MOMO_QA_DIST，面板另支持 MOMO_QA_BUNDLE_REPORT，报告输入与证据输出分离。 | 1（缺产物，预期） |
| `test-enhance-vector-colors.mjs` | 八张真实图完整结构化颜色标定，旧结果在 400 秒超时；属于任务明确禁止 worker 跑的真实夹具重测试。 | 依赖本机环境或真实服务 | 不修改，不运行，不降低门槛；由主仓按真实图环境与足够时限补跑。 | 未执行 |
| `test-enhance-worker.mjs` | 本工作区没有所需正式 dist、独立 Worker 或与 dist 对应的 W4 构建报告。 | 依赖本机环境或真实服务 | 按专项要求只增加明确的缺产物诊断与退出 1，不构建、不跳过、不改原 Worker/面板断言；支持 MOMO_QA_DIST，面板另支持 MOMO_QA_BUNDLE_REPORT，报告输入与证据输出分离。 | 1（缺产物，预期） |
| `test-group-toolbar-regressions.mjs` | 公共快捷键 VM 夹具没有动态 import 端口；P18 W4 将语音入口改成按需加载后，接线检查抛 ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING。 | 测试基础设施问题 | 只修改公共辅助 scripts/qa/canvas-hotkeys-scopes.mjs：AST 将 import 语法接到仅允许 voiceChat 的隔离端口，等待真实 Promise 微任务；单次调用和长按保护断言不变。三条入口的完整非 Agent 相关回归通过。 | 0 |
| `test-node-edit-chroma-runtime.mjs` | 脚本依赖外部 Vite 服务；独立运行时连接被拒。节点改字另遇到 ag-psd 未预构建的 CJS/ESM 导出错误。 | 测试基础设施问题 | 各脚本自行启动并关闭独立 Vite，使用当前 QA 端口、G 盘缓存、watch 排除项；显式预构建真实依赖。原交互、尺寸、像素及单请求断言保留。 | 0 |
| `test-p10d3-regressions.mjs` | 公共快捷键 VM 夹具没有动态 import 端口；P18 W4 将语音入口改成按需加载后，接线检查抛 ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING。 | 测试基础设施问题 | 只修改公共辅助 scripts/qa/canvas-hotkeys-scopes.mjs：AST 将 import 语法接到仅允许 voiceChat 的隔离端口，等待真实 Promise 微任务；单次调用和长按保护断言不变。三条入口的完整非 Agent 相关回归通过。 | 0 |
| `test-p11-w6-host-diagnostic.mjs` | 依赖 p11-w6 的 pre-w4-tree、current-tree 两套历史源码树；当前工作区未提供。 | 依赖本机环境或真实服务 | 建议退役常规回归用途，保留为手动历史诊断，由 Claude 决定；脚本不删、不改、不伪造历史树。依据 0e45d1dd 与 P11-W6 原 README：它断言两套旧夹具均抛 some 错误，用于证明当时不是 W4 回归。 | 1 |
| `test-p14-integ-runner.mjs` | 合成项目继承 10 端口范围，但全速计划需要 12 个规划端口。 | 测试基础设施问题 | 为合成计划补足至少 12 个端口，保留默认/普通/全速并发与端口不足拒绝断言；实际本轮监听均在 2100–2149。 | 0 |
| `test-p16-integ-runner.mjs` | 合成项目继承 10 端口范围，但全速计划需要 12 个规划端口。 | 测试基础设施问题 | 为合成计划补足至少 12 个端口，保留默认/普通/全速并发与端口不足拒绝断言；实际本轮监听均在 2100–2149。 | 0 |
| `test-p18-w4-panels.mjs` | 本工作区没有所需正式 dist、独立 Worker 或与 dist 对应的 W4 构建报告。 | 依赖本机环境或真实服务 | 按专项要求只增加明确的缺产物诊断与退出 1，不构建、不跳过、不改原 Worker/面板断言；支持 MOMO_QA_DIST，面板另支持 MOMO_QA_BUNDLE_REPORT，报告输入与证据输出分离。 | 1（缺产物，预期） |
| `test-poster-mask-pipeline.mjs` | 需要本机真实 Python/分割环境。 | 依赖本机环境或真实服务 | 按专项要求不修、不运行；由 Claude 在主仓/沙箱外补跑。 | 未执行 |
| `test-result-strip-runtime.mjs` | 脚本依赖外部 Vite 服务；独立运行时连接被拒。节点改字另遇到 ag-psd 未预构建的 CJS/ESM 导出错误。 | 测试基础设施问题 | 各脚本自行启动并关闭独立 Vite，使用当前 QA 端口、G 盘缓存、watch 排除项；显式预构建真实依赖。原交互、尺寸、像素及单请求断言保留。 | 0 |
| `test-semantic-cutout-flow.mjs` | 外部旧结果为固定 1750–1759 端口拒绝；本任务给定 BASE_TREE 中已无该守卫。 | 测试基础设施问题 | 本轮未修改该脚本，直接在分配的 2100–2149 端口运行通过。 | 0 |
| `test-video-preset-preflight.mjs` | 原测试期待尾帧 dropped，但当前显式双帧适配会转发尾帧。多参考图并未全部转发：实际仍 first-only，strict 拒绝参考图模式。 | 测试期望过时（待裁定） | 独立调用实际模板、变量构造、局部适配、渲染与 strict 预检，确认声明/请求一致，0 HTTP。3292f9e8 首次收录该适配但没有尾帧产品决策说明；保留原测试，不回退已存在的首尾帧上传路线，也不把第二参考改成允许。两种方案及代价见行为判定。 | 1 |

## 改动文件

- `scripts/qa/canvas-hotkeys-scopes.mjs`
- `scripts/test-apimart-frame-upload-lifecycle.mjs`
- `scripts/test-asset-preview-runtime.mjs`
- `scripts/test-canvas-job-recovery.mjs`
- `scripts/test-capability-meta.mjs`
- `scripts/test-codex-strict-adapter.mjs`
- `scripts/test-codex-structured-output.mjs`
- `scripts/test-comfy-controls-ui.mjs`
- `scripts/test-comfy-text-mapping-ui.mjs`
- `scripts/test-enhance-hybrid-worker.mjs`
- `scripts/test-enhance-worker.mjs`
- `scripts/test-node-edit-chroma-runtime.mjs`
- `scripts/test-p14-integ-runner.mjs`
- `scripts/test-p16-integ-runner.mjs`
- `scripts/test-p18-w4-panels.mjs`
- `scripts/test-result-strip-runtime.mjs`
- `src/core/canvasTask/execution.ts`
- `src/core/directorIsolation.test.ts`
- `src/core/scriptIngest.test.ts`
- `src/core/services/comfyVideoSpec.test.ts`
- `src/core/services/videoGenBodies.test.ts`
- `src/core/studio/projectAssetRouter.test.ts`
- `src/core/studio/projectWorkspace.test.ts`
- `src/core/studio/specCapability.test.ts`
- `docs/使用说明/MOMO画布任务恢复-使用说明.md`
- `docs/qa/p18/w16e/`：本报告、JSON、实际日志与六张组件截图。

名单外没有修改顶层测试；额外修改的 `scripts/qa/canvas-hotkeys-scopes.mjs` 是三项名单内聚合测试共同使用的基础设施辅助，未改任何其他测试断言。

## 复现与补跑

先将 TEMP/TMP/TMPDIR、MOMO_QA_CACHE、MOMO_QA_EVIDENCE 指到本工作区 G 盘独立目录，MOMO_QA_NODE_MODULES 指到已安装运行库，QA 端口只用 2100–2149。TypeScript 测试现在可直接 `node --experimental-strip-types <名单内文件>`，UI 测试可直接 `node scripts/<测试名>`，自启自关独立 Vite。并行时给每项独立目录及端口。

Claude 需在主仓/沙箱外补跑真实 Python 的 poster-mask-pipeline、八图 enhance-vector-colors、原生依赖齐全的 director-audio-title-render，以及正式 dist/报告下三个 Worker/面板测试。Comfy、APIMart 和另两项旧断言先裁定，不将现有失败折算为通过。P11 历史诊断是否退役由 Claude 决定。

本轮编译缓存/临时文件的清理结果另见 [cleanup.json](cleanup.json)；证据与日志已先保存到此目录。删除命令在 CreateProcess 前被自动审批策略拒绝，只返回“blocked by policy”，未提供更具体原因。没有执行删除，也没有换工具、命令或权限模式绕过。约 321 MiB 本轮缓存仍保留，需 Claude 在允许的环境中清理；验收证据不受影响。
