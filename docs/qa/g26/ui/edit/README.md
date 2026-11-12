# 标注引导与型号维护

实现文件：`src/modules/canvas/NodeEditMenu.tsx`、`src/modules/canvas/nodeEditMarkup.css`、`src/modules/settings/ModelCatalogTools.tsx`、`src/ui/ModelPicker.tsx`。

局部重绘通过现有 `gptMarkupSupport` 显示标注引导选项；写入 `mediaEdit.channel = "markup"`，同步修改画笔提示、输入提示和清空按钮。换到不支持的型号或协议时先给出可见说明与提示，再改为自动。支持的标注通道重新启用后清理过期退回说明。未改绘制、请求和执行实现。

型号维护文案覆盖 2.5/2.6 与新能力。模型下拉的默认、平铺和服务商分组均消费 `gptImageVariant`。基线该函数只为 2.5 返回说明；2.6 Flare/Sunburst 说明需合入 g26-core 的同名函数扩展后复核，界面未自行硬编码替代。

测试：`scripts/test-g26-edit-ui.mjs` 与 `scripts/qa/g26-edit.{html,tsx}`。真实挂载三个界面组件，执行与查询边界用测试桩替换，拒绝外部请求；无模型调用，不读取应用用户数据。

- 首次有效红灯：退出码 1，缺标注选项、未回退自动、缺 2.6 说明；没有调整原有测试断言。
- 最终运行：`MOMO_QA_PORT=2823 MOMO_QA_EVIDENCE=docs/qa/g26/ui/edit node scripts/test-g26-edit-ui.mjs`，退出码 0，6/6 通过；结果见 `results.json`。
- `git diff --check -- src/modules/canvas/NodeEditMenu.tsx src/modules/settings/ModelCatalogTools.tsx src/ui/ModelPicker.tsx`：退出码 0。
- 三主题各 1280×960、760×960 的标注工具条/设置卡片及通道菜单共 12 张截图，见本目录 `markup-*`。人工查看云白窄窗菜单与黑色窄窗工具条，没有横向溢出；截图与结果合计约 1.21MB。

覆盖：2.6 支持与通道写入、2.5 支持、旧型号/其他协议隐藏、旧 markup 回退并提示、查询文案与配置不变、型号说明三种下拉布局、无未处理异常/无外部请求。

主任务统一运行 TypeScript、构建、打包预检与相关现有测试。真实绘画请求、标注透明层发送及原生桌面体验需主仓集成后补验。
