// 仅内存中的隔离夹具：不初始化主应用、不调用生成，模型与产品图均为验收示例。
import React from "react";
import { createRoot } from "react-dom/client";
import { ReactFlowProvider } from "@xyflow/react";
import { CanvasPlanCards } from "../../src/modules/agent/CanvasPlanCards";
import { useBoard } from "../../src/core/stores/boardStore";
import { useCanvasPlans, loadCanvasPlans } from "../../src/core/canvasTask/store";
import { semanticSignature } from "../../src/core/canvasTask/plan";
import { useAssets } from "../../src/core/stores/assetStore";
import { useVoiceDraft } from "../../src/core/stores/voiceDraftStore";
import { useAgent } from "../../src/core/stores/agentStore";
import { VoiceDraftReview } from "../../src/modules/agent/VoiceDraftReview";
import type { AppNode, CanvasBranchPlan, CanvasPlanRecord } from "../../src/core/types";
import "../../src/styles/theme.css";
import "../../src/styles/base.css";

const src = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#ece9e1"/><rect x="40" y="30" width="40" height="70" rx="9" fill="#56715b"/><rect x="47" y="19" width="26" height="18" rx="4" fill="#d7c6a4"/><rect x="45" y="53" width="30" height="22" fill="#f4f1e8"/></svg>')}`;
const node: AppNode = { id: "qa-product", type: "image", position: { x: 0, y: 0 }, data: { src, status: "done" } };
const plan: CanvasBranchPlan = { summary: "保留产品瓶身与标签，比较三个广告方向。", nodes: [], edges: [], branches: [] };
["自然晨光", "极简几何", "夜色霓虹"].forEach((title, i) => {
  plan.nodes.push({ ref: `p${i}`, kind: "prompt", note: title, data: { text: `以参考图的产品为主体，保持包装与标签，${title}风格的商业广告。` } }, { ref: `g${i}`, kind: "imageGen", note: title, data: { prompt: "", count: 1 } });
  plan.edges.push({ from: `p${i}`, to: `g${i}`, port: "text" }, { from: "source", to: `g${i}`, port: "image" });
  plan.branches.push({ id: `b${i}`, title, promptRef: `p${i}`, outputRef: `g${i}` });
});
await loadCanvasPlans();
const record: CanvasPlanRecord = { schemaVersion: 1, taskId: "qa-plan", boardId: "qa-board", goal: "三个广告方案", planRevision: 1, status: "preview", createdAt: Date.now(), updatedAt: Date.now(), plan, snapshot: { boardId: "qa-board", signatures: { [node.id]: semanticSignature(node, []) } }, sourceNodeId: node.id, model: { key: "qa::example", name: "示例模型 · 仅界面验收", protocol: "openai" }, aspect: "1:1", resolution: "1K", nodeIds: Object.fromEntries(plan.nodes.map(n => [n.ref, `qa-${n.ref}`])) };
useBoard.setState({ activeId: "qa-board", nodes: [node], edges: [], boards: { "qa-board": { meta: { id: "qa-board", name: "产品广告 · 验收示例", updatedAt: 0 }, nodes: [node], edges: [] } } });
useCanvasPlans.setState({ records: [record] });
const scenario = new URLSearchParams(location.search).get("scenario");
if (scenario === "execution") {
  const nodes = [node, ...plan.nodes.map((n, i) => ({ id: record.nodeIds[n.ref], type: n.kind, position: { x: 380, y: i * 160 }, data: { ...n.data, status: "done" } } as AppNode))];
  useBoard.setState({ nodes });
  useAssets.setState({ items: plan.branches.map((b, i) => ({ id: `asset-${i}`, path: src, kind: "image", name: b.title, mime: "image/svg+xml", createdAt: 0, size: 0, tags: [] })) as ReturnType<typeof useAssets.getState>["items"] });
  useCanvasPlans.setState({ records: [{ ...record, status: "applied", execution: { status: "review", selectedId: "candidate-1", attempts: plan.branches.map((b, i) => ({ id: `attempt-${i}`, nodeId: record.nodeIds[b.outputRef], signature: "fixture", startedAt: 0, status: "done", assetIds: [`asset-${i}`] })), candidates: plan.branches.map((b, i) => ({ id: `candidate-${i}`, nodeId: record.nodeIds[b.outputRef], assetId: `asset-${i}`, kind: "image", attemptId: `attempt-${i}` })) } }] });
}
if (scenario === "voice") {
  const agent = useAgent.getState();
  useVoiceDraft.setState({ draft: { id: 1, raw: "幫我做三張產品海報，賽博朋克風格。不要改產品文字，預算一百元。", normalized: "帮我做三张产品海报，赛博朋克风格。不要改产品文字，预算一百元。", polished: "需求\n- 帮我做三张产品海报。\n风格\n- 赛博朋克风格。\n限制\n- 不要改产品文字，预算一百元。", status: "ready", baseline: "", conversationId: agent.conversationId, epoch: agent.epoch } });
}
function App() {
  return <ReactFlowProvider><main style={{ maxWidth: 380, margin: "24px auto", padding: 12, maxHeight: "calc(100vh - 48px)", overflowY: "auto" }}><h3>助手流程 · 隔离验收</h3><p style={{fontSize:12}}>示例数据，仅检查呈现，不提交模型请求。</p><button className="btn sm" onClick={() => document.documentElement.dataset.theme = document.documentElement.dataset.theme === "light" ? "dark" : "light"}>切换主题</button>{scenario === "voice" ? <VoiceDraftReview /> : <CanvasPlanCards />}</main></ReactFlowProvider>;
}
createRoot(document.getElementById("root")!).render(<App />);
