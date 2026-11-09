# P17-A1：合并补行重复修复

工作区：`G:/Project/momo-wt/p17-a1`；基线：`f97265c`。由本次 worker 直接完成，未调用其他 agent 或外部编码服务；未提交、推送或启动 MOMO。

## 改动与规则

- `src/core/partsTextSheet.ts`：同一完整 OCR 行覆盖多个符合条件的旧片段时，按旧行顺序由第一条承接，保留 ID、字体、颜色、字距及校对状态；其余片段通过 `removed: Set<string>` 返回，不再分别扩成相同完整行。`refit` 仅包含最终保留的行。
- 只有文案未经人工更改、原文属于新完整行、位置覆盖符合现有阈值的行才可吸收；不截短包含更多内容的旧行。原有单行面积扩展门槛保留。
- 再次合并补行时，先收敛旧草稿中原文相同、框完全相同、未经改文案的重复。即使本轮 OCR 无命中也收敛；同文异位、手改文案保持。未加入加载期迁移。
- `src/core/partsText.ts`：按 `removed` 清理候选色，废弃旧渲染缓存；字体选择随承接行保留。新 OCR 行若与旧 ID 冲突，候选色只映射到最终新 ID，避免恢复已吸收 ID 的引用。`ignored` / `dismissed` 沿用现有保护逻辑。
- `scripts/test-parts-merge-text-unit.mjs`：新增 18 项离线规则测试。
- `scripts/test-parts-merge-text-caller.mjs`：新增 6 项真实补行调用方的离线状态测试，仅替换 OCR、像素、字体和宿主 I/O；覆盖被吸收 ID、旧渲染引用、候选色、新旧 ID 冲突及字体服务失败路径。
- `scripts/test-parts-merge-text.mjs`：增加两段、三段、旧重复的浏览器调用方回归。
- `scripts/run-p16-t-tests.mjs`：支持从环境继承证据目录、缓存目录和 QA 端口，默认值不变；本轮用四个独立进程运行相关测试。

界面无变化：这是现有合并补行的数据一致性修复，没有新增入口或交互；收敛后的行数直接体现在既有文字列表和导出图层中，因此不增加界面提示，也无三主题或窄窗口截图。

## 前后实测

| 场景 | 基线 | 修复后 |
| --- | --- | --- |
| 两段「填充：」「100%」补完整行 | 两条「填充：100%」，ID 为 left/right | 一条，承接 left，返回 removed=right |
| 三段补完整行 | 三条完整行 | 一条，返回另两条 ID |
| 旧稿两条同文同框，OCR 框大小不变 | 两条 | 一条，不触发多余拟合 |
| 旧稿重复，本轮 OCR 无命中 | 两条 | 一条 |
| 新增离线规则测试 | 5 通过、13 失败（退出码 1） | 18 通过、0 失败（退出码 0） |
| 新增调用方测试 | 六个场景均复现重复（退出码 1） | 六个场景均通过（退出码 0） |

基线和修复后的 JSON / 日志分别在 `red/`、`unit/`、`caller/`。生产文件和原有测试文件保留 CRLF。

## 验证结果

所有命令的 TEMP/TMP/TMPDIR 均设为本工作区 `work/build-cache/p17-a1`；各并行进程使用独立的缓存和证据子目录，QA 端口位于 1800–1809。未新增依赖、未运行真实模型或真实 OCR/LaMa。

| 测试 / 检查 | 退出码 | 结果 |
| --- | --- | --- |
| `node scripts/test-parts-merge-text-unit.mjs` | 0 | 18 项通过 |
| `node scripts/test-parts-merge-text-caller.mjs` | 0 | 6 个场景通过 |
| `test-parts-text-sheet` | 0 | 31 项通过 |
| `test-parts-text-color` | 0 | 8 项通过 |
| `test-parts-text-vector` | 0 | 12 项通过 |
| `test-parts-merge-text` | 1 | 沙箱监听端口 EACCES，业务断言未执行 |
| `test-parts-ocr-auto-runtime` | 1 | 同上 |
| `test-parts-text-sheet-runtime` | 1 | 同上 |
| `test-parts-text-vector-runtime` | 1 | 同上 |
| `test-parts-text-refresh-runtime` | 1 | 同上 |
| `test-parts-text-repair-runtime` | 1 | 同上 |
| `test-parts-text-only` | 1 | 同上 |
| `test-parts-text-quality` | 1 | 同上 |
| `test-parts-text-dedup` | 1 | 同上 |
| `test-parts-text-color-real` | 1 | 同上，未生成其输出文件 |
| `test-parts-text-groups` | 1 | 同上 |
| `p13-redraw-bench --dry-run` | 1 | 同上，未进行真实本地推理 |
| `test-parts-text-repair-quality` | 1 | 缺少本工作区 `work/build-cache/p16-fixtures/sofa-src.png` |
| `test-parts-text-repair-integration` | 1 | 同上 |
| `test-parts-text-quality-runtime` | 1 | 前置取色测试受阻，缺少 `color-real.json` |
| `node node_modules/typescript/bin/tsc --noEmit` | 0 | 通过，日志 `tsc.log` |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 156 项打包通过、0 失败；20 项无法静态覆盖，另 11 项部分覆盖；223.6 秒 |
| `git diff --check` | 0 | 通过 |

现有 18 项相关脚本经 `run-p16-t-tests.mjs` 分为 offline、runtime、repair、fixtures 四组运行，退出码分别为 0、1、1、1；每个叶测试的退出码和耗时见 `regression/<组>/test-results-latest.json`，对应 `.log` 保留具体错误。上述受阻项不计为通过，未通过切换工具、权限模式或超出端口范围绕过限制。

Bundle 检查按任务的十个端口上限设置 `MOMO_QA_PORT=1800`、`MOMO_QA_PORT_END=1809`、`MOMO_QA_JOBS=10`，沿用默认全速模式；只打包，不执行产品断言，不代表整套回归通过。

## 待主仓 / 沙箱外补验

1. 补齐 `sofa-src.png` 后重跑上述受阻相关脚本，以及主仓整套回归。本 worker 按任务分工未跑整套、Rust、真实 GPU 或 ComfyUI。
2. `scripts/p12-text-real-e2e.mjs` 依赖沙箱外 Python，交由 Claude 补跑。预期「合并后无完全重复文字行」在 **single、merged、mixed、uncooperative 四个场景均通过**；本轮未将其写为已验证。
3. 未操作 Photoshop、Illustrator 或 Acrobat，未验证原生 GUI 和真实导出文件的应用回开。

汇总见 `summary.json`。清理本轮 `work/build-cache/p17-a1` 的命令在启动前被执行策略拒绝（`blocked by policy`，未提供更具体原因），没有改用其他工具绕过。该目录保留 8000735 字节（7.63 MiB）、57 个文件；只读盘点未发现链接点。证据已保留，未删除或修改 `node_modules`。

原有 `.cargo/config.toml` 本地修改保持不动，不计入本任务改动。
