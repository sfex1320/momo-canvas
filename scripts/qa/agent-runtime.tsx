// 独立浏览器来源，复用真实画布/助手/图库；不访问桌面凭据或改写用户工程。
import { createRoot } from "react-dom/client";
import { ReactFlowProvider } from "@xyflow/react";
import { SmartCanvas } from "../../src/modules/canvas/SmartCanvas";
import { AgentPanel } from "../../src/modules/agent/AgentPanel";
import { AssetLibrary } from "../../src/modules/assets/AssetLibrary";
import { useSettings } from "../../src/core/stores/settingsStore";
import { useBoard } from "../../src/core/stores/boardStore";
import { useAssets } from "../../src/core/stores/assetStore";
import { useAgent } from "../../src/core/stores/agentStore";
import { useComfy } from "../../src/core/stores/comfyStore";
import { useSkills } from "../../src/core/stores/skillStore";
import { useUi } from "../../src/core/stores/uiStore";
import * as runtime from "../../src/core/agentRuntime/runtime";
import * as store from "../../src/core/agentRuntime/store";
import "../../src/styles/theme.css";
import "../../src/styles/base.css";

const real = new URLSearchParams(location.search).get("backend") === "real";
await useSettings.getState().init();
useSettings.getState().importSettings({ models: { providers: [{ id: real ? "w5gKFyrb" : "qa", name: real ? "Ollama 本地（已配置后端）" : "隔离测试响应", baseUrl: real ? "http://127.0.0.1:11434" : `${location.origin}/__qa__/v1`, apiKey: "", models: { chat: { protocol: real ? "ollama" : "openai", models: [real ? "qwen3.5:9b" : "qa-chat"] }, ...(real ? {} : { image: { protocol: "openai", models: ["qa-image"] } }) } }], defaults: { chat: real ? "w5gKFyrb::qwen3.5:9b" : "qa::qa-chat", ...(real ? {} : { image: "qa::qa-image" }) } } });
await Promise.all([useBoard.getState().init(), useAssets.getState().init(), useComfy.getState().init(), useSkills.getState().init(), store.loadAgentRuns()]);
useAgent.setState({ modelId: real ? "w5gKFyrb::qwen3.5:9b" : "qa::qa-chat", imageModelId: real ? undefined : "qa::qa-image" });
useUi.setState({ agentOpen: true });
Object.assign(window, { agentRuntimeQA: { runtime, store, useBoard, useAssets, useSettings, useAgent, useSkills, useUi } });
document.documentElement.style.setProperty("--tb-h", "0px");
createRoot(document.getElementById("root")!).render(<ReactFlowProvider><div style={{ height: "100vh", width: "100vw", position: "relative" }}><SmartCanvas /><AgentPanel /><AssetLibrary /></div></ReactFlowProvider>);
