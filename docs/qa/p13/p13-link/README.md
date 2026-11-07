# P13-W4 立体图与平面图关联

根因：平面总稿只存 `planarSheet.sourceNodeId`；图片节点没有输入口，加载清洗也会删除指向普通图片的线。拆件面板按打开节点直接建立草稿，立体图的空草稿遮住了平面稿已有结果。

改法：平面稿显示输入口，生成完成、加载画布或打开面板时幂等补 `out → in` 溯源线，并写 `planarSheet.linked=true`。标记与线独立，删线保留关系，后续不再补线。首次加载产生迁移时也安排保存，避免等待用户编辑才落盘。

从立体图打开时先重定向到节点列表中最后生成的关联总稿，再挂载拆件视图，不初始化立体图的空草稿。草稿可选 `step` 记录②–⑤最近步骤；旧稿有结果回到③，有部件回到②。①允许选择已有总稿，使用原效果图再次生成。会话键包含画布 ID；同时复制来源和总稿时重映射关系，`newQuickElements` 继续创建独立草稿并解除发布/组装归属。

溯源线在 `orderedInEdges` 与运行链 DFS 中排除，避免带入原图或补跑原图生成；`collectUpstream`、参考图明细、提示词与编号共用原有路径。`wouldCycle` 和付费结果指纹函数逐字保留。

本轮恢复后的初次 tsc 退出 0；现有 12 项关联测试重新测得全部通过。增加“首次加载不编辑也保存标记”后，实测 12 PASS / 1 FAIL（等待保存超时）；补保存调用后 13/13 PASS，再加入组内总稿与额外参考图编号回归，最终 14/14 PASS，退出 0。证据 `initial-save-red.json`、`runtime.json`。基线源码也在本轮重新测过：`red.json` 为 2 PASS / 12 FAIL，退出 1，未使用上一轮报告代替复测。

| 测量项 | 基线或补线前 | 最终实测 |
| --- | --- | --- |
| 加载迁移的关系/保存标记 | 基线 0 条 / 0 个 | 2 条 / 2 个，已保存 |
| 再补线 | 初次新增 2 条 | 再次新增 0 条 |
| 手动删线后切板再打开 | 关系存在 | 仍删除，关系保留 |
| 从立体图打开 | 基线①，立体图草稿 0 件 | ③，平面稿 6 件 done / 6 件 ready |
| 立体图原草稿 | 夹具中的空草稿 | 序列化内容完全不变 |
| 平面稿下游参考图 | 补线前 1 张平面稿 | 仍为 1 张，提示词/明细/编号相同 |
| 组内总稿加额外参考图 | 补线前 2 张 | 仍为 2 张，顺序/明细/编号相同 |

实现没有新增时间阈值；沿用画布保存防抖 700ms。测试端口 1464，初始化冷编译最多等待 180 秒；业务等待保持 10 秒，首次加载保存验证等待 3 秒。

约束：不修改 `quickElementFingerprint`、`wouldCycle`，不发真实模型请求，不启动 MOMO，不改依赖，不提交推送。缓存及临时文件均在 `work/build-cache/p13-link`，QA 端口为 1464。

额外检查 `test-canvas-wire-apply.mjs` 原脚本退出 1，因历史 mock 缺导出导致 esbuild 的 19 处绑定失败；用 `git show 2f6083e` 保存的 8 个基线文件、相同依赖及原断言复跑也退出 1，错误集合一致。没有放宽或修改该脚本，见 `canvas-wire-baseline.json`。这项不计作验收通过。

旧测试适配：`test-planar-step-runtime.mjs` 的三处“关闭后从效果图重开”原来直接等①尺寸输入框。P13 明确要求进入关联总稿的当前步骤，因此改为重开后点击①再检查；GPT 宽高恢复、OpenAI Banana 档位恢复、64 倍数/1K/比例恢复的原断言全部保留。首次运行在第 7 项等待尺寸框超时，记录留在任务缓存，未调整时间或尺寸标准。

| 检查 | 结果 / 退出码 |
| --- | --- |
| `test-parts-planar-link-runtime.mjs` | 14/14，0 |
| `test-quick-elements-runtime.mjs` | 主体 67 项及其文字/矢量、SVG、总稿文字、TIF、识图子脚本，0 |
| `test-parts-popover-runtime.mjs` | 27/27，0 |
| `test-parts-selection-runtime.mjs` | 34/34，0；484 帧 P95 9.1ms，阈值仍为 16ms |
| `test-planar-step-runtime.mjs` | 14/14，0；只增加上述三处进入①的操作 |
| `test-flow-edge-drag-runtime.mjs` | 36 项检查，0 |
| `test-runner-nested-groups.mjs` | 4/4，0 |
| `test-scene-runner.mjs` | 直连/组内输入、实际请求及失效来源检查，0 |
| `test-comfy-input-map.mjs` | 12/12，0 |
| 防环/付费指纹源码对照 | 2/2，0，见 `source-invariants.json` |
| `node node_modules/typescript/bin/tsc --noEmit` | 最终独立检查退出 0 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p13-link/dist` | 前置 tsc 与 Vite 均 0，Vite 23.06 秒 |

框选脚本首轮在隔离页初始化时出现 `Cannot read properties of null (reading 'useRef')`，0 项执行，退出 1；保留日志后以相同原脚本、相同缓存复跑通过，未改该脚本或断言。一次类型检查发现 `PopSelect.triggerIcon` 需要布尔值，已按组件定义修正；最终关联脚本和 build 都对修正后的源码重新验证。

原回归输出和完整日志均留在 `work/build-cache/p13-link/`；快速拆件、连线拖动、嵌套收集三个脚本的缓存/输出路径在临时副本中移入本任务缓存，未改断言，适配完整性记录在 `summary.json`。三主题关键截图留在本目录，总证据约 1.1MB。build 的既有混合静态/动态导入与大 chunk 警告保留，未修改构建标准。没有原生 MOMO/Photoshop GUI、真实生成、真实 OCR/LaMa 验收。

改动文件：

- `src/core/planarSheet.ts`、`src/core/stores/boardStore.ts`、`src/core/quickElements.ts`、`src/core/types.ts`、`src/core/runner.ts`。
- `src/modules/canvas/QuickElementsPanel.tsx`、`src/modules/canvas/parts/PlanarStep.tsx`、`src/modules/canvas/nodes/ImageNode.tsx`。
- 新增 `scripts/test-parts-planar-link-runtime.mjs`，适配 `scripts/test-planar-step-runtime.mjs`，本证据目录。

未提交或推送。Git 暂存查看命令因工作树 Git 索引目录不在可写范围而被拒绝，之后只读查看 `git diff 2f6083e`，没有改写索引或绕过权限。
