# 死配方与 H3 配方识别

## 根因与已修

- 原 pruneDeadRecipes 只在配方选择器或管理弹窗挂载时运行；其他工位打开旧项目或能力层直接执行时，旧引用仍存在。预检只检查找到的配方，孤儿 recipeId 被视为无配方。
- 清理分为 directorRecipes.ts 纯转换和 directorRecipeState.ts 模板加载守卫/写回。模板表未加载不清理，重复清理不写回。失效片段 recipeId 清空以继承有效项目默认，失效默认也清空；Take 历史快照保留。
- precheckBatch 先加载模板并清理，再收集范围；尚未选择模板的本地配方、无配方且无远程模型，在提交前阻止，并指明顶部生成配方/管理配方及设置里的模板导入位置。
- 另发现管理器将无视频/音频加载器当成文生图，导致仅有图片参考入口的 Ref2VA 被误判；模板直选也固定写 4 张容量并按名字判模式。两处现共用 directorRecipeForTemplate，识别 MiniMaxH3ReferenceToVideo，图片入口 3/4/5 如实计数，无视频/音频入口为0，无具名首尾帧入口不声明支持。H3 候选同时认实际节点，因此 YZ金鱼_作者原始工作流 这样的名称不会漏掉。

## 改动文件

- src/core/directorRecipes.ts：新纯清理及无配方中文指引。
- src/core/directorRecipeState.ts：新模板加载守卫、清理写回、信息提示。
- src/core/directorPrecheck.ts：清理前置及无执行入口阻断。
- src/core/directorRecipeSupport.ts：真实节点/入口构建配方共享函数。
- src/core/directorEngine.ts：只改模板建配方函数和 import 委托共享函数。
- src/modules/director/RecipeManager.tsx：旧清理 API 保持 re-export，H3 批量建配方复用共享函数。
- scripts/test-ux-f-director-recipes.mjs：7项专项测试。
- scripts/test-director-p1-timeline.mjs：只补共享函数带入的纯 isImageLoaderClass 替身导出。

## 验证

所有命令 TEMP/TMP/TMPDIR 均指向本工作区 work/build-cache/ux-f/tmp，无网络/模型/用户 AppData/原生程序调用。

| 命令 | 结果 | 退出码 |
| --- | --- | --- |
| node scripts/test-ux-f-director-recipes.mjs（修前） | 缺少核心清理/模板识别断言失败，确认捕捉缺口 | 1 |
| node scripts/test-ux-f-director-recipes.mjs（修后） | 7项全部通过；recipes-test/result.json | 0 |
| node --experimental-strip-types src/core/directorIsolation.test.ts | 隔离、锁、导入、规格、对白、接力、路由及语义全部通过 | 0 |
| node scripts/test-director-p1-timeline.mjs（初跑） | 现有服务桩缺 isImageLoaderClass 导出，未运行断言 | 1 |
| node scripts/test-director-p1-timeline.mjs（补桩后） | 38项全部通过 | 0 |
| git diff --check | 通过 | 0 |

最终 tsc、打开项目/runBatch 接线、三主题浏览器验收由父任务统一执行。未跑整套回归，任务指定基线 time-map 未修改。

## 兼容与待定

- 老无配方项目允许使用设置中的远程默认模型的设计保留；预检展示远程计费警告。无默认模型明确阻断。死默认清理后信息提示要求重新选择顶部生成方式。
- 若希望死本地默认清理后，即使配置远程默认也强制重新选择，需要持久化待选状态，涉及额外交互/数据设计，交主审决定。
- 不修改历史 Take/已成功资产/参考槽；新模板分类仅影响新建配方，既有有效配方的用户手改不自动覆盖。
- 没有读取用户四份真实工作流，使用等价受控结构验证分类/容量；真实 GPU/模型输出未验证。
