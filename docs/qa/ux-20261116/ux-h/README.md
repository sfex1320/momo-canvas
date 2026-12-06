# ux-h 导演台第一步交付

> 2026-11-16 ux-h-fix1 界面返工已完成；本次截图与验收以下方「ux-h-fix1 界面返工验收」及 screenshots-fix1 为准，旧 screenshots 不再作为界面验收依据。

本轮完成 Skill 完整导入、参考资料懒载、来源更新、H3 套件、双语分段流程及七类单段校验。未提交或推送，未启动用户软件、ComfyUI 或真实模型，未读写用户 AppData 或用户 Skill 源目录。只用本工作区和只读 skills-ref 副本。

## 改动与兼容

- Skill 文件夹/一级上级目录可勾选导入，确认职能与适用位置；purposes 多值兼容旧 purpose。参考正文独立保存，执行前懒载，主索引不含参考正文；旧的仅文件名数据照常打开并说明缺失资料。
- 参考文本单文件256KiB、单Skill合计1MiB；ZIP另限20MiB压缩输入、100条目，文本流限量，不展开脚本和二进制，并检查JSZip规范化前的原始路径。
- 打开管理器或手动检查时比对来源指纹，不常驻监视；更新预览字数与参考增删，MOMO本地修改需要明确覆盖确认。
- 跨Skill参考预算32000字符（英文通常约8k token，给故事、历史和输出留余量）。Ref2VA只带ref-en.txt，Base只带base-en.txt；未带和截取原因可回查。兼容入口提示改绑真源，不自动替换。
- 四环节绑定卡和确认后套用H3套件；两条用户Skill配合内置写作与声明式校验。真实H3节点使无型号名的中文配方也能正确路由。
- 故事规划先预览/调整/采用；逐段精读、英文、中文、校验，错误仅自动纠正一次。支持所选段、三锁、失败保留、真实流式取消和拒绝迟到写回。
- 七个纯校验器及项目开关、Skill必需声明、未知名称提醒；复用官方判断、双语对白与画面正文规则。Base三段和Ref2VA六段按模式校验，参考槽复用桥接帧和容量裁剪。
- H3检查器常驻结果、行定位和修正单条；批量预检允许继续或跳过错误段。修订记录保存Skill名称、版本、正文/参考指纹及资料使用详情。
- 新界面与内置Skill正文按需加载。最终主包1,916,636字节，比ux-g的1,932,290减少15,654字节，距离2,000,000门槛余83,364字节。
- SKILL_CONTEXTS未新增；旧Skill/绑定/项目/旧秒格式保留，新校验不自行改旧稿；15秒或旧时间写法可能收到提示。

## 主要文件

- src/core/skillArchive.ts、skillBuiltins.ts、skillData.ts、skillDirectory.ts、skillFingerprint.ts、skillPurpose.ts、skillReferences.ts、skillSystem.ts：安全导入、内置正文懒载、元数据、来源更新和参考预算。
- src/core/skillEngine.ts、skillImport.ts、skillTypes.ts、stores/skillStore.ts：兼容接线与独立持久化。
- src/core/studio/h3Chat.ts、h3FirstStep.ts、h3FirstStepCore.ts、h3SkillKit.ts、h3Validation.ts、h3ValidatorSettings.ts、h3Official.ts、validators/index.ts：第一步编排、取消、套件和插件。
- directorEngine.ts拆分/精读/精炼部分，studio/h3Authoring.ts、h3AuthoringCore.ts、h3Bilingual.ts、skillRoute.ts：复用原链、参考加载及修订追踪。
- SkillManager.tsx、SkillDirectoryTools.tsx；studio新增H3SuiteOffer、H3FirstStepPanel、H3ValidationPanel及原工位接线：管理、绑定、流程和检查界面。
- scripts/test-ux-h-*.mjs、scripts/qa/ux-h-ui.*、scripts/qa/fixtures/ux-h*/：行为、真实适配器与界面替身测试。
- scripts/test-director-p1-timeline.mjs只补新增边界桩，保留原38项断言。run-task-coverage.json按AST增加22项计数，既有条目无删除并保留归属。
- docs/使用说明/导演台-ComfyUI拍片流程.md、Skill文件夹与H3套件.md：操作与边界说明。

完整逐文件清单见changed-files.json，源文件SHA-256见verified-sources.json。

## 验证命令与最终结果

全部TEMP/TMP/TMPDIR在本轮G盘tmp。主线程独立检查diff、关键核心测试、UI、类型和生产构建；未运行整套回归。

| 命令 | 退出码 | 证据/范围 |
| --- | ---: | --- |
| npx tsc --noEmit | 0 | tsc.log |
| node scripts/test-ux-h-skills.mjs | 0 | 真实目录、来源冲突、正文持久化/懒载、预算、路由；root-checks/skills |
| node scripts/test-ux-h-archive.mjs | 0 | 不读取脚本/二进制、流上限及原始路径；root-checks/archive |
| node --experimental-strip-types scripts/test-ux-h-validators.mjs | 0 | 七规则正反例、官方正例、Base、开关声明；root-checks/validators |
| node --experimental-strip-types scripts/test-ux-h-first-step.mjs | 0 | 套件、一次纠正、取消、锁、失败保留；root-checks/first-step |
| node scripts/test-ux-h-first-step-adapter.mjs | 0 | 12组真实编排/精炼/中文适配器，chat/store边界替身；adapter-test/result.json |
| node scripts/test-ux-h-validation-adapter.mjs | 0 | 8组真实槽位/桥接/规格/模式组装；root-checks/validation-adapter |
| node scripts/test-ux-h-ui.mjs | 0 | 7项，页面异常0，20张截图；ui-results.json |
| node --experimental-strip-types src/core/studio/h3Bilingual.test.ts | 0 | 双语旧行为；root-checks/bilingual |
| node --experimental-strip-types scripts/qa/h3Authoring.test.ts | 0 | 13项原合同；root-checks/author-contract |
| node --experimental-strip-types src/core/directorIsolation.test.ts | 0 | director-isolation.log |
| node scripts/test-skill-filter.mjs | 0 | skill-filter.log |
| node scripts/test-agent-planning-skill-migration.mjs | 0 | 19项；planning-migration.log |
| node scripts/test-agent-script-skill-migration.mjs | 0 | 21项；script-migration.log |
| node scripts/test-agent-skill-contracts.mjs | 0 | 52项；skill-contracts.log |
| node scripts/test-agent-director-bridge.mjs | 0 | validators-evidence.md |
| node scripts/test-director-p1-timeline.mjs | 0 | 38项；timeline-final.log |
| node scripts/test-b3-ui.mjs | 0 | existing-tests/b3-ui |
| node scripts/test-ux-f-director-recipes.mjs | 0 | 7项；existing-tests/ux-f-recipes |
| node scripts/test-director-prompt-review.mjs | 0 | 29项、真实模型调用0；existing-tests/prompt-review |
| node scripts/test-capability-meta.mjs | 0 | root-checks/capability-meta |
| node scripts/test-run-task-coverage.mjs | 0 | 2231异步入口/284标记，coverage-test.log |
| node work/build-cache/ux-h/build.mjs | 0 | 原Vite配置、runner加载、hidden sourcemap；build.log |
| node scripts/test-p18-w4-bundle.mjs（指定本轮产物） | 0 | 主包1,916,636，字节归属/产物核对；bundle-test.log |
| 新UI和内置正文静态依赖核对 | 0 | 五入口均不在主包；lazy-entry-verification.json |
| git diff --check | 0 | 无新增空白错误，只有Git换行提示 |

初期新增接口/类型、旧测试桩和sourcemap trailer问题已修正并重验。默认Vite配置加载曾尝试写共享node_modules/.vite-temp而失败；最终用runner避免共享目录写入。现有npm store-dir、CJS import.meta与chunk大小提示不是失败。

额外诊断 node scripts/test-director-time-map.mjs 退出1：74条esbuild替身缺导出。用git show HEAD只读替换513个源码重建同一原测试，基线也退出1且74条错误集合完全相同，无本轮新增错误。见existing-tests/time-map-baseline/comparison.json与完整日志；未扩大修改这项无关测试。

## 界面与真实验证边界

screenshots中的skill-manager、skill-bindings、first-step、h3-validator各有light/dark/black/narrow，另有来源冲突、套件确认、分段审阅和浏览器降级。主线程已独立看图检查。

真实目录导入/参考正文/路由/注册表/编排与现有精炼中文链在隔离替身宿主中验证。UI的原生FS/dialog/persist是内存替身，仅虚拟G:/fixture/skills；一条龙UI动作是替身，真实编排另由适配器测试覆盖。未操作原生文件选择框，未调用真实模型，未验证真实写作质量、语义翻译、参考遵循度和ComfyUI文戏/动作戏出片，需用户实际试用。

元数据校验不读取图片字节，磁盘可读性继续由现有生成预检核对。官方通用Ref2VA正例没有完整项目时间区间，官方例测试仅关闭timeline，其余规则通过；另有符合完整时间合同的自造正例。Python脚本将Audio句中对既有Subject的引用误计重复定义，本实现按每行实际定义处理，避免误拒官方例。

未做：项目包导出与整包校验（manifest/清单/哈希/物理媒体/资产册/跨段首尾一致性）、workflow型Skill通用执行器、模型投喂与初剪改造。

## 产物清理

按项目要求，验收通过后保留日志、JSON、截图和脚本，清理本轮dist、Vite/Node临时缓存及生成的测试bundle。清理记录见cleanup.json；源码夹具和共享node_modules不动。生产包测试在清理前对实际产物通过，重新运行包测试前需先执行build.mjs。

## 清理状态

证据已先保存到 docs/qa/ux-h。本轮清理构建、Vite缓存、临时编译模块的命令被自动执行策略在启动前拒绝（blocked by policy，未提供细分原因）。没有删除任何路径，也没有改用其他命令绕过。产物保留在本工作区，释放空间为0；实际保留字节见cleanup.json。共享依赖和用户文件未变。


## ux-h-fix1 界面返工验收（2026-11-16）

在 ux-h 全部已有未提交改动之上，仅调整界面、样式与测试宿主。核心数据结构、七类规则、执行/纠正/取消链路、项目保存格式均未改；没有提交、推送、调用外部编码服务、付费模型或用户应用。步骤回看与进度快照只保存在组件本地展示状态。

### 按文件改动

| 文件 | 本次调整 |
| --- | --- |
| src/modules/studio/h3/H3ValidationPanel.tsx | 沿用 st-group 折叠与 skill-ctx 勾选；错误/提醒/通过使用 IcClose/IcWarn/IcCheck 和语义色；规则名、行号、说明与修正/定位操作合并为紧凑行，结果限高内滚；全过仅一行摘要；参考详情与插件说明进入 InfoTip。 |
| src/modules/studio/scripts/H3FirstStepPanel.tsx | 四步条、当前步骤高亮、完成/错误图标、已完成步骤回看；各步保留进度和取消/失败原因，已有片段可回看规划；段清单复用 skill-ctx，时长用 NumberInput；目标配方继续复用带图标与 triggerIcon 的 RecipeSelect/PopSelect。 |
| src/modules/studio/shared/H3SuiteOffer.tsx | 套件确认改为四环节紧凑清单，编号与状态图标、单句灰字说明。 |
| src/modules/studio/shared/SkillBindingCard.tsx | 环节选择与已绑定列表统一排布；清除内联样式；启停/布尔变量复用 skill-ctx，窄栏下拉和字段可换行。 |
| src/modules/skills/SkillDirectoryTools.tsx | 文件夹清单复用勾选样式；来源状态与操作紧凑排列；冲突摘要使用主题样式与提醒图标。 |
| src/modules/skills/SkillManager.tsx | 仅整理本轮新增导入确认、职能/适用位置勾选与参考/兼容提示；警告改用图标。保留已有主体界面与导入确认行为。 |
| src/modules/studio/studio.css | 新面板样式集中在现有模块样式文件；字号/间距/颜色使用主题令牌；容器查询支持检查器窄栏。 |
| src/modules/shell/shell.css | Skill 导入/来源/职能新增样式沿用该文件既有 skill-ctx 体系，使用主题令牌。 |
| scripts/qa/ux-h-ui.tsx | 宿主显式加载 theme/base/shell/settings/director/studio 真实样式，使用 director-studio studio3 根类，增加真实校验全过夹具接口。 |
| scripts/qa/ux-h-ui.css | 仅负责测试宿主外壳排布，产品控件来自正式样式。 |
| scripts/qa/ux-h-ui-firststep.ts | 仅测试边界：可暂停写作截图、返回成功结果与真实七规则可通过的英文稿，不改生产执行逻辑。 |
| scripts/test-ux-h-ui.mjs | 保留原行为断言并适配选择器；补真实样式、步骤回看、全过、布局边界与320px检查器检查，输出完整截图矩阵。 |
| work/build-cache/ux-h/README.md | 本节交付与验收记录。源码哈希及检查结果另存 verified-fix1.json。 |

五个主要面板未保留内联 style、原生 details/summary/checkbox 或文字符号状态图标。SkillManager 旧主体内联样式不在本次返工范围，其新增部分已整理。AskCard 层级480、PopLayer最低640、InfoTip最低2200，均高于导演台450；未引入新的原生 select。

### 最终验证

全部命令的 TEMP/TMP/TMPDIR 均显式指向本工作区 work/build-cache/ux-h/tmp；npm 本次缓存也在 work/build-cache/ux-h/npm-cache。使用现有只读依赖与 bundled Node；未安装依赖，未跑整套回归。

| 命令 | 退出码 | 结果/证据 |
| --- | ---: | --- |
| npx tsc --noEmit | 0 | tsc-fix1.log；仅既有 npm store-dir 提示。 |
| node --experimental-strip-types scripts/test-ux-h-skills.mjs | 0 | fix1-checks/test-ux-h-skills.log |
| node --experimental-strip-types scripts/test-ux-h-archive.mjs | 0 | fix1-checks/test-ux-h-archive.log |
| node --experimental-strip-types scripts/test-ux-h-validators.mjs | 0 | 七类规则不变；fix1-checks/test-ux-h-validators.log |
| node --experimental-strip-types scripts/test-ux-h-first-step.mjs | 0 | 一次纠正/取消/锁/失败保留；fix1-checks/test-ux-h-first-step.log |
| node --experimental-strip-types scripts/test-ux-h-first-step-adapter.mjs | 0 | 真实编排适配器；fix1-checks/test-ux-h-first-step-adapter.log |
| node --experimental-strip-types scripts/test-ux-h-validation-adapter.mjs | 0 | 8组真实组装；fix1-checks/test-ux-h-validation-adapter.log |
| node scripts/test-ux-h-ui.mjs | 0 | 最终冻结版本9/9通过、页面异常0、23.556秒；ui-fix1.log / ui-results-fix1.json / ui-fix1-timing.json。 |
| node --experimental-strip-types scripts/test-skill-filter.mjs | 0 | SkillManager按AST提取的相关现有测试；fix1-checks/test-skill-filter.log。 |
| node work/build-cache/ux-h/build.mjs | 0 | 原Vite配置、configLoader runner；build-fix1.log。 |
| node scripts/test-p18-w4-bundle.mjs | 0 | MOMO_QA_DIST=work/build-cache/ux-h/dist，MOMO_QA_BUNDLE_REPORT=work/build-cache/ux-h/production-bundle.json；主包1,916,639字节，门槛2,000,000、余83,361字节；实际产物与字节归属核对通过，bundle-fix1.log。 |
| git diff --check | 0 | diff-check-fix1.log；仅换行提示。 |

本次没有未解决的新失败。初轮UI发现新增确认卡的 InfoTip 被自动聚焦后遮挡覆盖按钮，已移除该处多余提示并重验取消保留/明确覆盖；初轮截图主题切换过渡已在截图前等待稳定。原README登记的无关 time-map 基线失败本次未执行、未改变。

### 截图与范围

screenshots-fix1 共50张：12种状态各light/dark/black/680×820窄窗（48张），另浏览器降级1张、320px检查器1张。

- skill-import-list：文件夹导入清单；skill-manager：来源同步后的管理器；skill-source-updated：来源有更新；skill-source-conflict：本地修改冲突确认。
- skill-bindings：绑定卡四环节；h3-suite-confirm：套件确认。
- first-step-plan-review / first-step-writing / first-step-validation-error / first-step-pass：规划审阅、写作中、校验有错、全部通过。
- h3-validator-error / h3-validator-pass：检查器有错与全过；h3-validator-inspector-320：真实窄检查器布局。

所有矩阵截图使用真实样式；布局断言覆盖页面/面板横向溢出与对话框屏内边界。320px检查器内宽318px、正文可用271px，操作未挤出容器，列表限高256px内滚。Codex已直接查看导入清单、三主题步骤状态、冲突/套件确认、窄窗与320px检查器等关键截图。

UI宿主的原生目录、存储和一条龙事件仍为离线替身，真实编排另由适配器测试覆盖；未验证真实模型写作质量、原生桌面文件选择或ComfyUI出片。本次无旧画布/旧节点数据迁移，旧Skill、绑定和项目读取方式不变。

本次构建/缓存/临时文件仍位于本工作区G盘目录，可供复核；沿用上轮清理被策略拒绝的记录，未换工具或命令重试该清理。没有清理任何已有夹具、用户文件或共享依赖。
