import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ReactFlowProvider } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "../../src/styles/theme.css";
import "../../src/styles/base.css";
import "../../src/modules/canvas/canvas.css";
import "../../src/modules/settings/settings.css";
import "../../src/modules/shell/shell.css";
import { GenConfigPanel } from "../../src/modules/canvas/GenConfigPanel";
import { Titlebar } from "../../src/modules/shell/Titlebar";
import { ModelCatalogTools } from "../../src/modules/settings/ModelCatalogTools";
import { useSettings } from "../../src/core/stores/settingsStore";
import { useBoard } from "../../src/core/stores/boardStore";

if (location.hostname !== "[::1]") throw Error("界面回归须使用独立 [::1] 来源");
window.fetch = async () => { throw Error("界面回归不调用真实服务"); };
document.documentElement.dataset.theme = "light";
useSettings.setState(s => ({ settings: { ...s.settings, models: { ...s.settings.models, defaults: { image: "qa::gpt-image-2.5" }, providers: [{ id: "qa", name: "测试服务商", baseUrl: "http://invalid", apiKey: "", models: { image: { protocol: "openai", models: ["gpt-image-2.5"] } } }] } } }));
useBoard.getState().newBoard();
const id = useBoard.getState().addNode("imageGen", { x: 0, y: 0 }, { prompt: "一幅手绘风格的水彩插画海报，主题为菊花茶的泡制方法。画面以居中对称的九宫格式步骤分区呈现，背景采用淡雅米黄宣纸纹理，光影柔和明亮。\n保留自然的水彩笔触与充分留白。", modelId: "qa::gpt-image-2.5", aspect: "9:16", resolution: "4K", width: 2160, height: 3840, quality: "high" });
useBoard.setState(s => ({ nodes: s.nodes.map(n => ({ ...n, selected: n.id === id })) }));
function Preview() {
  const [narrow, setNarrow] = useState(false);
  return <ReactFlowProvider><Titlebar/><div style={{ padding: "66px 24px 12px", display: "flex", gap: 12 }}>
    {["light", "dark", "black"].map(t => <button className="btn sm" key={t} onClick={() => document.documentElement.dataset.theme = t}>{t}</button>)}
    <button className="btn sm" onClick={() => setNarrow(!narrow)}>切换面板宽度</button>
  </div><div className="set-page" style={{ maxWidth: 750, padding: 24 }}><ModelCatalogTools/></div>
  <div style={{ position: "absolute", inset: "220px 12px 24px", maxWidth: narrow ? 600 : undefined, margin: "auto" }}><GenConfigPanel/></div></ReactFlowProvider>;
}
createRoot(document.getElementById("root")!).render(<Preview/>);
