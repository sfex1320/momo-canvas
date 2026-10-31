import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { AppNode, SceneCompositeData, SceneInput } from "../../src/core/types";
import { useBoard } from "../../src/core/stores/boardStore";
import { createSceneLayer, normalizeScene } from "../../src/core/sceneComposite/state";
import { SceneEditor } from "../../src/modules/canvas/sceneComposite/SceneEditor";
import "../../src/styles/theme.css";
import "../../src/styles/base.css";
import "../../src/modules/canvas/canvas.css";

// 合成夹具由浏览器 Canvas 绘制；几何、控制和预览使用真实组件与渲染器。
function art(background: boolean): string {
  const c = document.createElement("canvas"); c.width = background ? 960 : 480; c.height = background ? 600 : 480;
  const x = c.getContext("2d")!;
  if (background) {
    x.fillStyle = "#bacfe0"; x.fillRect(0, 0, 960, 600);
    x.fillStyle = "#728e93"; x.fillRect(0, 325, 960, 275);
    x.fillStyle = "#d8d1bc"; x.fillRect(130, 205, 690, 340);
    x.fillStyle = "#647c87"; x.fillRect(170, 240, 610, 245);
    x.fillStyle = "#e7e2d4"; x.fillRect(260, 270, 440, 140);
  } else {
    x.clearRect(0, 0, 480, 480);
    x.fillStyle = "#384958"; x.beginPath(); x.moveTo(240, 24); x.lineTo(420, 180); x.lineTo(370, 442); x.lineTo(100, 442); x.lineTo(60, 180); x.closePath(); x.fill();
    x.fillStyle = "#f0c773"; x.beginPath(); x.arc(240, 220, 86, 0, Math.PI * 2); x.fill();
    x.fillStyle = "#1a2534"; x.font = "bold 36px sans-serif"; x.fillText("MOMO", 169, 230);
  }
  return c.toDataURL("image/png");
}
const bg: SceneInput = { src: art(true), label: "夹具：建筑背景" };
const source: SceneInput = { src: art(false), label: "夹具：透明徽章" };
const fixture = normalizeScene({ background: bg, layers: [createSceneLayer(source, 1, 1.6)], autoAnalyze: false, promptExtra: "" });

function App() {
  const [id, setId] = useState("");
  const [open, setOpen] = useState(true);
  const data = useBoard(s => s.nodes.find(n => n.id === id)?.data as SceneCompositeData | undefined);
  useEffect(() => { const nodeId = `qa-scene-${crypto.randomUUID()}`; useBoard.setState(s => ({ nodes: [...s.nodes, { id: nodeId, type: "sceneComposite", position: { x: 0, y: 0 }, data: fixture } as AppNode] })); setId(nodeId); }, []);
  return <main style={{ padding: 20, color: "var(--text-1)" }}><style>{`.qa-sc-editor .sc-editor{position:relative;top:auto;left:auto;right:auto;transform:none;width:min(1080px,calc(100vw - 40px));min-width:0;max-height:none}.qa-sc-editor .sc-sidebar{max-height:none}`}</style><h2>智能合成 · 独立交互夹具</h2><p>背景与透明素材由本页绘制。可测试自由缩放旋转、透视四角与边点、路径切线和宽度、网格点、蒙版、遮挡笔刷、图层参数以及撤销。识别和模型质量不由此夹具证明。</p><div style={{ display: "flex", gap: 8, marginBottom: 10 }}>{["light","dark","black"].map(v => <button className="btn sm" key={v} onClick={() => document.documentElement.dataset.theme = v}>{v} 主题</button>)}<button className="btn sm" onClick={() => useBoard.getState().undo()}>撤销</button><button className="btn sm" onClick={() => useBoard.getState().redo()}>重做</button><button className="btn sm" onClick={() => setOpen(!open)}>{open ? "收起" : "打开"}编辑器</button></div>{id && data && open && <div className="qa-sc-editor"><SceneEditor id={id} data={data} onClose={() => setOpen(false)} /></div>}</main>;
}
document.documentElement.dataset.theme = "light";
const root = createRoot(document.getElementById("root")!); root.render(<App />); import.meta.hot?.dispose(() => root.unmount());
