# MOMO 智能画布 v0.8.2 构建说明

- 版本号：0.8.2（package.json / src-tauri/tauri.conf.json 同步）
- 构建时间：2026-11-19 05:18
- 构建命令：先运行Tauri构建；成功后用本次build-evidence及新的G盘out-dir显式收集（可选portable-only）
- 签名环境（缺了 .sig/latest.json 不生成，且无终端时 CLI 挂起等密码）：
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD="" pnpm app:dist`（私钥在 ~/.tauri/momo-canvas.key，空密码加密格式；安装包已产出只缺签名时，可用 `pnpm tauri signer sign --private-key-path %USERPROFILE%\.tauri\momo-canvas.key --password "" <安装包>` 单独补）
- 故障排查：NSIS 阶段报 "mis-hashed files / Downloading nsis_tauri_utils.dll timeout" 时，用可用 IP 手动下载该 DLL 放回 %LOCALAPPDATA%\tauri\NSIS\Plugins\x86-unicode\ 即可续跑
- 本目录是本次显式新建的交付目录，旧APP及其他历史输出保留，不自动覆盖

## 本版变更（摘自 CHANGELOG.md）

- **修复**：多步 Agent 任务中的「不要生成图片」现在也限制直接绘制 SVG，导出分层 PSD 只打包已有成果，在禁止生成图片、视频或音频时仍可使用。规划列出的可选任务与执行时实际允许的任务一致。
- **测试稳定性（内部）**：浏览器测试首次打开页面时统一采用 120 秒等待上限并加上守卫，Agent 测试复用实际的媒体限制规则，导演台 Skill 界面测试通过取消全工作区监听提速，助手面板视频测试在高负载下偶发失败的问题已定位并修复，以上改动仅涉及测试。

## 产物清单（逐文件说明）

### 安装包（推荐普通用户）

| 文件 | 说明 |
| --- | --- |
| `nsis/MOMO-Canvas_0.8.2_x64-setup.exe` | NSIS 安装包：双击安装，自动创建开始菜单/桌面快捷方式并释放超清模型 |
| `nsis/MOMO-Canvas_0.8.2_x64-setup.exe.sig` | ↑ 的更新签名（应用内自动更新校验用，随 Release 一起上传） |
| `msi/MOMO-Canvas_0.8.2_x64_en-US.msi` | MSI 安装包（企业环境批量部署备用） |
| `msi/MOMO-Canvas_0.8.2_x64_en-US.msi.sig` | ↑ 的更新签名 |

### 便携版（免安装，解压即用，可直接外发）

| 文件 / 目录 | 说明 |
| --- | --- |
| `work/app-dist/2026-11-19T13-11-51-299Z-ff19b0b9/APP/MOMO-Canvas_0.8.2_portable/` | 便携版目录（主程序 + 运行 DLL + models + portable.txt） |
| ├ `MOMO-Canvas.exe` | 主程序：完整解压后双击；沿用已有画布桌面快捷方式，没有时创建，不写注册表 |
| ├ `*.dll` | 与安装版相同的运行依赖（含 DirectML 本地超清运行库），请随 EXE 一起保留 |
| ├ `eagle-plugins/` | Eagle 联动插件，与安装版资源一致 |
| ├ `models/` | 超清放大本地模型，必须与 exe 同目录（缺失时首次使用会联网重新下载） |
| ├ `portable.txt` | 便携版标记：应用据此识别便携模式（更新走 zip 整包替换，不走安装版更新器） |
| └ `便携版说明.txt` | 给最终用户的使用说明 |
| `MOMO-Canvas_v0.8.2_portable.zip` | ↑ 整个便携目录的压缩包：发给他人解压到任意位置双击 exe 即用（zip 内部为扁平结构） |

#### models/ 内每个文件

| 文件 | 说明 |
| --- | --- |
| `work/app-dist/2026-11-19T13-11-51-299Z-ff19b0b9/APP/MOMO-Canvas_0.8.2_portable/models/4xNomosWebPhoto_esrgan_fp32_opset17.onnx` | 超清放大·照片模型（ESRGAN 架构 4 倍，质量取向，速度较慢）（CC-BY-4.0，作者 Philip Hofmann） |
| `work/app-dist/2026-11-19T13-11-51-299Z-ff19b0b9/APP/MOMO-Canvas_0.8.2_portable/models/4xNomosWebPhoto_RealPLKSR_fp32_opset17.onnx` | 超清放大·照片模型（RealPLKSR 架构 4 倍，质量速度均衡，默认首选）（CC-BY-4.0，作者 Philip Hofmann） |
| `work/app-dist/2026-11-19T13-11-51-299Z-ff19b0b9/APP/MOMO-Canvas_0.8.2_portable/models/4xNomosUni_span_multijpg_fp32_opset17.onnx` | 超清放大·通用模型（SPAN 架构 4 倍，体积最小，抗 JPG 压损）（CC-BY-4.0，作者 Philip Hofmann） |
| `work/app-dist/2026-11-19T13-11-51-299Z-ff19b0b9/APP/MOMO-Canvas_0.8.2_portable/models/1xDeJPG_realplksr_otf_60_fp32_opset17.onnx` | JPG 画质修复模型（1 倍去压缩伪影，只修复不放大）（CC-BY-4.0，作者 Philip Hofmann） |
| `models/THIRD_PARTY_MODELS.txt` | 第三方模型许可与署名说明（再分发必须随包保留） |

### 更新清单

| 文件 | 说明 |
| --- | --- |
| `latest.json` | 应用内自动更新清单（内嵌安装包签名与下载地址）；上传 GitHub Release 后应用内「检查更新」生效 |

## 便携版行为要点

- 桌面快捷方式：每次启动核对目标路径（COM IShellLink 直写 .lnk）；缺失则创建、旧链接则更新为当前程序、正确则跳过
- 请先完整解压到固定目录，不要在压缩软件内直接运行 EXE，避免快捷方式指向临时解压目录
- 数据目录：%APPDATA%\site.jinpengi.momo\（API Key 经 DPAPI 加密绑定本机用户，拷贝数据目录到他人电脑无法解密）
- 便携版更新：应用内下载新版本 *_portable.zip → 退出后解压覆盖程序目录 → 自动重启（等价于手动下载覆盖）

## GitHub 发布

- 代码：master 分支推送
- Release：tag `v0.8.2`，资产 = setup.exe(+sig) / msi(+sig) / MOMO-Canvas_v0.8.2_portable.zip / latest.json
- 自动更新端点：https://github.com/sfex1320/momo-canvas/releases/latest/download/latest.json
