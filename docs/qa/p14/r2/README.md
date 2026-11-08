# P14-R2 运行时依赖缓存

任务基线树：`193a3a0df4aa3addfd15bbbeb097e4e186d21bc4`。沿用 R1/V1 的工作树，不修改产品源码、业务断言、本地 cargo 配置或依赖，不提交、不推送、不启动 MOMO。由当前 Codex 直接实施，不派发 Agent。

## 结论与改动

R1 静态闭包遇到动态导入、浏览器或自定义打包就回退整个 `src/**`、`scripts/**`，真实清单只有文字取色 1 项使用精确闭包。本轮用成功执行的实际加载记录替换静态闭包依据；静态分析只负责资源调度。实际抽样中 5 项通过，均得到运行时集合；另 1 项因 worktree 缺真实夹具退出 1，未保存依赖或复用结果。

| 文件 | 改动 |
| --- | --- |
| `scripts/run-p13-integ.mjs` | 注入钩子、报告收集与校验、成功后的依赖指纹、缓存迁移、回退原因汇总；自建 Vite 在关闭前上报 |
| `scripts/qa/deps-hook.mjs` | Node ESM/CJS、子进程、源码读取/目录枚举、esbuild、Vite 的通用上报与严格读取 |
| `scripts/qa/p13-integ-vite.mjs` | 只增加 Vite 关闭时的模块图上报，原配置和测试行为保留 |
| `scripts/qa/p13-integ-policy.mjs` | 策略版本 2、慢测试时限及独占标记、排除 R2 自身证据 |
| `scripts/test-p14-integ-runner.mjs` | 实际加载及选择性失效合成测试，保留 R1 缓存、生产者、端口和调度验证 |
| `scripts/test-p13-integ-driver.mjs` | 增加慢测试队列与采集器不得误判为原生资源的断言 |

现有文件保留 CRLF，新钩子使用 LF。相对输入工作树只改变上述 6 个脚本及本证据目录；781 个产品文件和 `src-tauri/` 未改变。本地 `.cargo/config.toml` 不属于任务改动。不修改业务测试断言，不安装依赖，不调用外部 Agent，不写 AppData，不发模型请求，不启动或重启 MOMO。

## 采集和复用规则

- 每次执行生成独立 `MOMO_QA_DEPS_RUN` 和 JSONL 报告，`NODE_OPTIONS=--import=<file URL>` 传给子 Node；`module.register` 的 resolve/load 加上 CJS 加载记录覆盖直接 TS 导入。每行带 pid、线程、writer 和序号；按来源分别去重，便于核验 Worker 的图来源。
- 通用包装 esbuild 的 `build`、`buildSync`、`context`，开启 `metafile:true` 采集 `inputs`；原 options 不原地修改，调用者原本未要 metafile 时不增加返回字段。context 的 rebuild/watch 经 onStart/onEnd 记账。CJS→ESM 的命名导出可能保留原快照，因此 ESM 使用薄入口取得包装后的 require 导出。
- 公共 Vite 辅助函数及驱动自建服务都在关闭前读取 legacy/client/其他 environment 的 moduleGraph；保留 `?worker` 等模块的真实文件。读取图后还须等待正常关闭，才提交完成标记。
- 额外记录源码 `readFile/open/createReadStream` 和目录枚举；相对读取按实际 cwd 计算。目录只指纹名称与类型，已有文件的内容变化不使单纯枚举名称的测试失效。夹具继续沿用 R1 声明或所有已知根；没有试图细化真实夹具。
- 只有 passed 或登记 expected-failure 保存 `runtimeDependencies`，包含依赖路径和每文件 SHA-256。失败、超时、未执行不保存此字段，也不能复用；生产者、产物、日志和旧证据守门仍保留。
- 缺预加载/loader/子进程记录、坏 JSON（包括 `null` 等可解析的坏结构）、断序、未结束来源、空模块图、未覆盖的解释器或可选源码解析失败，均退回全部当前 `src/**`、`scripts/**`。原因写入每项及 `summary.dependencyCollection.fallbacks`。Rust/原生仍额外包含 `src-tauri/**`（排除 target）、Cargo 文件及本地 cargo 配置。
- 指纹继续包含配置、锁文件、行为环境摘要、夹具、输出位置、Node/平台/架构、驱动/策略/钩子内容及生产者结果。环境值不原样落盘。`--no-cache`、每轮 7 项链路冒烟、计时重试及严格失败分类保留。

缓存文件 schema 从 1 升到 2，依赖报告 schema 为 1，summary 仍为 2；旧静态缓存不导入。首次运行前显示保守集合，成功结束后替换成实际集合；后续计划读取上次列表并重算其内容摘要。新增导入必须通过已加载文件变化失效，目录枚举和缺失可选源码也有失效依据。

两个保守边界有实际验证：esbuild.buildSync 的内部 unref Worker 无退出报告时继续用全量集合；未经公共辅助函数关闭上报的 Vite 不获得精确缓存。Vite 在 Windows 的只读 `net use` 盘符查询单独记为 `system-probe`，其余未知解释器仍保守。静态资源审计跳过采集器本身，避免采集器中的工具名称把普通 Vite 测试误放进 Rust 独占队；指纹照常包含采集器。

## 时限与队列

下列实测秒数来自任务给定的主仓串行结果，本轮没有在沙箱重跑这些长测试。

| 测试（省略 `test-vector-`） | 已知实测秒 | R1 超时秒 → R2 | R2 队列 |
| --- | ---: | --- | --- |
| optimize-visual-scan | 1109 | 3600 → 3600 | 独占 |
| continuous-gradient-real | 682 | 1800 → 1800 | 独占 |
| structured-stage-cache | 约 2000 | 300 → 3600 | 独占 |
| structured-stage-cache-bench | 239 | 300 → 600 | 独占 |
| structured-refit | 209 | 600 → 600 | 沿用资源审计 |
| structured-joints | 172 | 300 → 300 | 沿用资源审计 |
| structured-stage-cache-limit | 149 | 300 → 300 | 独占 |
| vguard-snapshot-fixtures（实际入口为 `p13-…`） | 145 | 1800 → 1800 | 沿用资源审计 |

stage-cache 系列均独占；baseline/bench 600 秒，主 stage-cache 3600 秒。端口仅用 1560–1599，临时目录固定本 worktree 的 `work/build-cache/p14-r2`；没有占用主仓的 1510–1549。

## 验证结果

| 检查 | 退出码 / 结果 |
| --- | --- |
| `node scripts/test-p14-integ-runner.mjs` | 0；Node/strip-types A→B→C、CJS、派生进程、esbuild ESM/buildSync/context、伪 Vite/动态模块/Worker、坏报告、失败不留依赖及 R1 原有场景 |
| `node scripts/test-p13-integ-driver.mjs` | 0；原清单/失败分类/重试断言保留，慢队列及 Vite 不误入原生队列通过 |
| `node node_modules/typescript/bin/tsc --noEmit` | 0；产品 TypeScript 在本轮始终未改变 |
| 6 个改动脚本的 `node --check` | 全部 0 |
| 相对基线树的只读 diff 检查 | 无空白错误；`git diff --no-index --check` 因存在差异返回 1，输出为空，不把它写成退出 0 |
| 最终严格解码器回读 5 项实际报告 | 0；全部为 runtime，原文件列表覆盖回读集合 |
| 真实 module Worker 图来源断言 | 0；`partsPixelWorker.ts` 同时有 fs 和 **vite** 来源，见 `graph-proof.json` 与 `deps-worker.jsonl` |

合成自测有意产生 exit 1、124 和 not-run；这些被断言且不复用，不能算成业务回归通过。红灯证据分别验证了旧实现缺运行时记录、采集器引发队列误判，以及坏 JSON 结构曾导致异常；修复后自测通过。沙箱内 taskkill 可能被拒，超时用例等实际进程退出并保留 124；没有把强制终止进程树标为已验证。

20 项合成项目冷跑 **1748ms → 无改动复跑 310ms**，19 项命中，1 个失败桩继续实际执行。改 C 后命中 9 项，Node 导入链重跑，无关、子进程、esbuild、Vite 和单纯目录枚举继续命中；改 esbuild 叶子后两项完整打包集合重跑，改 Worker 后 Vite 集合重跑，保守项继续按全量规则失效。各轮完整矩阵见 `summary.json.synthetic`；这些值只代表合成调度，不宣称真实全套提速。

## 真实测试抽样

通过导出的调度 API 显式指定叶子做抽样，未调用默认完整 CLI 套件或真实链路冒烟。最后的采集器修改额外验证了实际 Worker 及严格报告解码，未重复整套 UI 样本。

当前共有 781 个产品文件。R1 除文字取色外对下面成功样本使用全 `src`；本轮每项实际 `src` 数量如下。总文件数还包含加载的脚本、配置及驱动。

| 测试 | 退出码 | 总文件 / src 文件 | 代表性实际依赖 |
| --- | ---: | ---: | --- |
| `test-parts-text-color` | 0 | 10 / 1 | `src/core/partsTextColor.ts`（R1 也为 1） |
| `test-parts-pixel-worker` | 0 | 22 / 12 | `src/core/partsPixelClient.ts`、`src/core/partsPixelWorker.ts`、`src/core/imagePixels.ts`；真实 Vite/Worker |
| `test-parts-text-vector-runtime` | 0 | 462 / 450 | `src/core/partsText.ts`、`src/core/partsAssembly.ts`；包含派生的 SVG 文字及文字总稿测试，记录 3 个 Node 进程 |
| `test-parts-selection-runtime` | 0 | 315 / 304 | `src/modules/canvas/PosterPlanOverlay.tsx`、`scripts/qa/quick-elements.tsx`；真实 Vite 浏览器 |
| `test-parts-text-dedup` | 0 | 390 / 379 | `src/core/partsAssembly.ts`、`src/core/partsTextSheet.ts`；公共 browserQA/esbuild |
| `test-parts-detect` | 1 | 不保存依赖 | 17 项合成断言后读取缺失的 `work/build-cache/parts-fixtures/real-sheet-fWN2EE.png`；未注入钩子也同样 ENOENT |

全部实际路径及各文件哈希见 `actual-dependencies.json`，计时、来源统计和退出码见 `summary.json`。成功抽样均保持产品文件及旧证据不变。没有按样本缩小清单、修改断言或把缺夹具误归预期失败。

## 剩余范围与清理

未执行真实整套回归、33 分钟 stage-cache、Rust/GPU/Python、收费模型或原生 GUI。主仓冷启动、无改动复跑、改底层文件三次对照仍由沙箱外完成；真实套件的命中率、总时间和冒烟 ≤600 秒未验证。

证据已保存至本目录。删除前核对了代码引用、49 个目标的绝对路径与 0 个链接点，准备清理本轮临时文件 103,603,466 字节，并保留代码引用的自测缓存父目录。

**自动审批拒绝了删除命令，返回 `blocked by policy`，未提供更细原因；进程未创建，整条命令未执行。已停止清理，没有换工具或命令绕过，释放 0 字节。** `work/build-cache/p14-r2` 仍保留；实际大小、文件数和拒绝说明见 `summary.json.cleanup` / `cleanup-result.json`。共享 `node_modules` 前后均为 26 个一级条目，真实夹具与其他轮次目录未动。
