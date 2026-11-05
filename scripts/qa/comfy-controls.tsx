import { useState, type CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import { comfyWidgetMeta } from "../../src/core/comfyWidgetMeta";
import type { ComfyExposedParam } from "../../src/core/types";
import { ComfyWidgetControl, ParamField } from "../../src/modules/comfy/ComfyParamField";
import { PopSelect } from "../../src/ui/PopSelect";
import { ComfyMasonry } from "../../src/modules/canvas/ComfyConfigPanel";
import { IcFlow } from "../../src/ui/icons";
import "../../src/styles/theme.css";
import "../../src/styles/base.css";
import "../../src/modules/canvas/canvas.css";

if (location.hostname !== "[::1]") throw Error("界面验收使用独立 [::1] 来源，不访问用户配置");
document.documentElement.dataset.theme = "light";

// 新旧 object_info 的确定性控件夹具。只使用本页 React 状态，不提交工作流。
const info = {
  Qwen21Canvas: { input: { required: {
    aspect_ratio: ["COMBO", { options: ["1:1", "2:3", "3:2", "3:4", "4:3", "9:16", "16:9", "custom"], display_name: "比例" }],
    resolution: ["COMBO", { options: ["2K 原生", "4K", "自定义宽高"], display_name: "分辨率" }],
    custom_width: ["INT", { min: 256, max: 8192, step: 32, display_name: "自定义宽度" }],
    custom_height: ["INT", { min: 256, max: 8192, step: 32, display_name: "自定义高度" }],
    alignment: ["COMBO", { options: [8, 16, 32, 64], display_name: "对齐倍数" }],
  } } },
  QwenPrompt: { input: { required: {
    prompt: ["STRING", { multiline: true, display_name: "提示词" }],
    task_type: [["t2i", "i2i", "inpaint"], { display_name: "任务类型" }],
    cfg: ["FLOAT", { min: 0, max: 20, step: 0.1, display: "slider", display_name: "提示词强度" }],
    preserve_alpha: ["BOOLEAN", { display_name: "保留透明通道" }],
    mode: ["COMBO", { options: [false, true], display_name: "布尔枚举" }],
  } } },
};
const values: Record<string, string | number | boolean> = {
  aspect_ratio: "2:3", resolution: "2K 原生", custom_width: 1920, custom_height: 1088, alignment: 32,
  prompt: "主标题：“山河同月”\n副标题：“月光所至，皆是故乡”\n节日信息：“欢度国庆 · 共赏中秋”\n画面：山水、明月与东方纹样，暖金色灯光。\n构图：主标题在上方，产品居中，底部保留活动信息。",
  task_type: "t2i", cfg: 6, preserve_alpha: true, mode: false,
};
const fields = Object.entries(values).map(([input, value]): ComfyExposedParam => {
  const isCanvas = input in info.Qwen21Canvas.input.required;
  const classType = isCanvas ? "Qwen21Canvas" : "QwenPrompt";
  const nodeId = isCanvas ? "9" : "13";
  const meta = comfyWidgetMeta(info, classType, input);
  return { key: `${nodeId}.${input}`, classType, nodeId, input, label: `${isCanvas ? "① 比例与分辨率 → 实际宽高 + 潜空间" : "② 普通提示词 → 官方PE增强"} · ${input}`, kind: meta?.options ? "text" : typeof value === "number" ? "number" : typeof value === "boolean" ? "toggle" : "text", value, ...meta };
});

function Preview() {
  const [current, setCurrent] = useState(values);
  const [columns, setColumns] = useState("auto");
  const [template, setTemplate] = useState(false);
  (window as any).__comfyControls = { current, columns, template };
  const set = (input: string, value: string | number | boolean) => setCurrent((old) => ({ ...old, [input]: value }));
  return <main className="qa-page">
    <header className="qa-head"><div><b>ComfyUI 参数</b><span>00_统一工作台_比例与原生2K · 定制</span></div><button className="btn sm" onClick={() => setTemplate((v) => !v)}>{template ? "画布参数" : "模板默认值"}</button></header>
    <div className="gen-panel comfy-config-panel qa-panel" style={{ "--cf-columns": columns === "auto" ? 2 : Number(columns), "--cf-panel-width": "900px" } as CSSProperties}>
      <div className="gd-main glass">
        <div className="gd-toolbar">
          <span className="qa-flow-name"><IcFlow size={16} />参数设置</span>
          <span className="gd-toolbar-sp" />
          <PopSelect title="瀑布流列数" triggerIcon value={columns} options={[{ value: "auto", label: "瀑布流 · 自动", icon: <IcFlow size={14} /> }, ...[1, 2, 3].map((n) => ({ value: String(n), label: `瀑布流 · ${n} 列`, icon: <IcFlow size={14} /> }))]} onChange={setColumns} up />
        </div>
        <div className="cf-params nodrag nowheel"><ComfyMasonry columns={columns === "auto" ? 2 : Number(columns)}>
          {fields.map((p) => template ? <div className="cf-param-field" key={p.key} data-param-key={p.key}>
            <label>{p.displayName}</label><ComfyWidgetControl input={p.input} label={p.displayName} value={current[p.input]} meta={p} kind={p.kind} onChange={(v) => set(p.input, v)} />
          </div> : <ParamField key={p.key} p={p} value={current[p.input]} onChange={(v) => set(p.input, v)} />)}
        </ComfyMasonry></div>
      </div>
    </div>
    <aside className="qa-state"><b>交互记录</b><pre id="qa-values">{JSON.stringify(current, null, 2)}</pre></aside>
  </main>;
}

const style = document.createElement("style");
style.textContent = `body{margin:0;overflow:auto;background:var(--canvas-bg);color:var(--text-1)}.qa-page{padding:24px;max-width:960px;margin:auto}.qa-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:18px}.qa-head b{display:block;font-size:22px}.qa-head span{display:block;margin-top:5px;font-size:12px;color:var(--text-3)}.qa-panel{position:static;transform:none;left:auto;bottom:auto;width:100%;max-width:100%;animation:none}.qa-flow-name{display:flex;align-items:center;gap:6px;color:var(--text-2);font-size:13px;font-weight:600}.qa-panel .cf-params{max-height:570px}.qa-state{margin-top:18px;border-radius:var(--r-sm);padding:12px;background:var(--panel);font-size:11.5px;color:var(--text-3)}.qa-state pre{white-space:pre-wrap;line-height:1.6}.qa-state b{color:var(--text-2)}@media(max-width:560px){.qa-page{padding:12px}.qa-head span{max-width:230px}.qa-head b{font-size:18px}.qa-panel .cf-params{max-height:620px}}`;
document.head.appendChild(style);
createRoot(document.getElementById("root")!).render(<Preview />);
