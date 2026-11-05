import { registerCapability } from "../capability";
import { readCanvasContext } from "./context";
import { canvasPlansSummary, proposeCanvasPlan } from "./runtime";
import { getCanvasPlan, loadCanvasPlans } from "./store";
import { previewCanvasRun, showCanvasRunPreview, useCanvasReviews } from "./execution";

registerCapability({
  id: "canvas.selection_context", meta: { category: "read", costClass: "none", output: "text", landsOnCanvas: false }, title: "读取画布选区", risk: "read",
  description: "读取本轮绑定画布的结构化选区、上游、真实输出引用、已配置模型与待审计划；三种广告方案先查此工具",
  inputSchema: { type: "object", properties: {} }, validate: () => ({}), confirm: () => ({ type: "none" }),
  run: async (_args, ctx) => {
    if (!ctx.boardId) throw new Error("缺少本轮目标画布，不能猜测活动画布");
    await loadCanvasPlans();
    const context = readCanvasContext(ctx.boardId, ctx.selectedNodeIds ?? []);
    const data = { ...context, plans: canvasPlansSummary(ctx.boardId) };
    return { text: JSON.stringify(data), data };
  },
});

registerCapability({
  id: "canvas.review_execution", meta: { category: "generate", costClass: "none", output: "text", landsOnCanvas: false }, title: "预览剩余画布生成", risk: "write",
  description: "用户要求生成三个方案、继续任务或重试失败分支时使用。taskId 必须来自画布查询；stage 为 image 或 video。只把尚需执行项和费用送到助手确认卡，不提交生成。",
  inputSchema: { type: "object", properties: { taskId: { type: "string" }, stage: { enum: ["image", "video"] } }, required: ["taskId"] },
  validate: value => { const a = value as Record<string, unknown>; if (!a || typeof a.taskId !== "string" || (a.stage !== undefined && a.stage !== "image" && a.stage !== "video")) throw new Error("任务 ID 或执行阶段不正确"); return { taskId: a.taskId, video: a.stage === "video" }; },
  confirm: () => ({ type: "proposal" }),
  run: async (a, ctx) => { await loadCanvasPlans(); if (getCanvasPlan(a.taskId).boardId !== ctx.boardId) throw new Error("不能执行其他画布任务"); const preview = await previewCanvasRun(a.taskId, a.video); showCanvasRunPreview(a.taskId, preview); return { text: `已在任务卡列出 ${preview.steps.length} 项待生成内容，跳过 ${preview.skipped} 项已完成结果。请查看模型与费用后点击“确认生成”。`, data: preview }; },
});

registerCapability({
  id: "canvas.propose_video", meta: { category: "generate", costClass: "none", output: "text", landsOnCanvas: false }, title: "预览选版视频方案", risk: "write",
  description: "用户明确选择某个已生成候选并要求转视频时使用。candidateId 必须来自查询结果，不能用节点位置猜；prompt 保留用户的运动要求，duration 为明确秒数。只显示待采用卡，不落图不付费。",
  inputSchema: { type: "object", properties: { taskId: { type: "string" }, candidateId: { type: "string" }, prompt: { type: "string" }, duration: { type: "number" } }, required: ["taskId", "candidateId", "prompt", "duration"] },
  validate: value => { const a = value as Record<string, unknown>; if (!a || typeof a.taskId !== "string" || typeof a.candidateId !== "string" || typeof a.prompt !== "string" || !a.prompt.trim() || a.prompt.length > 6000 || typeof a.duration !== "number" || !Number.isFinite(a.duration) || a.duration <= 0 || a.duration > 60) throw new Error("视频方案需要真实版本 ID、运动要求与有效秒数"); return { taskId: a.taskId, candidateId: a.candidateId, prompt: a.prompt, duration: a.duration }; },
  confirm: () => ({ type: "proposal" }),
  run: async (a, ctx) => { await loadCanvasPlans(); const r = getCanvasPlan(a.taskId); if (r.boardId !== ctx.boardId || r.videoStage || !r.execution?.candidates.some(c => c.id === a.candidateId && c.kind === "image")) throw new Error("候选不在本画布任务中，或视频阶段已建立，请查看原任务"); useCanvasReviews.setState(s => ({ videos: { ...s.videos, [a.taskId]: a } })); return { text: "视频方案已放入任务卡，请审阅选中的版本、镜头要求和时长，再采用并确认视频生成。", data: a }; },
});

registerCapability({
  id: "canvas.propose_branches", meta: { category: "layout", costClass: "api", output: "text", landsOnCanvas: false }, title: "预览三个画布方案", risk: "write",
  description: "以选中的一张产品图规划三个广告分支，显示助手计划卡供用户一次应用；只规划不生图，参数 goal 为完整要求，reviseTaskId 可修订未应用计划",
  inputSchema: { type: "object", properties: { goal: { type: "string" }, reviseTaskId: { type: "string" } }, required: ["goal"] },
  validate: value => {
    const args = value as Record<string, unknown> | null;
    if (typeof args?.goal !== "string" || !args.goal.trim() || args.goal.length > 6000) throw new Error("请提供完整且不超过 6000 字的创作要求");
    if (args.reviseTaskId !== undefined && typeof args.reviseTaskId !== "string") throw new Error("修订任务 ID 不正确");
    return { goal: args.goal.trim(), reviseTaskId: args.reviseTaskId as string | undefined };
  },
  confirm: () => ({ type: "proposal" }),
  run: async (args, ctx) => {
    if (!ctx.boardId) throw new Error("缺少本轮目标画布");
    const plan = await proposeCanvasPlan(args.goal, ctx.boardId, ctx.selectedNodeIds ?? [], ctx.signal, args.reviseTaskId);
    return { text: "三个广告分支已放入下方计划卡，等待你审阅并应用到画布。应用只建立可编辑节点，本次不会执行生成。", data: { taskId: plan.taskId, status: plan.status } };
  },
});
