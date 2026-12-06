// 独立浏览器来源：只注入内存任务与本地图片，不初始化用户工程或模型连接。
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ReactFlowProvider } from '@xyflow/react';
import type { AgentMsg, AgentRuntimeRun, AgentRuntimeTask, AppNode } from '../../src/core/types';
import { AgentPanel } from '../../src/modules/agent/AgentPanel';
import { useAgent } from '../../src/core/stores/agentStore';
import { useBoard } from '../../src/core/stores/boardStore';
import { loadAgentRuns, useAgentRuns } from '../../src/core/agentRuntime/store';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';

type Scene = 'running' | 'completed' | 'paused' | 'failed' | 'thinking' | 'steps-running' | 'steps-done' | 'steps-failed' | 'selection';
const poster = (title: string, color: string) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640"><rect width="640" height="640" fill="#e9e9e6"/><rect x="56" y="56" width="528" height="528" rx="18" fill="${color}"/><circle cx="320" cy="290" r="136" fill="#f4e8c8"/><path d="M170 370 320 130 470 370Z" fill="#243c40"/><text x="88" y="500" font-family="sans-serif" font-size="46" fill="#fff">${title}</text><text x="90" y="544" font-family="sans-serif" font-size="20" fill="#fff">MOMO / DESIGN STUDY</text></svg>`);
const images = [poster('ORIGINAL', '#587b70'), poster('ENHANCED', '#626b92'), poster('VECTOR', '#9e7559')];
const goals = ['放大到 3840×3840', '制作另一张海报', '整理最终图片'];
const conversationId = 'p19-ui-conversation', boardId = 'p19-ui-board';
const task = (index: number, status: AgentRuntimeTask['status']): AgentRuntimeTask => ({
  id: 'task-' + index, nodeId: 'result-' + index, goal: goals[index], kind: 'imageGen', agent: 'production', skills: [],
  data: {}, dependsOn: [], inputs: [], status, outputAssetIds: status === 'succeeded' ? ['asset-' + index] : [], quality: [],
  ...(status === 'failed' ? { error: '模型连接中断，请检查连接后继续。' } : {}),
  attempts: status === 'succeeded' ? [{ id: 'attempt-' + index, signature: 'p19-fixture', model: 'qa::image', estimatedCost: 0, startedAt: 1000, finishedAt: 4000, status: 'done', assetIds: ['asset-' + index] }] : [],
});
const makeRun = (scene: Scene, history = false): AgentRuntimeRun => {
  const completed = scene === 'completed' || history;
  const phase = completed ? 'completed' : scene === 'running' ? 'executing' : 'stopped';
  const run: AgentRuntimeRun = {
    schemaVersion: 1, id: history ? 'p19-history' : 'p19-current', boardId, conversationId,
    goal: history ? '此前的封面设计' : '把原图放大，制作三个海报版本，并整理到画布',
    mode: 'autonomous', status: completed ? 'succeeded' : scene === 'running' ? 'running' : scene === 'failed' ? 'failed' : 'paused',
    revision: 1, createdAt: 1, updatedAt: 4000, summary: '保留原图与当前成果，继续完成画布设计。', assumptions: [], questions: [], applied: true,
    tasks: [task(0, 'succeeded'), task(1, completed ? 'succeeded' : scene === 'running' ? 'running' : scene === 'failed' ? 'failed' : 'pending'), task(2, completed ? 'succeeded' : 'pending')],
    events: [{ id: 'event-1', at: 1, type: 'task', message: '当前执行 1/3；内部任务 id=task-0。' }],
    limits: { maxCalls: 24, maxCost: 0, maxRetries: 0, maxParallel: 2, perModelParallel: 2, timeoutMs: 600000, allowUnknownCost: false },
    goalSupervisor: { schemaVersion: 1, enabled: true, originalGoal: '把原图放大，制作三个海报版本，并整理到画布', phase,
      round: 3, maxRounds: 8, modelKey: 'qa::text', modelsSignature: 'qa-config', deliverables: [{ id: 'required-images', title: '三张海报', source: 'original-goal', required: true, sourceText: '制作三个海报版本', kind: 'image', minCount: 3 }],
      receipts: [], coverage: [], reworkCount: 0, reworkedTaskIds: [], manifestFrozen: true, createdAt: 1, updatedAt: 4000,
      ...(phase === 'stopped' ? { stopReason: scene === 'failed' ? '批次执行或增量落图停止：模型连接中断' : '总控上下文超过有界读取上限，未静默丢弃正文或目录', pauseReason: 'error' as const } : {}),
    },
  };
  return run;
};
const node = (index: number, selected = false): AppNode => ({ id: 'result-' + index, type: 'imageGen', selected, position: { x: index * 500, y: 0 },
  data: { status: 'done', results: [images[index]], picked: 0, width: 3840, height: 3840, resultW: 3840, resultH: 3840, elapsedMs: 3000, name: goals[index] } });
let remount: (() => void) | undefined;
let setPanelOpen: ((open: boolean) => void) | undefined;
const setScene = (scene: Scene) => {
  const chat = scene === 'thinking', stepScene = scene.startsWith('steps-'), selection = scene === 'selection';
  const messages: AgentMsg[] = chat ? [{ id: 'chat', role: 'assistant', kind: 'chat', text: '', reasoning: '正在梳理构图与颜色。\n'.repeat(40), time: Date.now() }]
    : stepScene ? [{ id: 'steps', role: 'assistant', kind: 'agent', text: scene === 'steps-running' ? '' : '当前结果已保存。', time: Date.now(),
      steps: [{ id: 's1', kind: 'think', text: '分析画面构图', status: 'done' }, { id: 's2', kind: 'image', text: scene === 'steps-failed' ? '生成图片失败，请检查连接' : '生成图片', status: scene === 'steps-running' ? 'running' : scene === 'steps-failed' ? 'error' : 'done' }] }]
    : [{ id: 'message', role: 'assistant', kind: 'agent', text: selection ? '已准备好，可以添加画布图片作参考。' : '我会先准备图片，再整理到画布。', time: Date.now(), ...(!selection ? { agentRunId: 'p19-current' } : {}) }];
  const nodes = [node(0), node(1), node(2), { id: 'plain-text', type: 'prompt', position: { x: 0, y: 600 }, data: { text: '不是图片', result: images[0], status: 'done' } } as AppNode];
  useBoard.setState({ loaded: true, activeId: boardId, nodes, edges: [], boards: {} });
  useAgentRuns.setState({ loaded: true, runs: chat || stepScene || selection ? [] : [makeRun(scene), makeRun('completed', true)], error: undefined });
  useAgent.setState({ conversationId, messages, running: chat || scene === 'steps-running', attachments: [], mediaAttachments: [], referenceMode: 'auto', draft: '', resolver: null });
  remount?.();
};
await loadAgentRuns();
await useAgent.getState().initPrefs();
const patchMessage = (patch: Partial<AgentMsg>, running?: boolean) => useAgent.setState(s => ({ messages: s.messages.map(m => ({ ...m, ...patch })), ...(running === undefined ? {} : { running }) }));
Object.assign(window, { p19QA: {
  setScene, patchMessage, images, useBoard, useAgent, useAgentRuns,
  remountPanel: () => remount?.(),
  panelOpen: (open: boolean) => setPanelOpen?.(open),
  select: (ids: string[]) => useBoard.setState(s => ({ nodes: s.nodes.map(n => ({ ...n, selected: ids.includes(n.id) })) })),
  finishRun: () => useAgentRuns.setState(s => ({ runs: s.runs.map(r => r.id === 'p19-current' ? makeRun('completed') : r) })),
  setTheme: (theme: string) => { document.documentElement.dataset.theme = theme; },
} });
const style = document.createElement('style');
style.textContent = 'html,body,#root{height:100%;min-height:100%;overflow:hidden}body{margin:0;background:var(--bg-app);color:var(--text-1)}.p19-qa{height:100%;display:flex;justify-content:center}.p19-qa>.agent-panel{position:relative;inset:auto;width:min(var(--agent-w,400px),100%);max-width:100%;height:100%;flex:none;box-shadow:none}';
document.head.append(style);
function Host() { const [version, setVersion] = useState(0), [open, setOpen] = useState(true); remount = () => setVersion(v => v + 1); setPanelOpen = setOpen; return <ReactFlowProvider><main className="p19-qa">{open && <AgentPanel key={version} />}</main></ReactFlowProvider>; }
setScene('running');
createRoot(document.getElementById('root')!).render(<Host />);
