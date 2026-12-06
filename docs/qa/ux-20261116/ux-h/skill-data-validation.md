# ux-h Skill 数据与界面验收

只读来源：本工作区 `scripts/qa/fixtures/ux-h/` 两份 Skill（来自任务给定 skills-ref 副本）。未读取用户 AppData 或用户 Skill 源目录，未调用模型，未提交或推送。

## 改动

- `skillTypes.ts`：兼容单值 purpose，新增多值 purposes、声明式 validators、资料存储键及只读来源元数据。
- `skillPurpose.ts` / `skillData.ts`：无 store 的元数据推断和工厂；旧 store 工厂入口 re-export。
- `skillImport.ts` / `skillDirectory.ts`：文本参考导入、256KB 单文件/1MB 合计限制、文件夹候选、来源指纹/更新摘要、本地编辑保护。脚本只保留名称告警，目录导入测试断言从不调用脚本 readTextFile。
- `skillReferences.ts`：参考正文先独立持久化，索引只保存 storage key，执行前懒加载。安装 Promise 等待正文和主索引保存，保存失败 reject。
- `skillSystem.ts` / `skillEngine.ts`：Ref2VA 只选 ref-en，base 模式只选 base-en；未知任务预算内全带，记录未带原因和截取；兼容入口提示改绑而不替换。
- `studio/skillRoute.ts`：保持路由唯一入口，多职能选择、跨 Skill 总参考预算 32000 字符，prepareProjectSkillReferences；真实 MiniMaxH3 节点使无型号名配方仍命中本地套件。

## 命令与结果

均在本工作区，TEMP/TMP/TMPDIR 指向 `work/build-cache/ux-h/tmp`。

| 命令 | 退出码 | 结果 |
|---|---:|---|
| `node scripts/test-ux-h-skills.mjs` | 0 | 真实目录导入、脚本不读、正文独立存储/重载懒载、职能推断、来源更新/本地编辑冲突、单文件/合计上限、32k预算、Ref2VA选择、旧数据、兼容入口、YAML声明、真实store保存失败传播、中文模板名H3路由通过 |
| `node scripts/test-skill-filter.mjs` | 0 | 12 contexts 和分类计数通过 |
| `node scripts/test-agent-planning-skill-migration.mjs` | 0 | 19项通过 |
| `node scripts/test-agent-script-skill-migration.mjs` | 0 | 21项通过 |
| `node scripts/test-agent-skill-contracts.mjs` | 0 | 52项通过 |
| `npx tsc --noEmit` | 0 | 本子任务在并行收尾前的一次类型检查通过；整体最终由主线程确认 |
| `node scripts/test-ux-h-ui.mjs` | 0 | 7项通过，页面异常0；`ui-results.json` |

## 界面证据边界

实际组件 SkillManager、SkillBindingCard、H3FirstStepPanel、H3ValidationPanel；实际 Skill 导入/来源更新/套件绑定/纯校验逻辑。FS、dialog、persist 使用隔离内存替身，虚拟路径 `G:/fixture/skills`；未操作原生文件对话框。套件使用两条真实新增内置 Skill 与两份真实导入 Skill，不伪造职能。一条龙的按钮、规划预览、进度、结果和取消使用 UI 事件替身，不冒充真实模型/编排验收；真实编排测试由主线程及 authoring 子任务负责。

截图位于 `screenshots/`：skill-manager / skill-bindings / first-step / h3-validator 各有 light、dark、black、narrow；另有来源更新冲突、套件确认、分段预览、浏览器降级。管理器已加载实际 shell.css 卡片样式，三主题截图清除了临时 toast 遮挡。

未涵盖：真实桌面原生FS授权与文件对话框、真实对话模型效果、项目包导出/整包校验、workflow型 Skill 通用执行器。
