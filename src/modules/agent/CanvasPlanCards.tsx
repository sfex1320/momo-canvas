import { useEffect, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import type { CanvasPlanRecord } from "../../core/types";
import { useBoard } from "../../core/stores/boardStore";
import { useAgent } from "../../core/stores/agentStore";
import { pushError } from "../../core/stores/uiStore";
import { nodeMainImage } from "../../core/nodeImages";
import { errMsg } from "../../core/utils";
import { applyCanvasPlan, cancelCanvasPlan } from "../../core/canvasTask/runtime";
import { loadCanvasPlans, useCanvasPlans } from "../../core/canvasTask/store";
import { Thumb } from "../../ui/Thumb";
import { IcCheck, IcClose, IcImage, IcLoading, IcText } from "../../ui/icons";
import "./canvasPlans.css";
import { CanvasExecutionCard } from "./CanvasExecutionCard";

function PlanCard({ plan }: { plan: CanvasPlanRecord }) {
  const activeId = useBoard(s => s.activeId), boards = useBoard(s => s.boards);
  const src = useBoard(s=>nodeMainImage((s.activeId===plan.boardId?s.nodes:s.boards[plan.boardId]?.nodes??[]).find(n=>n.id===plan.sourceNodeId)));
  const missing = useBoard(s=>Object.values(plan.nodeIds).filter(id=>!(s.activeId===plan.boardId?s.nodes:s.boards[plan.boardId]?.nodes??[]).some(n=>n.id===id)).length);
  const running = useAgent(s => s.running);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const { fitView } = useReactFlow();
  const onBoard = activeId === plan.boardId;
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await fn(); } catch (e) { const message = errMsg(e); setError(message); pushError("画布计划", message); }
    finally { setBusy(false); }
  };
  const locate = () => {
    const board = useBoard.getState();
    if (!board.boards[plan.boardId]) { setError("原画布已关闭或不存在，请从画布历史恢复"); return; }
    board.switchBoard(plan.boardId);
    const ids = [plan.sourceNodeId, ...Object.values(plan.nodeIds)];
    useBoard.getState().onNodesChange(useBoard.getState().nodes.map(n => ({ type: "select", id: n.id, selected: ids.includes(n.id) })));
    // 等画布切换的视口恢复结束，仅响应用户点击定位，不自动缩放整张画布。
    window.setTimeout(() => {
      if (useBoard.getState().activeId === plan.boardId) void fitView({ nodes: ids.map(id => ({ id })), padding: 0.2, maxZoom: 1, duration: 200 });
    }, 120);
  };
  const label = plan.status === "preview" ? "待审阅" : plan.status === "applying" ? "落图状态待核对" : missing ? "结构已撤销或部分移除" : "已落图 · 可手动编辑";
  return <article className="ag-plan">
    <div className="ag-plan-head"><b>三个广告方案</b><span>第 {plan.planRevision} 版 · {label}</span></div>
    <p>{plan.plan.summary}</p>
    <div className="ag-plan-source">{src ? <Thumb src={src} alt="产品参考图" /> : <IcImage size={24} />}<div><b>{boards[plan.boardId]?.meta.name ?? "原画布不可用"}</b><small>引用已有产品图 · 不复制素材节点</small></div></div>
    <details open={plan.status === "preview"}><summary>三个方案与提示词</summary><ol>{plan.plan.branches.map(b => <li key={b.id}><b>{b.title}</b><small>产品图 + 提示词 → 生成图像</small><details><summary>查看提示词</summary><p>{String(plan.plan.nodes.find(n => n.ref === b.promptRef)?.data.text ?? "")}</p></details></li>)}</ol></details>
    <div className="ag-plan-note">{plan.model.name}<br />每分支 1 张 · {plan.aspect} · {plan.resolution}<br />先应用到画布，再预览费用并确认生成；生成后可直接选版制作视频。</div>
    {!onBoard ? <div className="ag-plan-note">已切换画布，请返回原画布后应用。</div> : null}
    {error ? <div className="ag-plan-error">{error}</div> : null}
    {plan.status === "applying" ? <div className="ag-plan-note">请检查原画布是否已经落图。记录未确认完成前不会自动重新应用。</div> : null}
    <div className="ag-plan-actions">
      {plan.status === "preview" ? <>
        <button className="btn sm primary" disabled={busy || running || !onBoard} onClick={() => void act(() => applyCanvasPlan(plan.taskId))}>{busy ? <IcLoading size={13} /> : <IcCheck size={13} />}应用到画布</button>
        <button className="btn sm" disabled={busy || running || !onBoard} onClick={() => useAgent.getState().setDraft(`修改画布计划 ${plan.taskId}：${plan.goal}\n调整要求：`)}><IcText size={13} />修改方案</button>
        <button className="btn sm" disabled={busy} onClick={() => void act(() => cancelCanvasPlan(plan.taskId))}><IcClose size={13} />取消</button>
      </> : null}
      <button className="btn sm" onClick={locate}>定位画布</button>
    </div>
    {plan.status === "applied" && !missing ? <CanvasExecutionCard plan={plan} /> : null}
  </article>;
}

export function CanvasPlanCards() {
  const records = useCanvasPlans(s => s.records), error = useCanvasPlans(s => s.error);
  const activeId = useBoard(s => s.activeId), boardExists = useBoard(s => !!s.boards[s.activeId]);
  useEffect(() => { void loadCanvasPlans().catch(() => {}); }, []);
  const current = records.filter(r => boardExists && r.boardId === activeId && r.status !== "cancelled");
  const pending = current.filter(r => r.status === "preview" || r.status === "applying");
  const history = current.filter(r => r.status === "applied");
  return <div className="ag-plans">
    {error ? <div className="ag-plan-error">{error}</div> : null}
    {pending.map(r => <PlanCard key={r.taskId} plan={r} />)}
    {history.length ? <details className="ag-plan-history"><summary>此前方案（{history.length}）</summary><div>{history.map(r => <PlanCard key={r.taskId} plan={r} />)}</div></details> : null}
  </div>;
}
