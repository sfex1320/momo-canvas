# P18-G2fix3 验收记录

## 修改结果

- 自定义分区仅剩 `definition-or-unverified-record` 类型过程记录时，不再新建“其他”组。记录移到成果分区末侧，回执 `sectionSource.processNodeIds` 与运行卡片显示记录；逐个重算来源、核验未归组、位置和不重叠。未映射真实成果仍入“其他”；用户明确要求“其他”、script/work 两套旧规则保持原有行为。
- 若过程记录原先已在既有组内，或固定位置使记录无法避碰，安全返回 `unmet`、零写入。`real-run5` 账本快照中该便签已经被早前排版的旧“其他”嵌套组包住：本次没有删除或拆开既有组；实际继续此画布前，须先手动把便签移出旧组，并按需清理保留的旧空组。截图与单元测试使用隔离受控画布，并未修改用户画布。
- 被拒决定的最近两轮保留完整错误与响应，早期记录只投影轮次和一句摘要，原回执不改；为兼容既有有界字段，较长的最新内容以 prefix/suffix 分段提供。
- 总控专用 taskSchema 合并 `enhanceLocal` 的 target/factor 分支，提取任务公共结构；完整执行校验 schema 与结构化输出 schema 不变。对较大证据表只压缩重复的行默认值和初始判断；完整展开后才进行原证据指纹、当前来源、逐项交付与归档检查。小表直接保持原始结构。
- 真实 Host 隔离测试覆盖压缩证据通过预检、默认字段被篡改在模型调用前拒绝；离线总控测试覆盖真实完成、存档、恢复、篡改拒绝，旧 v1 归档不变。没有调用真实模型。

## 尺寸与限制

使用 `real-run5.json` 中可重建的运行账本、真实目录及视图函数，在同一输入下比较改动前后（JavaScript `JSON.stringify(...).length`）：

| 部分 | 修改前 | 修改后 |
| --- | ---: | ---: |
| 可重建请求总计 | 45,657 | 37,651 |
| `taskSchema` | 8,703 | 5,915 |
| `deliveryEvidence` | 13,353 | 7,455 |
| `decisionFeedback` | 1,088 | 1,768 |
| `capabilityCatalog` | 14,510 | 14,510 |

可重建请求减少 **8,006 字**，包含新增的前一轮完整纠错反馈。60,000 字闸门保持不变，边界测试 60,000 准许、60,001 拒绝。真实运行事件记录曾报 60,177 字；提供的快照已截断历史请求与模型回包、画布节点也未保存数据，且没有当前真实模型配置，故此处不能重建那次完整请求，也不能把 37,651 声称为那次运行的最终完整请求长度。旧 run3 布局测试的矢量正文亦是截断快照，测试仅在内存副本中重建输出指纹，不构成原资产字节验收。两份夹具均未修改，不访问 AppData 或快照中引用的本机资产路径。

## 检查与退出码

以下命令均以工作区 `work/build-cache/p18-g2fix3` 为 TEMP/TMP/TMPDIR，并将测试证据写入任务目录；未调用真实模型或网络。

| 命令 | 退出码 |
| --- | ---: |
| `node scripts/test-agent-derived-sections.mjs` | 0（139 项） |
| `node scripts/test-agent-goal-context-size.mjs` | 0（14 项） |
| `node scripts/test-agent-p18-g2.mjs` | 0（40 项） |
| `node scripts/test-agent-semantic-canvas-sections.mjs` | 0（109 项） |
| `node scripts/test-agent-semantic-work-sections.mjs` | 0（34 项） |
| `node scripts/test-agent-goal-supervisor.mjs` | 0 |
| `node scripts/test-agent-goal-layout-coverage.mjs` | 0 |
| `node scripts/test-agent-workbench-tools.mjs` | 0 |
| `node scripts/test-agent-goal-decision-correction.mjs` | 0 |
| `node scripts/test-agent-goal-correction-segment.mjs` | 0 |
| `node scripts/test-agent-goal-decision-abandon.mjs` | 0（测试装配改为引用真实 goalContext） |
| `node scripts/test-agent-goal-preflight.mjs` | 0 |
| `node scripts/test-agent-goal-delivery.mjs` | 0 |
| `node scripts/test-agent-goal-delivery-finalization.mjs` | 0（27 项） |
| `node scripts/test-agent-goal-evidence-facts.mjs` | 0（12 项；测试装配补齐真实解析依赖） |
| `node scripts/test-agent-goal-evidence-guard-diag.mjs` | 0 |
| `node scripts/test-agent-goal-decision-schema.mjs` | 0（含实际 Host 证据视图预检） |
| `npx tsc --noEmit` | 0（npm 提示继承环境有未知 `store-dir` 配置） |
| 后台隔离 Chromium、端口 2270 | 0（三主题与 360px 窄窗口；零外部请求） |

额外尝试 `test-agent-goal-context-continuation.mjs` 退出 1：本工作区没有 `work/context-continuation/original-overflow.json`；未伪造夹具。请在主仓具备该夹具的环境补跑。`real-run5.json` 属于忽略的工作区夹具，合并后要运行新尺寸测试需将该只读夹具复制到主仓同一路径。

按本任务指令未跑 `--bundle-check`、整套回归、真实付费模型、GPU/OCR/ComfyUI 或原生桌面验收。项目 `.gitignore` 忽略此目录下 PNG 和 JSON；截图及汇总仍留在工作区，README 可正常纳入变更。

## 视觉证据

- `light.png`、`dark.png`、`black.png`：三主题显示过程记录状态。
- `narrow.png`：360px 宽，状态可见且无横向溢出。
- `ui-summary.json`：后台浏览器运行信息；`summary.json`：测试与尺寸汇总。
