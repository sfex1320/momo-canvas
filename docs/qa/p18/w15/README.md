# P18-W15 依赖采集修复：续跑验收

已补齐逐项原因、缓存边界验证和指定检查。基线 `9410a9e`；续跑验收时间为 2026-11-09 UTC。没有提交或推送，没有调用其他 Agent。

本次续跑没有再修改程序代码。上一轮 15 个改动文件的 SHA-256 全部与已有审查证据一致，原有 478 条 assert 表达式的审查结论可复用；本次新增的是 README、汇总和验收证据。界面无变化：改动仅涉及测试采集、打包调用及输出路径。

## 每项回退原因和修复

下表“前后路径数”来自真实采集报告，不是全套缓存命中数。原报告已重新解析，8/8 项与保存的回退原因一致，未撤销修复或重复跑修复前测试。见 [修复前证据](before-collection.json)、[原始报告复核](resume/before-rechecked.json) 和 [本次完整采集结果](resume/deps-summary.json)。

| 执行项 | 修复前原因 | 修复方式 | 前后路径数 | 本次验证 |
| --- | --- | --- | --- | --- |
| `test-vector-hotspots.mjs` | 共用 helper 预加载 Vite，但测试只做 Node/esbuild，没有创建服务可提交模块图 | 共用 createServer 在实际调用时才动态导入 Vite | 19 → 19 | 退出 0；runtime；无回退原因 |
| `test-vector-vspeed-timings.mjs` | 共用 helper 预加载 Vite，但测试只做 Node/esbuild，没有创建服务可提交模块图 | 共用 createServer 在实际调用时才动态导入 Vite | 82 → 82 | 退出 0；runtime；无回退原因 |
| `test-vector-reference-projective-faces.mjs` | buildSync 内部 Worker 的 Node/加载器缺少结束记录（esbuild 本身已有完整 metafile） | 仅打包调用改为 await esbuild.build，保留原业务断言 | 3 → 3 | 退出 0；runtime；无回退原因 |
| `test-vector-reference-projective-projection.mjs` | buildSync 内部 Worker 的 Node/加载器缺少结束记录（esbuild 本身已有完整 metafile） | 仅打包调用改为 await esbuild.build，保留原业务断言 | 3 → 3 | 退出 0；runtime；无回退原因 |
| `test-vector-reference-projective-redraw.mjs` | buildSync 内部 Worker 的 Node/加载器缺少结束记录（esbuild 本身已有完整 metafile） | 仅打包调用改为 await esbuild.build，保留原业务断言 | 11 → 11 | 退出 0；runtime；无回退原因 |
| `test-vector-reference-projective-visibility.mjs` | buildSync 内部 Worker 的 Node/加载器缺少结束记录（esbuild 本身已有完整 metafile） | 仅打包调用改为 await esbuild.build，保留原业务断言 | 5 → 5 | 退出 0；runtime；无回退原因 |
| `test-enhance-engines.mjs` | 测试直接导入 Vite，服务没有接模块图采集入口 | 改用 p13-integ-vite 统一入口，关闭成功后提交模块图；engines 内导入的 model 测试一并接入 | 4353 → 4321 | 退出 0；runtime；无回退原因 |
| `test-enhance-visibility.mjs` | 测试直接导入 Vite，服务没有接模块图采集入口 | 改用 p13-integ-vite 统一入口，关闭成功后提交模块图；engines 内导入的 model 测试一并接入 | 3167 → 3163 | 退出 0；runtime；无回退原因 |

两项放大 UI 测试仍会记录 Vite 文件监听产生的源码元数据依赖，清单较宽；没有忽略这些输入来缩小范围。四项投影测试仍使用可被静态预检识别的 `esbuild.build` 调用形式。

另补齐了 `work/build-cache/p14/upscale-fixtures` 与 `work/build-cache/p16-fixtures` 两处默认夹具根。此前这些目录内的读取可能被漏记；现在两处临时真实文件读取均进入 `fixtureInputs.files`，修改其内容会使对应夹具分项失效。未增加采集豁免。

## 改真实依赖失效，改无关文件命中

`node scripts/test-p18-integ-deps.mjs` 本次退出 0：8 项真实测试、8 个采集探针、8 组源码边界、2 处夹具内容失效检查全部符合原断言，耗时 246.334 秒。

每次重新运行真实测试取得依赖清单，再在本工作区 G 盘创建临时假输入，通过生产 CLI `--explain-cache --verbose` 验证。没有修改项目实际源码，也没有复制 node_modules 或整仓。临时测试别名只用于隔离“计时/链路冒烟每次必跑”的执行策略，原策略未变；这些结果不等于实际全套热缓存测试。

| 真实执行项 | 验证的实际依赖 | 验证的无关文件 | 初始 / 改依赖 / 改无关文件 |
| --- | --- | --- | --- |
| `test-vector-hotspots.mjs` | `src/core/vectorRebuild/structured/raster.ts` | `src/App.tsx` | 命中 / 失效 / 命中 |
| `test-vector-vspeed-timings.mjs` | `src/core/vectorRebuild/structuredCandidate.ts` | `src/App.tsx` | 命中 / 失效 / 命中 |
| `test-vector-reference-projective-faces.mjs` | `src/core/vectorRebuild/projectiveFaces.ts` | `src/App.tsx` | 命中 / 失效 / 命中 |
| `test-vector-reference-projective-projection.mjs` | `src/core/vectorRebuild/projectiveProjection.ts` | `src/App.tsx` | 命中 / 失效 / 命中 |
| `test-vector-reference-projective-redraw.mjs` | `src/core/vectorRebuild/projectiveRedraw.ts` | `src/App.tsx` | 命中 / 失效 / 命中 |
| `test-vector-reference-projective-visibility.mjs` | `src/core/vectorRebuild/projectiveVisibility.ts` | `src/App.tsx` | 命中 / 失效 / 命中 |
| `test-enhance-engines.mjs` | `src/core/enhanceVector.ts` | `docs/agent/OPEN_SOURCE_MASTER_V2.md` | 命中 / 失效 / 命中 |
| `test-enhance-visibility.mjs` | `src/modules/canvas/nodes/EnhanceLocalNode.tsx` | `docs/agent/OPEN_SOURCE_MASTER_V2.md` | 命中 / 失效 / 命中 |

8/8 组依赖变动均在 `changes[].files` 精确指出被修改的依赖；无关文件不在该项采集清单中。两个 UI 测试的无关文件选用文档，其余六项选用 `src/App.tsx`。新增两处夹具分别在 `fixtures:<根目录>` 分项报告内容变化。详细布尔结果及分项见 [deps-summary.json](resume/deps-summary.json)。

探针正例：只导入未调用的 Vite helper、真实非空 Vite 图、继承钩子的子 Node、夹具输入/输出分离、新增默认夹具根，均为 runtime。负例：空 Vite 图、未关闭服务、缺钩子的子 Node，仍全部 conservative；探针自身退出 0 表示验证了该保守行为，不表示负例被放行。

## 修复前后 --explain-cache

| 工作区只读检查 | executed | 命中 | 未命中 | 采集摘要 |
| --- | --- | --- | --- | --- |
| 修复前保存结果 | false | 0 | 236 | 旧输出不含 dependencyCollection；无历史成功记录 |
| 修复后保存结果 | false | 0 | 236 | 236 项 conservative，原因均为尚无完整的成功运行时依赖报告 |
| 本次续跑 | false | 0 | 236 | 仍是上述冷缓存状态 |

本 worktree 没有历史 `results.json`，不能把 236 个冷缓存项称为 236 个采集缺陷。本次定向采集不运行完整调度矩阵，也不伪造其成功历史，因此真实工作区前后仍为 0/236。可复现的 8 个采集缺陷已全部消除；8 组受控 CLI 边界则各自完成“命中→失效→命中”。未测整套热跑提速。

本次 `--explain-cache --verbose` 退出 0；检查前后指定的 cache、evidence、results 三处路径均不存在，命令没有创建它们。stdout 单独保存为证据。见 [修复前](before-explain-cache.json)、[修复后](after-explain-cache.json)、[本次输出](resume/explain-cache.json)、[只读核验](resume/read-only-review.json)。

## 指定检查及直接相关测试

| 命令或执行项 | 退出码 | 结果与范围 |
| --- | --- | --- |
| `node scripts/test-p18-integ-deps.mjs` | 0 | 上表 8 项业务测试全部 runtime；8 探针、8 源码边界、2 夹具变更通过 |
| `test-enhance-model.mjs --no-listen`（由 engines 同进程导入） | 0 | 24 组离线检查通过；真实付费请求为 0 |
| `node scripts/test-enhance-vector-colors.mjs` | 0 | 8 张复制夹具均产出颜色诊断；原阈值不变 |
| `node scripts/test-enhance-worker.mjs` | 0 | 真实前端构建产物中的独立 Worker 拒绝跳伞照片；3.784 秒，小于原 30 秒门槛 |
| `node scripts/test-p13-integ-driver.mjs` | 0 | 配置、依赖、清单、分组和失败分类通过 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 176 项：157 通过、0 失败、19 不支持静态预检、12 项部分入口覆盖；795.755 秒 |
| `node scripts/run-p13-integ.mjs --explain-cache --verbose` | 0 | 只读；executed=false，0 命中 / 236 未命中 |
| `npx --no-install tsc --noEmit` | 0 | 类型检查通过 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p18-w15/resume/build-dist` | 0 | 前端构建通过，供独立 Worker 验收使用；未启动 MOMO |

bundle-check 首次因运行环境设置了 12 jobs、但只给 1870–1879 十个端口而在计划阶段退出 1，未执行测试。按本任务端口范围设置 `MOMO_QA_JOBS=8` 后退出 0，speed 仍为 full、browserJobs 为 6；没有更改代码或降低断言。

颜色标定的“火星”触发原有“结构化结果超过 20MB”限制，脚本按原逻辑仅对已生成的未优化 SVG 做诊断，标记为非可交付结果；其余七张走完整结构化诊断。测试退出 0 不代表火星获得了可交付矢量。画板 1/2/3 均无大面积色偏提醒，秋日提醒为 true，原断言和阈值均保持。

日志见 [resume/logs](resume/logs/)，汇总见 [summary.json](summary.json)。[颜色诊断](resume/reports/color-calibration.json)、[Worker 结果](resume/reports/worker-summary.json)、[打包预检明细](resume/reports/bundle-check-summary.json) 均已归档。测试生成的三主题和窄窗关键截图在 [resume/screenshots](resume/screenshots/)，用于记录原界面测试结果，本任务没有产品 UI 改动。

## 文件及合并边界

保留上一轮下列改动；本次仅补 `docs/qa/p18/w15/` 报告和证据：

- `scripts/p12-text-real-e2e.mjs`
- `scripts/qa/README.md`
- `scripts/qa/p13-integ-policy.mjs`
- `scripts/qa/p13-integ-vite.mjs`
- `scripts/run-p13-integ.mjs`
- `scripts/test-enhance-engines.mjs`
- `scripts/test-enhance-model.mjs`
- `scripts/test-enhance-vector-colors.mjs`
- `scripts/test-enhance-visibility.mjs`
- `scripts/test-enhance-worker.mjs`
- `scripts/test-p18-integ-deps.mjs`
- `scripts/test-vector-reference-projective-faces.mjs`
- `scripts/test-vector-reference-projective-projection.mjs`
- `scripts/test-vector-reference-projective-redraw.mjs`
- `scripts/test-vector-reference-projective-visibility.mjs`

`scripts/p12-text-real-e2e.mjs` 的 diff 严格为 1 行删除、1 行新增，只把 `createServer` 的 import 从 `vite` 换到 `./qa/p13-integ-vite.mjs`。没有改 OCR、合并补行仲裁或说明浮层定位；合入主仓时只取这个 import hunk。

`test-enhance-vector-colors.mjs`、`test-enhance-worker.mjs` 只调整可配置的缓存/证据/构建目录，本次已实际运行两者。其余业务断言没有调整。全部 15 个文件的原审查哈希与当前内容一致，见 [本次源码核对](resume/source-review.json)。

## 仍需主仓或沙箱外验证

- 整合后跑整套回归并重新查看 `summary.dependencyCollection.fallbacks`；本次按分工没有运行整套回归。
- `p12-text-real-e2e.mjs` 的真实 OCR/Python/LaMa 与原生 PDF；Vite 入口已修复，但外部解释器的闭包完整性尚不能证明。
- `test-parts-text-groups.mjs`、`test-parts-pdf-layers.mjs`、`test-parts-pdf-font-fallback.mjs#native` 的真实 cargo/rustc 路径；保留外部解释器回退，本次未编译 Rust。
- 真实 GPU、ComfyUI、付费模型与原生桌面体验未执行。空/未关闭 Vite 图、缺钩子子 Node、损坏报告和不完整的同步桥仍须保守回退，不据此豁免。
- 新增或尚无成功记录的其他执行项仍先保守采集，不能从当前冷缓存状态推断它们存在采集缺陷，也不能宣称全套缓存已验收。

## 复现环境

命令均在当前工作区执行；TEMP/TMP/TMPDIR、npm 缓存、测试缓存、Vite 缓存和前端构建产物均放本工作区 G 盘。没有安装/修改依赖、读取 MOMO 的 AppData 用户数据或修改 src-tauri。自建 Vite 的监听排除 work/docs/src-tauri；离线 UI 用 --no-listen，唯一实际 HTTP 验收端口为 1874。

```powershell
$qa = Join-Path $PWD.Path 'work/build-cache/p18-w15'
New-Item -ItemType Directory -Force -Path $qa | Out-Null
$env:TEMP=$qa; $env:TMP=$qa; $env:TMPDIR=$qa
$env:MOMO_QA_CACHE=$qa
$env:MOMO_QA_EVIDENCE=Join-Path $qa 'evidence'
$env:npm_config_cache=Join-Path $qa 'npm-cache'
$env:MOMO_QA_PORT='1870'; $env:MOMO_QA_PORT_END='1879'; $env:MOMO_QA_JOBS='8'
node scripts/test-p18-integ-deps.mjs
node scripts/run-p13-integ.mjs --bundle-check
node scripts/run-p13-integ.mjs --explain-cache --verbose
npx --no-install tsc --noEmit
```

## 最终核验与清理状态

`git diff --check` 退出 0。归档证据的 JSON/JSONL 均可解析，README 链接均有效，总量低于 20MB；见 [证据核验](resume/evidence-review.json)。

已尝试清理 `work/build-cache/p18-w15`，自动执行策略在进程创建前拒绝，返回原因仅为“blocked by policy”。清理命令未执行，没有换工具或命令重试，目录仍保留，释放空间为 0。源码、夹具和 node_modules 均未删除。见 [清理状态](resume/cleanup.json)。
