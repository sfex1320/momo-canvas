import { CURSOR_STYLES, cursorAsset, cursorCssValue } from "../../core/cursorTheme";
import { useSettings } from "../../core/stores/settingsStore";
import { SetCard } from "./SetUI";
import "./cursorStyles.css";

const SAMPLE_KINDS = ["default", "pointer", "text", "grab", "grabbing", "zoom-in", "zoom-out", "crosshair", "ew-resize", "not-allowed"] as const;
const SAMPLE_TITLES = ["箭头", "点击", "文本", "张手", "握住", "放大", "缩小", "十字", "尺寸", "禁止"];
const LIGHT_DESC = { system: "跟随系统指针", ink: "利落实心 · 深色石墨", fine: "轻盈线描 · 深海蓝线", paper: "几何折面 · 莓果纸感", volume: "圆润曲面 · 靛紫琉璃" };

export function CursorStylePicker() {
  const theme = useSettings(s => s.settings.theme);
  const current = useSettings(s => s.settings.cursorStyle);
  const update = useSettings(s => s.update);
  return (
    <SetCard
      title="鼠标样式"
      desc="悬停预览 · 仅在 MOMO 内生效"
      help="白色主题自动使用深色配色。覆盖点击、拖动、输入、缩放和调整尺寸；系统弹窗沿用系统指针。"
      actions={<button type="button" className={`btn sm ${current === "system" ? "on" : ""}`} aria-pressed={current === "system"} onClick={() => update("cursorStyle", "system")}>系统默认</button>}
    >
      <div className="cursor-style-options" role="group" aria-label="鼠标样式">
        {CURSOR_STYLES.filter((style): style is typeof style & { value: Exclude<typeof style.value, "system"> } => style.value !== "system").map(style => (
          <button
            type="button"
            key={style.value}
            aria-pressed={current === style.value}
            data-cursor-design={style.value}
            className={`cursor-style-option${current === style.value ? " on" : ""}`}
            onClick={() => update("cursorStyle", style.value)}
          >
            <span className="cursor-style-samples">
              {SAMPLE_KINDS.map((kind, i) => (
                <span data-cursor-preview key={kind} title={SAMPLE_TITLES[i]} style={{ cursor: cursorCssValue(style.value, kind, theme) }}>
                  <img src={cursorAsset(style.value, kind, theme).url} width="32" height="32" alt="" draggable={false} />
                  <span className="cursor-style-sample-title">{SAMPLE_TITLES[i]}</span>
                </span>
              ))}
            </span>
            <strong>{style.label}</strong>
            <small>{theme === "light" ? LIGHT_DESC[style.value] : style.description}</small>
          </button>
        ))}
      </div>
    </SetCard>
  );
}
