# P13 最终验证

主仓第二轮（全部任务合入后）。真实 OCR、LaMa、显卡、Rust 都实跑；绘画模型全程用桩，未发付费请求。AppData 零改动。

| 项目 | 结果 | 证据 |
|---|---|---|
| 全量回归（164 项） | 160 过；2 预期失败；1 未执行（真实 e2e，单独跑）；1 偶发（`test-parts-text-groups`，重跑 3/3 过） | regression-summary.json |
| 预期失败 | `test-run-task-coverage`（清单 11-03 起未更新）、`test-vector-continuous-gradient-real`（14/20：拱形四档、新春自动和 4 色） | 同上 |
| 真实 e2e（秋日海报） | 三场景通过，IoU 0.77–0.79，框外 0 | e2e-autumn-crop.json |
| 真实 e2e（默认夹具） | 不通过。夹具是界面截图，度量只认深色文字，不算产品判定 | e2e-ui-screenshot.json |
| 真实多样本（10 输入） | 字色真值 78/78，装饰字体 0，PSD/PDF 全部回读 | multisample/ |
| 真实显卡 | RTX 5090，无回退，结果和 CPU 一致；启航 CPU 38.1 秒、GPU 37.3 秒 | gpu-real.json |
| Rust | `poster_local` 6/6，`export` 38 过、3 默认忽略 | 终端记录 |
| 6 件重绘（真实 OCR/LaMa + 45 秒模型桩） | 113 秒 | redraw-bench.log |
| 真实数据卡顿 | 打开矢量面板 61ms、切候选 100ms、写回 90ms、保存 15MB 72ms，堆 27–29MB 不增长 | perf-real.json |

未验证：真实绘画和视觉模型、桌面手感、Photoshop 打开 PSD、Acrobat/Illustrator 的 PDF 图层。
