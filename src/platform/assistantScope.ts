import type { CanvasConversationScope } from "../core/agentRuntime/canvasConversationIndex";
import { requireCloudSpace, useCloudSession } from "./cloudSession";
import { isWebCloudApp } from "./env";

export function assistantScopeForCanvas(boardId: string): CanvasConversationScope {
  if (!isWebCloudApp) return { workspace: "local", boardId, check: () => {}, showLegacy: true };
  const workspace = requireCloudSpace();
  const userId = useCloudSession.getState().user?.id;
  const check = () => {
    if (!userId || requireCloudSpace() !== workspace || useCloudSession.getState().user?.id !== userId) {
      throw Error("登录账号或工作空间已变化，请重新打开对话");
    }
  };
  return { workspace, boardId, check, showLegacy: workspace === `user:${userId}` };
}
