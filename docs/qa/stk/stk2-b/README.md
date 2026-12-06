# stk2-b 创作助手面板

本轮范围：输入工具右移、本轮图片和视频附件、选中媒体引用、320–720 宽度记忆与容器自适应。保留面板外层定位，不涉及 Rust、真实模型和付费请求。

## 实施与验收计划

- Codex 直接调整 AgentPanel 内部和样式；宽度手柄 pointer capture + rAF，松手保存偏好，取消回到原宽度，双击恢复 400，方向键 10 像素、Shift 40 像素。窗口变化只限制显示宽度，不覆盖偏好。
- 内置子智能体负责 types/store/journal/会话视频链路与离线媒体测试；视频沿用 importVideoFile 和已有视频节点导入规则，单轮最多 3 段，图片仍最多 6 张。委托前验证来源并保存画布，错板、取消、来源变化不能继续。
- 内置子智能体负责既有 UI 测试适配、新布局交互测试及三主题 320/720 截图。所有测试驱动、类型与构建由主智能体串行执行。
- 核对实际 diff，运行相关回归、run-task-coverage、tsc、指定 G 盘构建；最后仅一次 --bundle-check。不提交、不推送、不操作用户软件。

## 已知环境边界

浏览器预览的原视频导入仅生成临时 blob 地址，不能作为可恢复的消息视频。本轮不改全局素材存储；界面会说明请在桌面版添加，测试使用隔离的持久素材端口，不冒充原生落盘验收。

现视频服务与画布 runner 都把参考视频地址原样写入协议字段，没有自动上传本地视频的步骤。本轮离线验证附件、委托上下文、能力预检与请求字段保留；本地 `asset:` 地址能否被具体后端读取，须主仓按用户授权另做真实模型验收，不能当作已经走通生成。

## 断言与验证调整

1. `test-p19-narrow`：旧「工具在左」改为工具与发送都在 textarea 右侧，且 `toolBottom <= sendTop + 1`；保留初始两行、输入十行增高、六行上限、清空恢复的全部断言。textarea 增加内部排版容器，几何查询改取最近的 `.ag-input-row`。首次回归仍抓到真实问题：纵向容器中的 textarea 继承 `flex:1`，使内联增高失效；已改为 `flex:none`，不改变断言。
2. `test-agent-p19-design-ui`：引用按钮精确文案改为「引用所选 N 张」，保留出现/消失、纯文字排除、显式添加及重复去重验证；新增旧提示行不存在。360 窗口中的助手严格验证 320 像素，与可用空间规则一致，保留无横向溢出断言。
3. `qa/agent-p19-design-ui.tsx`：测试宿主改用 `--agent-w`，恢复真实偏好，支持关闭重开；不再以硬编码宽度覆盖产品行为。
4. `qa/node-placement.mjs`：增添键盘 End 调宽至 720 后的核验，原落点误差小于 1 像素及不落进面板的断言保留。
5. `test-agent-user-call-limits`：仅补宽度范围核验；原次数限制断言不动。
6. `test-p18-w4-panels`：新增 separator 与双媒体 accept 断言，端口只校验合法整数。`qa/canvas-hotkeys.mjs`：清空本轮媒体，避免用例串扰。
7. `test-agent-conversation-ui`：补偏好/媒体字段与文件导入替身；只读 nodePreview 使用真实模块，原生成/执行边界仍禁止调用。
8. 新布局测试用 MediaRecorder 在内存产生 64×64 WebM 技术视频，补有限时长并由本地服务正确响应 Range；独立解码/寻帧/像素检查后验证三种入口的真实 VideoThumb 首帧。不代替原生素材导入或模型验收，未放宽首帧断言。
9. `run-task-coverage.json`：移除原 `videoToCanvas` 后，AgentPanel 异步入口 3→2。图片/视频导入共用 `pickFiles`，按会话身份、代次、最新用户消息和卸载版本拒绝迟到写入；有导入中状态且发送键禁用。未新增模型、Worker 或独立长任务入口。

## 文件

| 范围 | 文件 |
| --- | --- |
| 面板与自适应 | `src/modules/agent/AgentPanel.tsx`、`agent.css`、`autonomous.css`、新增 `useAgentPanelWidth.ts` |
| 偏好与消息 | `src/core/stores/agentStore.ts`、`src/core/types.ts` |
| 本轮视频与委托 | `src/core/agentEngine.ts`、`src/core/agentRuntime/conversation.ts`、`conversationAttachments.ts`、`conversationJournal.ts` |
| 实际面板宽度 | `src/core/capability/builtin.ts`，仅去掉落点估计中的 400；合并时若与 C 的画布矩形方案冲突，以 C 为准 |
| 新测试 | `scripts/test-agent-panel-layout.mjs`、`scripts/test-agent-panel-media.mjs` |
| 既有验证 | `scripts/test-agent-conversation-{attachments,journal,ui}.mjs`、`test-agent-p19-design-ui.mjs`、`test-agent-user-call-limits.mjs`、`test-p18-w4-panels.mjs`、`test-p19-narrow.mjs`、`run-task-coverage.json` |
| 浏览器宿主 | `scripts/qa/agent-p19-design-ui.tsx`、`canvas-hotkeys.mjs`、`node-placement.mjs` |
| 末轮发现的基线缺桩 | `scripts/test-agent-derived-runner.mjs`、`test-agent-paid-edits-chain.mjs`、`test-agent-paid-edits.mjs`，只隔离本机字体读取 |
| 使用说明 | `docs/使用说明/MOMO创作助手-使用说明.md` |

完整源文件清单与内容 SHA256 见 `summary.json`。未提交、未推送。

## 命令和结果

所有任务进程 TEMP/TMP/TMPDIR 为 G 盘本任务目录。QA 使用 3080–3099，回归驱动设 `MOMO_QA_JOBS=1`、`MOMO_QA_BROWSER_JOBS=1` 并加 `--normal`；同一时间只跑一个驱动或检查。新测试接受 `MOMO_QA_PORT`，自建 Vite 忽略 work/docs/src-tauri。

回归入口为 `node scripts/run-p13-integ.mjs --normal --skip-build <下表相关 test 文件>`；驱动自动附带 7 项冒烟。首次结果 17 通过、3 失败（包含构建项）；失败为输入增高回归和下列两项缺历史夹具。保留原始失败报告，不修改策略登记。修复后只复跑受影响检查。

| 检查 | 退出码 | 结果 |
| --- | --- | --- |
| `test-agent-panel-layout.mjs` | 0 | 13 项；拖动/键盘/记忆、三主题 320/720、两行工具横排、混合引用、视频三个入口/真实首帧/删除、音频提示、编辑追加 |
| `test-agent-conversation-attachments.mjs` | 0 | 22 项；保留原图片合同，补视频绑定和真实委托上下文，错板/取消/来源变化/保存失败不交付规划 |
| `test-agent-conversation-journal.mjs` | 0 | 18 项；旧记录、媒体冷恢复、临时地址拒绝、偏好兼容和并发恢复 |
| `test-agent-panel-media.mjs` | 0 | 4 项；实际协议能力判断，不支持提前阻断，支持时字段/连线保留，多段不截取，旧视频不沿用 |
| `test-agent-conversation-ui.mjs` | 0 | 原组件执行边界断言保留 |
| `test-agent-p19-design-ui.mjs` | 0 | 原进度/成果/引用/窄窗合同 |
| `test-agent-user-call-limits.mjs` | 0 | 原次数限制合同及宽度范围 |
| `test-agent-routing.mjs` | 0 | 原助手路由合同 |
| `test-agent-schema-regex-support.mjs` | 0 | 原结构化正则支持守卫 |
| `test-node-placement.mjs` | 0 | 原空位放置与兼容连线规则 |
| `test-p18-w4-panels.mjs` | 0 | 生产包懒加载面板，并验证宽度手柄和媒体入口 |
| `test-run-task-coverage.mjs` | 0 | 2103 个异步入口、271 个长任务标记、36 个 beginTask、8 类重开映射 |
| `test-p19-narrow.mjs` 首次/修复后 | 1 / 0 | 原增高断言抓到回归；修复后 17 项通过，4 张截图 |
| `scripts/qa/node-placement.mjs` | 0 | 11 项；真实 720 宽度落点误差约 0.000122 像素 |
| `scripts/qa/canvas-hotkeys.mjs` | 0 | `MOMO_QA_FILTER=sendToAgent`，相关组合用例通过；不是全套快捷键回归。用隔离 Vite 3080 启动并设置 `MOMO_QA_URL` |
| `npm run build -- --configLoader runner --outDir work/build-cache/stk2-b/dist` | 0 | 包含 tsc 和前端生产构建。动态/静态导入与大分块提示保留，未调整阈值 |
| `test-agent-derived-runner.mjs` | 0 | 末轮预检缺桩修复后，真实测试复验 |
| `test-agent-paid-edits-chain.mjs` | 0 | 同上，预算/调用/回执等原断言保留，零真实付费请求 |
| `test-agent-paid-edits.mjs` | 0 | 同上，原允许/拒绝和像素保护断言保留 |

驱动附带且通过（均退出 0）：`test-p13-integ-driver.mjs`、`test-parts-vector-runner-runtime.mjs`、`test-run-chips-runtime.mjs`、`test-run-flow-outcome.mjs`、`test-vector-structure-optimize.mjs`。

唯一一次全仓 `--normal --bundle-check --skip-build` 退出 1：597 通过、3 失败、193 unsupported，其中 100 项为 partial。原始结果保留在 `bundle-check.json`，不以静态链接通过代替业务执行。3 项失败来自基线已有配字动态入口 `imageCaption → posterLocal → assetFiles/http/settings` 未隔离，表现为缺少 `dataUrlToBytes/useSettings` 导出；已在上述 3 个测试中只补 `posterFonts` 原生查询拒绝端口。配字字段、校验及像素函数仍用真实实现，没有修改断言或网络/预算桩。

修后执行 `node scripts/run-p13-integ.mjs --normal --family=agent --skip-build test-agent-derived-runner.mjs test-agent-paid-edits-chain.mjs test-agent-paid-edits.mjs`：3 项全部退出 0，没有第二次全仓预检。随后视频时长显示的局部修正也通过新布局测试与最终构建；不把原静态预检报告改写为全仓通过。

## 实测与截图

基线源码为固定 400 像素、旧工具在左、仅图片附件。本轮浏览器实测：320 和 720 可拖到、关闭重开与冷重载保留 720、双击回 400，360 窗口临时显示 320 后放宽恢复 720；六种主题/宽度组合均无横向溢出。

1014×551 的 textarea 初始 60 像素，十行输入后 156 像素，清空恢复 60；文本内容 scrollHeight 252，按六行上限内部滚动。右侧工具底部 496、发送顶部 500，相隔 4 像素。首次有问题的实现输入十行仍为 60，相关原断言失败后修复，未调低标准。

截图：`layout/panel-{light,dark,black}-{320,720}.png`、`layout/panel-video-reference.png`；实际 App 的三主题窄窗与宽窗见 `narrow/`。`layout/summary.json`、`narrow/narrow-results.json` 保留逐项几何和断言结果。

## 主仓补跑与未验范围

| 检查 | 本工作区退出码与原因 | 主仓所需夹具 |
| --- | --- | --- |
| `test-p13-integration-runtime.mjs` | 1；ENOENT，未执行到业务断言 | `work/build-cache/parts-fixtures/real-20261106/job.fixture.json` |
| `test-vector-parts-vision-runtime.mjs` | 1；源图不存在，解码报 InvalidStateError，随后等界面超时 | `work/build-cache/parts-fixtures/autumn-poster-screenshot.png` |

合并后由主仓补上述两项和整套业务回归，并核对 C 的画布矩形落点实现。原生桌面视频导入落盘、具体模型读取本地视频地址的真实生成均未验；未运行 GPU/ComfyUI/OCR/真实网络/付费模型。本轮不新增视频上传服务。

已有素材未登记时长时，附件区显示 VideoThumb 解码取得的时长；有持久时长时只显示一枚时长标记，避免重叠。新布局测试保留首帧检查，并实际验证两种时长来源均可见。

## 清理状态

已把验收汇总、日志和截图保存到本目录（约 15.4 MB，低于 20 MB）。清理前已逐个解析并核对本轮 10 个缓存目录，均在当前工作区的 `work/build-cache/stk2-b/` 内，且没有链接点；清单见 `cleanup-inventory.json`。

递归清理命令在创建进程前被自动审批拒绝，工具仅返回 `blocked by policy`。因此没有删除任何目录，也未换工具或命令绕过。缓存保留，待主仓按清单处理；详见 `cleanup.json`。QA 3080–3099 端口检查无监听，各测试均等待浏览器/服务器关闭并等 Node 退出。进程完整枚举另被系统拒绝，未声称完成全机进程核验，未强杀任何进程。
