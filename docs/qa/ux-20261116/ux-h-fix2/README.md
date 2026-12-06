# ux-h-fix2：批量校验默认不阻断

在 ux-int2 现有未提交集成结果上修复。未提交、未推送，未启动或重启用户应用、真实 ComfyUI 或真实模型。使用本地隔离浏览器、网络/模型替身及合成媒体。所有本轮构建、缓存、临时文件和证据位于本目录。

## 根因与漏测原因

ux-h 在 H3Station 的 runWithPrecheck 中新增了“校验错误 → setAsk → return”。即使是免费本地配方，也必须再点击确认，才会调用队列；“默认仍可继续”仅是确认卡文案，并未实现默认执行。因此 ux-f 原简化稿中的 15 秒、旧时间线格式、Picture 数量与对白语言标签问题触发新校验后，“补缺”停在全屏 AskCard，60 秒内没有成功 Take。没有发现 runBatch 签名、H3 工位按钮或 Skill 职能路由是此次故障原因。

另一个隐患是校验设置 init 与主预检共用阻断式 catch；设置读取失败也会阻止批量。现在与主预检分开处理，单段校验异常仅汇总提醒，未完成检查的段继续保留。

ux-h 原交付验证了纯校验器、槽位适配器、第一步编排，以及单独挂载校验面板/第一步替身的 UI 宿主；其交付测试表未运行 test-ux-f-walkthrough，也没有实际点击生成选片工位“补缺”的断言，因而漏掉了确认卡与队列入口的集成回归。现在增加真实补缺点击和跳过行为断言，并单独执行真实 runWithPrecheck 的控制流测试。

## 产品行为

- 点击补缺或生成，先保留原引擎/素材/预算/未知提交等硬预检，再进行提示词校验。本地免费批量默认继续执行。
- 片段列表上方显示“N 段有校验问题”，可展开查看逐段明细；开始前可勾选“跳过有错误的段”，只过滤明确有错误的段。全部被跳过时不创建空批次。
- 校验器逐段异常、设置初始化异常均只提醒，不增加阻断，也不把未完成检查的段当作错误段跳过。
- 远程保留原有一次计费确认，校验不新增确认。主预检提供临时 remoteSegIds 快照，用户跳过全部错误远程段后，剩余本地段直接开始；仍有远程段时继续确认。旧适配器缺少快照时保守保留原确认。
- 原有离线、预算与原任务待核保护保持有效，未发现要求默认放行与既有安全约束发生冲突的情况。

## 另外两项失败与宿主隔离

“空项目清理”和“规格未应用”是前一步校验确认卡遗留的连带故障：全屏 .ds-ask 遮挡后续项目下拉及“本次请求”操作。修复补缺后，完整走查这两项均通过；没有修改 StudioShell 的空项目清理、归档与撤销，也没有修改 Take 实际规格报告和未应用展示。

ux-h/ux-f 使用各自的 Vite 服务器、缓存、浏览器 context 与页面入口；ux-h 的 FS/dialog/persist 替身和专用 CSS 没有进入 ux-f 宿主。自动 H3SuiteOffer 在 ux-f 空 Skill 库下不会弹出。四个 ux-h 测试原先硬编码 ux-h 输出路径，本轮仅补充 MOMO_QA_EVIDENCE 支持，便于所有产物落在 ux-h-fix2；未改变断言或替身作用域。

test-ux-f-take-details 的旧 AST 宿主还存在独立测试适配缺失：任务替身为三个空对象，未提供新增校验边界。现改成真实 task.segment.id 形状，并补齐设置/校验/报告替身，保留全部原有断言；其最终退出码为 0。

## 本轮改动文件

| 文件 | 改动 |
| --- | --- |
| src/modules/studio/h3/H3Station.tsx | 将校验从额外确认改为非阻断提示；显式跳过；保留远程一次确认与硬预检 |
| src/modules/studio/h3/H3BatchValidation.tsx（新增） | 紧凑的错误数量、展开明细及勾选入口 |
| src/core/studio/h3Validation.ts | 批量逐段收集结果，异常汇总为一条提醒 |
| src/core/directorPrecheck.ts | 返回实际配方的远程段 ID 快照，供跳过后决定必要确认 |
| src/modules/studio/studio.css | 新提示区样式；使用现有主题令牌、图标和勾选样式 |
| scripts/test-ux-h-batch-precheck.mjs（新增） | 9 项真实工位入口控制流：默认、跳过、全部跳过、异常、远程与硬拦截 |
| scripts/test-ux-f-walkthrough.mjs | 保留 16 项和最初四段夹具原文，补充错误提示、无额外确认、跳过后实际提交和三主题截图断言 |
| scripts/test-ux-h-validation-adapter.mjs | 增加真实批量校验异常隔离断言，原 8 项保留 |
| scripts/test-ux-f-take-details.mjs | 补齐旧 AST 宿主的新依赖与任务形状，原断言保留 |
| scripts/test-ux-h-archive.mjs、test-ux-h-first-step-adapter.mjs、test-ux-h-skills.mjs、test-ux-h-ui.mjs | 只让输出目录服从 MOMO_QA_EVIDENCE |
| docs/使用说明/导演台-ComfyUI拍片流程.md | 说明默认开始、预检明细、开始前勾选跳过及异常处理 |

完整逐文件哈希见 [changed-files.json](changed-files.json) 与 [verified-sources.json](verified-sources.json)。此次改动未回退原集成内容，未更新共享清单：长任务覆盖仍为 2231 个异步入口、284 个标记、43 个 beginTask，覆盖测试通过。

## 指定验收与退出码

启动环境的 TEMP/TMP/TMPDIR 指向本目录 tmp；部分测试和驱动会细分为本目录内的隔离子目录。界面端口使用 2240、2241。机器可读记录见 [required-results.json](required-results.json)。

| 命令 | 退出码 | 结果/日志 |
| --- | ---: | --- |
| node scripts/test-ux-f-walkthrough.mjs | 0 | 16/16；[walkthrough-final.log](walkthrough-final.log) |
| node scripts/test-director-queue-recovery.mjs | 0 | [日志](required/test-director-queue-recovery/test.log) |
| node scripts/test-director-reference-capacity.mjs | 0 | [日志](required/test-director-reference-capacity/test.log) |
| node scripts/test-ux-f-director-recipes.mjs | 0 | 7 项；[日志](required/test-ux-f-director-recipes/test.log) |
| node scripts/test-ux-f-empty-projects.mjs | 0 | [日志](required/test-ux-f-empty-projects/test.log) |
| node scripts/test-ux-f-take-details.mjs | 0 | 补宿主后通过；[日志](required/test-ux-f-take-details/test.log) |
| node scripts/test-ux-h-archive.mjs | 0 | [日志](required/test-ux-h-archive/test.log) |
| node scripts/test-ux-h-skills.mjs | 0 | [日志](required/test-ux-h-skills/test.log) |
| node --experimental-strip-types scripts/test-ux-h-validators.mjs | 0 | [日志](required/test-ux-h-validators/test.log) |
| node --experimental-strip-types scripts/test-ux-h-first-step.mjs | 0 | [日志](required/test-ux-h-first-step/test.log) |
| node scripts/test-ux-h-first-step-adapter.mjs | 0 | [日志](required/test-ux-h-first-step-adapter/test.log) |
| node scripts/test-ux-h-validation-adapter.mjs | 0 | 9 项；[日志](required/test-ux-h-validation-adapter/test.log) |
| node scripts/test-ux-h-batch-precheck.mjs | 0 | 9 项；[日志](required/test-ux-h-batch-precheck/test.log) |
| node scripts/test-ux-h-ui.mjs | 0 | 9 项，页面异常 0；[日志](ux-h-ui.log) |
| node scripts/test-skill-filter.mjs | 0 | [日志](required/test-skill-filter/test.log) |
| npx tsc --noEmit | 0 | [日志](tsc.log) |
| node scripts/test-run-task-coverage.mjs | 0 | [日志](required/test-run-task-coverage/test.log) |
| Vite 生产构建（runner 配置加载） | 0 | [日志](build.log) |
| node scripts/test-p18-w4-bundle.mjs | 0 | [日志](bundle-test.log) |
| git diff --check | 0 | 无新增空白问题 |

构建使用 ux-g 指定的 scripts/qa/p18-integ-build.config.mjs、--configLoader runner，MOMO_QA_DIST 指向本目录 dist，MOMO_QA_BUNDLE_REPORT 指向 [production-bundle.json](production-bundle.json)。主包 1,914,611 → 1,914,611 字节，门槛 2,000,000，余量 85,389。新组件随原 H3 工位按需加载。

修复前原走查退出 1，停在“实际点击补缺”60 秒超时，见 [red-walkthrough.log](red-walkthrough.log)。新控制流测试同样先失败再修复；混合远程跳过用例单独经历失败与通过，见 red-precheck.log、red-billing.log 和最终对应日志。未放宽最初夹具、时限或既有断言。

## 扩展检索回归

按不区分大小写的 director|studio|h3 检索 scripts/test-*.mjs，初始 149 个入口，加新增测试后为 150 个。清单见 [inventory/matches.txt](inventory/matches.txt)。使用既有回归驱动执行匹配项，不运行整套全仓回归，不从其他工作区或 AppData 补取缺失历史资料。

最终统计：121 个实际测试入口退出 0；26 个历史夹具、原生依赖或旧测试宿主等限制退出 1；另有已知 time-map 基线失败 1 个（退出 1、不计本轮失败）和仅列清单的旧聚合入口 2 个（退出 0、不算业务测试通过）。画布聚合另含 92 子项：84 PASS、5 FAIL、3 原生快照 NOT_RUN。

逐项最终退出码、失败分类和证据路径见 [all-test-results.md](all-test-results.md) / [all-test-results.json](all-test-results.json)。扩大范围含无关 Agent/拆件/回归驱动测试，存在历史夹具、原生依赖或旧测试宿主限制，不能称为全部通过；test-director-time-map 为用户已声明的基线失败，单独列出，不计本任务回归失败。

## 界面与验证边界

本次批量提示的三主题与窄窗截图在 required/test-ux-f-walkthrough/screenshots/batch-validation-{light,dark,black,narrow}.png，主线程已查看明亮与窄窗图。ux-h 原面板复验截图在 required/test-ux-h-ui/screenshots-fix1/。界面使用真实全局/导演台样式，专用宿主未污染走查宿主。

旧项目、锁定提示词与 Take 内容未迁移；跳过开关为当前工位临时状态，默认关闭。生产快照的 remoteSegIds 不落盘，不改变 runBatch 入口。未验证真实模型写作、真实 GPU/ComfyUI 出片或桌面原生手感。

自动审批在进程启动前拒绝了删除本轮 dist 编译目录的操作，理由仅为 blocked by policy，未给出细分原因。没有删除文件，也没有换用其他命令或工具绕过；释放空间为 0。dist 和其他产物全部保留，见 [cleanup.json](cleanup.json)。
