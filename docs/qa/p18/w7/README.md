# P18-W7：拆件文字与残字补救

工作区 `G:/Project/momo-wt/p18-w7`，基线 `9410a9e`。本轮由 Codex 本人完成，未派发其他 Agent，未提交或推送。所有编译、测试与临时目录在本工作区 G 盘；未启动或重启 MOMO，未安装依赖，未改 Rust、全局设置或用户数据。

## 改动与依据

- `src/core/partsFontMatch.ts`：保留原先按风格筛选常规/粗体的有界候选池，补入本机标准 UI 字体及其粗体；精排最接近的两个黑体/无衬线家族和标准 UI 家族的实际登记中等、中粗变体。用局部背景反差提取深/浅墨迹，按 `2×墨迹面积/四邻域周长/墨迹短轴` 与墨迹密度比较笔画宽度，原尺寸栅格比较抗锯齿。书写字体粗细变化不适合该匀线宽特征，继续以轮廓比较常规/粗体，保留原有标题选择。没有放宽绝对、相对、拒绝阈值；不合成未登记的字重、不打包字体。同字号簇仍按同一 face（含字重）合并证据，结果显示所选字重及是否比较过笔画宽度。
- `src/core/partsTextSheet.ts`、`partsText.ts`、`types.ts`：记录 OCR 实际范围（整图/裁片/合并裁片）与是否贴裁切边缘。不是只按名称猜“总稿”：真实 E2E 的 merged 先识别上下两片，再合并补 OCR，因此上下文会变。只有框 IoU ≥0.5、同方向、基线差 ≤字高的20%、且文案只差少量字符时仲裁：NFKC/空白归一后编辑距离不超过 `max(1,min(3,floor(较长文案长度×20%)))`。人工校对永远优先；其次避开裁切边缘；两份置信度都已知且差 ≥0.08 时按较高者；证据接近时优先整图，同范围保留较早结果。`confirmed` 由自动排字设置，不能当作人工校对标记；输入/核对后离开校对框记录 `textManual`，旧稿中已改文案仍保护。P17 的包含关系补完整行、首 ID 承接、吸收 ID 清理不变。
- `PartOcrConflictNotice.tsx`、`PartSheetTextControls.tsx`、`PartTextControls.tsx`：行旁显示两份 OCR、来源、置信度及保留原因，可一键改用另一份，之后按人工选择保护。两份几何随再次合并一起映射；相同几何切换文案保留已有去字候选。
- `partsTextRepair.ts`、`partsText.ts`、`PartTextRepairStatus.tsx`：`QuickElementJob.textRepairPolicy` 缺省 `auto`，可在文字区「去字方式与质量」的点击浮层中选「只用本地 LaMa（不再付费）」。选项不进重绘指纹。大面积/模糊仍只用 LaMa，并标「按设置只用本地补救」，候选待审阅；本地失败不转绘画模型，手动付费入口也被拦住。已有额外请求计次不清零，切本地后仍可免费补救。点击浮层使用 PopLayer，避免普通 InfoTip 离焦关闭打断嵌套下拉。
- 新增 `scripts/test-parts-text-p18-{unit,runtime}.mjs` 与使用说明 `docs/使用说明/拆件文字与残字补救.md`。

## 字重导出核对

无需修改现有导出实现：画布 `poster/export.ts:renderText` 与 SVG 直接读取 `fontWeight`；SVG 进入 PDF 后，现有 Rust 按 `font.weight()` 选同族 face。PSD 与分层 TIF 原生文字保存选中的具体 PostScript face，缓存位图使用相同字重。本轮新增断言核验中粗 PostScript 名与 SVG `font-weight`，原生应用回开未验证。

## 前后实测

| 项目 | 初次/修正前 | 最终已验证 |
| --- | --- | --- |
| 最初17项离线规则 | 4通过、13失败，退出1，`red/p18-unit.json` | 后续扩展的20项全部通过，`unit-final.json` |
| 真实 Canvas 粗字的候选 | 常规字重距离0.7090、笔画差0.3353 | 粗体700距离0.1334、笔画差0.0136，实际选中并写回700与对应face |
| 1654字体表首次两行匹配 | 扩展全部家族字重时17.23秒，超过15秒门槛 | 收窄精排后12.29秒，长任务0，原测试退出0；原门槛未改 |
| 大残字完整重绘调用链 | 自动路线主重绘+同模型补救，共2次绘画请求 | 只用本地主重绘1次、LaMa1次，额外绘画0次，大候选不自动采用 |
| 小面积LaMa疑似模糊 | 自动路线同模型额外补救1次 | 只用本地不发额外绘画请求，候选保留审阅 |
| UI与状态 | 无OCR冲突提示、无本地专用补救选项 | 切换OCR、切换作业策略、已有结果就绪状态及四张截图检查通过 |

## 测试结果

逐项退出码、日志、源文件摘要见 `summary.json`；执行过 `run-p16-t-tests.mjs` 的五个初始分组及后续定向返工。初始打包缺导出、页面加载超时和旧行缺字号造成的零尺寸 Canvas 均保留历史日志，修正后对失败项补验，没有修改原有断言。

- 原清单26项相关测试：24项最终退出0；`test-parts-text-repair-quality`、`test-parts-text-repair-integration` 退出1，原因均为本工作区缺少 `work/build-cache/p16-fixtures/sofa-src.png`，业务断言未执行，不计通过。
- 同时运行了 `test-parts-ocr-auto-runtime`、`p13-redraw-bench --dry-run`，均退出0；dry-run 不代表真实本地推理。
- 新增离线规则20项与浏览器运行时10项退出0。浏览器测试隔离 OCR、LaMa、绘画、IPC 与账本，不发真实收费请求；断言仍走真实字体匹配、重绘调度和组件。
- `tsc --noEmit` 退出0；`git diff --check` 退出0。
- 全量 `node scripts/run-p13-integ.mjs --bundle-check` 原始退出1：158项打包通过、1项失败、19项不支持静态覆盖，12项为部分覆盖。唯一失败是 PDF 字体回退测试仅提供 `imagePixels.imagePng`，与初稿新增图像读取命名导出不兼容。最终复用原排字模块的安全加载器后，同一 `checkBundleProbes` 单叶补验退出0（1通过、0失败）；PDF导出控制流另跑退出0。原始全量退出1未改写为0，当前未解决的打包失败为0，详见 `bundle-resolution.json`。两次全量静态预检实测约64.3/36.7分钟，多项UI探针耗时数分钟；它们不是整套业务回归。

截图：[云白](runtime/p18-text-light.png)、[深空蓝](runtime/p18-text-dark.png)、[深邃黑](runtime/p18-text-black.png)、[520px窄窗口](runtime/p18-text-narrow.png)。均为真实组件的隔离状态，绿色底板和文字示例不是一次真实OCR的输出。下拉操作包含移入菜单后等待250ms再选择，确认不会被浮层离焦逻辑关闭。

## 待 Claude 在主仓或沙箱外补验

1. 提供沙发夹具后补跑上述两项受阻测试；主仓按轮次门禁跑整套回归。本 worker 未跑整套业务回归、真实 GPU/ComfyUI、Rust 或原生应用。
2. 沙箱外跑 `scripts/p12-text-real-e2e.mjs`，原门槛保持 IoU≥0.70、中心偏移≤0.25。预期变化：界面小字「海报快速配方」「图层通道路径」「类型」「图层」「相对短边」可改选本机更粗的无衬线face；没有本轮真实 IoU 数值，不承诺全部过门槛。
3. merged 的「相对短动/相对短边」及「银杏留言板…」会在满足通用几何/少字差异规则时记录冲突并依据整图上下文、置信度、裁切证据选择。没有保留过正确整行、或分行差异超出规则时不会猜字；须按真实逐行结果复核，不改验收匹配方式。
4. 海报正文「秋日」「限定美好」原有粗体选择与同簇规则已由字体运行测试保护；真实墨迹 IoU、原生桌面操作、PSD/TIF/PDF 在 Photoshop/Illustrator/Acrobat 的回开仍未验证。

已清理本轮 `work/build-cache/p18-w7` 下自建的测试、打包缓存与临时脚本，共1660个文件、1,002,515,711字节（约956.1MiB），详见 `cleanup.json`。删除前逐项核对绝对路径均在本轮缓存目录、没有链接点；`node_modules` 条目数前后均为27，夹具及当前待审查工作树保留。读取旧检查进程信息曾被系统权限拒绝，未换工具或权限模式绕过；检查随后自然结束，未终止任何用户应用。

## 调度叶测试最终退出码

| 测试 | 退出码 | 结果 |
| --- | --- | --- |
| `p13-redraw-bench` | 0 | 通过 |
| `test-parts-assembly-cache-runtime` | 0 | 通过 |
| `test-parts-cross-origin` | 0 | 通过 |
| `test-parts-font-files` | 0 | 通过 |
| `test-parts-font-latin` | 0 | 通过 |
| `test-parts-font-match` | 0 | 通过 |
| `test-parts-font-match-runtime` | 0 | 通过 |
| `test-parts-merge-font-order` | 0 | 通过 |
| `test-parts-merge-text` | 0 | 通过 |
| `test-parts-merge-text-caller` | 0 | 通过 |
| `test-parts-merge-text-unit` | 0 | 通过 |
| `test-parts-ocr-auto-runtime` | 0 | 通过 |
| `test-parts-svg-text-runtime` | 0 | 通过 |
| `test-parts-text-color` | 0 | 通过 |
| `test-parts-text-color-real` | 0 | 通过 |
| `test-parts-text-dedup` | 0 | 通过 |
| `test-parts-text-groups` | 0 | 通过 |
| `test-parts-text-only` | 0 | 通过 |
| `test-parts-text-p18-unit` | 0 | 通过 |
| `test-parts-text-quality` | 0 | 通过 |
| `test-parts-text-quality-runtime` | 0 | 通过 |
| `test-parts-text-refresh-runtime` | 0 | 通过 |
| `test-parts-text-repair-integration` | 1 | 缺少 sofa-src.png，未执行业务断言 |
| `test-parts-text-repair-quality` | 1 | 缺少 sofa-src.png，未执行业务断言 |
| `test-parts-text-repair-runtime` | 0 | 通过 |
| `test-parts-text-sheet` | 0 | 通过 |
| `test-parts-text-sheet-runtime` | 0 | 通过 |
| `test-parts-text-vector` | 0 | 通过 |
| `test-parts-text-vector-runtime` | 0 | 通过 |

另：新增浏览器运行时退出0（10项），PDF导出控制流退出0，PDF单叶打包补验退出0。原始 `run-p16-t-tests.mjs` 分组退出1的历史保留；以上按实际定向返工后的叶测试结果列示。
