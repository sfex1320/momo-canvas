// 独立浏览器来源，只用内存中的验收账本，不初始化用户工程或模型连接。
import { createRoot } from 'react-dom/client';
import { ReactFlowProvider } from '@xyflow/react';
import type { AgentRuntimeRun, AgentRuntimeTask, AppNode, BoardMeta } from '../../src/core/types';
import { AgentRunFeed } from '../../src/modules/agent/AgentRunFeed';
import { useBoard } from '../../src/core/stores/boardStore';
import { useAgent } from '../../src/core/stores/agentStore';
import { useAgentRuns, loadAgentRuns } from '../../src/core/agentRuntime/store';
import { createAgentWorkbenchTools, workbenchBoardFingerprint } from '../../src/core/agentRuntime/workbenchTools';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';

const run: AgentRuntimeRun = { schemaVersion: 1, id: 'g2-qa', boardId: 'g2-board', conversationId: 'g2-conversation', goal: '雨夜书店：剧本、人物小传与插画', mode: 'autonomous', status: 'succeeded', revision: 3, createdAt: 1, updatedAt: 30, summary: '当前成果已保存。人物小传旧稿按已采用的版本说明作废，剧本和插画保留返工历史。', assumptions: [], questions: [], events: [], applied: true, tasks: [], limits: { maxCalls: 24, maxCost: 0, maxRetries: 2, maxParallel: 2, perModelParallel: 2, timeoutMs: 600000, allowUnknownCost: false } };
const textTask = (id: string, goal: string, texts: string[]): AgentRuntimeTask => ({ id, nodeId: id, goal, kind: 'llmText', data: {}, dependsOn: [], inputs: [], agent: 'script', skills: [], status: 'succeeded', outputAssetIds: [], quality: [], attempts: texts.map((textOutput, i) => ({ id: `${id}-${i}`, signature: 'qa', model: 'qa', estimatedCost: 0, startedAt: 1 + i * 10, finishedAt: 5 + i * 10, status: 'done', textOutput })) });
run.tasks = [textTask('script', '雨夜书店剧本', ['店主合起旧书，窗外的路灯熄灭。', '雨夜，店主合起一本旧书，窗外的路灯随之熄灭。他重新翻开那一页，光又回到了积水中。']), textTask('character-old', '人物小传原稿', ['林岚守着父亲留下的旧书店。她习惯把遗落的书签夹回原处。']), textTask('character-new', '人物小传修正版', ['林岚守着父亲留下的旧书店。他寡言细心，习惯把遗落的书签夹回原处。'])];
const notice = '人物小传版本说明：节点「人物小传原稿」为旧版，已作废，仅保留供对照；请以节点「人物小传修正版」中的修正版为准。';
run.tasks.push({ id: 'notice', nodeId: 'notice', goal: '人物小传版本说明', kind: 'note', data: { text: notice }, dependsOn: [], inputs: [], agent: 'supervisor', skills: [], status: 'succeeded', attempts: [], outputAssetIds: [], quality: [], acceptedStaticText: { text: notice, source: 'canvas-static', acceptedAt: 25, inputSignature: 'qa', outputFingerprint: 'qa' } });
run.tasks.push({ id: 'illustration', nodeId: 'illustration', goal: '雨夜书店插画', kind: 'imageGen', data: {}, dependsOn: [], inputs: [], agent: 'production', skills: [], status: 'succeeded', outputAssetIds: ['image-2'], quality: [], attempts: [1, 2].map(i => ({ id: `image-${i}`, signature: 'qa', model: 'qa', estimatedCost: 0, startedAt: i * 10, finishedAt: i * 10 + 5, status: 'done', assetIds: [`image-${i}`] })) });
const nodes: AppNode[] = run.tasks.map((t, i) => ({ id: t.nodeId, type: t.kind, position: { x: 600, y: 400 + i * 20 }, data: { status: 'idle', ...(t.kind === 'llmText' ? { result: t.attempts.at(-1)!.textOutput } : t.data) } }));
useAgent.setState({ conversationId: run.conversationId!, running: false });
// 先完成本隔离来源的真实初始化，再注入完整画布；只置 loaded 会被后续 init 覆盖。
await useBoard.getState().init();
const boardMeta: BoardMeta = { id: run.boardId, name: '运行卡片验收画布', updatedAt: run.updatedAt };
useBoard.setState({ loaded: true, activeId: run.boardId, boards: { [run.boardId]: { meta: boardMeta, nodes, edges: [] } }, order: [run.boardId], archived: {}, nodes, edges: [] });
const injectedBoard = useBoard.getState();
if (injectedBoard.activeId !== run.boardId || injectedBoard.boards[run.boardId]?.meta.id !== run.boardId) throw Error('验收画布与任务归属不一致');
await loadAgentRuns();
if (useBoard.getState().activeId !== run.boardId || !useBoard.getState().boards[run.boardId]) throw Error('载入任务后验收画布归属发生变化');
useAgentRuns.setState({ loaded: true, runs: [run], error: undefined });

// 用真实 Store 的事务和 undo 验证一步排版；随后恢复验收账本，卡片不启动任何执行。
const original = JSON.stringify(useBoard.getState().nodes), state = () => ({ conversationId: run.conversationId!, board: { loaded: true, activeId: run.boardId, nodes: useBoard.getState().nodes, edges: useBoard.getState().edges }, runs: [run] });
let applies = 0;
const arrange = createAgentWorkbenchTools({ read: async () => state(), peek: state, apply: (boardId, fingerprint, transaction) => { applies++; useBoard.getState().applyWorkbenchTransaction(boardId, fingerprint, transaction); } })[0];
const applied = await arrange.run(arrange.validate({ operation: 'apply', scope: 'board' }), { channel: 'assistant', boardId: run.boardId, signal: new AbortController().signal });
const changed = workbenchBoardFingerprint(useBoard.getState().nodes, []) !== workbenchBoardFingerprint(nodes, []);
useBoard.getState().undo();
const restored = JSON.stringify(useBoard.getState().nodes) === original, onlyOneUndo = !useBoard.getState().canUndo;
Object.assign(window, { g2QA: { run, useBoard, proof: { applies, applied: (applied.data as { applied?: boolean }).applied, changed, restored, onlyOneUndo }, setTheme: (theme: string) => { document.documentElement.dataset.theme = theme; } } });
const style = document.createElement('style');style.textContent = 'html,body{height:auto;min-height:100%;overflow:visible}body{margin:0;background:var(--bg-app);color:var(--text-1)}#root{height:auto;min-height:100vh;overflow:visible}.g2-qa{box-sizing:border-box;width:min(460px,100%);margin:0 auto;padding:16px}.g2-qa>p{color:var(--text-3);font-size:12px;margin:0 0 12px}';document.head.append(style);
createRoot(document.getElementById('root')!).render(<ReactFlowProvider><main className="g2-qa"><p>运行卡片 · 当前成果与旧版本</p><AgentRunFeed runId={run.id} /></main></ReactFlowProvider>);
