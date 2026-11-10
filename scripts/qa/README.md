# 流程回归

最新真实服务、原生导出、骨骼/语音、性能及生产能力的结果见 `docs/真实环境与生产能力验收-2026-09-07.md`。新增 `deep.html` 提供骨骼/刀线/语音及 5000 节点检查；`production_test.py` 运行受控本地生产验收。`live.html`、`elements.html` 需要专用本地代理，会实际调用已配置的付费模型，不属于普通无费用回归。

在现有开发服务运行时，打开 `http://[::1]:1430/scripts/qa/audit.html`，点击「运行流程回归」。不要在普通 localhost 预览来源运行；测试页主动检查独立来源。

此页导入真实的助手引擎、模型协议适配器、画布/资产 store、宫格与 3D 引擎，模拟聊天 SSE 和绘画响应。所有非模拟网络请求均阻断。测试不会初始化用户模型配置；假模型配置只在本页内存中，测试画布与主预览按来源隔离。测试图片为本地产生的颜色块和像素图，不使用用户素材。测试页不进入 Vite 正式入口产物。

覆盖连续两轮生图、自由输入确认、过期确认卡、停止恢复、图片参考顺序、异常动作字段、宫格逐像素重拼、PSD 原位合成、平面拆件的尺寸与颜色、内置 Skill、导演流程导引、3D 取景比例与异步删除。2026-09-06：16 项通过，0 项失败。

这不能替代付费服务商实测、Tauri 原生导出和真实模型输出质量验收。

2026-09-07：扩展为20项通过、0失败；新增“不用旧图”实际请求、毫米/像素单位往返、PNG DPI像素保持与块去重、三套场景模板完整性检查。

视觉回归入口：`http://[::1]:1430/scripts/qa/visual.html`。用真实 ImageNode / GroupNode 渲染自制九宫格，点击「检查元素工坊」检查手工圈选降级、平面稿参数和图片边界。此页阻断真实网络请求；源图为程序生成的测试图案。

2026-09-07 收尾：31 项通过、0 失败。额外覆盖尺寸画板与撤销、品牌隔离、AI 制图连续运行/历史/缺失素材、ComfyUI 实际提交正负提示词、取消终态、能力重试、关键帧和真实视频录制/合成。所有模型提交均为受控模拟。

新增界面验收页：`http://[::1]:1430/scripts/qa/finishVisual.html`，使用真实设计工具、画布、3D 和 AI 制图组件，包含测试文化墙素材与场景，不连接真实模型。

2026-09-07 追加：`followup.html` 验证平面总稿与 H3 中文写作（7 项）；`node scripts/qa/run-core-tests.mjs` 运行 12 个核心测试文件，新增 H3 合同 13 项。黑色主题、资产分段按钮与双语编辑也可在 followup 页面视检。
`planar-live.html` 需要以 `MOMO_QA_MODE=planar` 主动启动 live-server.mjs，最多提交一张图片和两次对话。`planar-replay.html` 依赖本机已有 `.Codex/planar-acceptance/report.json`，重放真实返回稿，不调用付费模型。详情见 `docs/平面总稿与双语写作改造-2026-09-07.md`。

## P18-W15：依赖采集与缓存边界

先用 `node scripts/run-p13-integ.mjs --explain-cache --verbose` 和 `--list --verbose` 查看缓存。`--explain-cache` 的 `dependencyCollection` 会列出每项的采集模式、回退原因和源码/脚本数量。“尚无完整的成功运行时依赖报告”表示没有可复用历史记录，不等于测试存在采集缺陷。失败、超时、未执行仍不能缓存。

本轮修复的执行项：

| 测试 | 原因 | 修复 |
| --- | --- | --- |
| test-vector-hotspots.mjs、test-vector-vspeed-timings.mjs | 共用 helper 预先加载 Vite，测试实际只做 Node/esbuild 工作，没有服务可提交模块图 | p13-integ-vite 仅在 createServer 调用时导入 Vite |
| test-enhance-engines.mjs（含 test-enhance-model.mjs）、test-enhance-visibility.mjs | 直接创建 Vite 服务，未接模块图采集 | 统一使用 p13-integ-vite 入口；关闭成功后提交模块图 |
| test-vector-reference-projective-faces.mjs、projection.mjs、redraw.mjs、visibility.mjs（同前缀） | 同步 esbuild 桥的 unref Worker 缺少结束记录 | 仅打包阶段改为 await 异步 build；业务断言保持不变 |

可重复验证：在 G 盘工作目录设置 TEMP/TMP/TMPDIR、MOMO_QA_CACHE、MOMO_QA_EVIDENCE 后运行 `node scripts/test-p18-integ-deps.mjs`。它只跑上述八项测试（不跑整套、不调用真实模型），再从真实采集清单建立临时假输入，以 CLI `--explain-cache` 逐项核验依赖变动失效、无关文件内容变动命中。临时测试别名隔离冒烟/计时每次必跑策略，原策略不变。`--probe-only` 只验证采集入口及保守负例，`--capture-only` 只保存定向采集结果。业务日志和截图留在每项 MOMO_QA_EVIDENCE，不写回历史 docs/qa。

仍需保守处理或补验：

- `p12-text-real-e2e.mjs`：Vite 已改统一入口；外部 Python/OCR/LaMa 和原生 PDF 调用尚不能证明完整采集，保留外部解释器回退。本轮未运行真实环境。
- `test-parts-text-groups.mjs`、`test-parts-pdf-layers.mjs`、`test-parts-pdf-font-fallback.mjs#native`：cargo/rustc 属于外部解释器，保留回退，本轮未运行原生编译。
- 其他新测试/没有成功记录的执行项仍先按全部源码、脚本与夹具处理；成功采集后才收窄。未关闭或空 Vite 图、缺钩子的子 Node、损坏报告，以及仍调用 buildSync 且没有完整退出记录的桥，均继续回退，未增加豁免。

当前 worktree 没有 P17 历史缓存，不能从这里给出主仓全部剩余回退的实测名单。主仓统一冷跑后应再次查看 summary.dependencyCollection.fallbacks；本轮可复现的八项与前后对比见 `docs/qa/p18/w15/README.md`。测试证据须用 MOMO_QA_EVIDENCE。另修正了 U7 颜色标定和构建 Worker 两个辅助测试的固定 docs/qa 写入；历史基线读取与显式 record 模式保留原含义。

验证脚本默认每次重新采集八项真实测试，不支持复用旧依赖清单；未知参数或同时指定两个采集模式会拒绝执行。投影测试保留 esbuild.build 调用形式，保证打包预检仍能识别入口。Vite 的文件监听也会产生保守的源码元数据依赖，两个放大 UI 测试的源码集合仍较宽；没有为缩小清单而忽略这些输入。

补齐默认夹具目录 work/build-cache/p14/upscale-fixtures 与 work/build-cache/p16-fixtures。此前这些路径的读取会被忽略，甚至产生错误的 runtime 完整标记；验证脚本现在用这两处目录的临时真实文件读取和夹具内容失效检查守住边界。

## P18-W17：统一回归发现与分段运行

默认发现全部 `scripts/test-*.mjs` 和 `src/**/*.test.ts`；原来的家族正则只用于区分新收录项，不再限制覆盖。旧聚合脚本也收录，真实环境排除统一见 `scripts/qa/p18-integ-outside.json`。原 P13 的生产者、Rust 分组、链路冒烟、长测试分片和全速 12/6 并发保持有效。

当前树发现 660 个文件（645 个脚本、15 个 TS），其中 4 个脚本逐项排除；另有旧真实 OCR 入口单独排除。加上原有前置生产者与原生 PDF 变体，完整计划为 658 项逻辑测试、717 个执行项。数字随新增测试自动增长，以 `--list` 的 discovery/selected 为准。新收录范围含原先未执行的旧聚合入口。

`--list`、`--dry-run`、`--inputs` 的摘要显示发现/选择数、各家族数量、排除原因和预期失败；`--verbose` 保留完整输入。`--estimate` 对同一筛选后的计划估时，缺历史耗时仍按 30 秒，不把估算当实测。新工作树没有历史缓存时，首次估算会有大量 unknownDurations。

在当前工作区 G 盘配置 TEMP/TMP/TMPDIR、MOMO_QA_CACHE、MOMO_QA_EVIDENCE、MOMO_QA_RESULTS_CACHE 后使用：

```powershell
$env:MOMO_QA_PORT='1970'; $env:MOMO_QA_PORT_END='1999'
node scripts/run-p13-integ.mjs --list
node scripts/run-p13-integ.mjs --estimate --outside-only
node scripts/run-p13-integ.mjs --outside-only --family=board --skip-build
node scripts/run-p13-integ.mjs --family=onboarding --skip-build
node scripts/run-p13-integ.mjs --outside-only --family=core --skip-build
node scripts/run-p13-integ.mjs --bundle-check
```

`--family=agent|board|canvas|director|poster|onboarding|mcp|core|…` 每次选择一个家族；可用值列在 discovery.families。core 是全部 src TS 测试，mcp 合并 local-mcp 前缀。`--outside-only` 只选此前未收录项；可与家族、显式文件名、快档、静态预检组合。家族/outside 筛选不会追加其他家族的冒烟；所需前置生产者仍按依赖加入。没有匹配项或未知家族会报错。

TS 入口实际使用 `node --import scripts/ts-resolve.mjs --experimental-strip-types <src/...test.ts>`；沿用现有 TS/TSX、enum、无扩展名导入及 ?raw 解析。它们也参与运行时依赖采集、缓存、调度和打包预检。静态预检不执行测试；结果中的 unsupported、partial 和 limitations 保留未覆盖原因。

### 排除及预期失败登记

登记文件可缺省、为空对象，或只提供下列任一表。损坏 JSON、无原因、非法类别/正则、同时排除和登记失败均明确报错。键必须为精确脚本文件名或 src 测试相对路径，不支持通配符。

```json
{
  "exclusions": {
    "test-example-real.mjs": { "category": "python", "reason": "实际调用真实 OCR，由主仓沙箱外另跑" }
  },
  "expectedFailures": {
    "test-example-contract.mjs": { "reason": "已核对的具体契约冲突", "signature": "具体且稳定的错误特征" }
  }
}
```

排除类别仅允许 python（含 OCR/SAM）、comfy、gpu、network、paid-model、native-app。缺历史夹具或契约待定不能作为排除理由，应保留执行并登记具体失败。预期失败只有实际退出 1、命中特征且无超时/信号/无关 JS 崩溃时才归类，保留原退出码，不计作通过；新登记项每轮复核。若通过，控制台和 summary.unexpectedPasses 均提示「预期失败已通过，请清除登记」。W16b 的 canvas-job-recovery 已在当前基线通过，因此已清除；W16a README 尚缺最终结论，待主仓补齐登记，不将旧基线失败直接当成预期失败。

### 构建和证据

Worker 与 W4 的五个产物测试，以及仍包含构建的旧聚合入口，在执行前共用一次 Vite 生产构建（configLoader runner，outDir 为缓存内 dist）。同时用 W4 bundleReport 方法生成本轮报告，通过 MOMO_QA_DIST / MOMO_QA_BUNDLE_REPORT 传入，不读固定历史 dist。`--skip-build` 省去整轮类型检查及常规构建；选到依赖构建的测试时仍建立产物前置。构建失败时依赖项记未执行，不能读取旧产物判通过。产物内容进入相应缓存指纹。

新收录测试的缓存目录稳定，MOMO_QA_EVIDENCE / MOMO_QA_OUT 每次指向独立 runs 子目录；日志与结果记录实际位置。旧生产者的稳定产物目录保留兼容。测试及共用辅助的常规证据写环境变量，默认退回 work/build-cache/qa；历史 docs/qa 和 work/agent-runs 夹具继续只读。Vite 入口统一采集 moduleGraph，并排除 work/docs/src-tauri 监听。Windows 1761–1860 保留段会在计划阶段拒绝。

本次仅调整测试驱动和 CLI，产品界面无变化。worker 仅分段验证，不跑完整回归；主仓在最终合并后运行完整驱动，并另跑登记的真实环境项。

W17 静态预检的完整实测为 657 个入口、534.40 秒。快档估时优先读取同证据目录的上次报告，缺记录时按 850ms/入口估算完整预检范围，不继续沿用旧的固定 180 秒。初始化后补桩和运行时临时入口无法安全还原时会明确列为 unsupported/partial；不会执行补桩或原测试来伪造静态覆盖。本轮仅完整预检一次；后续只复核首轮失败项，详见 docs/qa/p18/w17/README.md。
