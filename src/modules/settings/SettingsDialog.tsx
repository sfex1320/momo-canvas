/**
 * 设置面板：左侧分组导航（可搜索）+ 右侧页面。
 * 分组：常用 / 生成 / 本地能力 / 连接与集成 / 偏好 / 系统。旧 tab key 经 TAB_ALIAS 映射，外部 openSettings 调用不受影响。
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Modal } from "../../ui/kit";
import { useUi } from "../../core/stores/uiStore";
import {
  IcActivity, IcBrain, IcChat, IcEagle, IcFlow, IcFolder, IcGlobe, IcKeyboard, IcLayers, IcLink, IcLogo, IcMic, IcMusic, IcOrbit,
  IcPalette, IcRefresh, IcSearch, IcSparkles, IcUpload, IcUpscale, IcVector, IcWand, IcClose,
} from "../../ui/icons";
import { EnhanceModelsTab } from "./EnhanceModelsTab";
import { EagleTab } from "./tabs/EagleTab";
import { ModelsTab } from "./tabs/ModelsTab";
import { SearchTab } from "./tabs/SearchTab";
import { SaveTab } from "./tabs/SaveTab";
import { ComfyTab } from "./tabs/ComfyTab";
import { McpTab } from "./tabs/McpTab";
import { SoundTab } from "./tabs/SoundTab";
import { HotkeysTab } from "./tabs/HotkeysTab";
import { AppearanceTab } from "./tabs/AppearanceTab";
import { AboutTab } from "./tabs/AboutTab";
import { AgentTab } from "./tabs/AgentTab";
import {
  AsrTab, BudgetTab, CodexTab, LocalModelsTab, NetworkBackupTab, RequestTab, SkillsTab, UsageStatsTab, VectorPartsTab,
} from "./tabs/SplitTabs";

type SettingsPageDef = { key: string; label: string; icon: ReactNode; keywords: string; render: () => ReactNode };
type SettingsGroup = { label: string; pages: SettingsPageDef[] };

const RuntimeCenterTab = lazy(() => import("./tabs/RuntimeCenterTab"));

const I = 16;
/** keywords 用于“搜索设置”：写页面里的主要功能名，用户按功能搜也能找到页面 */
const GROUPS: SettingsGroup[] = [
  { label: "常用", pages: [
    { key: "providers", label: "模型与服务商", icon: <IcSparkles size={I} />, keywords: "服务商 中转站 api key 默认模型 模型列表 预设 gpt image 型号", render: () => <ModelsTab /> },
    { key: "agent", label: "创作助手", icon: <IcChat size={I} />, keywords: "助手 对话模型 联网 思考 预算 调度", render: () => <AgentTab /> },
  ] },
  { label: "生成", pages: [
    { key: "request", label: "请求与上传", icon: <IcUpload size={I} />, keywords: "等待 超时 上传 压缩 参考图", render: () => <RequestTab /> },
    { key: "search", label: "联网搜索", icon: <IcGlobe size={I} />, keywords: "搜索 联网 tavily", render: () => <SearchTab /> },
    { key: "budget", label: "预算与重试", icon: <IcRefresh size={I} />, keywords: "预算 花费 上限 确认 重试 备用模型 兜底", render: () => <BudgetTab /> },
  ] },
  { label: "本地能力", pages: [
    { key: "runtimeCenter", label: "本地引擎与环境", icon: <IcActivity size={I} />, keywords: "引擎 环境 体检 镜像 GPU Python ComfyUI FFmpeg",
      render: () => <Suspense fallback={<p className="set-hint">正在加载本地引擎与环境…</p>}><RuntimeCenterTab /></Suspense> },
    { key: "localModels", label: "本地模型", icon: <IcBrain size={I} />, keywords: "gguf llama ollama 本地 离线 引擎", render: () => <LocalModelsTab /> },
    { key: "asr", label: "语音识别", icon: <IcMic size={I} />, keywords: "asr whisper 语音 录音 听写 麦克风", render: () => <AsrTab /> },
    { key: "enhanceModels", label: "超清模型", icon: <IcUpscale size={I} />, keywords: "超清 放大 超分 directml", render: () => <EnhanceModelsTab /> },
    { key: "vectorParts", label: "部件识别", icon: <IcVector size={I} />, keywords: "部件 矢量 结构化重绘 sam 识别 安装", render: () => <VectorPartsTab /> },
  ] },
  { label: "连接与集成", pages: [
    { key: "codex", label: "Codex 会员", icon: <IcOrbit size={I} />, keywords: "codex chatgpt 会员 额度 文件任务", render: () => <CodexTab /> },
    { key: "comfy", label: "ComfyUI", icon: <IcLayers size={I} />, keywords: "comfyui 工作流 同步 模板 显存 外挂模型 文件夹", render: () => <ComfyTab /> },
    { key: "mcp", label: "MCP 工具", icon: <IcLink size={I} />, keywords: "mcp 工具 服务器 本机服务", render: () => <McpTab /> },
    { key: "eagle", label: "Eagle 资产桥", icon: <IcEagle size={I} />, keywords: "eagle 资产 素材 同步 插件", render: () => <EagleTab /> },
    { key: "skills", label: "Skill 库", icon: <IcWand size={I} />, keywords: "skill 规则 创作规范 导入", render: () => <SkillsTab /> },
  ] },
  { label: "偏好", pages: [
    { key: "appearance", label: "外观主题", icon: <IcPalette size={I} />, keywords: "主题 白色 深色 黑色 鼠标 指针 gpu 性能", render: () => <AppearanceTab /> },
    { key: "hotkeys", label: "快捷键", icon: <IcKeyboard size={I} />, keywords: "快捷键 按键 绑定", render: () => <HotkeysTab /> },
    { key: "sound", label: "音效提醒", icon: <IcMusic size={I} />, keywords: "音效 提示音 完成音 报错音 语音播报", render: () => <SoundTab /> },
    { key: "save", label: "图片保存", icon: <IcFolder size={I} />, keywords: "保存 目录 格式 命名 模板", render: () => <SaveTab /> },
  ] },
  { label: "系统", pages: [
    { key: "network", label: "网络与备份", icon: <IcFlow size={I} />, keywords: "代理 直连 网络 导出 导入 备份 配置", render: () => <NetworkBackupTab /> },
    { key: "usageStats", label: "用量统计", icon: <IcActivity size={I} />, keywords: "用量 花费 统计 调用 失败", render: () => <UsageStatsTab /> },
    { key: "about", label: "关于与更新", icon: <IcLogo size={I} />, keywords: "版本 更新 关于 隐私 数据 新手引导", render: () => <AboutTab /> },
  ] },
];

/** 旧 tab key → 新页面（外部 openSettings("models") 等调用照常可用） */
const TAB_ALIAS: Record<string, string> = { models: "providers", generationConnection: "request", usage: "usageStats", runtime: "runtimeCenter", engines: "runtimeCenter" };
const ALL_PAGES = GROUPS.flatMap((g) => g.pages);
export const resolveSettingsTab = (tab: string | undefined) => {
  const key = TAB_ALIAS[tab ?? ""] ?? tab ?? "providers";
  return ALL_PAGES.some((p) => p.key === key) ? key : "providers";
};

export function SettingsDialog() {
  const open = useUi((s) => s.settingsOpen);
  const rawTab = useUi((s) => s.settingsTab);
  const close = useUi((s) => s.closeSettings);
  const openSettings = useUi((s) => s.openSettings);
  const shifted = useUi((s) => s.sideEditorOpen);
  const tab = resolveSettingsTab(rawTab);
  const [query, setQuery] = useState("");
  const navRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<{ top: number; height: number; visible: boolean }>({ top: 0, height: 0, visible: false });

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return GROUPS;
    const words = q.split(/\s+/);
    return GROUPS.map((g) => ({ ...g, pages: g.pages.filter((p) => words.every((w) => `${p.label} ${p.keywords} ${g.label}`.toLowerCase().includes(w))) })).filter((g) => g.pages.length);
  }, [query]);
  const matchCount = groups.reduce((n, g) => n + g.pages.length, 0);

  // 选中块：测量当前按钮位置后平滑移动过去（页面切换、搜索过滤都会重新测量）
  useLayoutEffect(() => {
    const nav = navRef.current;
    const btn = nav?.querySelector<HTMLButtonElement>(`button[data-tab="${tab}"]`);
    setIndicator((cur) => (btn ? { top: btn.offsetTop, height: btn.offsetHeight, visible: true } : { ...cur, visible: false }));
  }, [tab, groups, open]);
  // 切换页面回到顶部
  useLayoutEffect(() => { contentRef.current?.scrollTo({ top: 0 }); }, [tab]);
  // Esc 关闭设置：下拉/浮层、服务商编辑面板打开时先交给它们处理
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector(".pop-layer, .prov-float")) return;
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  if (!open) return null;
  const page = ALL_PAGES.find((p) => p.key === tab) ?? ALL_PAGES[0];
  return (
    <Modal title="设置" onClose={close} width={1180} className={shifted ? "shifted" : ""}>
      <div className="settings-body">
        <div className="settings-nav" ref={navRef}>
          <div className="settings-search">
            <IcSearch size={14} />
            <input
              placeholder="搜索设置"
              aria-label="搜索设置"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && groups[0]?.pages[0]) openSettings(groups[0].pages[0].key);
                if (e.key === "Escape" && query) { e.preventDefault(); e.stopPropagation(); setQuery(""); }
              }}
            />
            {query ? <button type="button" className="settings-search-clear" aria-label="清空搜索" onClick={() => setQuery("")}><IcClose size={12} /></button> : null}
          </div>
          <span
            className="settings-nav-indicator"
            aria-hidden
            style={{ transform: `translateY(${indicator.top}px)`, height: indicator.height, opacity: indicator.visible ? 1 : 0 }}
          />
          {groups.map((g) => (
            <div key={g.label} className="set-nav-section">
              <div className="set-nav-group">{g.label}</div>
              {g.pages.map((p) => (
                <button key={p.key} data-tab={p.key} className={tab === p.key ? "on" : ""} aria-current={tab === p.key ? "page" : undefined} onClick={() => openSettings(p.key)}>
                  {p.icon}
                  {p.label}
                </button>
              ))}
            </div>
          ))}
          {!matchCount ? <div className="settings-search-empty">没有匹配的设置</div> : null}
        </div>
        <div className="settings-content" ref={contentRef}>
          <div key={page.key} className="set-page-host">{page.render()}</div>
        </div>
      </div>
    </Modal>
  );
}
