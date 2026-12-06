# stk3-r：回归依赖按编译产物计算

工作区 `G:/Project/momo-wt/stk3-r`，基线 `4166487c`，Node `24.14.0`，esbuild `0.28.1`。所有临时文件与进程 TEMP/TMP/TMPDIR 均在 G 盘，QA 端口 3160–3179（已检查系统保留段，无冲突）。不提交、不推送，未使用外部编程服务，未启动 MOMO，未改 Rust、AGENTS 或排除登记。界面无变化。

## 实现与使用

正式使用说明见 [回归依赖缓存](../../../使用说明/回归依赖缓存.md)。

- `scripts/qa/deps-hook.mjs`：依赖报告升级 v3，保留 `fileAccess`、来源和数据/模块访问分类，数据访问优先。兼容已有 `files:string[]` 调用方。
- `scripts/qa/compiled-fingerprint.mjs`：仅模块加载的八种代码扩展名使用编译产物 SHA。`transformSync` 使用 `target:esnext`、`legalComments:none`、`minifyWhitespace:true`、`minifyIdentifiers:false`、`minifySyntax:false`、`treeShaking:false`、项目的自动 JSX；不设置 `format`，保留模块形式。语法错误回退原始 SHA，不中断回归。
- `scripts/run-p13-integ.mjs`：按每个测试的访问方式选择哈希，持久化 `hashKind/hashReason/rawSha256/sources/access`。测试本身、控制脚本、配置、锁文件、非代码、任何数据读取、目录枚举以及类型/构建检查保持 raw。保守集合在原有 `src/scripts` 基础上补入实际原文资源所在的 `integrations/skills/public`，没有缩小覆盖。
- 同次快照按路径复用；跨次缓存键为原始 SHA + esbuild 版本 + 全部转换选项。摘要文件为 `work/build-cache/integ-cache/compiled-hashes.json`，最多 20,000 条、16 MiB，原子写入，坏文件/坏条目可重建。磁盘只存编译摘要。`compilation` 统计计划与执行两个阶段，`hashCounts` 按测试依赖条目计数。
- `--explain-cache` 会显示「原始内容变了，但编译后不变 → 命中」「编译后变了 → 重跑」以及 raw 原因。它不执行测试、不改结果账本，但可维护独立的编译摘要缓存。

**合入后第一次整套会冷跑**：v2 报告没有访问方式，不能推断为模块加载；必须以 v3 完整报告重新建立结果缓存。原有自动发现、必跑、失败不缓存、夹具、产物与环境门禁均保留。

## 风险排查

完整清单见 [risk-audit.json](risk-audit.json)，实际计划识别到的原始策略见 [review.json](review.json)。

1. **源码文本和位置**：`test-name-pattern` 直接读 `utils.ts`；`test-run-flow-outcome` 甚至以源码注释作为切片边界；Agent 白名单提取读取 `runner.ts/agentEngine.ts/NodeEditMenu.tsx` 等。这些文件的 fs 事件必须 raw。两项栈观察测试 `test-agent-legacy-native-input-migration`、`test-run-chips-runtime` 按整个测试的源码原始哈希处理。已检索 `fn.toString()`、`.stack`、TS 行号及 import.meta；找到的函数源码字符串来自测试自身（自身已 raw），未发现断言真实生产函数源码内容或固定 `.ts:123` 行号的其他实例。策略还对测试中的零参数 `.toString()` 保守使用 raw。
2. **类型检查与构建**：`tsc/build` 全 raw。识别到的八项测试为 `test-thumb-main-eager`、`test-vector-structure-{analysis,plan,review}`、`test-parts-p{5b,6b,6c}-suite`、`test-vector-vspeed-suite`（均 `.mjs`）；可选 `--typecheck` 分支也无条件 raw。用 AST 查调用与命令，避免把 `.test.ts` 中「tsc 已过」的注释误判为类型检查。
3. **Vite/esbuild**：从实际 moduleGraph/metafile 记录模块，而不是仅靠静态猜测。直接调用者能证明是 Node/Vite 内部模块读取时归为 module；用户脚本/插件显式 fs 读取仍 data，认不出时 data。Node 24 默认已有 `Error.prepareStackTrace`，已修正为与启动时处理器比较，避免所有内部读取被误降级；后续自定义处理器仍保守处理。
4. **动态导入与原文资源**：Node 动态 import、CJS、Vite SSR 和 esbuild 同步/异步路径都有真实离线采集验证。`?raw/?url` 在去查询参数前分类；Vite 同时看模块 ID 和文件映射，esbuild 的 text/file/base64/dataurl/binary loader 与原文命名空间按 data。实际原文引用 `integrations/photoshop-poster/*.jsx`、`skills/**/*.md` 已纳入。未知资源定位失败使报告保守回退。
5. **new URL 与目录**：`readFile(new URL(..., import.meta.url))` 是 data；Worker 的 URL 仍走模块来源，收集不全时保守。目录清单仍参与指纹，枚举出的文件追加 raw，不能因为后来也被加载而覆盖 data。
6. **Windows 与换行**：已有文件通过真实路径统一大小写，身份键在 Windows 不区分大小写，Linux 保持区分。编译后的 LF/CRLF 变化已验证相同 SHA；raw 仍逐字节比较。未知来源、缺来源、混用与语法错误均已验证安全回退。

正式代表组中的两个浏览器测试确实枚举 `src/core`，因此其文件保持 raw；两个 `.test.ts` 的扩展名探测触发原有不完整报告规则，也保持保守。没有为提高命中率放宽这些边界。

## 测试与退出码

新增三项均为离线测试，不发送真实模型/网络生成请求：

| 测试 | 结果 |
| --- | --- |
| `test-integ-compiled-fingerprint.mjs` | exit 0；33 类断言，含类型/注释、运行时值/enum/JSX、八种扩展、编译失败、原始分类、内存/磁盘缓存、版本/选项失效、坏缓存与数量上限 |
| `test-integ-compiled-access.mjs` | exit 0；6 个采集场景、20 项检查，真实 Node/CJS/Vite/esbuild 采集后核验访问方式与 hashKind |
| `test-integ-compiled-driver.mjs` | exit 0；真实调度器运行短合成项目，验证模块复用、数据/元数据/目录/类型检查/保守失效、解释与恢复 |

红灯证据：新增 helper 不存在时 exit 1 `ERR_MODULE_NOT_FOUND`；接入前驱动单测 exit 1，实际 `hashKind` 缺失而预期 compiled。实现后均 exit 0。

按 `rg -l 'run-p13-integ|deps-hook' scripts/test-*.mjs` 找到的原有八项全部执行，最终均 exit 0（完整逐轮退出码见 [driver-tests.json](driver-tests.json)）：

| 原有测试 | 最后相关实跑耗时 |
| --- | ---: |
| `test-p13-integ-driver.mjs` | 50.836 s |
| `test-p14-integ-runner.mjs` | 54.142 s |
| `test-p16-integ-runner.mjs` | 2.208 s |
| `test-p16-integ-output.mjs` | 173.875 s |
| `test-p18-integ-deps.mjs` | 140.828 s（8 探针、8 离线业务采集、8 指纹边界） |
| `test-p18-integ-outside.mjs` | 2.940 s |
| `test-p19-integ-cache-size.mjs` | 1.810 s |
| `test-p19-integ-list-size.mjs` | 3.141 s |

初轮驱动附带必跑冒烟，12 通过、4 失败，exit 1。其中两项是本任务自测夹具兼容问题，修后 6 项相关分组全部通过（exit 0，206.203 s）；另外两项缺历史图片/数据，见下节。最终新增三项与缓存大小测试的 `--normal --skip-build --outside-only` 分组再次 4/4 通过（exit 0，9.306 s）。自测的外层报告因内层主动隔离采集会保守回退；这不是产品断言失败。

所有驱动使用 `--normal`；只同时运行一个顶层测试/预检进程。示例分组命令：

```powershell
node scripts/run-p13-integ.mjs --normal --skip-build --outside-only test-p14-integ-runner.mjs test-p18-integ-deps.mjs test-p19-integ-cache-size.mjs test-integ-compiled-fingerprint.mjs test-integ-compiled-driver.mjs test-integ-compiled-access.mjs
```

`--outside-only` 仅用于本次定向验证，避免重复启动缺历史夹具的旧家族冒烟；整套入口和默认覆盖没有改动。最后一次全量 `node scripts/run-p13-integ.mjs --normal --bundle-check` 只启动一次，exit 0，607.464 s：602 个入口通过（其中 99 个只部分覆盖）、195 个无法静态提取、0 失败。静态入口去重后为 797 个；原生后缀与分片共用同一脚本。完整结果见 [bundle-check.json](bundle-check.json)、[逐项日志](bundle-check.log)，未把 unsupported/partial 当作业务通过。

## 被调整断言/夹具的理由

- `test-p14-integ-runner`：目录枚举后的文件内容变化由「命中」改为「重跑」，直接对应用户的新 raw 规则；要求更严，未降低检查。
- `test-p18-integ-deps`：手造依赖报告补齐 v3 的 hashKind、原因和访问来源，不再伪称旧报告有完整访问方式；边界变更载荷改为运行时导出，避免把已允许的纯注释变化继续当成必须重跑的样例。原来的依赖变化失败、无关文件命中与夹具变化检查全部保留。
- `test-p19-integ-cache-size`：严格比较中只移除随实际编译耗时变化的 `compilation` 观测字段，其余命中与完整解释逐字段比较不变；路径变化断言增加 `hashKind:compiled` 与具体原因，继续核验无损压缩、体积、坏引用、容量与原子写入。

## 20 项代表组实测

清单覆盖 Node/协议逻辑、6 项 `.test.ts`、多项浏览器与 Agent AST/源文件检查（类别有交叉）。准确测试名、每项来源与变更解释见 [representative.json](representative.json)。正式组 20/20 实际通过；准备轮中发现的旧 Agent 失败单列保留，未修改其断言。

同一输出目录、同一结果账本，使用 `--normal --skip-build --outside-only <20 项>`、6 路总并发/2 路浏览器。只改实验源文件：`types.ts` 的 `ComfyLauncherCandidate` 加可选字段和注释；`modelMeta.ts/utils.ts` 加注释；运行时阶段再给 `modelMeta.ts` 加一个临时导出常量。最后逐字节恢复实验前的干净内容，`git diff` 确认三个源文件均无改动；因 `.git` 仅只读授权，恢复不创建外部工作树索引锁。

第 2/3/4 步按要求运行 **`--explain-cache`**，表中的重跑为将重跑数量，未执行测试、未覆盖冷跑的成功账本。第 1/5 步实际执行，用于确认真正复用。运行时变化导致实际执行的边界另由 P14 驱动自测和新合成测试覆盖。

| 阶段 | 命中 / 重跑 | 进程墙钟 | 驱动内执行时间 | 实际编译耗时 / 磁盘编译摘要命中 |
| --- | --- | ---: | ---: | --- |
| 1. 新驱动结果冷跑 | 0 / 20，20 通过 | 32.604 s | 28.264 s | 0 ms / 1016 |
| 2. 注释和类型变化解释 | 15 / 5 | 5.353 s | 未执行 | 0 ms / 508 |
| 3. 再加运行时导出解释 | 8 / 12 | 5.292 s | 未执行 | 0 ms / 508 |
| 4. 恢复后解释 | 20 / 0 | 5.366 s | 未执行 | 0 ms / 508 |
| 5. 恢复后实际复跑 | 20 / 0，20 通过 | 14.224 s | 9.358 s | 0 ms / 1016 |

正式实验前的准备轮已预热独立编译摘要，所以这里的编译耗时为 0，不能称作「编译缓存全冷」。新驱动的**测试结果**确实全部冷跑。独立编译单测使用全新缓存，已验证 cold 产生一次 transform、warm 零 transform/一次磁盘命中；完整统计见 [compiled-fingerprint-results.json](compiled-fingerprint-results.json)。正式组按测试计数的依赖条目为 compiled 651、raw 10854；类型/注释阶段 7 项测试明确报告原始变化但编译相同，其他命中项没有读取这些文件。5 项失效分别是两项保守 `.test.ts`、两项枚举文件的浏览器测试和按原文读取 utils 的 `test-name-pattern`，与规则一致。

## 全量覆盖与节省估算

`--list` / `--estimate` 均 exit 0，见 [完整清单](full-list.json)、[估算](full-estimate.json)、[汇总](scope-summary.json)。基线自动发现 797 项，当前 800 项，恰好新增本任务 3 项；原排除登记 SHA 未改变。默认计划含特殊入口后为 **798 个逻辑测试、817 个执行项**，没有改成「改哪测哪」。普通档的全部执行估算为 5,841,619 ms（97.36 分钟）；其余测试多数没有本工作树历史耗时，按原驱动 30 秒回退，不能把该值当作真实整套冷跑时间。

历史 `82e15aaa`、`42410a03`、`ca72a625`、`4166487c` 的整个 `types.ts` 原始 SHA 都变化，编译输出均为同一 7467 字节、同一 SHA，见 [历史证据](history-type-example.json)。代表例为 `ca72a625` 新增 GIF/SVG 可选字段；这些提交还含其他运行时修改，因此这里只模拟它们的 **types.ts 部分**。

仅将 `types.ts` 换成该历史父版再解释：代表组从旧原始指纹需重跑 8 项，降为 4 项（16/20 命中）；少做 4 项、约 4.914 秒测试工时，受影响测试的工时减少 10.68%。按样本比例作场景外推，整套可能少执行约 160 项；把 150 分钟仅当工时基数，约为 16 分钟的工时当量。**这不是整套墙钟承诺**：样本中两项 raw 浏览器仍占关键路径，模拟墙钟节省为 0。没有整套 v3 运行账本时无法可靠预报全量实际命中率；本次合入后的首次冷跑节省为 0。后续可用真实全量 `--explain-cache` 判断收益。

## 未通过、未执行与主仓交接

- `test-p13-integration-runtime.mjs`：exit 1，缺 `work/build-cache/parts-fixtures/real-20261106/job.fixture.json`，见 [缺失日志](missing-parts-fixture.log)。
- `test-vector-parts-vision-runtime.mjs`：exit 1，缺 `work/build-cache/parts-fixtures/autumn-poster-screenshot.png`，页面图片无法解码后等待超时，见 [日志](missing-vision-fixture.log)。未伪造/替换图片。
- `test-agent-action-parse-trailing.mjs`：两条既有 `goal.includes(expected.goal)` 断言失败；去掉依赖预加载钩子、在完全恢复的源文件上单独复现，仍 exit 1（19 子项过、2 子项失败），见 [无钩子复现](baseline-agent-action.log)。本任务没有改该测试或 Agent 运行时代码。
- 没有跑整套业务回归、真实 GPU/ComfyUI/OCR/网络/付费模型，也没有把静态预检当作业务通过。请 Claude 在主仓补齐上述两份历史夹具，复核旧 Agent 两条断言，并执行合入后的第一次整套冷跑。
- `scripts/qa/p18-integ-outside.json` 无增删登记建议，不把这些失败移入排除或预期失败。

证据复制后尝试清理本轮临时目录，但 exec_command 在启动前被执行策略拒绝（`blocked by policy`），未执行删除、释放空间为 0；保留目录合计 382,689,940 字节（约 365 MiB），清单见 [cleanup.json](cleanup.json)。未换工具或命令绕过，长期缓存与用户夹具未动。QA 3160–3179 无监听；所有已运行的顶层测试/预检进程已返回退出码。补充的进程详情查询被系统拒绝访问，不能据此声称核验了全部派生进程。

最终静态检查：9 个改动脚本的 `node --check` 均 exit 0，`git diff --check` exit 0；`src/`、`src-tauri/`、AGENTS 和排除登记无 diff。未提交或推送。

## r2：中文路径

本轮在上轮 R 未提交改动上追加；未访问主仓项目、未使用外部编程服务、未改 Rust/UI/AGENTS/排除登记，未提交或推送。QA 仍为 3160–3179，系统保留端口已检查。所有测试和临时目录均在当前 G 盘工作区。

**修复与覆盖**

- `scripts/qa/deps-hook.mjs`：统一栈位置、文件 URL、Node 内部帧、Windows 盘符/路径大小写的比较。自身帧按完整规范路径排除，避免中文路径的 URL 编码使其变成直接调用者。裸 CJS 路径先核对字面文件；仅不存在时接受可核实的编码别名，防止用户目录 `%6eode_modules/vite/...` 被误认成 Vite。未知帧、自定义栈、显式 fs 读取、资源 query 仍保守为 data。夹具 writer/reader 共用大小写身份与真实路径；每次 fs 观察只解析一次路径，空夹具集直接返回。
- `scripts/run-p13-integ.mjs`：摘要按每批 16 个有界并发读取，保留 realpath、链接边界、输入顺序、访问资格和完整摘要字段；没有增加测试进程、编译线程或改变超时。
- `scripts/test-integ-compiled-access.mjs`：英文与“中文＋空格＋括号”两个根目录均执行，钩子和 Vite wrapper 一并复制到合成根目录，子 Node 隔离外层采集器，真实覆盖主仓的编码条件。每种根目录 9 场景、26 项摘要检查，均为 compiled 9 / raw 17。覆盖 ESM、CJS、esbuild metafile、Vite moduleGraph，及中文文件名、字面百分号、括号、盘符大小写、夹具 URL/大小写别名、data 优先和未知来源。
- `scripts/test-integ-compiled-driver.mjs`：两种根目录各 9 个短测试。ESM/CJS/esbuild/Vite 的注释或类型变化全部命中；fs/元数据/目录/类型检查/坏报告 5 项继续失效。两根目录均 compiled 4 / raw 34、注释阶段命中 4 / 重跑 5；运行时变化使 4 种模块路径全部失效，恢复和测试脚本自身 raw 规则保留。
- `scripts/test-p18-integ-deps.mjs`：增加采集、报告读取、快照准备、计划和每次解释的独立计时；嵌套只读解释也显式 `--normal`。原断言不改。编译 helper、P14/P19 测试本轮未再改动。

**红灯与前后计数**

[原始红灯](r2/red.log) 中，英文 20 检查通过，中文加空格在 `src/native.cjs` 处复现 `data !== module`。另有 [百分号误判红灯](r2/safety-red.log)，修复后显式读源码仍为 data/raw。括号目录的额外探针直接通过，未因此继续改实现。最初扩展用例尝试 buildSync 时出现既有 Worker 未结束的保守报告；该探索不计通过，也未将“报告必须 runtime”放宽。正式 esbuild 路径验证仍为真实异步 build/metafile，保守守门未修改。

对红灯与首次绿灯的**同一组 8 个 Node 文件**，使用各次真实访问报告重新核验摘要，见 [前后明细](r2/node-counts-before-after.json)：

| 根目录 | 修前 compiled / raw | 修后 compiled / raw |
| --- | ---: | ---: |
| 英文 | 2 / 6 | 2 / 6 |
| 中文加空格 | 1 / 7 | 2 / 6 |

完整 [访问验收](r2/compiled-access-summary.json) 与 [小项目缓存实测](r2/compiled-driver-results.json) 均 exit 0。Claude 提供的主仓 compiled 186 / raw 47460 属于修前主仓观测，本工作区没有重跑或宣称修后主仓计数。

**v2/v3 开销实测**

八项真实采集负载逐项串行比较，v2 来自 `4166487c`，v3 使用本轮钩子。计时副本把 Vite wrapper 的钩子导入重定向至当前版本，避免 v2/v3 双重包装；普通测试与生产钩子未加入计时逻辑。v3 的 integrations/skills/public 新增覆盖保留，两个浏览器用例比 v2 多收集 48 个文件。摘要比较始终使用同一份 v3 清单，v2 raw 基线为逐文件读取＋SHA。

下列 CPU 是 fs 观察区间的进程 CPU 采样（含同进程 loader/worker，不含最后被包装的 fs 操作与 esbuild 独立子进程；规范化所需的 realpath 计入钩子）；Windows 约 16 ms 粒度，0 表示低于粒度。编译转换另记墙钟。受共享机器负载影响，正负差不作固定速度承诺。完整 CPU/墙钟/数量见 [采集测量](r2/performance-summary.json)，有界并发的全字段一致性见 [摘要测量](r2/hash-batch-results.json)。

| 采集测试 | 钩子 CPU v2 / v3 (ms) | 转换冷 / 热 (ms) | v3 热摘要串行 / 16 路 (ms) |
| --- | ---: | ---: | ---: |
| `vector-hotspots.mjs` | 0 / 0 | 160.78 / 0.00 | 18.87 / 7.06 |
| `vector-vspeed-timings.mjs` | 0 / 0 | 227.78 / 0.00 | 96.61 / 33.85 |
| `vector-reference-projective-faces.mjs` | 0 / 0 | 5.67 / 0.00 | 3.39 / 1.97 |
| `vector-reference-projective-projection.mjs` | 0 / 0 | 8.05 / 0.00 | 4.61 / 1.80 |
| `vector-reference-projective-redraw.mjs` | 0 / 16 | 42.95 / 0.00 | 11.77 / 3.70 |
| `vector-reference-projective-visibility.mjs` | 0 / 0 | 16.48 / 0.00 | 4.29 / 2.29 |
| `enhance-engines.mjs` | 12747 / 11926 | 0.00 / 0.00 | 3333.34 / 1333.54 |
| `enhance-visibility.mjs` | 4128 / 6908 | 0.00 / 0.00 | 2471.26 / 998.99 |

两项浏览器清单的 4555 / 3916 个输入均为 raw，转换次数 0。v2 raw 为 1410.63 / 1229.80 ms；v3 串行 raw 实测为 3244.53 / 2667.53 ms，16 路降为 1399.20 / 1156.46 ms。所有八份清单的串行/并发摘要逐字段相同。这里优化的是等待时间，CPU 不承诺同比减少；realpath 和工作区边界检查保留。其余纯模块项热缓存转换次数全部为 0。

P18 同为 `--normal`、一次一个顶层驱动、禁用结果缓存，两次均 8 探针＋8 真实采集＋8 边界＋夹具边界通过：

| 阶段 | 16 路前 | 16 路后 |
| --- | ---: | ---: |
| P18 测试本体 | 169.059 s | 129.800 s |
| 探针（含夹具边界） | 5.658 s | 5.215 s |
| 真实采集 | 89.982 s | 82.288 s |
| 8 组边界验证 | 72.773 s | 41.732 s |

[前](r2/p18-before-deps-summary.json) / [后](r2/p18-after-deps-summary.json) 都保存各子测试、计划与解释耗时。采集阶段也有约 7.7 s 波动，不能把全部总差归于优化。**300 秒超时未改**；本工作区未复现主仓全夹具与并发负载下的超时，没有依据要求调大。请 Claude 在主仓用新阶段计时复核。

复测工具：`node docs/qa/stk/stk3-r/r2/measure-deps-overhead.mjs`，完成后可执行 `node docs/qa/stk/stk3-r/r2/measure-hash-batch.mjs`；两者同样应单独运行。首次测量脚本对目录做 raw 基线读取遇到 EISDIR，已按原驱动的缺失/目录语义记 null 后完成正式八项对比；保留 [初轮未完成记录](r2/performance-initial-partial.json)，不算通过。

**最终指定验收**

均使用 `node scripts/run-p13-integ.mjs --normal --skip-build --outside-only --no-cache <单个脚本>`。`--outside-only` 仅定向选择，未改变默认全量覆盖；耗时为测试本体，不含外层计划与归档。见 [退出码与命令](r2/test-results.json)。

| 测试 | exit | 耗时 |
| --- | ---: | ---: |
| `test-integ-compiled-access.mjs` | 0 | 4.615 s |
| `test-integ-compiled-fingerprint.mjs` | 0 | 0.575 s |
| `test-integ-compiled-driver.mjs` | 0 | 7.295 s |
| `test-p14-integ-runner.mjs` | 0 | 68.872 s |
| `test-p18-integ-deps.mjs` | 0 | 129.800 s |
| `test-p19-integ-cache-size.mjs` | 0 | 2.494 s |

11 个交付脚本（含上轮 R 改动脚本与两份测量工具）`node --check` 全部 exit 0，`git diff --check` exit 0，见 [静态验证](r2/verification.json)。只改脚本，按授权省略 bundle-check/前端构建；未跑整套业务回归、真实 GPU/OCR/ComfyUI/网络/付费模型。原始脚本换行格式保留，未降低任何既有断言。新增断言均用于证明相同模块资格、同等缓存失效、data 优先或并发摘要完全一致。

外层测试报告因子测试主动隔离钩子、坏报告探针和 esbuild Worker 生命周期等原因可保守回退；内部访问场景、真实采集和缓存断言均独立核验。归档的 runner/P18 报告保留退出码、命令、时长、来源、关键依赖、数量及原始报告 SHA，省去重复的数千条路径表，控制证据体积。

主仓交接：请在中文主仓逐项复跑访问、驱动和 P18（全夹具＋实际并发负载），核对阶段耗时及 compiled/raw；已有 R 中列出的缺夹具与旧 Agent 断言仍交由主仓处理，本轮未触碰。驱动本身变动仍会使对应缓存冷跑一次。`scripts/qa/p18-integ-outside.json` 无增删建议。

清理：先归档证据并核对 19 个本轮目标都位于当前工作区、无 reparse point。执行策略在启动前拒绝 `Remove-Item`（`blocked by policy`），未执行删除，释放 0 字节；未换工具绕过。暂存合计 459,346,062 字节（约 438.1 MiB），详见 [清理清单](r2/cleanup.json)。旧夹具、回归持久缓存与根 node_modules 未动。所有顶层测试/测量进程均已返回退出码，端口 3160–3179 无监听；进程详情查询被系统拒绝访问，不能据此声称额外核验了全部浏览器派生进程，见 [查询结果](r2/processes.json)。
