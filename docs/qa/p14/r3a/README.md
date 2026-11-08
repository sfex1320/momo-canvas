# P14-R3a 驱动修正

基线树 `f02be746da53c08c11cd81bbe5812ca231b70899`。本轮本人实施，不派发 Agent，不提交、不推送，不修改产品源码或其他业务测试。任务附带的 p14-common.md 已按消息中的全文读取；工作区未找到单独文件或 CLAUDE.md。

## 实施计划与已确认根因

- [x] 补合成回归：两档并发与核数上限、最长就绪项优先、单个末尾独占段、估算、并发落盘与锁重试、分片及用例预期失败。
- [x] 审核全部旧独占项：只由驱动注入已有环境变量；不能完整隔离的固定位置保留独占并逐项记录。
- [x] 重做调度，普通 6/4、全速 12/6，端口不足报错；同一调度规则用于估算。
- [x] results.json 与 summary.json 等 JSON 写入共享进程内队列，原子替换有界重试。
- [x] 实现零基分片环境、稳定取模、严格结果合并；不启用真实测试分片，登记 stage-cache 两个既有拒绝。
- [x] UI 仅补有界等待；运行指定合成、驱动、tsc、两档估算及 UI 三连跑，记录退出码和限制。

旧调度循环每次发现就绪独占项便停止补位并等待其他队列全部退出。旧浏览器并发默认 2；R2 还因“耗时长”把不含计时门的长测试放入独占。固定路径审计把只读基线、未执行的 record 分支和内存打包也当成固定共享写入。旧 JSON 临时文件只含 pid；不同 runPlan 实例的私有 persistQueue 无法互斥同一进程的写入。

调度采用**独占段在末尾**：前面持续填满 CPU/浏览器槽，避免独占测试切断并行长任务；并行生产者也可先生成独占段需要的产物。每段按就绪测试的上次实际耗时降序选取，缓存优先于 work/seq-durations.json，缺记录显式使用 30 秒估值。依赖独占项的后继随末尾段执行，避免在并行段等候尚未运行的生产者。

准备阶段的文件读取、指纹计算仍并行；另用启动队列按选择顺序放行，在实际启动子进程后立即释放，不等待它完成。复测曾抓到异步准备把最先启动项颠倒，已修复且保留原断言。资源审计跳过采集器和纯策略模块中的工具名称，防止说明文字里的工具名把驱动自测误归原生队列；依赖指纹照常包含这些文件。

## 两档与估算

普通默认总并发 6、浏览器 4；`--full` 或 `MOMO_QA_SPEED=full` 为 12/6。总数和浏览器数均受逻辑核数及档位上限限制；旧 `MOMO_QA_JOBS`、`MOMO_QA_BROWSER_JOBS` 可降低并发，不能突破上限。summary 和 CLI 末行均记录 `speed`。

默认端口池普通 1510–1549，全速自动 1510–1569；显式设置 `MOMO_QA_PORT` / `MOMO_QA_PORT_END` 时保留给定边界。容量少于实际总并发立即报错，租借时也再次检查上界；不向池外借端口。本轮驱动验证显式使用 **1560–1599**，合成测试还验证了默认全速范围，未在默认范围启动整套测试。

`--estimate` 只生成输入计划和模拟队列，不执行测试或构建。模拟与实际调度共用分段、就绪选择和浏览器限流规则，包含默认的 tsc/build 前置，假设所选测试全部实际执行，不预扣缓存命中或原生环境未启用项。

本机 24 逻辑核，165 项（CPU 64 / 浏览器 68 / 独占 33），本轮读取的缓存没有历史耗时，163 项用 `work/seq-durations.json`，两项缺正耗时按 30 秒。完整输出见 [普通估算](estimate-normal.json)、[全速估算](estimate-full.json)。

| 档位 | 总 / 浏览器 | 估算墙钟 | 总工作耗时 | 平均并行度 | 模拟峰值 |
| --- | --- | --- | --- | --- | --- |
| 普通 | 6 / 4 | 1,854,209ms（30分54.209秒） | 5,611,459ms | 3.0263 | 6 |
| 全速 | 12 / 6 | 1,854,209ms（30分54.209秒） | 5,611,459ms | 3.0263 | 12 |

两档估算相同的原因是未分片的 `optimize-visual-scan` 单项 1,108,808ms 支配并行段；前置构建 81,933ms，末尾独占段 663,468ms。提高峰值并发仍不能缩短这条单项长尾，后续分片才有机会改善。**这些是模型估值，尚未验证真实全量提速。** 输入文件中 stage-cache 只有 300,546ms，与任务提供的约 2,000 秒完整实测不一致；按要求原样使用该文件，不针对样本改数字，因此估值不是墙钟上限。主仓跑出的新缓存耗时将优先替代它。缺耗时项为 pdf-layers 与 pdf-font-fallback#native。

## 独占逐项审核

R1 审计文件为 47 项；本轮实际输入的 R2 策略另把两个长测试列为独占，合计 **49 项**。逐项保留 33、移出 16，详见 [exclusive-audit.json](exclusive-audit.json)。固定写入没有完整环境入口时保留独占；没有改动测试逻辑，也没有用替换测试源码或文件系统拦截来改道。

下面名称均省略 `.mjs`；环境根由驱动注入，每项独立。原生项保留既有开关，不把缺环境标为通过。

| 保留项 | 实际理由 |
| --- | --- |
| test-parts-assembly-cache-runtime | p11-runtime-harness 的实际固定根为 `work/build-cache/p11-w4`，没有 CACHE 环境入口；生成入口保守隔离 |
| test-parts-export-nocanvas | 共用上述固定 harness 根；仅证据可改道，不能完整隔离入口 |
| test-parts-box-lock-runtime | `p11-w2/box-lock` 固定生成 index/harness；EVIDENCE 不覆盖此缓存 |
| test-parts-comfy-runtime | `p11-w5/comfy-ui` 固定缓存，只有证据可改道 |
| test-parts-core-perf-runtime | 前后计时对照，避免并行负载污染 |
| test-parts-fingerprint | 固定 `p11-w6/fingerprint`，被 ready-compat 引用 |
| test-parts-ready-compat | 导入上项，保留相同共享写入约束 |
| test-parts-mask-runtime | 固定 `qa/p10b` 的入口、缓存及 URL，只有证据可改道 |
| test-parts-nomask-fill | 固定 `p11-w2/nomask-fill.json` 和缓存，没有完整输出环境入口 |
| test-parts-panel-perf-runtime | 面板性能测量 |
| test-parts-pdf-layers | 真实 Rust PDF / cargo |
| test-parts-perf-real-runtime | 真实样本的性能测量 |
| test-parts-perf-runtime | 性能测量 |
| test-parts-text-groups | 真实 Rust PDF / cargo |
| test-run-chips-runtime | 固定 `p13-runchips` 缓存及生成入口，没有 CACHE 环境入口 |
| test-vector-draft-perf | 计时及固定缓存 |
| test-vector-gpu-real | 真实 GPU，避免争用 |
| test-vector-palette-worker-runtime | 固定 `p13-perf/palette-worker` 入口和缓存，证据变量不能覆盖 |
| test-vector-rebuild-media | 固定历史 review-independent-media 文件；位置由源码根决定，不能当输出根重定向 |
| test-vector-rebuild-svg | 固定历史 review-independent-svg 文件，源码根与输出根耦合 |
| test-vector-reference-projective-faces | 固定 `t2/.build`、打包模块及 results，没有输出环境入口 |
| test-vector-reference-redraw-budget | 100ms 运行中取消的计时门，保留一次重试与两次独立记录 |
| test-vector-reference-redraw | 固定 closeout/reference-redraw/evidence，没有输出环境入口 |
| test-vector-structured-manual | 直接写固定 `work/build-cache/vr-m2-unit-result.json`，无环境入口 |
| test-vector-structured-perf | 结构化性能测量 |
| test-vector-structured-stage-cache-baseline | 复用基线 benchmark 的性能测量；profile 分支还含固定位置 |
| test-vector-structured-stage-cache-bench | 常驻 Worker 耗时、堆和缓冲区对照 |
| test-vector-structured-width-perf | 笔宽性能测量 |
| test-vector-svg-structure | 固定 `svg-structure/objects-test.mjs` 生成模块，没有输出环境入口 |
| test-vector-text-plan | 固定历史 `vector-text-plan-results.json`，没有输出环境入口 |
| test-vector-vspeed-timings | 阶段计时测量 |
| p12-text-real-e2e | 真实 Python/OCR/LaMa，并含原生 PDF |
| test-parts-pdf-font-fallback#native | 显式原生分支实际使用 cargo |

| 移出项 | 队列与理由 / 已有环境入口 |
| --- | --- |
| test-parts-comfy-engine | CPU；esbuild `write:false`、data URL 导入，实际无固定文件写入 |
| test-parts-pdf-font-fallback | CPU；普通分支为 IPC 桩，导入原生辅助函数不代表执行 cargo；#native 单独保留 |
| test-parts-text-quality | 浏览器；固定 parts-fixtures 根是只读输入，输出由 CACHE/EVIDENCE 隔离 |
| test-vector-continuous-gradient-real | 浏览器；只有耗时记录，没有计时通过门；CACHE/OUT 已完整隔离，保留原时限 |
| test-vector-optimize-visual-scan | CPU；只因耗时长被列独占，无计时通过门；CACHE/EVIDENCE 已隔离 |
| test-vector-reference-projective-integration | 浏览器；reference 辅助协议实际只在内存，INTEGRATION_OUT 指向专用生产者目录，TEMP 独立；后继只读此产物 |
| test-vector-reference-redraw-editor-ui | 浏览器；VECTOR_REFERENCE_EDITOR_EVIDENCE_DIR 包含证据及独立 Chrome profile/cache/downloads；公共 TMP 只建目录，没有固定文件 |
| test-vector-reference-redraw-lifecycle | 浏览器；reference 辅助协议只读，生成模块走 EVIDENCE，缓存走 TEMP |
| test-vector-reference | CPU；只读源码，模型、文件 IO 是内存桩，不写共享生成模块 |
| test-vector-structured-automatic | CPU；parity 仅在未传入的 record 参数下写历史基线；普通输出走 CACHE |
| test-vector-structured-joints | CPU；同上，导入 loadInput 不执行 record 分支 |
| test-vector-structured-parity | CPU；驱动不传 --record-v2/--record-v3，固定基线只读，诊断输出走 CACHE |
| test-vector-structured-refit | CPU；导入 parity 的只读数据/函数，常规输出走 CACHE |
| test-vector-structured-stage-cache-limit | CPU；只读基线和真实夹具，输出走 CACHE/EVIDENCE；没有计时通过门 |
| test-vector-structured-stage-cache | CPU；只验证冷热等价和缓存合同，耗时是记录值；输出走 CACHE/EVIDENCE，保留 3600 秒时限 |
| test-vector-svg-master-import | 浏览器；导入的 editor helper 全部输出走 VECTOR_REFERENCE_EDITOR_EVIDENCE_DIR，浏览器目录随根隔离 |

## JSON 写入

驱动模块创建唯一 JSON writer，results、summary 和按轮次保存的 summary 副本全部经过它。队列覆盖 mkdir、临时文件写入和原子 rename；临时名带 pid 与 UUID。写入或替换遇 EPERM/EBUSY/EACCES 时最多尝试 **10 次**，20ms 指数退避、单次最多 250ms；用完仍抛出错误，不把失败写成成功，不退回非原子覆盖。单次失败不会毒化 writer 的下一次调用。

合成回归验证了 32 次同时提交跨 results/summary 的写入、重命名并发峰值为 1、最后记录完整、EPERM/EBUSY 后恢复、持续占用十次停止及后续写入恢复；实际调度同时完成的全部六项均存在于缓存和 summary。

## 给 R3b–R3d 的分片接入说明

本轮**没有开启任何真实测试的分片**。以下协议和例子供后续实现，不能只登记策略而让旧测试重复跑全量。

1. 给长测试的全部用例建立稳定的有序列表，每个用例有全局唯一、不会随分片数改变的 id。文件枚举先按固定规则排序；先取分片，再做该用例的昂贵初始化。保留原来的断言、样本和质量门，不能删减覆盖。内部分叉的旧总控也须按分片列表执行，不能每片再次启动完整总控。
2. 在测试里导入 `./qa/shard.mjs` 的 `shardCases(cases)`。未设置变量时返回完整列表的副本；设置时要求 INDEX/COUNT 成对，INDEX 是 **0..COUNT-1**，按原列表序号 `i % COUNT === INDEX` 选择，不自行排序。所有分片都必须写报告，包括零用例的 `[]`。
3. 报告是 UTF-8 JSON 数组，写到 `process.env.MOMO_QA_OUT + '/case-results.json'`。逐用例记录原始 `passed`/`failed`，可带字符串 `error`；任何失败退出 1，全部成功退出 0。不要在测试里把已知失败改成 passed 或吞掉断言；预期失败只由驱动策略判定。

```js
import fs from 'node:fs/promises';
import path from 'node:path';
import {shardCases} from './qa/shard.mjs';

// allCases 是原测试的完整、稳定有序列表；runOriginalCase 保留原业务断言。
const selected=shardCases(allCases),results=[];
const out=path.resolve(process.env.MOMO_QA_OUT??'work/build-cache/my-long-test');
await fs.mkdir(out,{recursive:true});
for(const item of selected){
 try{await runOriginalCase(item);results.push({case:item.id,status:'passed'});}
 catch(error){results.push({case:item.id,status:'failed',error:String(error.stack??error)});}
}
await fs.writeFile(path.join(out,'case-results.json'),JSON.stringify(results,null,2));
if(results.some(row=>row.status==='failed'))process.exitCode=1;
```

如果存在子进程，由测试等待所有子进程结束并合并自己的用例结果，不让多个子进程覆盖同一个报告。缺用例、子进程崩溃等原有完整性断言必须继续存在。驱动不能从任意数组推断测试本来应有多少用例。

4. 完成支持后，在 `scripts/qa/p13-integ-policy.mjs` 的 `testOverrides` 加一项，例如：

```js
'test-vector-my-long-test.mjs':{shards:{normal:2,full:4}},
```

也支持 `shards:2` 表示两档相同；驱动允许 1–256 片。策略声明是显式授权，并额外静态检查测试及本地辅助模块是否访问两个分片变量；未声明不展开，声明但找不到支持会在开跑前报错。单纯加变量不代表完成支持，接入者必须验证真正按用例划分。

5. 驱动生成 `test-vector-my-long-test.mjs#shard-1-of-2` 等排队项，显示编号从 1 起；第一项收到 INDEX=0、COUNT=2。每项独立租端口，TEMP/TMP/TMPDIR、CACHE、EVIDENCE、OUT 和 Vite cache 各有目录。测试不要覆盖这些根或自行换端口。手动调试可在自己的 G 盘临时目录设置 INDEX/COUNT/OUT，并直接运行原测试；不设分片变量仍跑原完整集合。
6. 测试级依赖继续引用原始文件名，不引用某个分片 id。消费者须等待全部分片合并成功；合并后的生产者指纹包含所有分片指纹，任一变化会使消费者失效。每片单独缓存，并验证报告哈希；报告缺失或变化不能复用。summary 的 `results` 是原测试的一行合并结论，`shardResults` 保存每片退出码、日志、caseResults、输出目录和状态。

合并规则：缺报告（即使退出 0）、坏 JSON、非法/重复 case id、异常退出或超时均失败。报告中有失败却退出 0、报告全成功却退出 1，同样失败。只有正常退出 1、失败用例全部精确匹配登记 id，才为 expected-failure；全部正常退出 0 且用例全通过，才为 passed。跨分片重复 id 也拒绝。数组内仍保留原始 failed 状态，整项 expected-failure 保留退出码 1，不混入 passed。

非分片测试写报告时采用完全相同的规则；不写时沿用旧失败分类。实际执行前删除旧报告，防止上次报告冒充本次结果。连续渐变没有新报告时仍保留原 20 组矩阵守门，历史失败分类也保留。

`expectedCaseFailures` 已为 stage-cache 登记以下精确 id，后续报告必须采用这些 id：

| case | 已确认的既有拒绝 |
| --- | --- |
| 画板 1 · 六色 | eccc189 同样返回“结构化重绘结果超过 20MB” |
| 画板 2 · 六色 | eccc189 同样返回“part-shoelace-2-lace-7 无填充轮廓” |

其他测试可在该表按文件名增加 `{case,reason}` 数组，或在 testOverrides 使用 `expectedCases:['精确 id']`。匹配不做模糊、前缀或错误文本兜底。**stage-cache 目前尚不写 case-results.json，因此本轮不会把它原来的整体失败改判为预期失败；须等后续任务实现报告。** 两项历史拒绝来自任务给定的主仓证据，本轮没有重跑确认。

## 验收与范围

| 检查 | 退出码 / 结果 |
| --- | --- |
| `node scripts/test-p14-integ-runner.mjs` | 0；R1/R2 场景保留，新增调度、写入、分片/合并/缓存、预期失败场景通过 |
| `node scripts/test-p13-integ-driver.mjs` | 0；原分类、清单和计时重试保留；慢测试不再因耗时独占，策略文本不误触原生资源 |
| `node node_modules/typescript/bin/tsc --noEmit` | 0；此后产品源码未改变 |
| `node scripts/run-p13-integ.mjs --estimate` | 0；只模拟，见上表 |
| `node scripts/run-p13-integ.mjs --estimate --full` | 0；只模拟，见上表 |
| 6 个改动脚本的 `node --check` / `git diff --check` | 均为 0 |
| editor UI 最终文件连续单跑 1 | 0，7900ms |
| editor UI 最终文件连续单跑 2 | 0，7685ms |
| editor UI 最终文件连续单跑 3 | 0，7606ms |

UI 使用合成数据，原测试具备夹具，可运行；三次都包含真实 React 界面和 >5MiB PNG 的拖动、替换、冻结检查。只添加 15 秒有界状态等待及提示消失等待，原断言和期望值未改。宽/窄预览分别见 [ui-wide.png](ui-wide.png)、[ui-narrow.png](ui-narrow.png)。

新增合成回归还覆盖：普通/全速及环境开关、逻辑核数与档位上限、端口容量拒绝、缓存耗时优先于串行样本、末尾独占段及后继、21ms 模拟墙钟/33ms 工作量、合法报告后的崩溃和超时仍失败、退出 0 却缺报告、跨片重复/坏报告、旧报告清理、未声明/未支持不展开、分片报告丢失时重跑、合并生产者改变后的消费者失效。合成中的 1、124、not-run 是故意制造并断言的场景，不是业务回归失败。

未执行真实整套并行回归、三个长测试的真实分片、Rust/GPU/Python、付费模型或 MOMO 桌面；不宣称真实吞吐或视觉质量通过。主仓并行全量仍由 Claude 执行。本轮没有提交、推送、安装依赖或读取工作区外的项目/用户数据。汇总和清理记录见 [summary.json](summary.json)。

相对输入树核对了 1,921 个 scripts/src/src-tauri 文件，变化仅为五个允许脚本，另新增 shard.mjs；896 个产品文件与输入树一致。任务开始时另做的 895 个已跟踪产品文件原始字节快照也全部未变，包含 CRLF 的原文件继续使用 CRLF，新 helper 使用 LF。工作树已有的 R1/R2/V1 与本地 cargo 配置保留，不能把相对 HEAD 的历史未提交修改算成本轮修改。详见 [scope-check.json](scope-check.json)。

## 清理受阻

证据已归档，本目录总量约 0.18MiB。清理前确认了 36 个本轮目标的绝对路径全部位于当前 worktree 的 `work/build-cache/p14-r3a` 内、0 个链接点、node_modules 一级条目数为 26；源码只引用 runner-selftest 父目录，计划保留该父目录，仅删除本轮生成的子目录和临时文件。

**自动审批拒绝了 Remove-Item 清理命令，返回 `blocked by policy`，没有更细原因；CreateProcess 阶段失败，整条命令未执行。已停止清理，没有换工具、命令或权限绕过。** 本轮临时文件 144,175,857 字节（约 137.5MiB）暂留，释放 0 字节；见 [预检](cleanup-preflight.json) 与 [结果](cleanup-result.json)。
