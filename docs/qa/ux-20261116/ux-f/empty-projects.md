# 空项目排查与修复

本记录依据工作区源码和隔离测试；未读取用户 AppData，不能据此逐项归因用户现存的约 20 个空项目。

## 来源

- DirectorNode.tsx:39：节点挂载且 data.projectId 为空时立即 createProject，因此新建导演节点、未写内容也会持久化未命名项目。同一节点重复打开不会持续新建，directorStore.createProject 已按 nodeId+boardId 幂等。该画布文件禁止修改，本轮保留。
- directorStore.ts:142：3.4 以前同一 nodeId 非幂等创建曾积累项目，现有加载迁移会归档重复项。本轮不改旧迁移。
- 已修可复现来源：ScriptLibraryStation.ingestIntoNewProject 原来在严格空白节点项目首次导入时也总是另建独立项目并搬走剧本，留下原空壳。现判断确认前的当前项目，严格空白且素材已加载时复用原 ID/nodeId/boardId/创建时间。已有内容、已命名、素材未加载或在途任务时保持独立新建。
- 项目切换器没有新建操作；导入确认卡取消只关闭卡片、不建项目。拖入脚本确定性直录写入当前项目。

## 清理

项目切换下拉新增“清理空项目…”。AskCard 列候选数量和逐个项目标识，保留当前项目作为继续编辑入口，不自动删除。
严格判定要求：默认名称，无片段/场景、正文/剧本库、人物/素材定义/参考槽、绑定、配方、时间线/音轨/字幕、生成/审阅/交付记录、提案/会话、规则内容和历史包。资产库/回收站仍有项目归属或镜像记录时保留；素材未加载、在途任务时不清理。
确认时重新核对，只归档用户看过且此刻仍为空的候选；确认期间写入内容或开始任务的项目保留，确认后新出现的空项目不受影响。走 archiveProject，成功提示可“撤销清理”；重复撤销不会重复插入。

## 文件与验证

- src/core/studio/projectEmpty.ts：无 store 依赖的保守空白判定。
- src/modules/studio/StudioShell.tsx：ProjectSwitcher 清理入口、AskCard、归档与撤销。
- src/modules/studio/scripts/ScriptLibraryStation.tsx：首次导入复用严格空白当前项目。
- scripts/test-ux-f-empty-projects.mjs：AST 提取真实导入/清理回调执行，隔离持久化/UI宿主，真实纯判定。

命令进程 TEMP/TMP/TMPDIR 显式为本工作区 work/build-cache/ux-f/tmp。
- 修改前 node scripts/test-ux-f-empty-projects.mjs：退出 1，复现空白导入仍新建 1 项而期望 0。
- 最终 node scripts/test-ux-f-empty-projects.mjs：退出 0；空白判定、回收站/在途/未加载保护、已有故事隔离、确认时复核、归档、重复撤销通过。
- npx tsc --noEmit：退出 0，只有 npm 既有 store-dir 配置警告。
- git diff --check -- 四个变更文件：退出 0。
- 搜索引用 StudioShell/ScriptLibraryStation/projectDisplay 的既有测试：只有本次新增测试。未跑整套回归。

未修改画布与全局 store，既有项目数据保留。三主题/窄窗口截图由主任务统一采集。
