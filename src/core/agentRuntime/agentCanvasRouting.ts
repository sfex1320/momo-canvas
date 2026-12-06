import { assistantScopeForCanvas } from "../../platform/assistantScope";
import { openAgentCanvasConversation, useAgent } from "../stores/agentStore";
import { useBoard } from "../stores/boardStore";

let initialized: Promise<void> | undefined;

export function initAgentCanvasRouting(): Promise<void> {
  if (initialized) return initialized;
  const open = async (boardId: string) => {
    try { await openAgentCanvasConversation(assistantScopeForCanvas(boardId)); }
    catch (error) {
      if (useBoard.getState().activeId === boardId) {
        useAgent.setState({ conversationError: error instanceof Error ? error.message : "无法打开画布对话" });
      }
    }
  };
  useBoard.subscribe((board, previous) => {
    if (board.loaded && board.activeId !== previous.activeId) void open(board.activeId);
  });
  return initialized = open(useBoard.getState().activeId);
}

export function retryAgentCanvasConversation() {
  return openAgentCanvasConversation(assistantScopeForCanvas(useBoard.getState().activeId));
}
