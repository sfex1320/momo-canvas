# ux-f：导演台与 ComfyUI 流程体检

本轮仅在 G:/Project/momo-wt/ux-f 操作；未读写用户 AppData，未连接真实 ComfyUI/模型，未提交推送、未启动用户软件。Playwright 独立上下文与拦截式 ComfyUI 替身使用本地三秒色块视频；它不证明真实 H3 画面质量或15秒成片能力。

## 已修

1. 启动恢复移除无活动批次认领、未开始且无冻结输入/提交回执/产物的空排队 Take，恢复补缺。移除的是未提交的占位，避免制造失败版本和刷报错中心。running 标中断；有 bibleInput 或原提交回执的异常记录保留原资料和任务 ID，转未知待核对并禁止自动补跑。本会话活动批次不受影响。每项目一条汇总，可点击跳转并清除旧选择态。
2. 取消、硬停止、异常退出均在 finally 清理本批未开始占位并释放认领/锁，任务中心异常状态也收尾；保留已提交记录和其他批次。
3. 空未命名节点项目首次导入独立故事时复用原项目，不再额外留下空壳。项目下拉新增“清理空项目…”：AskCard 列数量/清单，确认时复核，仅归档仍严格为空的候选，保留当前/在途/含素材或历史内容项目，可撤销。详见 empty-projects.md。
4. 死配方清理移至核心，打开/切项目、预检及批量执行先加载模板再清理；失效片段引用回落默认；无执行入口时给出创建位置及所需模板类型。历史 Take 快照不改。
5. 修复“无视频加载器=图片输出”的 H3 误判。按真实 H3 生成节点、图片加载器数建立 Ref2VA 配方，3/4/5 路不再固定写4路，首尾帧/视音频能力如实记录。管理器与模板选择共用规则。详见 dead-recipes.md。
6. 实跑复现三图入口静默丢弃第四张桥接帧，旧快照却声称已投喂。现先让站位图转文字，再从末尾裁普通参考，优先保留桥接帧；Picture 标签重排，请求与快照同序；原槽不删。三图案例第2段起人物甲/人物乙/桥接帧保留，场景让位，详情列明。
7. 无首帧入口明确“手动首帧未投喂”，不再误说会转普通图；无空余视频入口只抽桥接帧、不截末尾视频。Take“本次请求”显示真实规格、未应用原因、参考快照与裁剪提示。离线批首拦截并提供“启动与连接设置”操作，普通警告汇总。详见 take-details.md。
8. 普通 info/ok 通知的操作按钮继承 pointer-events:none，导致撤销/查看不可点；已仅为操作按钮恢复点击，无全局层级调整，浏览器普通点击复验。

## 文件改动

| 文件 | 改动 |
| --- | --- |
| src/core/directorRecovery.ts（新增） | 纯恢复与批次占位清理 |
| src/core/directorQueue.ts | 活动认领/恢复/异常清理，配方准备，桥接容量和请求快照 |
| src/core/directorRefs.ts | 图片上限、桥接优先、Picture 重排 |
| src/core/directorRecipes.ts、directorRecipeState.ts（新增） | 纯配方清理、模板加载守卫和写回 |
| src/core/directorPrecheck.ts | 清理前置、中文指引、准确参考提示 |
| src/core/directorRecipeSupport.ts、directorEngine.ts | H3 工作流真实能力共享识别 |
| src/core/studio/projectEmpty.ts（新增） | 保守空项目判定 |
| src/modules/director/DirectorStudio.tsx | 打开/切项目准备配方 |
| src/modules/director/RecipeManager.tsx | 复用核心清理和能力识别 |
| src/modules/director/BatchSwitches.tsx | 接力开关不再暗示必然含2秒视频 |
| src/modules/studio/StudioShell.tsx | 清理预演、归档和撤销 |
| src/modules/studio/scripts/ScriptLibraryStation.tsx | 首次导入复用空项目 |
| src/modules/studio/h3/H3Station.tsx | 请求详情、预检提醒和连接设置入口 |
| src/App.tsx | 必要范围外两行启动接线：避免重复恢复通知 |
| src/ui/Toasts.tsx | 必要范围外一处：操作按钮可点击，否则恢复/撤销入口不可用 |
| scripts/test-director-queue-recovery.mjs、test-director-reference-capacity.mjs（新增） | 原恢复/队列异常及参考容量回归 |
| scripts/test-ux-f-director-recipes.mjs、test-ux-f-empty-projects.mjs、test-ux-f-take-details.mjs、test-ux-f-walkthrough.mjs（新增） | 配方/清理/详情/预检/浏览器走查 |
| scripts/qa/ux-f-walkthrough.html、ux-f-walkthrough.tsx（新增） | 隔离真实组件宿主 |
| scripts/test-director-budget-freeze.mjs、test-director-apimart-frame-lifecycle.mjs、test-director-p1-timeline.mjs | 补新增纯函数和边界的测试桩，保留原断言 |
| docs/使用说明/导演台-ComfyUI拍片流程.md（新增） | 十段短剧操作清单和能力限制 |

未修改禁止的画布/背景文件、全局 store、Rust、services/comfy.ts、真实 ComfyUI 或真实项目数据。

## 验证

TEMP/TMP/TMPDIR 显式为本工作区 work/build-cache/ux-f/tmp，Vite 缓存在本目录，QA端口1800。

- npx tsc --noEmit：退出0，最终日志 tsc-final.log（仅 npm 既有 store-dir 警告）。
- 16条脚本：15通过，1条用户已指明的基线失败，逐条命令/退出码见 test-results.json，同名.log保存原输出。
- 5条 TypeScript 测试全部通过，见 ts-test-results.json 及同名日志：directorIsolation、videoSpec、specCapability、comfyVideoSpec、h3Bilingual。
- test-director-time-map 退出1：原测试替身缺少大量导出，见 test-director-time-map.log；未改该测试或为其改产品代码。
- test-director-p1-timeline 初次缺新增纯分类桩导出，补齐后38项全过；未删除原断言。
- 浏览器逐步记录 WALKTHROUGH.md，完整请求/提交/SHA核对/断言 walkthrough-results.json；三主题、窄窗口、详情、离线和清理确认截图在 screenshots/。
- git diff --check 通过。本轮不跑整套回归、Rust、GPU或原生程序，遵守 worker 范围。

## 建议修，需要 Claude 决定

| 现象 | 影响及建议 | 工作量 |
| --- | --- | --- |
| 新建导演节点仍立即持久化项目 | 首次导入空壳已修，但直接来源在禁止修改的 DirectorNode.tsx；建议下轮设计懒落盘，保留节点身份与撤销合同。 | 中 |
| 关闭重开/切项目丢本地进度 | Take/队列继续，重入锁有效；H3 busy/batchInfo 是组件状态。建议按项目订阅真实批次，恢复进度与按钮状态。 | 小至中 |
| 普通非冻结 Take 提交后离线标error | 原任务可能仍在跑。手动重跑是新建，不能当原结果恢复。建议所有 Take 保存 prompt ID/提交状态，未知先查询回收，避免重复。 | 中至大 |
| H3 主工位无并排 A/B | 可切换 Take，但没有接通 compare 状态的双监看入口，需产品决定。 | 中 |
| 浏览器资产不跨重载保存 | 资产库有意过滤 blob 路径，项目/Take/槽JSON恢复但媒体索引不保留。建议明确短时预览定位或统一持久化资产仓。 | 中至大 |
| 死配方清理后可能走已配置的远程默认 | 保留旧的无配方远程默认语义，UI远程计费仍须确认；本地拍片应明确选配方。是否禁用默认回落单独定案。 | 小至中 |

## 兼容、边界

旧成品和历史快照不重写，无快照旧 Take 不按今天设置补造实际值。清理仅归档确认过的空候选，可撤销。没有自动清理37个真实项目或约20个空项目。

四份真实工作流的模型/插件/动态分支、画质、实际15秒时长、原生媒体落盘和重启恢复、桌面 FCP7 XML/剪映草稿及第三方打开均未验证。替身验证请求编排与状态合同。操作清单逐条写明已验/未验。

## 最终走查与清理状态

node scripts/test-ux-f-walkthrough.mjs 退出0：16项通过、0失败，130次替身请求、13次替身提交、0页面异常。已独立检查三主题、900像素窄窗口、请求详情和清理确认截图。自建Vite和浏览器均已关闭。

最终关键复验：恢复、容量、原APIMart提交保护、预算顺序、Take详情和预检均退出0；最终 npx tsc --noEmit 退出0；git diff --check 退出0。完整已通过的测试命令21条（15条专项/既有脚本、5条TS测试、1条浏览器走查）；另有用户已指明的time-map基线失败1条。

缓存清理未执行：自动审批审核拒绝了删除本轮vite与tmp目录的PowerShell操作，仅返回 blocked by policy，未给更具体理由。没有换命令或工具绕过，两个目录保留，约16.1MiB（Vite 13,990,859字节、tmp 2,904,183字节）；释放空间0。截图、视频夹具、日志与JSON也全部保留。未动共享node_modules、主仓缓存、用户目录或用户进程。
