# ux-p：拆件聚合套件挂起排查与修复

## 1. 复现与结论

根因是 **Vite 关闭期间迟到的 watcher.add 重开 Chokidar，留下 FSWatcher**。不是只给套件加 process.exit：服务入口已在 close 开始前同步封住新增监听，正常路径自然退出；终态看门狗仅兜底其他意外泄漏。

环境：Windows、Node 24.14.0、Vite 7.3.6、Playwright 1.62.1。本任务直接在当前工作区处理，未委派外部编码服务；两个内置子智能体只读审计。未改产品代码、业务断言/门槛、禁改驱动/策略文件；未提交、推送、启动用户软件或调用真实模型。

复现原文：`repro/HEAD-test-parts-p5b-suite.mjs`、`HEAD-test-parts-p6c-suite.mjs`、`HEAD-planar-ui.mjs`，均由 git show HEAD 取出。复现执行副本只压缩子项列表、重定位导入和 G盘缓存/临时路径、加诊断；旧 planar 的路由断言原样保留。第一次 HEAD p5b 自带 TEMP 硬编码仍落在本 worktree 的 work/build-cache/tmp，后续副本已纠正为指定 ux-p/tmp。首轮自己的浏览器目录只按启动记录核对，不清其他既有缓存。

| 复现 | 结果 |
|---|---|
| 旧 p5b：planar → tsc → BUILD | 路由断言崩溃，83.662s exit=1，末步后 0.029s 自然退出；未挂 |
| 旧 p5b + 回归的 MOMO_P13_INTEG/依赖采集预加载 | 51.512s exit=1，末步后 0.026s；未挂 |
| 旧 p6c + 同一环境：planar → types → build → poster-overlay | **真实挂起**；planar=1，后3项=0；最终 FSEventWrap 持续 64.269s，14次快照 |
| 旧 p6c 再加 watch 路径/关闭时序诊断 | 55.660s exit=1；捕到 closed=true 之后迟到 add、close 返回时 closed=false；该次恰未留下原生 watcher |
| 旧 p6c 第二次时序运行 | 66.626s exit=1；同一迟到 add，末步后 0.048s；竞态并非每次都挂 |
| 仅换服务保护，仍运行旧 planar 未捕获断言 | **61.098s exit=1，末步后0.045s自然退出**；真实拒绝迟到 style.css 监听，无 FSEventWrap |
| 当前 planar 注入相同旧路由断言 + 当前 p6c | **61.566s exit=1，末步后0.036s自然退出**；失败记录、finally结果及原错误均保留 |
| 当前 p5b 缩减副本 + 同一故障 | 76.507s exit=1，末步后0.085s；该轮在最终服务封口前进行，仅证明回调清理已生效 |

旧 p5b 的本机复现没有挂，不能称已抓到它原来的现场；它使用相同 Vite 生命周期，已接同一根因修复。第三次主仓正常回归是 planar 不再在加载中途崩溃，降低了 close 与未完成转换重叠的机会，**没有修掉 watcher 重开机制**。

复跑配方：先在 PowerShell 显式令 TEMP/TMP/TMPDIR 等于本工作区 `work/build-cache/ux-p/tmp`，再执行 `node work/build-cache/ux-p/repro/prepare.mjs`；`run.mjs old` 生成实际生产构建，后续 `integrated`、`p6c`、`p6c-traced`、`p6c-server`、`p6c-fixed` 复用它。旧 p6c 原始挂起首轮的驱动因 Windows taskkill 拒绝访问而异常退出；该事实与原文保存在 windows-diagnostics-limitation.txt。此后诊断改为观测结束后由复现进程自行退出，不再凭旧PID清理。

## 2. 原始证据与机制

旧 p6c 全步骤结束后资源（完整14次原文见 [snapshots.log](repro/p6c/snapshots.log)，完整启动/退出/命令行见同目录 processes/*.jsonl）：

```json
{
  "resources": [
    "PipeWrap",
    "PipeWrap",
    "FSEventWrap"
  ],
  "handles": [
    {
      "type": "Socket",
      "fd": 2,
      "connecting": false,
      "destroyed": false
    },
    {
      "type": "Socket",
      "fd": 1,
      "connecting": false,
      "destroyed": false
    },
    {
      "type": "FSWatcher"
    }
  ]
}
```

FSEVENTWRAP 的创建栈：Vite config.js:12958 createFsWatchInstance → 13000 setFsWatchListener → 13114 _watchWithNodeFs → 13158 _handleFile → 13332 _addToNodeFs → 13974。不存在保持套件存活的 ChildProcess/TCP句柄；esbuild 服务进程虽当时仍可查询，其句柄已 unref，不是本轮存活原因。已记录的浏览器根在复现后均不存在。

时序原文摘录（完整栈和路径见 [close-timeline.log](repro/p6c-traced/close-timeline.log)）：

```json
{"time":"2026-11-17T16:24:34.133Z","event":"vite-close-start","watcherClosed":false}
{"time":"2026-11-17T16:24:34.342Z","event":"watcher-add","closed":true,"paths":["G:\\Project\\momo智能画布\\node_modules\\.pnpm\\@xyflow+react@12.11.2_@type_7300df71c9654c163d744efa20222741\\node_modules\\@xyflow\\react\\dist\\style.css"]}
{"time":"2026-11-17T16:24:34.358Z","event":"vite-close-end","watcherClosed":false}
```

Vite config.js:25485–25496 先调用 watcher.close，再等待环境/未结束转换；Chokidar add:13947–13949 会无条件令 closed=false。loadAndTransform:22704 在 await readFile 后，22714 调 ensureWatchedFile（2242），之后才检查 environment._closing。worktree 的 node_modules junction 解析到根外的 @xyflow/react/dist/style.css，正好进入此分支。迟到添加把已关闭实例重开，有时异步 stat/监听安装刚好完成，留下 FSWatcher；有时又被关闭/跳过，所以只看一次正常退出不能排除。

确定性对照 `test-qa-vite-close.mjs` 使用真实 Vite、真实外部依赖文件、在 close 中收尾的转换插件。未保护版本：watcherClosed=false，出现 FSEventWrap，断言 exit=1；保护版本：watcherClosed=true、无 FSEventWrap，exit=0。这项测试没有使用 finishSuite 来强制退出。

Windows 的 Get-CimInstance 和 Get-NetTCPConnection 均返回「拒绝访问」。未绕过查询限制，**系统级全部子孙/原父进程/进程→端口表未取得**；不能宣称已枚举 Chromium 内部原生子树。替代资料是自身 spawn/exit 记录、浏览器根 PID、自己服务器 socket 的 local/remote 端口及 Node 活动资源；修后快照中 connections=[]、无 TCPWrap/FSWatcher。详见 [权限与清理限制](windows-diagnostics-limitation.txt)、[已知PID后查](repro/p6c/known-process-check.json)、[根因汇总](root-cause-evidence.json)、各 repro/*/result.json。PID可能复用，已退出PID再次可查询不被认领或终止。

## 3. 按文件改动（32个文件）

| 文件 | 改动 |
|---|---|
| `scripts/qa/planar-ui.mjs` | 接路由保护和进程异常清理；finally 嵌套保证结果写盘失败时仍关闭浏览器与自建服务；现有 186 项断言不改。 |
| `scripts/test-enhance-seedvr-video.mjs` | 所有原断言保持不变，路由注册接保护并登记本测试浏览器/服务的异常清理。 |
| `scripts/test-parts-selection-runtime.mjs` | 所有原断言保持不变，路由注册接保护并登记本测试浏览器/服务的异常清理。 |
| `scripts/test-parts-undo-steps-runtime.mjs` | 所有原断言保持不变，路由注册接保护并登记本测试浏览器/服务的异常清理。 |
| `scripts/test-planar-step-runtime.mjs` | 所有原断言保持不变，路由注册接保护并登记本测试浏览器/服务的异常清理。 |
| `scripts/test-ux-f-walkthrough.mjs` | 所有原断言保持不变，路由注册接保护并登记本测试浏览器/服务的异常清理。 |
| `scripts/qa/agent-runtime.mjs` | 路由/进程保护；QA 端口和证据目录可由既有任务环境指定，以便在允许端口、G盘目录复跑。 |
| `scripts/qa/angle-light.mjs` | 所有原断言保持不变，路由注册接保护并登记本测试浏览器/服务的异常清理。 |
| `scripts/qa/run-window-precision.mjs` | 路由/进程保护；不再强写主仓 TEMP/证据路径，继承本次环境。 |
| `scripts/qa/ui-fixes.mjs` | 路由/进程保护；不再强写主仓 TEMP，默认证据改 G盘工作目录。 |
| `scripts/test-parts-p5b-suite.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/test-parts-p6c-suite.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/test-parts-p6b-suite.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/test-parts-selection-regressions.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/test-p10d3-regressions.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/test-group-toolbar-regressions.mjs` | 套件生命周期；对间接 createQaServer 返回的实例也封住迟到 watcher.add。 |
| `scripts/test-canvas-subscription-regressions.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/run-p13-edit-regressions.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/run-p10c1-regressions.mjs` | 套件生命周期/共用 Vite 保护；证据支持 MOMO_QA_EVIDENCE，便于合规单项复跑。 |
| `scripts/run-p10d1-regressions.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/run-p10c2-checks.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/run-p11-w4-regression.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/run-p11-w6-regression.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/test-parts-p11-regression.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/test-parts-w5-regression.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/qa/run-p9e-regressions.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/qa/run-p9e-related.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/qa/run-core-tests.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/test-image-upload.mjs` | 聚合入口接共用 Vite 关闭保护、子进程生命周期记录及终态资源兜底；原子项、断言与门槛保持不变。 |
| `scripts/qa/test-lifecycle.mjs` | 共用生命周期：关闭开始即封住 watcher.add；销毁自身连接并有界等待 Vite；路由回调捕获/浏览器关闭；进程异常兜底；本进程实际 spawn 的子树清理及继承；终态资源与进程诊断、保留汇总退出码。 |
| `scripts/test-qa-lifecycle.mjs` | 新增真实浏览器路由失败、两个进程异常、终态计时器泄漏与继承管道后代五组回归。 |
| `scripts/test-qa-vite-close.mjs` | 新增真实 Vite 延迟转换/addWatchFile 竞态回归；不是模拟的 watcher 对象。 |

本轮开始时原文在 originals/；此前未提交改动全部保留。界面无变化，本任务只改 QA 生命周期；三主题/窄窗截图来自 planar 等原测试，位于 checks-verified/planar，不新增产品界面或截图验收合同。

另将 p10d3、canvas-subscription、image-upload、旧 p10d1 的子项收尾从 exit 改成 close，等日志管道排空再结束；前三者已复跑，p10d1仍受下表环境限制。所有原有 assert 调用逐个比对结果见 assertion-preservation.json。

## 4. 同类写法清单

TypeScript AST 扫描 scripts/，并逐文件检查路由与 finally：直接在路由回调 assert/throw 的9个文件如下，全部保留原断言并接 guardPageRoutes：

| 文件（原行） | 风险 |
|---|---|
| test-enhance-seedvr-video.mjs:48/63 | 两项下载断言、catch重抛 |
| test-parts-selection-runtime.mjs:31 | OCR改写起止标记断言 |
| test-parts-undo-steps-runtime.mjs:45 | 转译产物标记断言 |
| test-planar-step-runtime.mjs:17–18 | generateImage标记断言 |
| test-ux-f-walkthrough.mjs:18 | multipart边界断言 |
| qa/agent-runtime.mjs:25/34–42 | 请求合同多项断言 |
| qa/angle-light.mjs:20/23 | 拖动公式标记断言 |
| qa/run-window-precision.mjs:9 | 基线接线标记断言 |
| qa/ui-fixes.mjs:16/18 | CSS转译标记断言/缺历史CSS的异步拒绝 |

当前 planar 已无直接回调断言，但其所有路由也接保护，进程级异常先关浏览器/服务再非0退出。qa/ux-audit 等仅异步 fetch/read、无直接 assert/throw 的脚本未扩大修改；它们不属于上述9项命中。

点名8入口：p5b/p6c/p6b、parts-selection、p10d3、group-toolbar、canvas-subscription 均存在自身 Vite + spawn，已处理；**test-vector-vspeed-suite.mjs 已核对，无此写法**（仅子项自建服务），不修改它。另找到并处理12个旧入口：run-p13-edit、run-p10c1、run-p10d1、run-p10c2、run-p11-w4、run-p11-w6、test-parts-p11、test-parts-w5、qa/run-p9e-regressions、qa/run-p9e-related、qa/run-core-tests、test-image-upload。

p11-w1-regression 自身不建 Vite；三个 integ 依赖测试里的 createServer 只在生成子夹具中，均不属于套件自身建服。禁止修改的 integ-execution 及其他驱动/策略文件未碰。

## 5. 验证命令、实际秒数与退出码

本表使用修后有效环境运行。两次历史中间轮也保留：第一次主套件382.072/411.570秒正常退出；一次临时驱动错误传入 MOMO_QA_URL 根页导致额外连接失败，已识别、纠正并完整重跑（checks-final/，不作最终验收）。没有将超时、缺夹具或无效环境记为通过。

| 命令 | 秒 | 退出码 | 结果 |
|---|---:|---:|---|
| `node scripts/test-parts-p5b-suite.mjs` | 385.971 | 1 | 缺历史实图；均实际退出，非超时 |
| `node scripts/test-parts-p6c-suite.mjs` | 419.435 | 1 | 缺历史实图；均实际退出，非超时 |
| `node scripts/qa/planar-ui.mjs` | 159.126 | 0 | 通过 |
| `node scripts/test-parts-undo-steps-runtime.mjs` | 0.589 | 1 | 缺真实 job.fixture.json |
| `node scripts/test-planar-step-runtime.mjs` | 19.581 | 0 | 通过 |
| `node scripts/test-enhance-seedvr-video.mjs` | 25.927 | 0 | 通过 |
| `node scripts/test-parts-selection-runtime.mjs` | 66.995 | 0 | 通过 |
| `node scripts/test-ux-f-walkthrough.mjs` | 38.540 | 0 | 通过 |
| `node scripts/qa/angle-light.mjs` | 24.496 | 0 | 通过 |
| `node scripts/qa/agent-runtime.mjs` | 35.427 | 1 | 旧界面选择器同因失败；修改前副本已复核 |
| `node scripts/qa/run-window-precision.mjs` | 17.127 | 1 | 旧界面选择器同因失败；修改前副本已复核 |
| `node scripts/qa/ui-fixes.mjs` | 5.822 | 1 | 缺两份历史 CSS，路由错误已捕获 |
| `node scripts/test-parts-p6b-suite.mjs` | 228.254 | 1 | 缺历史实图；均实际退出，非超时 |
| `node scripts/test-parts-selection-regressions.mjs` | 368.920 | 1 | 缺历史实图；均实际退出，非超时 |
| `node scripts/test-p10d3-regressions.mjs` | 95.481 | 0 | 通过 |
| `node scripts/test-group-toolbar-regressions.mjs` | 81.377 | 0 | 通过 |
| `node scripts/test-canvas-subscription-regressions.mjs --match=test-board-selectors` | 1.156 | 0 | 仅现有 --match 单项 |
| `npx tsc --noEmit` | 47.747 | 0 | 通过 |
| `node scripts/test-image-upload.mjs` | 6.530 | 0 | 通过 |
| `node scripts/run-p10c1-regressions.mjs test-parts-text-color.mjs` | 0.527 | 0 | 通过 |
| `node scripts/run-p13-edit-regressions.mjs popover` | 0.177 | 1 | 旧 TEMP 强制合同冲突，启动即失败 |
| `node --check（32个变更文件逐个）` | 2.489 | 0 | 通过 |

`node scripts/test-qa-lifecycle.mjs` 五组通过，`node scripts/test-qa-vite-close.mjs` 真实竞态通过；最后一次组合命令合计5.116秒，两条未另设单独秒表，退出码均0（focused-final-result.json）。前者基线红灯2.528秒/exit1（缺finally）；后者未保护对照1.050秒/exit1（watcher被重开）。完整日志在 logs/。新增子树测试证明失败子项的继承管道后代不存在，close 能返回；资源看门狗测试在约0.88秒打印 Timeout 并保留汇总码1。

主套件最后：p5b 385.971s/exit1，p6c 419.435s/exit1；二者 planar 均186项通过，tsc/build均0，唯一失败子项为 quick-elements-runtime 的缺历史实图。独立 planar 159.126s/exit0，186/186。完整逐子项日志/commands.json 在 checks-verified/p5b/after 与 p6c/after；验证总表 [verification.json](verification.json)。

缺失文件清单（未伪造、未替换）：

- work/build-cache/parts-fixtures/real-sheet-fWN2EE.png：p5b/p6c/p6b/selection 的识图子项；p6b截图也读它。
- work/build-cache/parts-fixtures/real-20261106/job.fixture.json：undo。
- work/build-cache/ui-fixes-20261103/baseline/src/styles/base.css 与 src/modules/canvas/canvas.css：ui-fixes。

agent-runtime 的「Agent 自主创作」和 run-window 的「精细蒙版」旧选择器超时，在本轮开始时原文副本中分别36.785秒/exit1、18.426秒/exit1，原文业务断言未改；只做端口/临时/证据路径适配。它们不是本轮引入的失败。选择器修订超出本次禁止改业务断言的范围。

## 6. 未执行项与边界

以下9个旧聚合入口只做逐文件语法检查（均0）及共享生命周期契约验证，**未执行其业务聚合流程，不称通过**。它们已接根因服务保护，未为验收增加跳过/预期失败或伪造快照：

| 入口 | 未执行原因 |
|---|---|
| run-p10d1-regressions | 内部改写固定 TEMP/1431/证据路径，与本轮固定环境冲突；未扩大修改其旧适配机制 |
| run-p10c2-checks | 无条件完整复制 src/scripts/skills、建依赖链接，重设TEMP和证据；未为生命周期修复另建旧整包副本 |
| run-p11-w4-regression | 无条件双快照且缺 work/build-cache/p11-w4/baseline/src/core/partsVector.ts 等历史文件 |
| run-p11-w6-regression | 即便 --workspace/--only 仍强改旧TEMP/1432/证据路径；本轮不放宽环境约束 |
| test-parts-p11-regression | 行为模式会完整复制快照并固定旧TEMP/1432，当前基线含删除文件；未做额外快照工程 |
| test-parts-w5-regression | 同样要求完整历史/当前快照并固定旧TEMP/1432 |
| qa/run-p9e-regressions | 无单项筛选，默认全poster＋浏览器＋类型/构建，固定15983；不为验证跑另一整套回归 |
| qa/run-p9e-related | before基线缺 work/build-cache/qa/p9e/run-20261105/baseline-view/vite.config.ts，且固定15984 |
| qa/run-core-tests | 无清单默认整套源码单测；清单模式仍固定1960并重设TEMP，不满足本轮环境约束 |

canvas-subscription 使用原有 --match=test-board-selectors，只验证它的单项执行/汇总/退出，不宣称它的所有子项已重跑。run-p13-edit 已实际启动并0.177秒exit1，旧强制TEMP合同阻止执行；没有改到它要求的旧缓存来绕过约束。

没有跑整套回归、原生GUI、GPU、付费或外部模型；没有写用户数据、外部账户、主仓node_modules或ux-o禁改文件。构建/测试均在G盘，所有本轮新诊断与产物在ux-p；旧入口未因缺数据而被登记预期失败。清理记录见 cleanup.json（仅本轮缓存/编译产物，保留源码副本、日志、汇总、截图和缺夹具证据）。
