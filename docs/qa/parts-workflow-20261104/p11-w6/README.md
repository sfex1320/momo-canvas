# P11-W6 矢量回归对照与指纹断言更新

本轮没有发现三个目标脚本中由 W4 独有的产品失败，没有修改或回退产品代码。`source-identity.json` 核对任务开始时的当前源码快照：804 个 `src/` 文件全部逐字节一致。W4 面板内矢量化、job 草稿及旧成员迁移保持原实现。

## 三个目标脚本

| 脚本 | W4 前 | 当前初测 | 环境修正后 | 判定 |
|---|---|---|---|---|
| `test-vector-parts-ui.mjs` | 退出 0，10.59 秒 | 退出 0，10.91 秒 | 退出 0，10.09 秒 | 未复现导航超时，没有据此改产品依赖 |
| `test-vector-reference-redraw-lifecycle.mjs` | 退出 1，1/5 项通过 | 退出 1，1/5 项通过 | 退出 1，1/5 项通过 | 相同失败项及错误，既有夹具问题 |
| `test-vector-reference-projective-integration.mjs` | 退出 1，6/19 项通过 | 退出 1，6/19 项通过 | 退出 1，6/19 项通过 | 相同失败项及错误，既有夹具问题 |

逐项结果在 `comparison.json`，三版每条用例的通过状态及错误首行完全一致；日志分别在 `pre-w4/`、`current/`、`final/` 的同名脚本目录。初测也补了 Markdown loader，否则旧测试更早停止，无法比较业务断言。`final/` 直接运行工作区原测试，其他对照在本工作区内的源码快照运行。`assertion-integrity.json` 以 AST 核对四个矢量测试的 203 个既有 assert 调用，内容全部保持不变。

生命周期根因：`runner.ts` 先取 `initial`，`persist` 将节点数据替换为新对象，再调用 `probeVectorSource(initial)`。旧夹具只有 `boards:{board:{}}`，没有真实 boardStore 的 `nodes/edges`。按节点对象身份查找时落到 `b.nodes.some(...)`，因此在进入字节/存储边界前失败。旧候选随失败草稿返回，随后测试读新候选的 `referenceRedraw.reference/calibration` 报错；取消和 CAS 测试则一直等不到 `stores===1`。`test-p11-w6-host-diagnostic.mjs` 对 W4 前/当前的真实 `probeVectorSource` 均复现该错误，只补齐夹具画布结构后两边均进入字节探测边界，见 `host-diagnostic.json`。projective 的“原图参考禁止静默送旧高清拟合”另有未取得预期 error 的既有断言失败，两边一致。按任务范围保留这些断言和产品行为。

UI 超时在本轮隔离冷缓存中未复现，不能由通过结果反推主仓历史超时的唯一根因。测试环境现在固定单个 HTML 优化入口、任务缓存、`configLoader:runner` 和三类 watcher 排除；未延长原来的导航等待时间。

## 改动

- `scripts/test-parts-fingerprint.mjs`：去掉旧组装数组布局的精确等式，新增稳定性、order、hidden、倍率、背景方式/颜色、无关状态/position/Alpha 信息和图片摘要检查。旧结果、历史、迁移、放行、幂等及 WeakMap 检查保留；没有矢量宿主的纯函数夹具补齐 `partMember` 空桩，打包文件放 G 盘以避免巨型 data URL 堆栈。原先已有的 `13ae4fb` 历史算法引用保持不动。
- `scripts/test-vector-parts-ui.mjs`：环境改为受控 Vite API、1432 端口、限定依赖扫描入口与 G 盘缓存，结束时关闭自建服务。
- `scripts/test-vector-reference.mjs`：环境默认项目路径改为本工作区，增加 Markdown 文本 loader。
- `scripts/test-vector-reference-redraw-lifecycle.mjs`、`scripts/test-vector-reference-projective-integration.mjs`：只改 loader、端口、证据/临时目录和浏览器缓存路径。
- 新增 `scripts/run-p11-w6-regression.mjs`、`scripts/test-p11-w6-host-diagnostic.mjs`，以及本证据目录。没有修改矢量测试断言，没有新增依赖、Rust/Python 改动或 AGENTS.md 改动。

## 验收

| 检查 | 结果 |
|---|---|
| 指纹 | 退出 0，11 项通过，见 `fingerprint/` |
| W4 面板矢量化 | 退出 0，15 项通过，见 `related/panel-runtime.json` 和三主题截图 |
| W4 真实 runner | 退出 0，4 项通过，见 `related/runner-runtime.json` |
| 组装缓存 | 退出 0，19 项通过，见 `w4-gates-fixed/test-parts-assembly-cache-runtime/` |
| 无画布导出 | 退出 0，20 项通过，见 `w4-gates-fixed/test-parts-export-nocanvas/` |
| 文字矢量运行时 | 退出 0，见 `related/test-parts-text-vector-runtime/run.log` |
| 快速拆件 | 主体 67 项通过；附带文字矢量和 TIF 也通过。整条命令退出 1，识图子测试缺 `work/build-cache/parts-fixtures/real-sheet-fWN2EE.png`；W4 前单独识图测试同样缺该素材，见下文 |
| 独立性能 | 脚本退出 0，120 帧中位数约 0.10 ms、P95 约 0.20 ms、最大约 0.70 ms；React 提交 0，回收后堆增量 80,312 字节，持久化 18,377 字节。见 `w4-gates-fixed/test-parts-perf-runtime/perf-after.json` |
| tsc / build | `npm run build -- --configLoader runner --outDir work/build-cache/p11-w6/dist` 退出 0，npm 脚本先执行 tsc，见 `build.log`、`build-result.json` |
| 正式打包 Worker | Chrome 中串行/并行的 run、M1 结果逐字节相同，退出 0，见 `related/test-vector-structured-parallel-chrome/run.log` |

性能脚本在本任务其他测试和构建进程结束后独立运行，没有并行启动其他负载。报告里的毫秒值是该脚本的合成场景计时，不能解释为任意原生桌面场景的帧时。

快速拆件早期下载失败由 Vite 首次遇到动态 JSZip 导入后重新优化引起；诊断日志在 `current-check/test-quick-elements-runtime/run.log`。共享 QA 服务显式预构建依赖后，W4 前/当前主测试均通过 67 项。W4 前整条脚本随后先停在旧文字子测试的精确组装指纹断言（W4 原已更新）；当前该子测试和 TIF 已通过，再停在缺失的识图素材。没有将两次整条命令误记为通过，也不声称最终失败阶段完全相同。缺素材的 W4 前独立证据在 `pre-w4/test-parts-recognition-runtime/run.log`。

## 其余矢量脚本与限制

`rg -l "vectorRebuild|VectorRebuildPanel|readVectorDraft" scripts` 中筛出的 55 个顶层测试已运行，40 个退出 0，15 个未通过；逐项见 `related-results.json`、`results.json` 的表及对应日志。非测试的 QA 页面、工具模块和历史回归调度器作为依赖/入口登记，没有把它们当成可独立执行的测试。新增 W6 诊断单独验收，不递归调度。

未通过项分别为已知旧夹具/断言、缺少实图/历史 SVG，或缺少旧集成测试的历史 protocol 产物；均有 W4 前对照。`test-vector-reference.mjs` 在两版出现相同前置错误及等待不结束，均在 180 秒记录退出 124，明确不是通过。环境导致的早期缺临时目录和缺 dist 已修正；正式 Worker 随后通过，SVG 审计随后为 4/5 项通过，剩余项缺 11 份历史 SVG，而不是产品审计拒绝它们。没有伪造或从工作区外补入真实素材，没有修改这些断言。

构建、缓存和源码快照位于 `work/build-cache/p11-w6/`；证据中的旧浏览器缓存迁移表为 `cache-moves.json`。所有产品源码保持不变，因此总集对应同一产品补丁，没有因本次修改而新增产品失败。初期环境失败尝试保留在 `w4-gates/`、`current-check/`，不计为最终通过。

未发真实模型请求，未启动、重启或强杀 MOMO，未写 AppData，未提交、推送或调整依赖。内置子代理启动失败，本轮由当前会话完成，没有调用外部编码服务。
