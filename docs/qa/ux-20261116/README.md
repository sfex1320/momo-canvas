# 2026-11-16～19 画布交互与面板整理轮：证据汇总

本目录收录本轮各 worker 的交付说明、汇总 JSON 与代表截图（完整截图、大文件与临时产物未收，原件随工作区清理）。各子目录的 `README.md` 是该任务的完整交付说明；`stage-report.json` 记录每个任务收了多少文件。

## 📋 任务一览

| 目录 | 内容 | 产品/测试 |
|---|---|---|
| [ux-a](ux-a/README.md) | 多选节点一起连线、选区工具条、组合→操作表 | 产品 |
| [ux-b](ux-b/README.md) | 生成参数浮层：不支持的参数隐藏、已存值底注汇总 | 产品 |
| [ux-c](ux-c/README.md) | 运行条跳转误开创作助手（提示词工具登记了错误的 reopen 回调） | 产品 |
| [ux-d](ux-d/README.md) | 编辑结果入库：按实际操作写 model、单张去重、多张同组 | 产品 |
| [ux-e](ux-e/README.md) | 背景修复「只去细纹，保留底纹」（后由 ux-m 下架位图背景修复） | 产品 |
| [ux-f](ux-f/README.md) | 导演台与 ComfyUI 流程体检 | 体检 |
| [ux-g](ux-g/README.md) | 第一批集成收尾：长任务清单按 AST 重建、设置卡片按需加载、主包体积 | 集成 |
| [ux-h](ux-h/README.md) | 导演台第一步：Skill 完整导入、H3 套件、双语分段与七类单段校验 | 产品 |
| [ux-h-fix2](ux-h-fix2/README.md) | 批量校验默认不阻断 | 产品 |
| [ux-i](ux-i/README.md) | 智能排列（数据流分层、实测尺寸、避开未选节点） | 产品 |
| [ux-j](ux-j/README.md) | 合入后新增回归失败收尾 | 测试 |
| [ux-k](ux-k/README.md) | 局部重绘会话竖排回归修复 | 产品 |
| [ux-l](ux-l/README.md) | 左下视图条固定原位、逐级收起进「更多」，添加坞避让 | 产品 |
| [ux-m](ux-m/README.md) | 下架位图背景修复；新增「模糊锐化」 | 产品 |
| [ux-n](ux-n/README.md) | 第一次整套回归 19 项失败 + 1 项未执行的逐项处理 | 测试 + 1 处产品空值保护 |
| [grsai](grsai/README.md) | Grsai Banana 比例与分辨率修复（离线矩阵，未真实生图） | 产品 |
| [ux-o](ux-o/README.md) | 计时门测试登记独占段、计时门守卫、独立回归启动器 | 测试基础设施 |
| [ux-p](ux-p/README.md) | 拆件聚合套件挂起根因（Vite 关闭时迟到的监听）与修复 | 测试基础设施 |
| [ux-p2](ux-p2/README.md) | 聚合套件残留资源按失败处理，宽限 10 秒 | 测试基础设施 |
| [ux-q](ux-q/README.md) | Agent 媒体禁令单一来源：「不要生成图片」也禁直接绘制 SVG，导出 PSD 不受媒体禁令约束 | **产品**（Astra） |
| [ux-r](ux-r/README.md) | 删除生命周期测试里未登记的墙钟计时门 | 测试（Sol） |
| [ux-s](ux-s/README.md) | ux-q 合入后三项 Agent 测试替身失败（产品无回归） | 测试（Astra） |
| [ux-t](ux-t/README.md) | 浏览器测试首次打开页面统一 120 秒并加守卫 | 测试（Sol） |
| [ux-u](ux-u/README.md) | 助手面板 WebM 夹具偶发失败：满载下录制在首帧前停止 | 测试（Astra） |
| [ux-v](ux-v/README.md) | 导演台 Skill 界面测试提速（不再监听整个工作区） | 测试（Astra） |
| [ux-w](ux-w/README.md)、[ux-w2](ux-w2/README.md) | 版本号 0.8.2 与更新日志（w2 修正粗体标签后的冒号） | 发版（Sol） |
| [ux-x](ux-x/README.md) | 矢量参考重绘取消计时改用同一时钟（第六次回归首跑失败） | 测试（Sol） |

另见 [regression/](regression/)：六次整套回归的日志与启动参数；[package-082/](package-082/)：0.8.2 构建回执、逐文件证据与哈希。

ux-q 之前，同一缺陷曾由 2026-11-15 的 stk5-fix 修过但未合入主仓，说明见 `docs/qa/stk/stk5-fix/README.md` 顶部注。

Grsai 调查只收了脱敏后的协议与请求摘要（`grsai/audit/`）；账户消费记录、用量原始数据没有归档。

## 🔁 整套回归六次对照

全速 12 路、主仓。

| 次序 | 通过 | 预期失败 | 失败 | 未执行 | 耗时 | 说明 |
|---|---|---|---|---|---|---|
| 第一次 | 859 | 2 | 19 | 1 | 215 分钟 | 冷跑 |
| 第二次 | — | — | — | — | — | 网络中断，进程随会话结束，作废 |
| 第三次 | 875 | 2 | 4 | 0 | 181 分钟 | 第一次的 19+1 项全部通过；4 项为并发负载下的计时/时限问题 |
| 第四次 | 877 | 2 | 6 | 0 | 196 分钟 | ux-o、ux-p、ux-p2 合入后；改了驱动/策略，冷跑 |
| 第五次 | 880 | 2 | 3 | 0 | 178 分钟 | ux-q、ux-r 合入后；381 项命中缓存；第四次的 6 项全部通过 |
| 第六次 | 884 | 2 | 0 | 0 | 174 分钟 | ux-s～ux-v 合入后（收尾）；660 项命中缓存；第五次的 3 项全部通过；1 项计时敏感测试首跑失败、按策略重试通过，见下 |

两项「预期失败」是策略文件登记的矢量既有拒绝（结构化分阶段缓存画板 1/2 六色、连续渐变真实矩阵的已登记门），不是本轮问题。

### 第一次回归失败的逐项处理（ux-n）

| 测试 | 根因 | 类型 | 第三次结果 |
|---|---|---|---|
| explanation-review-scope / schema-integration / generic-text-body / text-review-upstream | 测试自带的 esbuild 解析插件把 `validators` 目录当文件；同类 13 份脚本 26 处一并修 | 测试缺陷 | 通过 |
| gpt-size-presets | 裸 Node 解析不了 `modelMeta` 新增的无后缀依赖 `grsaiHosts` | 测试缺陷 | 通过 |
| feed-codex-recovery / feed-known-preflight / design-delivery-lifecycle | `@xyflow/react` 替身缺 `applyNodeChanges` 等三个导出，改为调用真实库实现 | 测试缺陷 | 通过 |
| director-time-map | 新登记的非时间映射工具把 bridge/PSD 实现打进测试，改为只隔离这两个模块 | 测试缺陷 | 通过 |
| vector-reference-projective-integration-ui | 手写替身与自动补导出重复声明 | 测试缺陷 | 通过 |
| agent-goal-w16f | 当时按「测试过期」把 svgDraw/psdExport 补进矩阵，实际把「不要生成图片仍可直接绘制 SVG」这个产品缺陷写进了测试；后由 ux-q 按产品决定重做 | **更正**：产品缺陷（ux-q 修复） | 通过 |
| agent-multi-runtime | 夹具缺必填 `goal` | 测试缺陷 | 通过 |
| canvas-drag-perf-runtime、group-toolbar-regressions | **任务详细记录读取未运行/旧任务的 `prompt` 时崩溃，整张画布渲染失败** | **产品缺陷**（`agentRunDetailModel.ts`、`qualityReportText.ts` 加空值保护） | 通过 |
| canvas-subscription-regressions | 聚合了上面两个 Feed 子项 | 同上 | 通过 |
| parts-p5b-suite、parts-p6c-suite | 子项 planar-ui 的源码断言绑死旧写法；套件跑完后不退出 | 测试过期 + 挂起（见 ux-p） | 通过，352/386 秒正常退出 |
| vector-rebuild-ui | 调度器给的端口已被共享 Vite 服务占用，测试又自己监听一次 | 测试缺陷 | 通过 |
| vector-structure-optimize-real（及依赖它未执行的 -ui） | 优化墙钟占比 ≤30% 的计时门在 12 路并发下越线 | 调度问题（见 ux-o） | 通过 |

### 第三次回归失败的处理（ux-o）

| 测试 | 现象 | 单跑 | 处理 |
|---|---|---|---|
| parts-font-match-runtime | 长任务 52ms（门 ≤50）、首次匹配 18.0 秒（门 ≤15） | 0 个长任务、9.5 秒，通过 | 登记独占段 |
| vector-structured-joints | 300 秒时限超时（功能输出正常） | 驱动单跑 187 秒，通过 | 时限 600 秒 |
| vector-structured-stage-cache-limit | 300 秒时限超时 | 驱动单跑 205 秒，通过 | 时限 600 秒 |
| ux-h-ui | 300 秒时限超时 | 驱动单跑 164 秒，通过 | 时限 600 秒（后由 ux-v 从根上提速） |

根因：驱动只按文件名（perf/bench 等）识别计时测试，计时门写在内容里的测试被排进 12 路并发段。ux-o 把扫描出的 9 项上限计时门测试全部登记独占段，并新增守卫测试 `test-integ-timing-lanes.mjs`：以后新加的计时门没登记会直接报错。第四次回归中它就查出了 ux-p2 新测试里的一个未登记计时门（见下）。

### 套件不退出的根因（ux-p、ux-p2）

拆件聚合套件（p5b、p6c）跑完不退出，根因是 **Vite 关闭期间迟到的 `watcher.add` 重新打开 Chokidar，留下一个文件监听句柄**（旧 p6c 真实复现挂起，FSEventWrap 持续存在；竞态并非每次都挂）。修复在服务入口：close 开始前同步封住新增监听，正常路径自然退出。`scripts/qa/test-lifecycle.mjs` 的看门狗只兜底其他意外泄漏：ux-p2 起，全部步骤结束 10 秒后仍有活动资源，打印完整诊断、清理子进程树并按失败退出（汇总码 0 时改为 1），不再「通过但挂着」。

### 第四次回归失败的处理

| 测试 | 现象 | 根因 | 处理 | 第五次 |
|---|---|---|---|---|
| integ-timing-lanes | 守卫报告 `test-qa-lifecycle.mjs:36 leak.ms<6000` 未登记 | ux-p2 新测试里一条多余的墙钟断言；后一行的确定性断言已证明宽限取 300 ms | ux-r 删除这条断言（不改策略文件，避免冷跑） | 通过 |
| agent-planning-timeout-browser、action-validation-feedback、p19-uiint-browser | 第一个场景 `page.goto` 等满 30 秒超时，同一测试后面的场景全部通过 | 这几个测试的首次导航用 Playwright 默认 30 秒；当时 12 路并发里同时跑多项矢量 CPU 重测试，Vite 首次冷转换超过 30 秒。**更正**：最初归因于「与 ux-q 并行」，按 run 记录的实际起止时间核对后不成立 | ux-t 给 128 个脚本的 138 处 `goto` 统一 120 秒，并新增守卫 `test-qa-goto-timeout.mjs` | 通过 |
| ux-h-ui | 654 秒，超过 600 秒时限（单跑 164 秒） | 测试的 Vite 服务递归监听整个工作区（主仓文件极多），再叠加 49 次截图前固定等待 | ux-v：`watch:null`、固定等待改为等布局稳定，场景与 32 条断言逐条不变；主仓单跑 164→12 秒 | 通过 |
| agent-panel-layout | 「WebM 元素长度完整」失败，后 3 项视频附件因夹具为空连带失败 | 满载下 MediaRecorder 在第一帧编码写入前就被停止（满载 60 次复现 1 次：110 字节，文件头后全 0，ffprobe 同判非法） | ux-u：边录边交给浏览器 MediaSource 解码，可播放区间推进 ≥3 次且覆盖 ≥0.9 秒才停止，12 秒不达标报带诊断的明确错误；无重试 | 通过 |

### 第五次回归失败的处理（ux-s）

| 测试 | 根因 | 处理 |
|---|---|---|
| agent-local-execution-scope | 测试按语法树抽取 `runtime.ts` 规划循环，漏了 ux-q 在循环前新增的 `scope`/`taskSchema` 声明，模拟请求发出前就抛错。**产品行为未变**：对照 ux-q 前后代码，被拒计划都留下两条 `invalid` 回执 | 接入真实声明；断言加严为逐种核对拒因、请求次数和回执状态 |
| agent-arrange-precondition | 宿主替身把 ux-q 新增的只读禁令函数当执行边界拦下，后 4 项写后核对提示随之错位 | 只读纯函数 `goalMediaScope` 接真实实现 |
| agent-goal-decision-abandon | 同上，`agentGoalTaskScope` 被当执行边界 | `goalMediaScope`、`goalTaskScope`、`derivedTask` 接真实实现（核对过只含校验与 schema，无执行入口） |

这三项在 ux-q 的工作区里都属于「缺历史夹具未执行」，所以当时没暴露。教训已写进 AGENTS.md：这类按语法树抽取或白名单打桩的 Agent 测试，合入前要回主仓跑。

### 第六次回归：计时敏感测试首跑失败（ux-x）

结果 0 失败，但 `vector-reference-redraw-budget` 第一次执行失败，按策略登记的「计时敏感、只重试一次」重跑才通过。没有因为最终通过就放过：

| 测试 | 现象 | 根因 | 处理 | 复跑 |
|---|---|---|---|---|
| vector-reference-redraw-budget | 取消送达 99.44 ms，断言要求 ≥100 ms；重试 110.6 ms 通过。此前 9 次记录都在 102.6–113.3 ms | **测试计时方法**：`setTimeout` 按 libuv 整数毫秒的循环时间安排，测量却用亚毫秒的 `performance.now()`，两者有不到 1 ms 的偏差。最小复现 24 次中 22 次提前触发，最早 99.10 ms。产品行为正常：取消确实在运行中送达，结果为 AbortError | ux-x：定时器触发时按 `performance.now()` 复核，不满 100 ms 就按剩余时间重排。原断言逐条保留，新增「送达早于运行结束」，证据另记首次触发时刻与重排次数 | 主仓单跑 20/20、`--budget-only` 3/3、24 路满载 10/10（负载子进程全部退出）、计时门守卫通过；worker 单跑第 18 次实测 99.61 ms 首触发，重排后 114.77 ms 送达 |

## ⚙️ 回归操作经验

- **用同一个启动器跑整套**：结果缓存的指纹包含 PATH、ComSpec 等环境变量。第一次从 Git Bash 启动、第三次从 PowerShell 启动，938 项全部判为「输入变化」、缓存零命中。现在统一用 `node scripts/qa/run-integ-detached.mjs <输出目录>` 启动（独立监视进程，会话或网络中断不影响；结束后自动另存 summary.json）。
- **单跑子集会覆盖 `work/build-cache/p13-integ/summary.json`**：整套结果要靠启动器另存的副本。
- **分析失败先看实际起止时间**：run 记录里每项都有 `startedAt` 与耗时，按时间段对照同时在跑的测试，再归因。
- **worker 在工作区「缺夹具未执行」的测试，合入前回主仓跑**：第五次回归的 3 项失败就藏在这里。
- **升版本号放在最后一轮回归之后**：`package.json` 在每个测试的配置指纹里，改了会让整套冷跑。

## 📦 打包

第六次整套回归之后升版本号到 0.8.2（ux-w、ux-w2，Sol），再用 `pnpm app:dist` 打包。签名私钥只以文件路径传给 Tauri，没有读取或输出内容。

| 项目 | 结果 |
|---|---|
| 构建 | `tauri build` 成功，exit=0；警告与上一版相同（Vite 动态/静态导入提示、Rust 未使用函数） |
| 产物 | `APP/nsis/MOMO-Canvas_0.8.2_x64-setup.exe`（安装版）、`APP/msi/MOMO-Canvas_0.8.2_x64_en-US.msi`、各自 `.sig`、`APP/MOMO-Canvas_0.8.2_portable/`、`APP/MOMO-Canvas_v0.8.2_portable.zip`（143.6 MB） |
| 哈希 | `SHA256SUMS.txt` 8 项逐个复算全部一致；zip 内 exe 与目录 exe 相同（`d407b85d…`） |
| exe 版本 | FileVersion / ProductVersion 均为 0.8.2 |
| 旧版 | 0.8.1 整体移入 `APP/旧版本-0.8.1/`；便携版运行数据在 `%APPDATA%\site.jinpengi.momo\`，移动不影响数据 |
| 桌面快捷方式 | `MOMO 智能画布.lnk` 改指向 `APP\MOMO-Canvas_0.8.2_portable\MOMO-Canvas.exe`（工作目录、图标同步） |
| 未做 | 没有启动新版做 GUI 验收（不自动启动用户软件）；没有上传 GitHub Release，`latest.json` 尚未生效 |

构建回执与逐文件证据见 `package-082/`。

## ⏳ 待用户决定

- `APP/旧版本-0.7.0/`、`APP/旧版本-0.8.0/` 是否删除。
- `work/build-cache/yang-bg`（474MB，羊年作品测试）如何处理。
- Grsai 16:9 · 4K 是否真实出一张图验证服务商实际输出（会产生费用）。
- 模糊锐化的实际手感。
