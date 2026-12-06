# ux-h 导演台第一步交付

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
