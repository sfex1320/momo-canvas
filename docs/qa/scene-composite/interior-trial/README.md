# 室内墙布第一稿

2026-09-26：按用户要求生成独立室内背景照片和墙布，再对沙发后方区域试贴。素材与效果稿使用内置 image_gen，未使用 CLI。

- `interior.png`：室内照片，作为背景底层。
- `wallpaper.png`：独立植物纹墙布，作为前景素材。
- `photoreal-preview.png`：图像模型依据上述两张图制作的真实感效果稿。它不是节点本地渲染器的输出，也不证明节点自动分割精度。
- `local-composite.png`：生产智能合成渲染器的实际输出；使用人工校准的墙面轮廓、四角透视、重复铺贴和正片叠底。

试验页：`http://localhost:1430/scripts/qa/scene-interior.html`。页内背景与墙布来自两个独立图片节点，连入智能合成；可重新运行与编辑。只初始化试验页内存，不替换桌面用户画布。

本地稿用于检查对位与遮挡边界，植物细边与物件接触处需要继续精修。真实感效果稿可能由模型改动细节，不把它当成像素保持证明。

## 桌面软件实际操作试稿

2026-09-26：在运行中的 MOMO 桌面程序新建画布和智能合成节点，通过文件选择框导入上面的室内图与墙布。调用已配置的 MiniMax-M3 识别，得到七个区域；自动主墙范围包含部分地面，家具遮挡边界粗糙，因此沿沙发、灯具与墙边人工新增「区域 8」，作为墙布的裁切区域。使用平面透视、横向 4 / 纵向 5 重复及正片叠底。该稿属于自动识别后人工校准，不代表全自动贴合已通过。

- `desktop-editor.png`：真实桌面智能合成编辑器截图，对应用户要求的图片 1 预览。
- `desktop-composite.png`：在桌面编辑器点击「保存 PNG」，通过系统另存为导出的实际合成图，1536×1024。未经过图像模型二次重绘；节点和校准区域保留在软件中。

实测修复：单张背景布局读取 ImageBitmap 的宽高 getter，避免对象展开后丢失尺寸；编辑器层级低于统一下拉菜单，目标区域可以正常选择；图片保存服务通过本地资产读取器读取 asset URL，避免误发远程 HTTP。类型检查、背景布局及几何回归通过，PNG 实际写盘并回看通过。植物与灯具细边仍需精修，不能据此宣称自动分割精度达标。

## 生成提示词

### 背景

Use case: photorealistic-natural. Generate ONE photorealistic interior architectural photograph, landscape 3:2. A tasteful modern living room with light oak floor, warm off-white walls, a beige sofa, simple low coffee table and natural daylight from a window on the left. Camera at eye level looking slightly diagonally toward a large completely blank warm white feature wall behind the sofa. The blank wall must have clear visible ceiling and side boundaries and convincing perspective; much of its upper area unobstructed, sofa in front of its lower portion. Subtle realistic wall shadows and natural material textures. A plausible real home, restrained styling, no people, no artworks, no wallpaper, no text or watermark. This is the unchanged BACKGROUND PHOTO for testing wallpaper compositing; do not place a design on it yet.

### 墙布

Use case: product-mockup. Generate ONE flat front-on wallpaper design texture, square format, edge-to-edge full bleed, no border, no perspective, no room, no paper roll, no mockup. Elegant muted sage-green botanical leaves and delicate warm ochre small stems on an ivory linen weave ground. Medium scale repeating botanical motif with plenty of breathing room, tasteful contemporary residential wallcovering, visible subtle woven cloth texture, crisp consistent pattern. Uniform flat diffuse lighting, no cast shadows, no words, logos or watermark. This is the separate WALLPAPER MATERIAL image for applying to an interior wall.

### 真实感合成要求

以室内照片为编辑目标，将墙布纹样仅铺在沙发后的主墙面；保持天花、窗边墙、右侧门洞墙、家具、灯具、窗帘与镜头构图不变；按墙面透视重复图案，并保留原自然光照与前景遮挡。
