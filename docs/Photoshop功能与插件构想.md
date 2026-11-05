# Photoshop 功能与插件构想

记录日期：2026-09-26。用途：保存功能调研和未来插件需求；尚未启动 Photoshop 插件开发或发布。

## 曲线贴图与沿路径绘制

用户希望把图案沿弯曲道路铺设，保留图案内容，可自动识别道路走向、宽度、近远关系，并在自动结果上手动调节。

Photoshop 现有工具：

- **沿路径放置图案**：先创建路径，使用「编辑 → 填充 → 图案 → 脚本 → Place Along Path」重复排列图案。[Adobe 说明](https://helpx.adobe.com/photoshop/using/ScriptUI.html)
- **画笔描边路径**：沿路径绘制；形状动态的角度控制设为「方向」，笔刷随曲线转动。[描边路径](https://helpx.adobe.com/photoshop/using/adding-color-paths.html)、[动态画笔](https://helpx.adobe.com/ph_fil/photoshop/using/adding-dynamic-elements-brushes.html)
- **变形与分割变形**：对整张设计稿使用 Warp 网格、控制点和曲线手柄，人工对齐弯路或不规则表面。[Transform Warp](https://helpx.adobe.com/uk/photoshop/desktop/effects-filters/artistic-stylize-filters/reshape-and-distort-images-with-transform-warp.html)
- **消失点**：定义墙面、地面等平面，按其透视粘贴／绘制；沿路径排列本身不等于符合照片透视。[Vanishing Point](https://helpx.adobe.com/ph_fil/photoshop/using/vanishing-point.html)

本次官方文档调研没有找到一条命令直接完成「照片道路自动识别 → 两侧边界与曲率估计 → 图案连续变形 → 遮挡处理」全过程。此结论限定于已核对资料，不作为所有插件均无此能力的断言。

## 后续插件候选需求

1. 读取背景与素材图层，识别道路、墙面、桌面等区域。
2. 自动建立可编辑平面、路径或网格，图案随路径走向与宽度变化。
3. 人物／物件按承载面摆放，保持形体；前景遮挡可校准。
4. 提供角点、曲线手柄、边界、局部宽度、网格和蒙版编辑。
5. 尽量保留 Photoshop 图层、智能对象及可继续编辑的参数；具体宿主 API 支持需届时验证。

用户后续询问 Photoshop 插件要实现哪些功能、如何发布时，以本文件为上下文，再核对当时 Adobe UXP／SDK、打包签名、权限、分发渠道和审核规则。当前不预设发布方式，不安装、不发布插件。

MOMO 画布的通用智能合成已获用户授权开发，方案见 [智能合成设计](superpowers/specs/2026-09-26-场景贴合节点-design.md)；两项工作分别记录。
