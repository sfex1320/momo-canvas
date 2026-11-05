# P5c 实施计划

目标：已采用的 P4 可编辑文字进入原位 SVG/PDF，不随位图开关丢失；PDF 嵌字体子集和 ToUnicode。严格按本次用户白名单直接实施，不派发、不提交、不推送、不启动或重启 MOMO。缓存、构建和临时文件在 G 盘。

- [x] 保存起始文件、状态；运行用户指定的七条基线命令。
- [x] 先补失败回归：纯/混合 SVG/PDF 均保留原生文字、字体缺失、旧 PDF 逐字节不变。补浏览器 canvas/SVG 外接框比较（0°、15°，多行、对齐、字距）。
- [x] 在 `src/core/partsVector.ts` 新增 `partSvgText` 纯函数：输入输出画布空间 PosterText，复用 `textData` 的矩阵和基线；生成 XML 转义的 `<text>/<tspan>`。`partsVector.ts` 新增 text 行；`partsAssembly.ts` 使用组装后的原生文字数据并在 PDF 导出前按 posterFonts 核字体。
- [x] `export.rs` 和 `lib.rs` 为拆件 PDF 传递 allow_live_text；false 保持原转换路径，true 校验已加载 fontdb 的精确族名并 embed_text。保留图像白名单、滤镜/尺寸拒绝和原子写入。
- [x] `ExportStep.tsx` 增加字体提示，AGENTS.md 仅顶部一行。
- [x] P5a PDF 原样改名为 *-p5a.pdf；真实前端组装生成新的 SVG，经 Rust 拆件文件入口输出两份新 PDF。pdf-lib 检查页数/尺寸/字体/图像，PDF.js 解码文字与渲染核对。
- [x] 运行全部指定命令、检查本轮 diff 和 Cargo 后未跟踪新增路径；写 p5c/README.md，给出几何数据、字体规则、命令退出码/通过数及人工 Acrobat/Illustrator 清单。
