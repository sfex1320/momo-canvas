# P13-W1 描述规则修正（R3）

本次按修订后的描述规则接续 P13-W1，保留已有改动。本人完成，未使用子智能体或外部编码服务；未提交、推送、启动 MOMO、读写 AppData 或请求真实模型。固定 P12 比较基线为 `2f6083e`，本轮开始前的文件副本与哈希保存在 `work/build-cache/p13-recognize/r3-before/`。

## 本次修正

- 合并本身不使描述过期。继续使用 `mergeQuickItems` 汇总的名称、描述和结构化颜色、形状、补齐要求；`describedBox` 改为合并后的框，清除继承的 `describedName`。合并件初始 IoU 为 1，之后调框使 IoU < 0.9 才过期。按钮仍可重新命名合并件。
- 删除 `descriptionStale` 类型、读写和测试夹具标记，只保留 IoU 判定。旧稿没有描述框时不主动报警。
- 先从未手改、未锁定的件中选择默认名或过期件，只更新这些件。没有这类待补件时，主动点击刷新全部 AI 来源、未锁定件，换模型后也能再次执行。无描述基准的旧 AI 草稿在这一分支刷新。
- `spec.source === 'user'` 和已锁定就绪件始终跳过；旧稿手填名称或描述的保护逻辑保留。名字相对 `describedName` 已变化时保留用户名字，只更新描述。
- 结束仅报告实际数量，例如「已更新 2 件，跳过 4 件（手改 1 / 已锁定 1 / 未过期 2）」。三类互斥且相加等于跳过总数；手改且已锁定归入手改，旧稿手填且已锁定只计已锁定。全部受保护时明确显示两类数量，不再附加泛化的「没有可更新」说明。
- 模型漏返回目标件时明确报错并保留原描述，避免把缺席结果误记成「未过期」或虚报更新数量；识别框选路径对缺席项补空 spec 的兼容行为保留。

## 回归证据

`scripts/test-parts-description-stale.mjs` 现有 16 项检查，包括：

- 使用真实任务夹具的全部六件名称、描述、结构化字段和坐标；六件未调框请求与固定 P12 请求逐字一致。
- 合并件完整重绘提示词与固定 P12 的合并结果逐字一致，描述和 spec 也逐字比较；合并后不显示过期，随后调框能检测过期。
- 合并件已有 `describedBox`、没有 `describedName` 时仍可主动刷新并采用新的 AI 名称。
- 全部描述有效时可连续使用两个模型刷新；存在默认名或过期件时其他已满意的 AI 描述逐对象保持不变。
- 部分更新和全部刷新均保留手改名字、跳过手改及锁定件；受保护的过期件不阻塞其他 AI 件主动刷新。
- 汇总数量相加、保护类别重叠、全部跳过、漏返回目标及元数据不改重绘指纹。
- 原列表、详情、报价、进入重绘的过期提示，以及 light/dark/black 的删除焦点与按钮键盘描边回归。

两处原问题都先复现为失败：合并后错误判定过期，以及全部未过期时更新数为 0。日志分别为 `work/build-cache/p13-recognize/description-r3-red.log`、`description-refresh-r3-red.log`。所有模型响应均为隔离桩；底图为隔离测试图，不能据此推断真实模型识别精度。

## 最终验证

| 命令 | 结果 | 退出码 |
| --- | --- | --- |
| `node scripts/test-parts-description-stale.mjs` | 16 项 | 0 |
| `node scripts/test-parts-recognition-model-runtime.mjs` | 8 项，含偏好、换模重试、超时和迟到保护 | 0 |
| `node scripts/test-parts-merge-text.mjs` | 37 项 | 0 |
| `node scripts/test-quick-elements-runtime.mjs` | 主体 67 项，连同内嵌文字、SVG、TIFF、识图回归共 195 条通过记录 | 0 |
| `node scripts/test-parts-selection-runtime.mjs` | 34 项，含合并撤销与框选交互 | 0 |
| `node node_modules/typescript/bin/tsc --noEmit` | 独立类型检查 | 0 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p13-recognize/dist` | 生产构建；Vite 21.16 秒 | 0 |
| `git diff --check` | 无空白错误 | 0 |

运行环境：`MOMO_QA_PORT=1461`；`MOMO_QA_NODE_MODULES=C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules`；`TEMP/TMP/TMPDIR` 均为当前工作区的 `work/build-cache/p13-recognize`。每个脚本的缓存和完整日志也放在该目录的 `r3-final/` 下；回归产物通过 `MOMO_QA_EVIDENCE/MOMO_QA_OUT` 指向缓存内的独立子目录，避免改动历史证据。

构建保留已有的动态/静态混合导入、大 chunk 提示，以及继承环境的 npm `store-dir` 配置警告。全部命令退出 0，新脚本的 errors/failures 均为空。验收前后七个本轮代码/测试文件的 SHA-256 完全一致；固定 P12 的重绘指纹和就绪判定函数正文在统一 CRLF/LF 后逐字一致。

## 本轮改动文件

- `src/modules/canvas/QuickElementsPanel.tsx`：合并件的描述框基准与 AI 原名。
- `src/core/quickElements.ts`：两种更新目标、保护与名称保留、汇总和缺席结果处理。
- `src/core/partsPrompt.ts`、`src/core/types.ts`：移除强制过期字段。
- `scripts/test-parts-description-stale.mjs`：上述 16 项回归。
- `scripts/test-quick-elements-runtime.mjs`：移除人为过期标记，直接验证全部有效时的主动刷新取消；允许通过 `MOMO_QA_CACHE` 指定缓存。
- `scripts/test-parts-merge-text.mjs`：仅允许通过 `MOMO_QA_CACHE` 指定缓存，既有断言未改。
- 本目录 README、summary.json、audit-results.json、两个隔离脚本结果 JSON 及三主题焦点截图。

模型菜单、独立识图偏好、60 秒换模型入口、300 秒超时、原有取消与迟到守卫，以及黑框修复的实现均未改动。本轮开始时已有的其他十个代码/测试文件保持字节不变，详见 `audit-results.json`。

总汇为 `summary.json`；描述和模型行为证据为 `description-stale-results.json`、`recognition-model-results.json`。本轮没有原生桌面、Photoshop GUI 或真实模型效果验收。
