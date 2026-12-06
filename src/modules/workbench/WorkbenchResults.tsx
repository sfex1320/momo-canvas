import { useId, useRef, useState } from "react";
import { NODE_LABEL, defaultData, useBoard } from "../../core/stores/boardStore";
import { toast, useUi } from "../../core/stores/uiStore";
import { estimateNodeSize, findNodePlacement, nodePlacementRects } from "../../core/nodePlacement";
import { uid } from "../../core/utils";
import type { AppNode, GenHistoryEntry, ImageGenData } from "../../core/types";
import { IcDiff } from "../../ui/icons";
import { Thumb } from "../../ui/Thumb";
import { VideoThumb } from "../../ui/VideoThumb";

function SelectedResults({ node, results }: { node: AppNode; results: string[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [comparison, setComparison] = useState<{ boardId: string; results: string[]; from: number; to: number; prior?: GenHistoryEntry }>();
  const picked = typeof node.data.picked === "number" && results[node.data.picked] ? node.data.picked : 0;
  const changed = comparison?.results !== results || comparison.from !== picked;
  const data = node.data as ImageGenData;
  const boardId = useBoard(state => state.activeId);
  const history = data.history?.filter(entry => entry.results.length > 0 &&
    (entry.results.length !== results.length || entry.results.some((src, index) => src !== results[index])));
  const hasOriginal = data.workbenchRemote?.boardId === boardId && data.workbenchRemote.nodeId === node.id;
  const awaitingDelivery = data.workbenchDelivery?.boardId === boardId && data.workbenchDelivery.nodeId === node.id && !data.workbenchDelivery.delivered;
  const canRestore = !hasOriginal && !awaitingDelivery;

  function compare(index: number, prior?: GenHistoryEntry) {
    setComparison({ boardId: useBoard.getState().activeId, results, from: picked, to: index, prior });
    dialog.current?.showModal();
  }

  function adopt() {
    const board = useBoard.getState();
    const current = board.nodes.find(n => n.id === node.id);
    if (comparison && !changed && board.activeId === comparison.boardId
      && current?.data.results === comparison.results && (current.data.picked ?? 0) === comparison.from
      && current.data.status !== "running") {
      const prior = comparison.prior;
      if (!prior || canRestore && (current.data as ImageGenData).history?.includes(prior)) {
        const patch = prior ? { ...prior.params, results: prior.results, picked: comparison.to, error: undefined,
          status: "done", workbenchDelivery: undefined, resultDiagnostics: prior.params.resultDiagnostics } : { picked: comparison.to };
        board.updateData(node.id, patch, { commit: true, historyStep: true, boardId: comparison.boardId });
      }
    }
    dialog.current?.close();
  }

  function makeLayoutDrafts() {
    const board = useBoard.getState();
    const source = board.nodes.find(candidate => candidate.id === node.id && candidate.selected);
    if (source?.type !== "imageGen" || source.data.status === "running") return;
    const sourceRect = nodePlacementRects(board.nodes).find(rect => rect.id === source.id);
    if (!sourceRect) return;
    const size = estimateNodeSize({ type: "imageGen" });
    const data = source.data as ImageGenData;
    const { prompt, modelId, count, resolution, quality, seed, negative, lang, creativity, background } = data;
    const nodes: AppNode[] = [];
    for (const aspect of ["1:1", "4:5", "16:9"]) {
      const id = uid();
      const position = findNodePlacement({ nodes: [...board.nodes, ...nodes], size, direction: "down",
        anchor: { x: sourceRect.x + nodes.length * (size.width + 36), y: sourceRect.y + sourceRect.height + 48 } });
      nodes.push({ id, type: "imageGen", position, data: { ...defaultData("imageGen"),
        name: `${String(source.data.name || "海报")} · ${aspect}`, prompt, modelId, count, aspect, resolution, quality, seed, negative, lang,
        creativity, background, size: "default" } });
    }
    const edges = board.edges.filter(edge => edge.target === source.id && edge.source !== source.id);
    board.insertFragment(nodes, nodes.flatMap(draft => edges.map(edge => ({ ...edge, id: uid(), target: draft.id, selected: false }))),
      { expectedBoardId: board.activeId, preserveSelection: true });
    toast("已添加 1:1、4:5、16:9 三份画幅草稿", "ok");
  }

  const design = data.workbenchDelivery ? data.workbenchDelivery.gen?.visualDesign
    : node.data.visualDesign as import("../../core/types").AssetGenMeta["visualDesign"];

  return <section className="wb-node-results" aria-label="节点结果">
    <strong>{String(node.data.name || NODE_LABEL[node.type!])}</strong>
    <div className="wb-result-grid">
      {results.map((src, index) => <button key={index} className="wb-asset"
        aria-label={index === picked ? `预览当前成品 ${index + 1}` : `对比版本 ${index + 1}`}
        onClick={() => index === picked ? useUi.getState().setLightbox(src, null, "image") : compare(index)}>
        <span><Thumb src={src} alt="" /></span><b>{index === picked ? "当前成品" : `版本 ${index + 1}`}</b>
      </button>)}
    </div>
    {design && <details className="wb-result-design"><summary>生成时的预设与品牌</summary>
      {design.brand && <p>{design.brand.name || "项目品牌"} · {design.brand.colors.join("、")}</p>}
      {design.presets.map((preset, index) => <p key={index}>{preset.category}{preset.version ? ` · 第 ${preset.version} 版` : ""} · {preset.values.join("、")}</p>)}
    </details>}
    {!!history?.length && <details className="wb-result-design"><summary>历次生成</summary>
      {history.map((entry, index) => <button className="btn sm wb-history-button" key={`${entry.ts}-${index}`} onClick={() => compare(0, entry)}>
        对比 {new Date(entry.ts).toLocaleString("zh-CN", { hour12: false })}
      </button>)}
    </details>}
    {node.type === "imageGen" && <button className="btn sm" disabled={node.data.status === "running"} onClick={makeLayoutDrafts}>创建多画幅草稿</button>}
    <dialog ref={dialog} className="wb-comparison" aria-labelledby={titleId} onClose={() => setComparison(undefined)} onKeyDown={e => e.stopPropagation()}>
      <div className="wb-compare-head"><h2 id={titleId}><IcDiff size={20} />对比版本</h2><button className="btn sm" onClick={() => dialog.current?.close()}>关闭对比</button></div>
      {comparison && <>
        <div className="wb-compare-images">
          <figure><img src={comparison.results[comparison.from]} alt="当前成品" /><figcaption>当前成品 · 版本 {comparison.from + 1}</figcaption></figure>
          <figure><img src={(comparison.prior?.results ?? comparison.results)[comparison.to]} alt="候选版本" /><figcaption>
            {comparison.prior ? "历史成品" : `候选 · 版本 ${comparison.to + 1}`}</figcaption></figure>
        </div>
        {changed && <p role="status">节点结果已更新，请关闭后重新选择候选。</p>}
        <footer><button className="btn primary" disabled={changed || node.data.status === "running" || !!comparison.prior && !canRestore} onClick={adopt}>
          {comparison.prior ? "恢复历史成品与参数" : `采用版本 ${comparison.to + 1}`}</button></footer>
      </>}
    </dialog>
  </section>;
}

function PendingImage({ node }: { node: AppNode }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const data = node.data as ImageGenData;
  const boardId = useBoard(state => state.activeId);
  const remote = data.workbenchRemote?.boardId === boardId && data.workbenchRemote.nodeId === node.id ? data.workbenchRemote : undefined;
  const deliveryPending = data.workbenchDelivery?.boardId === boardId && data.workbenchDelivery.nodeId === node.id && !data.workbenchDelivery.delivered;
  function resume() {
    setBusy(true);
    setMessage("");
    const task = remote
      ? import("../../core/workbenchImageRecovery").then(m => m.recoverWorkbenchImage(boardId, node.id))
      : import("../../core/workbenchImageDelivery").then(async m => {
        await m.finishWorkbenchImageDelivery(boardId, node.id);
        return "已将原成品入库";
      });
    void task.then(setMessage, error => setMessage(error instanceof Error ? error.message : "暂时未能恢复"))
      .finally(() => setBusy(false));
  }
  return <>
    {(remote || deliveryPending) && <div className="wb-delivery" role="group" aria-label={remote ? "原任务恢复" : "成品入库"}>
      <span>{remote ? (data.status === "running" ? "正在等待原任务成品" : "已有生成记录") : "成品已返回，待入库"}</span>
      <button className="btn sm" disabled={busy || data.status === "running"} onClick={resume}>
        {remote ? (busy ? "正在查询…" : "查询原任务") : (busy ? "正在入库…" : "继续入库")}
      </button>
    </div>}
    {message && <p role="status" className="wb-empty">{message}</p>}
  </>;
}

export function WorkbenchResults() {
  const node = useBoard(s => {
    const selected = s.nodes.filter(n => n.selected);
    return selected.length === 1 && (selected[0].type === "imageGen" || selected[0].type === "imageEdit" || selected[0].type === "videoGen")
      ? selected[0] : undefined;
  });
  if (node?.type === "videoGen") {
    const src = node.data.resultUrl;
    return typeof src === "string" && src ? <section className="wb-video-result" aria-label="视频成品">
      <button type="button" className="btn" aria-label="播放视频成品" onClick={() => useUi.getState().setLightbox(src, null, "video")}>
        <VideoThumb src={src} previewOnClick={false} />
        播放视频成品
      </button>
    </section> : <p className="wb-empty">此节点还没有视频成品。</p>;
  }
  const results = node?.data.results as string[] | undefined;
  return <>
    {node && <PendingImage key={`delivery-${node.id}`} node={node} />}
    {node && results?.length ? <SelectedResults key={node.id} node={node} results={results} /> :
      <p className="wb-empty">选中有成品的生成或编辑节点，即可查看结果。</p>}
  </>;
}
