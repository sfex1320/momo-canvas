# P18-W13 智能合成关键词抠图

本轮完成 TS 自动修补、结果状态、使用说明及离线复现脚本。未运行真实 SAM/Python，未把历史沙发标为完整自动抠图通过；未改 Rust 或产品 Python，不需要因本次改动重建 tauri dev。基线为 `9410a9e`，未提交、未推送。

**诊断**：关键词入口实际走 `semanticCutout.ts → services/posterLocal.ts → poster_local.rs → tools/poster/scene_worker.py`。SAM 成功时直接返回该管线的蒙版，既没有 `poster_masks.py` 的候选评分/漏正点补算，也没有其框求交及 GrabCut。当前关键词 SAM 排名使用置信分与粗区域重叠，不按正点召回排序；仅候选全部不合格时去框重算，4/5 正点命中不会触发该退回。小连通块过滤和 `clean_scene_mask` 仍可能参与漏选，历史证据没有中间蒙版，不能武断区分这两步。

本工作区未带独立 `sam-mask.png`；脚本从原 `sam/result.json` 的灰度 PNG 数据无损解码。原 `new-cutout.json` 的模型框点原样使用，无人工调整。真实脚本会同时观测实际 scene 管线和任务指定的 Rust 拼接 `poster_masks.py + production_tools.py` 管线，分别保留全部 SAM 候选、评分/提示、选择后、框求交前后、GrabCut 前后及连通块清理结果。海报路径仅将权重发现函数固定为 `MOMO_POSTER_MODELS/sam2.1_hiera_small.pt`，不改变其分割规则。

**最终实现**：封闭孔洞按原尺寸、8 邻域连通及颜色一致性修补；外部连通、负点和显式镂空不填。填孔与补点分别由 `SemanticRepairOptions.fillHoles / retryMissing` 控制。颜色/凸包推测曾把地毯误当成新前景点，因此已撤下；最终只围绕模型已有但 SAM 漏掉的可靠正点，在同一近邻色块中补提示，每件最多 3 点、一次抠图最多一批本地重算。新结果必须通过框外占比、正负点、原前景保留率与扩张检查；失败、无进展或拒绝时保留原蒙版；取消时不发布结果。不再次请求视觉模型。

结果灰字显示实际填孔数量、补算次数、采用项及保留原因；旧会话结果也有未记录修补的提示。只更新现有卡片文案与状态，没有移动控件。三主题和 320px 窄窗口使用实际卡片/样式，应用存储、模型与 SAM 边界隔离，预览为合成测试图。

| 历史蒙版直接后处理指标 | 之前 | 之后（未重跑 SAM） |
|---|---:|---:|
| 框内覆盖率（不是对象召回率） | 49.530% | 49.949% |
| 封闭孔洞数 | 67 | 30 |
| 封闭孔洞面积 | 4545 px | 3014 px |
| 框外蒙版像素 | 841 | 0 |
| 原正点命中 | 4/5 | 4/5 |

共填补 37 个孔、1531 像素。大块缺失仍存在；框外像素是几何指标，没有人工真值证明这些像素全部属于背景，框偏小仍需重新定位。`historical-proposals-overlay.png` 中橙点是最终围绕漏掉原正点的补点建议，尚未执行本地复算。青色为已选像素。

**验证**：相关 23 个测试均退出 0，流程测试 9 项均通过（四种开关、拒绝扩张、失败保留、无进展不第三次重算、取消、1920×1200 原尺寸孔洞完全修补），三主题/窄窗无横向溢出或浏览器错误；`npx tsc --noEmit` 退出 0；`git diff --check` 退出 0。`node scripts/run-p13-integ.mjs --bundle-check`：退出码 0；通过 150、失败 0、不支持 26、部分还原 14。未运行整套回归、真实显卡/ComfyUI/OCR/Python、付费模型或原生 MOMO GUI。

| 相关测试脚本 | 退出码 |
|---|---:|
| `test-scene-calibration.mjs` | 0 |
| `test-scene-continuity.mjs` | 0 |
| `test-scene-fusion-prompt.mjs` | 0 |
| `test-semantic-cutout-plan.mjs` | 0 |
| `test-scene-editing.mjs` | 0 |
| `test-semantic-cutout-repair.mjs` | 0 |
| `test-scene-background.mjs` | 0 |
| `test-scene-geometry.mjs` | 0 |
| `test-scene-jobs.mjs` | 0 |
| `test-scene-drop.mjs` | 0 |
| `test-scene-reconcile.mjs` | 0 |
| `test-scene-region-edit.mjs` | 0 |
| `test-scene-resources.mjs` | 0 |
| `test-scene-integration.mjs` | 0 |
| `test-scene-json.mjs` | 0 |
| `test-scene-render.mjs` | 0 |
| `test-scene-surfaces.mjs` | 0 |
| `test-scene-transform.mjs` | 0 |
| `test-scene-viewport.mjs` | 0 |
| `test-scene-state.mjs` | 0 |
| `test-scene-viewport-input.mjs` | 0 |
| `test-scene-runtime.mjs` | 0 |
| `test-scene-runner.mjs` | 0 |

完整结果见 [summary.json](summary.json)、[流程检查](tests/flow.json)、[历史分析](tests/historical.json)、[打包探针日志](tests/bundle-check.log)。已中止/环境错误的尝试单独记录，未计为通过。

**Claude 沙箱外补跑**（路径按本机已有环境填写，不下载或更换模型）：

```powershell
$env:TEMP="G:/Project/momo-wt/p18-w13/work/build-cache/p18-w13"
$env:TMP=$env:TEMP; $env:TMPDIR=$env:TEMP
$env:MOMO_POSTER_PYTHON="<已有 Python.exe>"
$env:MOMO_POSTER_MODELS="<已有模型目录>"
$env:MOMO_QA_EVIDENCE="$env:TEMP/sam-real"
$env:MOMO_QA_PORT="1750"
node scripts/p18-scene-sam-real.mjs
```

默认跑 `scene` 与 `poster` 两条管线；可用 `--pipeline scene` 单独复核实际入口。每条管线仅一次补点批次。先看候选/清理中间图和前后叠加，重点检查靠垫、沙发前沿、地毯误选，以及新增正点是否全部在对象内；完整目标仍不可用时不得标通过。脚本输出模型权重 SHA、源码 SHA、前后指标与修补报告，不自动重试、下载或换模型。

**改动文件**：

- `src/core/semanticCutout.ts`
- `src/core/semanticCutoutRepair.ts`
- `src/core/semanticMask.ts`
- `src/modules/canvas/SemanticCutoutCard.tsx`
- `scripts/p18-scene-sam-real.mjs`
- `scripts/qa/p18-scene-sam-browser.ts`
- `scripts/qa/p18-scene-sam-worker.py`
- `scripts/test-semantic-cutout-repair.mjs`
- `scripts/test-semantic-cutout-flow.mjs`
- `docs/使用说明/MOMO智能合成-使用说明.md`
- `docs/使用说明/README.md`
- `docs/qa/p18/w13/`
