# 手动计划、手绘蒙版与连续补齐补修 · 2026-09-28

本轮按用户“补齐功能，UI 不要乱”的要求，沿用现有四步海报面板及蒙版弹窗。未新增工作台、节点类型、模型或源工作流副本。

## 原因与修复

- **手动建立计划没有可见反馈**：旧入口写入四个默认图层后仍全部折叠，原图没有范围框；再次点击还会覆盖已有名称与范围。现在立即选中、展开主体，在原图显示可移动、四角缩放的范围框；数值使用原图 X/Y/宽/高像素。没有文字时仅建立主体与干净背景，有已校对文案才添加原文字层。已有计划只进入编辑，不覆盖内容。
- **失败识别重试被缓存吞掉**：整轮缓存曾同时复用失败结果。现在只缓存成功候选，点击重试仅请求失败或新选择的模型；混合成功/失败时，可在结果详情里明确重新识别全部。失败/无可用模型时展开换模型与错误详情，并就近提供手动规划入口。已有人工校准不自动被识别报告替换，需要点击采用候选计划。
- **只有标记后计算，没有直接改 Alpha**：原精细蒙版弹窗新增“直接手绘”，复用保留笔、删除笔及大小滑块；删除清 Alpha，保留恢复原可用像素的 Alpha，RGB 不变。右侧即时预览，使用现有主题棋盘衬底，确认应用后才进入候选保存流程。此模式无需 Python、下载模型或生成请求。
- **显式修补模型丢失会转默认服务**：现在在提交前阻断失效的显式模型，要求重新选择。识别模型同样不静默切换服务。
- **基底加载期间取消仍可能提交生成**：在图像及蒙版加载后、生成提交前补取消检查。

连续补齐已有版本链保留：可选择正式图层、当前候选或历史版本，修改提示词/切换模型后继续生成；只有确认采用才替换正式图层。新增测试证明第二轮使用第一轮候选的像素及本轮配置，失败/取消保留上一候选。

## 操作

1. 拆分元素 → 拆分设置与手动规划 → 手动建立计划，在原图调整框，填写元素名称、类别与描述。需要多件元素时点击添加图层；背景保持完整原图。
2. 有识别报告的草稿，调整完范围与归属后重新勾选人工核对，再开始拆分。改变计划会使旧核对失效。
3. 检查补齐 → 选择图层 → 补齐或修改此层 → 精修前景蒙版 → 直接手绘，使用删除笔/保留笔并应用。应用作为候选，审阅后再确认采用。
4. 在编辑基底选择“当前候选 · 继续修改”或历史版本，修改要求及模型，生成下一候选。

## 证据

- `red-ui-result.json`：修前 7 项失败，包含所有计划折叠、原图无框、旧计划被覆盖；`before-*.png` 保留修前截图。
- `manual-ui-result.json`：138 项浏览器回归通过，运行错误及外部请求均为零。
- `after-empty.png`、`after-existing.png`、`after-failed.png`：计划展开、已有计划保留与失败回退。
- `manual-alpha-erased.png`：直接手绘局部 Alpha 清零，棋盘衬底显示透明区域。测试另核验保留笔恢复原 RGBA，同一范围恢复后整幅像素与基底一致。
- `continuous-candidate.png`：现有候选与历史版本的编辑入口。

根目录执行以下检查均通过：

```powershell
node scripts/test-poster-manual-plan.mjs
node scripts/test-manual-alpha.mjs
node scripts/test-precision-manual.mjs
node scripts/test-poster-recognition.mjs
node scripts/test-poster-recognition-controls.mjs
node scripts/test-poster-planner.mjs
node scripts/test-poster-pipeline.mjs
node scripts/test-poster-repair-versions.mjs
node scripts/test-poster-contract.mjs
node scripts/qa/poster-manual-flow.mjs
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
node scripts/test-poster-model-repair.mjs
node scripts/qa/poster-flow.mjs
pnpm build
```

浏览器回归调用真实 React 面板的开发隔离夹具；夹具屏蔽模型、用户草稿落库及导出。蒙版 Alpha、恢复、应用返回已检查，候选记录与连续输入另由服务管线回归覆盖。模型修补测试通过本地 Canvas 与隔离服务核验输入像素，不是新模型实图质量验收。构建含类型检查，仍有现有分包体积/混合导入提示。

## 能力边界

手动范围是定位线索，并非最终蒙版；SAM/CPU 拆分及背景补齐仍依赖各自已有环境。直接手绘只能恢复本次源图中原有的可用像素，不能生成已缺失内容。未操作原生桌面 GUI 或 Photoshop，未新增真实模型出图，不宣称自动拆层边缘、文字正确率或补齐视觉质量通过。
