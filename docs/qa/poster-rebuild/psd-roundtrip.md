# 海报阶段 A：真实 PSD 验证

日期：2026-09-25。范围：计划任务1、任务2的首个可运行里程碑；整个海报功能尚未完成。用户已要求开始实施，原设计文档中的“本轮仅写方案”是历史状态。

## 已实现

- 共享 PosterJob/PosterText/PosterLayer 类型、原图→推理→输出矩阵、精确2040/2048输出、旧倍率兼容、阶段白名单、过期结果拒绝和重复回调去重。尚未接入画布运行编排。
- 混合文字/图像PSD导出，文字缓存及合成从同一份文字语义生成。旧像素导出保持调用接口，修正ag-psd数组反转造成背景覆盖前景的问题。
- 字体缺失/未确认、未校对文字和非法尺寸拒绝导出；尚无本机字体枚举服务，生产默认拒绝未被调用方核实的字体。夹具用Photoshop Fonts清单核实 MicrosoftYaHei，渲染族为 Microsoft YaHei。
- 独立浏览器夹具 `scripts/qa/poster-rebuild.html`，只允许 `[::1]` 来源；它不是产品新入口。

## Photoshop 实测

Photoshop 27.7.0，经本机COM调用公开脚本DOM。每次只打开独立夹具，结束关闭自己打开的文件；保留原文档和设置。用户实际确认见到了“某些文字图层可能需要更新后，才能用于基于矢量的输出”的提示并点击更新。

| 检查 | 结果 |
|---|---|
| 2048×2048、72/300 DPI | 均通过 |
| 标题“秋日设计展”、正文“价格 ¥99.00\n2026.09.25” | 逐字一致；LayerKind.TEXT |
| 改为“秋日创意展”、价格¥129.00、标题颜色C03040 | 保存为新PSD后回开一致，仍为原生文字 |
| 字号DPI转换 | 两种DPI下均为96px，无重复倍率 |
| Photoshop重绘后的标题中心 | 相对夹具预览偏移0.5px，字框IoU 0.997899 |
| Photoshop重绘后的正文 | 偏移0px，字框IoU 1.0 |

初轮结构检查虽通过，但重新合成后背景遮住文字；像素测试真实失败。定位到层序反转，已修正，并增加 Photoshop 图层面板顺序断言及渲染PNG文字可见性测试。不能只用ag-psd自身读回判定成功。

**已知限制：**ag-psd初次打开的文字更新提示仍存在；结构、改字保存与像素定位已通过，不宣称无警告。自动脚本批量测试时抑制了提示框，人工遇到的提示另行记录。未验证其他字体、竖排、艺术字、复杂字距/旋转、完整20张海报数据集。界面自动化连接两次返回 `nodeRepl.fetch request failed`，三主题/800×600的本轮交互和T图标截图未完成，不能用构建替代。

## 可复现证据

- `artifacts/fixture-72.psd`、`fixture-300.psd`：程序直接写出的文字PSD。
- `artifacts/roundtrip-300.psd`：Photoshop实际改字改色保存并回开的版本。
- `artifacts/fixture.json`：文字、字体、坐标、层序真值。
- `artifacts/photoshop-roundtrip.tsv`：真实软件读回报告。
- `artifacts/pixel-validation.json`：原预览与Photoshop重绘的逐项字框数据。
- `artifacts/photoshop-300-after.png`：Photoshop修改后的图像预览。

运行 `node --experimental-strip-types scripts/test-poster-contract.mjs`。PSD测试先将 `MOMO_QA_NODE_MODULES` 指向 `load_workspace_dependencies` 返回的包目录，再运行 `node scripts/test-poster-psd.mjs`；通过Photoshop执行 `scripts/qa/poster-photoshop-roundtrip.jsx` 后运行 `node scripts/test-poster-photoshop-pixels.mjs`。测试使用外部已安装Canvas/Sharp，不向项目添加新运行依赖。

## 后续实施

2026-09-26 已接通 OCR/MING/修补/原位文字编辑/元素工坊/可恢复任务与导出链路。本文保留阶段 A 的原始实测记录，当前范围与剩余人工验收见 [完整实施记录](acceptance.md)。


## 原生 Photoshop 包补充验收（2026-09-26）

固定 manifest 与 RGBA 素材通过公开 JSX 新建原生文字 PSD；真实 Photoshop 27.7.0 回开，标题/价格/颜色修改后再保存回开通过。画布2048、标题96px、两层 TEXT 均验证。原生脚本把像素字号按72/DPI换算成点，避免300DPI重复放大。详情见 artifacts/native/native-roundtrip.txt；验证为静默模式，不宣称交互模式绝无提示。用户看到的打开文件/首选项窗口来自测试脚本 DialogModes.ALL，已修正设置顺序。

原生包后续像素检查发现 JSON 可见性解析问题，已修复并再次通过像素比较。最终记录见 pixel-validation.json 中 native/native-preview.png 条目。
