// 独立来源的界面夹具：全部为模拟数据，不读取真实配置，也不调用模型。
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ReactFlowProvider } from "@xyflow/react";
import "../../src/styles/theme.css";
import "../../src/styles/base.css";
import "../../src/modules/canvas/canvas.css";
import { GenConfigPanel } from "../../src/modules/canvas/GenConfigPanel";
import { PromptToolsBtn } from "../../src/ui/PromptToolsBtn";
import { useSettings } from "../../src/core/stores/settingsStore";
import { useBoard } from "../../src/core/stores/boardStore";
import { useAssets } from "../../src/core/stores/assetStore";
import { useSkills } from "../../src/core/stores/skillStore";
import { usePromptHist } from "../../src/core/stores/promptHistStore";

if (location.hostname !== "[::1]") throw Error("界面验收须使用独立 [::1] 来源");
window.fetch = async () => { throw Error("界面验收不调用真实服务"); };
document.documentElement.dataset.theme = "light";
const canvas = document.createElement("canvas"); canvas.width = 2880; canvas.height = 2880;
const ctx = canvas.getContext("2d")!; ctx.fillStyle = "#efc667"; ctx.fillRect(0, 0, 2880, 2880);
const src = canvas.toDataURL("image/png");
const prompt = "把黄色背景改成灰色，人物身上的橙色元素、黄色元素，全部也改成灰黑色。";
useSettings.setState(s => ({ settings: { ...s.settings, models: { defaults: { image: "qa::gpt-image-2.5" }, providers: [{ id: "qa", name: "测试服务商", baseUrl: "http://invalid", apiKey: "", models: { image: { protocol: "openai", models: ["gpt-image-2.5"] } } }] } } }));
useBoard.getState().newBoard();
const ref = useBoard.getState().addNode("image", { x: 0, y: 0 }, { src, name: "参考图_很长的文件名称用于检查截断和横向溢出", status: "done" });
const id = useBoard.getState().addNode("imageGen", { x: 400, y: 0 }, { prompt, modelId: "qa::gpt-image-2.5", aspect: "1:1", resolution: "4K", width: 2880, height: 2880, quality: "high", creativity: 100, results: [src], history: [{ ts: Date.now(), prompt, modelId: "qa::gpt-image-2.5", params: { width: 2880, height: 2880 }, results: [src] }] });
useBoard.getState().onConnect({ source: ref, target: id, sourceHandle: "out", targetHandle: "in" });
useBoard.setState(s => ({ nodes: s.nodes.map(n => ({ ...n, selected: n.id === id })) }));
// 加载内置 Skill，仅使用该测试来源的浏览器存储。
await useSkills.getState().init();
await usePromptHist.getState().init();
for (let i = 0; i < 12; i++) usePromptHist.getState().record(`${prompt} 测试${i}`);
useAssets.setState({ items: [] });
function Preview() {
  const [text, setText] = useState(prompt);
  return <ReactFlowProvider>
    <div style={{ padding: 16, display: "flex", gap: 8, flexWrap: "wrap" }}>
      {["light", "dark", "black"].map(t => <button className="btn sm" key={t} onClick={() => document.documentElement.dataset.theme = t}>{t}</button>)}
      <button className="btn sm" onClick={()=>useBoard.getState().updateData(id,{modelId:"codex-membership::codex-image",count:4,parallel:3})}>测试 Codex</button>
      <button className="btn sm" onClick={()=>useBoard.getState().updateData(id,{modelId:"qa::gpt-image-2.5"})}>测试 GPT</button>
      <button className="btn sm" onClick={()=>{const c=document.createElement('canvas');c.width=1536;c.height=1024;useBoard.getState().updateData(ref,{src:c.toDataURL()});}}>首图横向 1536×1024</button>
      <button className="btn sm" onClick={()=>{const c=document.createElement('canvas');c.width=1024;c.height=1536;useBoard.getState().updateData(ref,{src:c.toDataURL()});}}>首图纵向 1024×1536</button>
      <button className="btn sm" onClick={()=>useBoard.getState().updateData(id,{status:"done",gridPresetId:"shot9",results:[src]})}>模拟宫格结果</button>
      <PromptToolsBtn value={text} image={src} onApply={setText}/>
    </div>
    <div style={{ position: "absolute", inset: "80px 12px 24px" }}><GenConfigPanel/></div>
  </ReactFlowProvider>;
}
createRoot(document.getElementById("root")!).render(<Preview/>);

