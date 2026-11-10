// 真实设置页和生成面板；只使用隔离浏览器内的合成模型配置。
import { createRoot } from "react-dom/client";
import { ReactFlowProvider } from "@xyflow/react";
import { ModelsTab } from "../../src/modules/settings/tabs/ModelsTab";
import { GenConfigPanel } from "../../src/modules/canvas/GenConfigPanel";
import { ModelPicker } from "../../src/ui/ModelPicker";
import { PopSelect } from "../../src/ui/PopSelect";
import { IcBrain } from "../../src/ui/icons";
import { useSettings } from "../../src/core/stores/settingsStore";
import { useBoard } from "../../src/core/stores/boardStore";
import "@xyflow/react/dist/style.css";
import "../../src/styles/theme.css";
import "../../src/styles/base.css";
import "../../src/modules/settings/settings.css";
import "../../src/modules/canvas/canvas.css";

const longModel = "quality-image-model-version-2026-ultra-long";
useSettings.setState(s => ({ settings: { ...s.settings, modelPickerMode: "flat", models: {
  ...s.settings.models,
  providers: [{ id: "qa", name: "测试服务商完整名称", baseUrl: "https://example.invalid", apiKey: "", models: {
    chat: { protocol: "openai", models: ["chat-model-example"] },
    image: { protocol: "openai", models: [longModel] },
  } }],
  defaults: { chat: "codex-membership::codex-chat", image: `qa::${longModel}` },
} } }));
useBoard.getState().newBoard();
const nodeId = useBoard.getState().addNode("imageGen", { x: 0, y: 0 }, { prompt: "本地界面验收", aspect: "1:1" });
useBoard.setState(s => ({ nodes: s.nodes.map(node => ({ ...node, selected: node.id === nodeId })) }));
const query = new URLSearchParams(location.search);
const view = query.get("view");
const root = createRoot(document.getElementById("root")!);
root.render(view === "generation" ? <ReactFlowProvider>
  <div style={{ position: "absolute", inset: "80px 12px 24px" }}><GenConfigPanel /></div>
</ReactFlowProvider> : <main className="settings-content" style={{ maxWidth: 900, padding: 24, margin: "auto" }}>
  <ModelsTab />
  <div data-qa="default-picker"><ModelPicker role="image" onChange={() => {}} /></div>
  <div data-qa="plain-picker"><PopSelect value="x" options={[{ value: "x", label: "其他入口的完整模型名称", icon: <IcBrain /> }]} onChange={() => {}} /></div>
  <div data-qa="custom-title"><PopSelect value="x" triggerTitle="自定义说明" options={[{ value: "x", label: "模型", icon: <IcBrain /> }]} onChange={() => {}} /></div>
</main>);
Object.assign(window, { p18W3QA: { useSettings, useBoard, nodeId, longModel } });
