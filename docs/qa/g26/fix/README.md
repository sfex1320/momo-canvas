# GPT Image 2.6 真实验证问题修复

工作区 `G:/Project/momo-wt/g26-fix`，基线 `42410a03`。全部修改由当前 Codex 在本工作区完成；没有并行 worker、外部编码服务、真实模型调用、Rust 修改、提交或推送。临时文件与构建缓存位于 `work/build-cache/g26-fix/`，QA 监听只使用 2840–2859。

## 修改内容与文件

- SVG：`src/core/types.ts`、`gptImageOptions.ts`、`services/imageGen.ts`、`runner.ts` 增加作者模型/推理强度、请求过滤、资产与历史快照；有参考图时在上传/提交前拒绝。作者模型未填时不发送 `svg`，填入时只在 SVG generations 发送。两条真实 400 保留 code/param 与原始说明，补充可操作中文。
- GIF：同一核心链路增加 `gifSize`，缺省与显式自动均发送 `size: auto`，绕过静态尺寸与首图尺寸解析；`inherit` 使用节点尺寸。时长限制为 20–2000ms，继续按 10ms 取整。
- 透明诊断：`src/core/imageAlpha.ts` 增加可选阈值，默认 255 不变；已搜索所有产品调用方，只有 `runner.ts` 的生成诊断调用，显式改为 250。兼容测试继续验证默认规则。
- 标注：`src/core/maskCanvas.ts` 仅描外轮廓，红色完全不透明，内部透明；通过外部连通区域识别外缘，不描圈画内部孔洞。线宽为 `max(4px, 长边×0.6%)`；`paidImageEditCore.ts` 同步修改提示词。
- 界面：`src/ui/GptImage26Controls.tsx`、`gptImage26Controls.css`、`src/modules/canvas/GenConfigPanel.tsx`、`GenPromptBar.tsx`、`NodeEditMenu.tsx` 增加 SVG/GIF 参数、图标、费用说明、参考图禁用原因与圈画提示；GIF 三列控件经过列边界检查。`src/core/stores/genPrefStore.ts` 登记作者模型、推理强度及单帧尺寸的记忆键。
- 测试：扩展 `scripts/test-gpt-image-26.mjs`、`test-gpt-image-26-runner.mjs`、`test-gpt-image-26-markup.mjs`、`test-g26-gen-ui.mjs`、`test-g26-edit-ui.mjs`。
- 说明：更新 `docs/使用说明/GPT Image 2.6.md`。

参数约束依据本次任务要求及 [OpenAI 图片指南](https://developers.openai.com/api/docs/guides/image-generation?generate-images-api=responses)。没有把 gpt-6-astra 加入默认或推荐选项。

## 透明 PNG 实测

夹具：`work/build-cache/g26-fix/real/g26-transparent.png`，1024×1024。真实浏览器独立逐像素统计与产品采样结果：

| 统计 | 比例 |
| --- | ---: |
| 原诊断 Alpha < 255 | 100.0000% |
| 完全透明 Alpha = 0 | 44.1016% |
| 全尺寸 Alpha < 250，含半透明边缘 | 45.7968% |
| 修复后 512 长边采样诊断 | 45.8244% |

任务中的「约 44%」对应完全透明像素。按指定的 `<250` 规则，诊断应包含半透明边缘，因此正确结果约 45.8%；没有为该样本改阈值。采样与全尺寸独立统计相差 0.0277 个百分点，小于测试要求的 0.1 个百分点。

## 验收

16 项相关测试均执行，最终退出码均为 0。汇总、命令和原始日志见 `summary.json` 与 `logs/`。

| 命令（均为 `node scripts/…`） | 退出码 |
| --- | ---: |
| test-gpt-image-26.mjs | 0 |
| test-gpt-image-26-assets.mjs | 0 |
| test-gpt-image-26-inputs.mjs | 0 |
| test-gpt-image-26-markup.mjs | 0 |
| test-gpt-image-26-runner.mjs | 0 |
| test-gpt-image-26-vector-inputs.mjs | 0 |
| test-gpt-image-26-vision.mjs | 0 |
| test-g26-gen-ui.mjs | 0 |
| test-g26-edit-ui.mjs | 0 |
| test-g26-media-ui.mjs | 0 |
| test-image-upload.mjs | 0 |
| test-parts-cross-origin.mjs | 0 |
| test-run-task-coverage.mjs | 0 |
| test-scene-runner.mjs | 0 |
| test-canvas-task-runner.mjs | 0 |
| test-image-request-compat.mjs（补充默认 Alpha 与旧请求兼容） | 0 |

`test-run-task-coverage` 核对 2066 个异步入口、267 个长任务标记/账本、34 个 beginTask 和 8 类重开映射；本轮没有新增异步产品入口，不需要改登记清单。

| 最终检查 | 退出码 | 结果 |
| --- | ---: | --- |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 全速；578 通过、0 失败、185 不支持静态预检、93 部分覆盖，638.096 秒 |
| `npx tsc --noEmit` | 0 | 无类型错误 |
| `npm run build -- --configLoader runner --outDir work/build-cache/g26-fix/dist` | 0 | 前端构建成功；Vite 20.65 秒 |
| `git diff --check` | 0 | 无空白错误 |

预检的 93 项部分覆盖包含在其通过分类中，不能与 578 相加；预检只编译测试，不等于整套业务回归通过。完整报告见 `bundle-summary.json`。构建保留了大于 500kB 的分包提示及 npm 对现有 `store-dir` 环境配置的提示，没有为消除提示修改构建配置或放宽门槛。

## 断言变更与复现记录

1. GIF 原精确 JSON 断言中的 `size:1024x1024` 改为 `size:auto`，这是默认行为的有意调整。另测 generations 与 edits 的缺省/显式自动/沿用，共六种组合，并核对实际请求尺寸诊断；静态图片与旧型号仍逐字节比较原协议快照。
2. GIF 时长从只有下限改成双边界；新增 2001ms 零提交拒绝与 2000ms 合法断言，保留小于 20、NaN、Infinity 等拒绝项。
3. 原 markup「内部全不透明」断言改成「内部透明、外轮廓不透明红色、轮廓紧贴真实边界」。夹具改成偏右的不对称选区以捕获镜像；逐像素检查外部、内部与颜色，并检查闭合圈画不描内缘、1000px 长边时线宽确为 6px。仍检查同尺寸、空标注/全覆盖拒绝及原蒙版路径不变。
4. 透明 PNG 的新增初版测试曾直接按文字描述断言 43%–45%，实测失败；随后独立测得完全透明 44.1016%、`<250` 为 45.7968%。最终断言验证完全透明约 44%，并要求产品诊断与全尺寸 `<250` 独立统计误差 <0.1 个百分点，另外用 249/250/254/255 四像素严格核对阈值。没有放宽既有产品断言。
5. 编辑 UI 原提示文字断言更新为用户指定的「在要改的东西周围圈一圈，模型按圈出的位置修改」，保留真实控件、写入通道及状态可见性检查。
6. 参数 UI 增加 SVG 预设/自定义/清空、全部选项图标、推理强度、上次参数、新旧协议切换、上游图/固定参考图禁用与断开恢复、GIF 单帧尺寸/2000 上限、三主题与窄窗口检查。新增每列控件边界断言，防止下拉越列遮挡。
7. 新录制测试先在旧实现上得到失败（见 `red-results.json`）：默认尺寸、作者对象、SVG 参考图、中文错误、2001ms、轮廓均能复现。新增的自动 GIF 绕过静态尺寸解析用例也先失败，再修复。期间仅修正了 UI 测试定位器同时命中父弹层和子菜单的问题。

## 界面证据

`params/`：云白、深空蓝、深邃黑各有静态/GIF/SVG 三张；1014×551 窄窗口也有三种输出；另含 SVG 自定义作者与参考图禁用状态。`edit/` 保留三主题及 760px 窄窗口。截图已人工查看 SVG 参数、GIF 列宽、禁用说明与窄窗口显示。

- [云白 SVG](params/params-light-svg.png)
- [深空蓝 GIF](params/params-dark-gif.png)
- [深邃黑 SVG](params/params-black-svg.png)
- [窄窗口 GIF](params/params-narrow-gif.png)
- [窄窗口 SVG](params/params-narrow-svg.png)
- [SVG 自定义作者](params/params-svg-custom.png)
- [SVG 参考图禁用](params/params-svg-reference-blocked.png)

## 未执行与交接

未跑整套回归、真实网络/付费模型、真实 GPU、ComfyUI、OCR/Python 或原生应用验收，未启动或重启 MOMO。未改 `scripts/qa/p18-integ-outside.json`、`scripts/qa/p13-integ-policy.mjs`；无需增删排除或预期失败登记。

请 Claude 在主仓/沙箱外按真实流程补验：选择允许的文本作者模型后纯文字 SVG 出图；GIF 自动尺寸在 generations/edits 的实际出图与 2000ms；新轮廓标注是否修改用户圈出的正确对象；现有开发实例中的交互。SVG 作者模型的实际可用性与费用不由离线录制测试证明。整套回归由主仓统一执行。
