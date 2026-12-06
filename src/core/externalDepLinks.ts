/**
 * T6 第三方环境依赖的唯一跳转钩子。
 * 预留统一跳转钩子：另一会话完成 ComfyUI/Python 下载页后，只需在此处切换目标路由即可无缝对接。
 * 本模块不新建任何下载器、下载页或云服务代码，只负责「未安装/未配置时把用户带到哪里」。
 * 本仓任何功能检测到第三方环境缺失时都调用它，不要各自写跳转。
 */
import { toast, useUi } from "./stores/uiStore";
import { openVectorPartsSettings } from "./stores/vectorPartsStore";

export type ExternalDepKind = "comfyui" | "python" | "illustrator" | "coreldraw" | "external-vector";

/** 设置页现有的页签 key（与 SettingsDialog 的页面 key 同源） */
const SETTINGS_TAB = { comfyui: "comfy", python: "vectorParts" } as const;

/** 暂无独立设置页的依赖：给出清晰指引，不假装已经跳转 */
const HINTS: Record<ExternalDepKind, string> = {
  comfyui: "需要本机 ComfyUI（含 Python）：请到设置 → ComfyUI 完成安装或启动",
  python: "需要本机 Python 环境：请到设置 → 部件识别 完成环境安装",
  illustrator: "未检测到本机 Adobe Illustrator：安装后重新检测即可使用原生 AI、转曲 PDF 与 EPS 导出；在此之前可先导出 SVG 母稿或高清 PNG",
  coreldraw: "未检测到本机 CorelDRAW：安装后重新检测即可使用 CDR 导出；在此之前可先导出 SVG 母稿再用其他软件打开",
  "external-vector": "未检测到外置矢量工具（Inkvec / Potrace）：请把 ink.exe、potrace.exe 放入软件资源目录的 vector 文件夹，或到设置里指定路径后重新检测",
};

/** 把用户带到对应依赖的安装/配置入口；现阶段只打开既有设置页签或给出提示。 */
export function openExternalDepSetup(kind: ExternalDepKind): void {
  switch (kind) {
    case "comfyui":
      // 现阶段：打开设置页的 ComfyUI 页签。下载页就绪后把这一行换成对应路由即可。
      useUi.getState().openSettings(SETTINGS_TAB.comfyui);
      return;
    case "python":
      // 本机 Python 环境的安装入口在「部件识别」页签，打开并聚焦到安装卡片。
      openVectorPartsSettings();
      return;
    default:
      toast(HINTS[kind] ?? HINTS["external-vector"], "info");
  }
}
