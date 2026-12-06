/**
 * 设置面板 · 外观主题页
 */
import { useSyncExternalStore, type ReactNode } from "react";
import { triggerThemeWithRipple } from "../../../core/themeRippleTransition";
import { Switch } from "../../../ui/kit";
import { useSettings } from "../../../core/stores/settingsStore";
import { IcBlack, IcMoon, IcSun } from "../../../ui/icons";
import type { Settings } from "../../../core/types";
import { CursorStylePicker } from "../CursorStylePicker";
import { SetCard, SetPage, SetRow } from "../SetUI";

import { DEFAULT_UI_DISPLAY, UI_SCALES, readUiDisplayPrefs, setUiDisplayPrefs, subscribeUiDisplayPrefs } from "../../../core/uiScale";

type ThemeKey = Settings["theme"];

const THEMES: { key: ThemeKey; name: string; sub: string; icon: ReactNode; preview: ReactNode }[] = [
  {
    key: "light",
    name: "云白",
    sub: "白色主题",
    icon: <IcSun size={15} />,
    preview: (
      <div className="tc-preview" style={{ background: "#eef1f8" }}>
        <i style={{ background: "#fff", boxShadow: "0 4px 14px rgba(28,42,84,.14)" }} />
        <i style={{ background: "linear-gradient(135deg,#5b8cff,#9a6bff)" }} />
      </div>
    ),
  },
  {
    key: "dark",
    name: "深空蓝",
    sub: "深色主题",
    icon: <IcMoon size={15} />,
    preview: (
      <div className="tc-preview" style={{ background: "#161f36" }}>
        <i style={{ background: "#1c2644", border: "1px solid rgba(126,156,255,.2)" }} />
        <i style={{ background: "linear-gradient(135deg,#5b8cff,#9a6bff)" }} />
      </div>
    ),
  },
  {
    key: "black",
    name: "深邃黑",
    sub: "石墨灰白",
    icon: <IcBlack size={15} />,
    preview: (
      <div className="tc-preview" data-theme="black" style={{ background: "var(--bg-app)" }}>
        <i style={{ background: "var(--panel)", border: "1px solid var(--border)" }} />
        <i style={{ background: "var(--grad-brand)" }} />
      </div>
    ),
  },
];

export function AppearanceTab() {
  const prefs = useSyncExternalStore(subscribeUiDisplayPrefs, readUiDisplayPrefs);
  const theme = useSettings((s) => s.settings.theme);
  const gpuBoost = useSettings((s) => s.settings.gpuBoost);
  const update = useSettings((s) => s.update);
  return (
    <SetPage title="外观主题" desc="界面主题、鼠标指针与画布渲染。">
      <SetCard title="界面主题" desc="标题栏的主题按钮或 Ctrl+Shift+T 也能随时切换。">
        <div className="theme-cards" role="radiogroup" aria-label="界面主题">
          {THEMES.map((t) => (
            <button
              key={t.key}
              type="button"
              role="radio"
              aria-checked={theme === t.key}
              className={`theme-card ${theme === t.key ? "on" : ""}`}
              onClick={(e) => { if (theme !== t.key) triggerThemeWithRipple(e, () => update("theme", t.key)); }}
            >
              {t.preview}
              <span className="tc-name">
                {t.icon} {t.name}
                <small>{t.sub}</small>
              </span>
            </button>
          ))}
        </div>
      </SetCard>

      <SetCard title="界面尺寸与图标适配" desc="仅保存在当前浏览器或设备，调整后立即生效。">
        <SetRow label="界面缩放">
          <input type="range" aria-label="界面缩放" min={0} max={UI_SCALES.length - 1}
            value={UI_SCALES.indexOf(prefs.uiScale)} onChange={e => setUiDisplayPrefs({ uiScale: UI_SCALES[Number(e.target.value)] })} />
          <output>{Math.round(prefs.uiScale * 100)}%</output>
        </SetRow>
        <SetRow label="图标大小">{(["sm", "md", "lg"] as const).map((iconSize, index) =>
          <button key={iconSize} aria-pressed={prefs.iconSize === iconSize} className={"btn sm " + (prefs.iconSize === iconSize ? "primary" : "")}
            onClick={() => setUiDisplayPrefs({ iconSize })}>{["小", "中", "大"][index]}</button>)}</SetRow>
        <SetRow label="界面密度">{(["compact", "comfortable", "spacious"] as const).map((density, index) =>
          <button key={density} aria-pressed={prefs.density === density} className={"btn sm " + (prefs.density === density ? "primary" : "")}
            onClick={() => setUiDisplayPrefs({ density })}>{["紧凑", "标准", "舒展"][index]}</button>)}</SetRow>
        <button className="btn sm" onClick={() => setUiDisplayPrefs(DEFAULT_UI_DISPLAY)}>恢复默认尺寸</button>
      </SetCard>

      <CursorStylePicker />

      <SetCard title="性能">
        <SetRow
          label="画布 GPU 加速"
          desc="平移、缩放大画布更流畅；遇到花屏或残影时关闭，立即生效"
          help="把节点提升为独立合成层，平移/缩放走 GPU 合成，明显减少大画布的卡顿闪烁。默认开启。"
        >
          <Switch label="画布 GPU 加速" on={gpuBoost} onChange={(v) => update("gpuBoost", v)} />
        </SetRow>
      </SetCard>
    </SetPage>
  );
}
