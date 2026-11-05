# D1 导演台遗留问题核查与统一下拉（2026-11-03）

两条指定导演持久化失败均已处理；12 个文件中的 27 个原生下拉已替换。全仓 177 个 TSX 文件的 AST 静态检查通过。必跑的 14 条命令全部 exit=0；全部已运行检查共 66 条，33 通过、33 未通过。扩展宿主失败不计为功能通过，详见文末与逐条日志。

## 1a：夹具过时，产品撤销逻辑保持

- 证据：[原失败日志](logs/persistence-before.log)、[只读git历史](logs/directorStore-history.log)。本轮没有修改 directorStore.ts。
- 真实交付在 src/core/directorDelivery.ts:183 调用 directorAssetSignature 保存输出身份，:194 写入 outputAssetSignature，:226 将 asset.path 写到原节点 outputUrl。用户随后改变采用镜头、裁切或剪辑输入，directorStore.ts:87–97 将 current 交付标 stale 并清 exportAssetId；:57–76 在 URL、资产签名和唯一归属一致时清原节点 outputUrl。切工位和增加未采用候选均保持成片。
- 旧测试的 board mock 没有 outputUrl，交付记录也没有 outputAssetSignature。这无法描述交付后的真实数据；:63 提前返回是保护生效，不能据此删掉产品保护。
- scripts/test-director-persistence.mjs:25–30 补上交付后的节点 URL、同路径视频资产与项目/节点归属；签名由真实 directorAssetSignature / directorProjectSignature 生成，没有手写签名。保留原“原节点停止输出旧成片”断言，并验证原节点字段实际清除。
- :32–40 分别验证 URL 已换成别人成片、同 URL 资产内容哈希变化、重复资产身份时不撤销。相关真实 Store/原 runner 输出核对由 test-director-stale-output（本轮 exit=0）覆盖。
- 复现：建立有采用 Take 的项目 → 按现有交付写回结构设置 current、资产和 outputUrl → 切工位/增加候选不失效 → 改 approvedTakeId → flush → 交付 stale、exportAssetId 与原节点 URL 清除；再分别破坏上述三种身份条件，原节点输出保持。
- 范围：这里是原 Store 与真实签名函数的隔离 IO 回归，未实际调用 FFmpeg 渲染；真实交付命令另有 test-director-delivery 140 项回归通过。

## 1b：包装丢失原因是产品缺陷；旧测试还调用了过时实例

- 旧测试冷载 cold 模块后，仍调用旧 api 的 saveAgentConversationIdentity。conversationJournal.ts 的 current/owner 守卫会先拒绝旧实例，这并没有触达底层写失败；原断言只匹配 /fixture write failure/，也未验证中文保护提示或实际保存结果。
- scripts/test-director-prompt-persistence.mjs:29–33 改为调用当前 cold 实例，并新增消息使快照确实需要写入。新断言同时要求“本地对话检查点未保存”+“fixture write failure”原因、conversationError 一致、Promise 拒绝、未报告成功、写次数和原磁盘快照不变；再验证重试成功后清错。原业务含义加强，没有改成“任意报错即可”。
- src/core/agentRuntime/conversationJournal.ts:78–82 保留中文保护提示并接 compactError 原因摘要；:116 转交写失败原因；:125–126 避免后台 debounce catch 再用泛化文案覆盖具体原因。无原因的身份/校验保护继续使用原中文提示。
- 可见性路径：src/core/stores/agentStore.ts:293 把错误写入 conversationError；src/core/agentEngine.ts:977–985 的首次保存失败会写助手错误消息并 pushError 到报错中心，:997 在轮末保存失败也走报错中心。浏览器用真实 sendAgentMessage、真实 persist 的 localStorage 边界注入写失败，验证原报错中心内含中文说明与底层原因；在模型执行前被挡住。见 [界面证据](screenshots/checkpoint-error-center.png)。
- 新增 test-director-checkpoint-errors 直接加载真实 Journal，另核原因限长、旧记录保留、成功清错、后台原因不丢和 HMR 旧实例拒绝；exit=0。旧整套 conversation-journal 脚本仍被自身 .md?raw 加载器阻断，未把该失败算通过。

## 下拉替换与交互

12 个文件、27 处 JSX select，包括清单之外同文件内的“本轮规划模型”和“本轮正文锁定”。每项都有手绘 SVG 图标并传 triggerIcon；比例轮廓按画幅绘制，档位/使用模式/资料选择等沿各自语义选图标。所有值回调由事件转为值；原 value、disabled/pending、空项、顺序、类型转换、预览清空和联动保持。资产绑定仍是 value 固定空字符串的动作型下拉，替换后不会把最近绑定项伪装成持久选择。

PopSelect.tsx:163/179 新增显式 size=sm（30px）；浮层仍用 U2 的 :73–76 祖先覆盖层递增策略，未重写层级方案。导演台全屏 450、节点参数 Portal、GGUF 高层 Modal、Skill 嵌套浮层均实际打开选择并核菜单中心命中最上层元素。

[浏览器结果](browser-results.json)：14 项定向检查均通过，pageerror=0。覆盖多视频任务、音轨来源、设计任务/Logo/主图/字体、绘画模式/比例/档位、视频时长、当前输出/替换候选、图片输入、素材历史版本/绑定、四类镜头资料及其实体版本、配乐/衔接、流程/规划/锁定模型、视频参数画幅、GGUF 高级表单与 Skill 变量。已核 busy 禁用与原空选项；本轮不执行这些控件的生成或付费动作。

三主题真实令牌为 light（云白）、dark（深空蓝）、black（深邃黑），各以 1024 / 1280 / 1440 验证。72 张矩阵图覆盖素材页、分段编写页及六处助手控件，另有 Skill 和报错中心两张定向图。已逐套查看九格图：

- [素材页](review-material.png)、[分段编写](review-segments.png)
- [导演助手](review-agent-director.png)、[设计助手](review-agent-design.png)
- [绘画尺寸](review-agent-size.png)、[视频时长](review-agent-duration.png)
- [图片输入](review-agent-input.png)、[产物替换](review-agent-replacement.png)

夹具装载真实组件和 Store；字体枚举仅替换本机枚举端口，GGUF 使用浏览器 File 输入技术夹具，不证明真实模型文件可运行。媒体为隔离测试素材。镜头版本在有实体/历史版本的数据形状下验证选择与本地表单回写，不伪造模型来源凭证去采用或生成。素材绑定、配乐、衔接还独立核 Store 写回。最终夹具补齐秒时间轴字段后定向重跑，未改变产品代码；旧误用 blue 的调试截图已移动至 work/build-cache/retired/20261103 保留，未计入矩阵。

## 修改文件

现有文件（19 个）：

- scripts/test-director-persistence.mjs
- scripts/test-director-prompt-persistence.mjs
- src/core/agentRuntime/conversationJournal.ts
- src/modules/agent/AgentAssetReplacementControls.tsx
- src/modules/agent/AgentDesignControls.tsx
- src/modules/agent/AgentDirectorControls.tsx
- src/modules/agent/AgentImageSizeControls.tsx
- src/modules/agent/AgentInputControls.tsx
- src/modules/agent/AgentVideoDurationControls.tsx
- src/modules/agent/AutonomousPanel.tsx
- src/modules/canvas/GenConfigPanel.tsx
- src/modules/settings/GgufImportDialog.tsx
- src/modules/studio/characters/MaterialStation.tsx
- src/modules/studio/scripts/SegmentWriter.tsx
- src/ui/icons.tsx
- src/ui/PopSelect.tsx
- src/ui/PromptAiTools.tsx
- scripts/test-agent-director-controls.mjs
- scripts/test-agent-current-output-selection.mjs

其中两个范围外的最小必要宿主适配：test-agent-director-controls 只补 React useEffect/useLayoutEffect 导出；test-agent-current-output-selection 将控件识别、选项读取和值派发适配 PopSelect，并把浮层本体留给浏览器验收。未修改其 11 项业务断言，全部通过。两者若不适配会因新控件的导入或事件签名阻断原行为回归。

新增：

- scripts/test-no-native-select.mjs
- scripts/test-director-checkpoint-errors.mjs
- scripts/qa/director-d1.html
- scripts/qa/director-d1.tsx
- scripts/qa/director-d1.mjs
- scripts/qa/director-d1-regressions.mjs
- scripts/qa/director-d1-review.mjs

本目录新增日志、JSON、截图和复核拼版；本轮前后文件哈希见 [changed-files.json](changed-files.json)。临时脚本和前序内容快照在 work/build-cache/director-d1；临时目录明确设在 G:/Project/momo智能画布/work/build-cache/tmp。未改 Rust、runControl.ts、uiStore.ts、localAsrStore.ts 或指定留给 R2b 的矢量测试；这些文件原先的未提交修改保留。未委派、未提交推送、未建分支/worktree、未启动重启软件，也未终止原有 MOMO/Vite/tauri；复用 1430 QA Vite，仅关闭本轮自行创建的无头浏览器。

## 命令与退出码

[全部 66 条命令与逐条退出码](test-results.md)，机器记录见 [test-results.json](test-results.json)。最终产品代码先运行 tsc/build，再串行运行指定回归和 Grep 关联测试，失败不中断后续命令。首轮问题和参数修正前结果另存 initial/；最终表使用正确独立 --out 运行结果。git diff --check 针对修改文件 exit=0（仅既有行尾转换提示）。

指定必跑 14 条全部 exit=0：npx tsc --noEmit、npm run build、test-director-persistence、test-director-prompt-persistence、test-director-delivery、test-director-visual-review、test-director-budget-freeze、test-comfy-catalog-sync、test-hotkeys、qa/canvas-hotkeys、qa/ux-audit-interactions、qa/background-run、test-background-run、qa/ui-fixes。新增 no-native-select、checkpoint-errors 和 D1 浏览器/截图复核也均 exit=0。

## 未通过、未验证

33 条扩展脚本未通过，其中用户明确列出的 12 条既有宿主失败均照常运行，未修宿主；其余 21 条在扩展扫描中暴露。观测到的错误如下，不把宿主阻断当业务通过：

| 脚本 | 退出码 | 观测阻断 | 基线说明 |
|---|---:|---|---|
| test-agent-conversation-ui.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 额外变更前基线未验证 |
| test-agent-initial-manual-video.mjs --out=docs/qa/director-d1-20261103/extended/initial-manual-video-corrected-1793698655841 | 1 | No matching export in "port:noSettings" for import "resolveModelCard" | 额外变更前基线未验证 |
| test-agent-conversation-journal.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 额外变更前基线未验证 |
| test-agent-conversation-design.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 额外变更前基线未验证 |
| test-agent-conversation-parameter-tools.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 额外变更前基线未验证 |
| test-agent-conversation-asset-input.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 额外变更前基线未验证 |
| test-agent-conversation-manual-media.mjs --out=docs/qa/director-d1-20261103/extended/test-agent-conversation-manual-media-1793698304629 | 1 | Node/esbuild 宿主未处理 .md?raw | 额外变更前基线未验证 |
| test-agent-image-size-policy.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 额外变更前基线未验证 |
| test-agent-video-duration-update.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 额外变更前基线未验证 |
| test-agent-video-duration-text-group.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 额外变更前基线未验证 |
| test-agent-video-duration-policy.mjs | 1 | AST宿主缺 assertAgentLocalExecutionScopeLive | 额外变更前基线未验证 |
| test-agent-video-duration-contract.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 额外变更前基线未验证 |
| test-agent-middle-input-rebind.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 额外变更前基线未验证 |
| test-agent-middle-input-director.mjs | 1 | AST宿主缺 markAgentDirectorOutputPending | 额外变更前基线未验证 |
| test-agent-user-image-replacement.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 额外变更前基线未验证 |
| test-agent-output-source-identity.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 额外变更前基线未验证 |
| test-agent-design-delivery-lifecycle.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 额外变更前基线未验证 |
| test-agent-director-bridge.mjs | 1 | No matching export in "host:../services/assetFiles" for import "localAssetPath" | 额外变更前基线未验证 |
| test-agent-content-persistence.mjs | 1 | No matching export in "mock:G:\\Project\\momo智能画布\\src\\core\\services\\comfy" for import "effectiveParams" | 用户已给定既有失败 |
| test-agent-content-scheduler.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 用户已给定既有失败 |
| test-agent-goal-supervisor.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 用户已给定既有失败 |
| test-agent-goal-integration.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 用户已给定既有失败 |
| test-agent-film-post-audio-confirmation.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 用户已给定既有失败 |
| test-agent-comfy-recovery.mjs | 1 | No matching export in "mock:G:\\Project\\momo智能画布\\src\\core\\runner" for import "readCanvasNodeOutput" | 用户已给定既有失败 |
| test-agent-creative-scope.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 用户已给定既有失败 |
| test-agent-produced-group-video-frames.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 用户已给定既有失败 |
| test-agent-review-stability.mjs | 1 | No matching export in "host:../runner" for import "readCanvasNodeOutput" | 用户已给定既有失败 |
| test-agent-text-only-task-scope.mjs | 1 | No matching export in "port:../runner" for import "readCanvasNodeOutput" | 用户已给定既有失败 |
| test-agent-video-frame-batch-input.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 用户已给定既有失败 |
| test-director-prompt-review.mjs | 1 | No matching export in "test-host:./textRepairSources" for import "assertAgentTextCurrentSourceProtection" | 用户已给定既有失败 |
| test-director-audio-title-render.mjs | 1 | Rust测试fixture缺 media_render/media_time_map.rs | 额外变更前基线未验证 |
| test-director-capability-project-scope.mjs | 1 | Node/esbuild 宿主未处理 .md?raw | 额外变更前基线未验证 |
| test-director-time-map.mjs | 1 | No matching export in "mock:../utils" for import "parseJsonLoose" | 额外变更前基线未验证 |

额外基线未验证：尝试在 G 盘工作区建立 D1 前受限源码快照时，文件复制返回 Access denied（EIO），已停止该复制操作，没有改工具/权限绕过。现有日志足以定位上述测试加载、mock/AST 或 Rust fixture 的阻断点，但不能据此宣称所有额外失败均已在 D1 前实际复验。相关业务在这些脚本中的完整执行仍未验证。本轮按范围保留，不扩修其它宿主。指定的 test-vector-rebuild-lifecycle 未运行、未修改，继续留给 R2b。

原生 Tauri GUI、真实本机字体安装枚举、真实 GGUF/llama 启动、付费图像/视频生成、完整成片视听质量：**未验证**。浏览器/隔离协议通过不代表原生全流程验收；构建也不代表发行版已同步。
