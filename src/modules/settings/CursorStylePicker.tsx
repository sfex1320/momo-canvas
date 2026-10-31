import { CURSOR_STYLES, cursorAsset, cursorCssValue } from "../../core/cursorTheme";
import { useSettings } from "../../core/stores/settingsStore";
import "./cursorStyles.css";

export function CursorStylePicker() {
  const theme = useSettings(s => s.settings.theme);
  const lightDescriptions = { system: "跟随系统指针", ink: "纯黑银边 · 曜石质感", fine: "深海蓝 · 清晰细线", paper: "莓果酒红 · 圆角线描", volume: "靛蓝紫晶 · 通透双色" };
  const current = useSettings(s => s.settings.cursorStyle);
  const update = useSettings(s => s.update);
  return <div className="set-card">
    <div className="cursor-style-header"><div className="set-card-h">鼠标样式</div><button className="btn sm" aria-pressed={current === "system"} onClick={()=>update("cursorStyle","system")}>系统默认</button></div>
    <div className="cursor-style-options" role="group" aria-label="鼠标样式">
      {CURSOR_STYLES.filter(style=>style.value !== "system").map(style => <button type="button" key={style.value} aria-pressed={current === style.value} data-cursor-design={style.value} className={`cursor-style-option${current === style.value ? " on" : ""}`} onClick={() => update("cursorStyle", style.value)}>
        <span className="cursor-style-samples">{(["default", "pointer", "grab", "grabbing", "zoom-in"] as const).map((kind, i) => <span data-cursor-preview key={kind} title={["箭头", "点击指针", "张手拖动", "握住拖动", "放大镜"][i]} style={{ cursor: cursorCssValue(style.value, kind, theme) }}>
          {style.value === "system" ? <span aria-hidden="true">{["↖", "✋", "⌕"][i]}</span> : <img src={cursorAsset(style.value, kind, theme).url} width="32" height="32" alt="" draggable={false}/>}
        </span>)}</span>
        <strong>{style.label}</strong><small>{theme === "light" ? lightDescriptions[style.value] : style.description}</small>
      </button>)}
    </div>
    <p className="set-hint">白色主题自动使用深色配色。移到图标上预览。仅在 MOMO 窗口内生效，覆盖点击、拖动、输入、缩放和调整尺寸；系统弹窗沿用系统指针。</p>
  </div>;
}
