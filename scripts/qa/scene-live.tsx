import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ReactFlow } from "@xyflow/react";
import type { AppNode, SceneCompositeData } from "../../src/core/types";
import { useBoard } from "../../src/core/stores/boardStore";
import { createSceneLayer, normalizeScene } from "../../src/core/sceneComposite/state";
import { SceneCompositeNode } from "../../src/modules/canvas/nodes/SceneCompositeNode";
import { SceneEditor } from "../../src/modules/canvas/sceneComposite/SceneEditor";
import "@xyflow/react/dist/style.css";
import "../../src/styles/theme.css";
import "../../src/styles/base.css";
import "../../src/modules/canvas/canvas.css";

// 仅用浏览器绘制夹具，autoAnalyze=false；按钮只替换本地来源，不请求真实模型。
function picture(kind: "room" | "product", alternate = false) {
  const canvas = document.createElement("canvas"); canvas.width = 600; canvas.height = 420;
  const ctx = canvas.getContext("2d")!;
  if (kind === "room") {
    ctx.fillStyle = alternate ? "#718e94" : "#c5bda9"; ctx.fillRect(0, 0, 600, 420);
    ctx.fillStyle = alternate ? "#314855" : "#71675b"; ctx.fillRect(0, 290, 600, 130);
    ctx.fillStyle = "#e5e4d8"; ctx.fillRect(40, 40, 170, 190);
    ctx.fillStyle = "#a8c7ce"; ctx.fillRect(52, 52, 146, 166);
    ctx.strokeStyle = "#e5e4d8"; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(126, 50); ctx.lineTo(126, 220); ctx.stroke();
  } else {
    ctx.fillStyle = alternate ? "#e3a437" : "#30755c";
    ctx.beginPath(); ctx.ellipse(300, 165, alternate ? 120 : 84, 120, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#b97855"; ctx.fillRect(236, 220, 128, 150);
  }
  return canvas.toDataURL("image/png");
}
const images = { room: picture("room"), room2: picture("room", true), product: picture("product"), product2: picture("product", true) };
const id = "qa-live-scene";
const background = { src: images.room, nodeId: "qa-live-background", label: "客厅左侧" };
const second = { src: images.room2, nodeId: "qa-live-background2", label: "客厅右侧" };
const source = { src: images.product, nodeId: "qa-live-refined", label: "上游精修产品" };
const layer = createSceneLayer(source, 600 / 420, 1200 / 420);
const scene = normalizeScene({ background, extraBackgrounds: [second], backgroundMode: "layout", layers: [layer], autoAnalyze: false, inputsBound: true });
const fixture: AppNode[] = [
  { id: background.nodeId, type: "image", position: { x: 0, y: 0 }, data: { src: images.room } },
  { id: second.nodeId, type: "image", position: { x: 0, y: 100 }, data: { src: images.room2 } },
  { id: source.nodeId, type: "enhanceLocal", position: { x: 0, y: 200 }, data: { result: images.product, status: "done" } },
  { id, type: "sceneComposite", position: { x: 0, y: 0 }, data: scene },
] as AppNode[];
const nodeTypes = { sceneComposite: SceneCompositeNode };
function App() {
  const [ready, setReady] = useState(false), [editing, setEditing] = useState(false), [changed, setChanged] = useState(false);
  const nodes = useBoard(s => s.nodes), data = nodes.find(n => n.id === id)?.data as SceneCompositeData | undefined;
  useEffect(() => {
    useBoard.setState({ nodes: fixture, edges: [background, second, source].map((s, i) => ({ id: `qa-live-edge-${i}`, source: s.nodeId, target: id })) });
    setReady(true);
  }, []);
  const replace = (alternate: boolean) => {
    useBoard.setState(state => ({ nodes: state.nodes.map(node => node.id === source.nodeId ? { ...node, data: { ...node.data, result: alternate ? images.product2 : images.product } } : node) }));
    setChanged(alternate);
  };
  return <main style={{ maxWidth: 1100, margin: "24px auto", color: "var(--text-1)" }}>
    <h2>智能合成 · 多背景与上游实时联动</h2>
    <p className="sc-hint">此页不调用模型。上游精修节点切图后，节点主图与编辑器应一起更新；多背景排布明确标记为临时预览。</p>
    <div className="sc-actions"><button className="btn" onClick={() => replace(!changed)}>切换上游精修结果：{changed ? "黄色" : "绿色"}</button><button className="btn" onClick={() => { replace(true); window.setTimeout(() => replace(false), 30); window.setTimeout(() => replace(true), 60); }}>快速切图三次（最终黄色）</button><button className="btn" onClick={() => setEditing(!editing)}>打开编辑器</button>{["light", "dark", "black"].map(theme => <button className="btn" key={theme} onClick={() => document.documentElement.dataset.theme = theme}>{theme}</button>)}</div>
    <div style={{ height: 390, border: "1px solid var(--panel-border)", borderRadius: 12 }}>
      {ready && <ReactFlow nodes={nodes.filter(n => n.id === id)} edges={[]} nodeTypes={nodeTypes} fitView fitViewOptions={{ maxZoom: 1, padding: .25 }} proOptions={{ hideAttribution: true }} />}
    </div>
    {editing && data && <SceneEditor id={id} data={data} onClose={() => setEditing(false)} />}
  </main>;
}
document.documentElement.dataset.theme = "light";
const root = createRoot(document.getElementById("root")!); root.render(<App />); import.meta.hot?.dispose(() => root.unmount());
