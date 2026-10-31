# 参考图精准重绘候选 v1（2026-10-27）

入口仍在图片编辑的矢量重建面板：「参考图精准重绘（候选）」折叠区。它不替换Inkvec/VTracer或默认三阶段路线。先准备独立高清参考，再建立绑定当前输入的JSON示例，逐对象替换实际母版、正背面对应点、遮挡与样式，点击生成待复核候选。合法JSON、人工形状声明和小拟合误差均不授予几何批准。

首版支持：矩形图元；带明确版本和形状声明的连续三次Bezier母版（含孔）；每个对象独立正面/背面仿射拟合；显式母版连接点；用户给定且位于对应边之前的多边形遮挡；曲线与多边形边的交点分段；De Casteljau精确子曲线；无外部遮挡的闭合平面evenodd填充。正背面各自至少3对非共线对应点，允许方向和缩放不同，不假定固定挤出。输出为真正path/stroke/fill，沿用原候选比较、采用、撤销及SVG导出。

首版不支持：真正透视/曲面、自动校准/母版选择、自动三维自遮挡、自动文字/身份恢复、带外部遮挡的填充面、立体体积填充。保护框、锁色或文字恢复启用时明确拒绝该分支；继续使用原受约束重建。模糊原图不能证明的内容保持未知。客户Logo/美陈生产质量仍未通过；合成验证不能代替客户验收。

## 校准数据

完整精确类型见 `src/core/types.ts` 的 `VectorReferenceRedrawPlan`，可执行合成样例见 `scripts/test-vector-reference-redraw.mjs`。字段：

- `source`：当前原图的hash、width、height、revision；`reference`：独立参考的hash、width、height。不同输入不能自动改绑。候选冻结自己的参考和校准，随后产生的新参考不替换它。
- `referenceToSource`：SVG顺序的六数仿射 `[a,b,c,d,e,f]`；`x'=a*x+c*y+e`，`y'=b*x+d*y+f`。坐标均为像素角坐标。首版拒绝九数透视矩阵。
- `maxResidualPx`：正/背对应点最大残差门，单位参考像素，须大于0且不超过2；它只约束拟合，不是视觉质量阈值。
- `geometry`：`rectangle`包含x/y/width/height；或`bezier`包含contours，每个轮廓明确closed与segments，每段是四个二维控制点。相邻端点须一致，闭环必须真正闭合。
- Bezier `master`：id/version/sha256/shapeConfirmed。SHA为UTF-8 `JSON.stringify(geometry)`的SHA256，包含准确键序；名称相同不构成版本/形状一致。`shapeConfirmed`仅是输入方的人工声明。
- 每对象 `front`/`back`：`{model:[x,y],reference:[x,y]}`数组。`planar:true`明确无背面、无厚度；`planar:false`必须提供独立back与joins。`joins`是用户明确选择的母版点，正背面分别投影后连接，不自动补所有顶点。
- `occluders`：每项`rings`为参考像素多边形复合环，evenodd保留孔。`targets`可选`front`、`back`、`join`数组，缺省作用全部边；自身正面遮挡背边需明确`targets:["back","join"]`。数据本身承载前后关系，系统不猜测。不要重复首末点。与遮挡边共线重叠且无法确定可见关系时拒绝，需校正数据。
- `style`：fill/stroke为none或六/八位十六进制，strokeWidth为源像素，opacity为0～1。立体线稿fill必须none；填充只允许无外遮挡闭合平面，保持完整复合轮廓，不把开放可见段强行闭合。

## 有界与持久化

最多16对象、每对象512Bezier段/64轮廓/64对每面对应点、每对象32个遮挡体；最多5000输出段，总求交工作量200000。每8段/连接线真正让出事件循环响应取消；预算耗尽拒绝本轮候选。求交使用多项式导数分区与二分求全部根，分段参数去重误差1e-10，输出数值保留8位小数。连续未剪曲线合并为同一路径，原闭环保持Z；裁切端使用明确的butt线帽，避免round帽填回窄遮挡。首版不承诺原图的round/square线帽恢复；斜切边处描边覆盖范围仍须看实际叠线，不构成完整体积可见性证明。该数值界限不代替参考叠线的视觉验收。

上述200000预算合计求交与区间分类：求根预检计曲线×遮挡边；求得真实交点后、分类前再计唯一参数区间×遮挡边，防止遗漏二次工作量。求根和evenodd分类每512条边、每8个区间均真正让出事件循环响应取消，不只检查signal。

仍沿用runControl排队槽、原图与承载图版本、source/ref字节探针、epoch/CAS、取消和资产清理。候选存`referenceRedraw`，引擎标记`reference-calibrated`；不伪称Inkvec，不提供worker共享边文档或局部重算。工程媒体打包包含候选冻结参考，不能只包含最新参考。

验证入口：`node scripts/test-vector-reference-redraw.mjs`。输出到`work/agent-runs/20261027-vector-closeout/reference-redraw/evidence/`，包括实际SVG/PNG、独立手写矩阵参考、叠线、局部及校准JSON回读。它们均标记合成验证、质量待独审，旧FAIL与原生保存对话框未验状态保持。

工程媒体回开回归：`node scripts/test-vector-reference-redraw-media.mjs`。使用合法1024² PNG（约3MiB）验证真实媒体打包后当前/历史候选能完整回读。校准与误差报告仍执行原2M字符预算；内联PNG由原媒体96MiB单图/256MiB总量及SHA检查，不占几何JSON预算。

预算/取消回归：`node scripts/test-vector-reference-redraw-budget.mjs`与同命令的`--budget-only`。固定905114字符反例、65536条遮挡边，分别验证100ms定时取消得到实际AbortError终态，以及关闭取消时按真实分类工作量明确拒绝；超时不能算通过。
