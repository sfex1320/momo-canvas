# 快速转矢量修复前后矩阵

两组配置都来自前端实际协议：容差1px、保护细节开启、空锁色/保护区、整图trace；flat2为新稿默认，preserve为关闭平面Logo。

锚点数按序列化路径起点/段终点统计；不冒充共边文档的唯一锚点计数。所有修后质量均为NEEDS_REVIEW，未宣称商业视觉达标。

|样图/模式|修前结果、环节和原始错误|修后实际引擎|用时s|路径/锚点|产物|
|---|---|---|---:|---:|---|
|duck/flat2|Alpha/模式预检：矢量任务失败：平面Logo模式当前需要不透明原图；透明图请使用保留原图色阶，未合成底色或丢弃Alpha|inkvec-quality|84.59|1819/169016|[SVG](after-duck-flat2.svg) · [PNG](after-duck-flat2.png) · [叠加](after-duck-flat2-overlay.png)|
|duck/preserve|分区预算：矢量任务失败：原尺度分区过于复杂，未删除小结构来强行降档|inkvec-quality|92.86|1819/169016|[SVG](after-duck-preserve.svg) · [PNG](after-duck-preserve.png) · [叠加](after-duck-preserve-overlay.png)|
|duck-192/flat2|Alpha/模式预检：矢量任务失败：平面Logo模式当前需要不透明原图；透明图请使用保留原图色阶，未合成底色或丢弃Alpha|inkvec-quality|1.54|28/1701|[SVG](after-duck-192-flat2.svg) · [PNG](after-duck-192-flat2.png) · [叠加](after-duck-192-flat2-overlay.png)|
|duck-192/preserve|拟合/拓扑门禁：矢量任务失败：候选出现自交、非关联边交叉或重叠|inkvec-quality|1.90|28/1701|[SVG](after-duck-192-preserve.svg) · [PNG](after-duck-192-preserve.png) · [叠加](after-duck-192-preserve-overlay.png)|
|board-1/flat2|产出成功：无异常|inkvec-constrained|13.79|110/30009|[SVG](after-board-1-flat2.svg) · [PNG](after-board-1-flat2.png) · [叠加](after-board-1-flat2-overlay.png)|
|board-1/preserve|拟合/拓扑门禁：矢量任务失败：细化候选未通过：候选出现自交、非关联边交叉或重叠；原像素边界也未通过：孔洞包含检查超过预算|inkvec-quality|31.29|241/10995|[SVG](after-board-1-preserve.svg) · [PNG](after-board-1-preserve.png) · [叠加](after-board-1-preserve-overlay.png)|
|board-2/flat2|产出成功：无异常|inkvec-constrained|14.11|113/26805|[SVG](after-board-2-flat2.svg) · [PNG](after-board-2-flat2.png) · [叠加](after-board-2-flat2-overlay.png)|
|board-2/preserve|产出成功：无异常|inkvec-constrained|10.56|3732/59948|[SVG](after-board-2-preserve.svg) · [PNG](after-board-2-preserve.png) · [叠加](after-board-2-preserve-overlay.png)|
|board-3/flat2|产出成功：无异常|inkvec-constrained|15.85|106/32031|[SVG](after-board-3-flat2.svg) · [PNG](after-board-3-flat2.png) · [叠加](after-board-3-flat2-overlay.png)|
|board-3/preserve|产出成功：无异常|inkvec-constrained|8.09|979/36159|[SVG](after-board-3-preserve.svg) · [PNG](after-board-3-preserve.png) · [叠加](after-board-3-preserve-overlay.png)|
|transparent-logo/flat2|Alpha/模式预检：矢量任务失败：平面Logo模式当前需要不透明原图；透明图请使用保留原图色阶，未合成底色或丢弃Alpha|inkvec-quality|0.92|1/9|[SVG](after-transparent-logo-flat2.svg) · [PNG](after-transparent-logo-flat2.png) · [叠加](after-transparent-logo-flat2-overlay.png)|
|transparent-logo/preserve|产出成功：无异常|inkvec-constrained|0.66|3/61|[SVG](after-transparent-logo-preserve.svg) · [PNG](after-transparent-logo-preserve.png) · [叠加](after-transparent-logo-preserve-overlay.png)|
|white-icon/flat2|产出成功：无异常|inkvec-constrained|0.68|3/425|[SVG](after-white-icon-flat2.svg) · [PNG](after-white-icon-flat2.png) · [叠加](after-white-icon-flat2-overlay.png)|
|white-icon/preserve|产出成功：无异常|inkvec-constrained|0.76|3/2389|[SVG](after-white-icon-preserve.svg) · [PNG](after-white-icon-preserve.png) · [叠加](after-white-icon-preserve-overlay.png)|
|white-text-sticker/flat2|Alpha/模式预检：矢量任务失败：平面Logo模式当前需要不透明原图；透明图请使用保留原图色阶，未合成底色或丢弃Alpha|inkvec-quality|0.94|4/59|[SVG](after-white-text-sticker-flat2.svg) · [PNG](after-white-text-sticker-flat2.png) · [叠加](after-white-text-sticker-flat2-overlay.png)|
|white-text-sticker/preserve|产出成功：无异常|inkvec-constrained|0.94|8/3999|[SVG](after-white-text-sticker-preserve.svg) · [PNG](after-white-text-sticker-preserve.png) · [叠加](after-white-text-sticker-preserve-overlay.png)|
|thin-lines/flat2|Alpha/模式预检：矢量任务失败：平面Logo模式当前需要不透明原图；透明图请使用保留原图色阶，未合成底色或丢弃Alpha|inkvec-quality|1.14|1/62|[SVG](after-thin-lines-flat2.svg) · [PNG](after-thin-lines-flat2.png) · [叠加](after-thin-lines-flat2-overlay.png)|
|thin-lines/preserve|产出成功：无异常|inkvec-constrained|0.99|7/5293|[SVG](after-thin-lines-preserve.svg) · [PNG](after-thin-lines-preserve.png) · [叠加](after-thin-lines-preserve-overlay.png)|
|holes/flat2|Alpha/模式预检：矢量任务失败：平面Logo模式当前需要不透明原图；透明图请使用保留原图色阶，未合成底色或丢弃Alpha|inkvec-quality|0.94|1/11|[SVG](after-holes-flat2.svg) · [PNG](after-holes-flat2.png) · [叠加](after-holes-flat2-overlay.png)|
|holes/preserve|产出成功：无异常|inkvec-constrained|0.76|3/2485|[SVG](after-holes-preserve.svg) · [PNG](after-holes-preserve.png) · [叠加](after-holes-preserve-overlay.png)|
|multicolor/flat2|Alpha/模式预检：矢量任务失败：平面Logo模式当前需要不透明原图；透明图请使用保留原图色阶，未合成底色或丢弃Alpha|inkvec-quality|0.77|5/37|[SVG](after-multicolor-flat2.svg) · [PNG](after-multicolor-flat2.png) · [叠加](after-multicolor-flat2-overlay.png)|
|multicolor/preserve|产出成功：无异常|inkvec-constrained|0.63|6/58|[SVG](after-multicolor-preserve.svg) · [PNG](after-multicolor-preserve.png) · [叠加](after-multicolor-preserve-overlay.png)|
