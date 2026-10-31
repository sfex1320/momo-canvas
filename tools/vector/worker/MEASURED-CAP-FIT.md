# 条件细带的端盖保形拟合

现有worker纯候选API `measured_band_cap_fit::fit_cap_preserving` 接收完整闭环source、两条有向侧链的四个端索引和显式hard点。两条cap必须是相邻原source边，保留原坐标Line。两侧复用成熟stable_indices强角和shared_tangent候选，只在强角、显式hard和原seam处分段；不把所有像素当角点。固定容差0.5/0.25/0.125/0.05，全部四候选完整成功才返回。

完整sourceSpans覆盖所有边且顺序不变；端点bits、原索引、两cap Line身份及精确非零弦证据随候选返回。nonzeroCapChord只是端点自弦平方和为正，不是原normal横穿宽、欧氏最短宽、物理/设计端点证明。所有source/physical/design/quality批准恒false；不得由cap证据改过截面Unknown。完整Doc/FitTopo、孔、±5%相同新source面积、原PNG保真和目标软件仍由上层检查。

64M是本地tick硬门；90秒仅Work::default的默认deadline。custom绝对deadline必须由可信同一父持有且不得超过整任务，不能重置已有成熟Scope。parent先于local计费。每次成熟调用保守预付2M访问额度，full measure额外2M不是所有算术形式化上界；kernel_visits与保守预付分别报告。成熟内部只有既有deadline，取消粒度是调用边界；整任务仍须在现有私有Job内受内存、墙钟和取消保护。所有错误导致整次Err，无成功前缀。

来源：Q measured-band-cap-fit-1冻结9cf18cc6；Root全文及独立U d3a4c5ae审查、旧381+新9作者实跑、Root fresh API编译及自有Job复跑9、U fresh9+独7通过。Root原公开两链实测保端盖候选已保存于work/agent-runs/20261021-vector-path-quality/public-cap-preserving-fit-1；仍为研究证据，不等于整图、GUI、Illustrator或内测包验收。
