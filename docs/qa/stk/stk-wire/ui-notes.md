# stk-wire 手动配字界面

界面与测试已接入。root 已先复现 UI RED（退出 1，缺少配字开关）；GREEN、截图、类型和构建统一由 root 串行验证，本子智能体未启动测试驱动或浏览器。

## 修改文件

- `src/modules/canvas/StickerPresetCard.tsx`：配字开关、逐格文字、位置和参数传递。沿用 `normalizeCaptionSpec` 校验，不开启时不传配字配置。
- `src/modules/canvas/sticker.css`：紧凑逐格布局，样式采用现有主题令牌。
- `src/modules/canvas/nodes/ImageNode.tsx`：「已配字」状态及文字、字体悬停说明。
- `scripts/test-sticker-ui.mjs`：上述真实界面与像素验收。
- `docs/使用说明/表情包.md`、`docs/使用说明/本地配字.md`：入口、逐格参数、状态与批量说明。

## 测试新增与断言调整

- 新增「给表情配字」默认关闭、开启后的 9 项默认表情名、单项清空、位置选择检查。另核对 41 字及三行拒绝、没有误建节点，以及 16 项模板未开启配字时不保存配字。
- 原节点创建断言保留，另核对 `stickerCaptions`、`stickerCaptionPosition`，以及模型提示词不包含配字原文。
- 原拆组与 ZIP 顺序、表情名、PNG 透明像素及主色断言保留。仅拆分状态的精确文本随产品新增状态改为：有文字的 8 项是「按对象拆分 · 已配字」，清空配字的一项仍为「按对象拆分」。这是可见功能变化，仍逐项精确比较，无宽松匹配。
- 新增逐张重算未配字裁片、核对配字框范围内实际变化、框外像素逐像素一致、空配字格整体一致、实际字体及悬停文本检查；Alpha 必须相同，255 RGB 精确，其他非零 Alpha RGB 使用同源预乘往返误差。
- 三主题与窄窗口截图改为开启配字的设置和拆组状态，现有浮层不越界、列间与行间不重叠检查保留。

## 已执行检查

- `node --check scripts/test-sticker-ui.mjs`：退出 0。
- `git diff --check -- scripts/test-sticker-ui.mjs docs/使用说明/表情包.md docs/使用说明/本地配字.md`：退出 0。

UI 产品与测试文件的定向 `git diff --check` 也退出 0。

所有修改文件保留 CRLF。无 Rust、依赖、模型请求或用户数据修改。
