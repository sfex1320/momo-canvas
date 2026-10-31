import { createRoot } from 'react-dom/client';
import { SettingsDialog } from '../../src/modules/settings/SettingsDialog';
import { useSettings } from '../../src/core/stores/settingsStore';
import { useUi } from '../../src/core/stores/uiStore';
import { useLocalMcpRuntime } from '../../src/core/localMcp/runtime';
import { useLocalMcpTasks, type LocalMcpTask } from '../../src/core/localMcp/tasks';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/settings/settings.css';

await useSettings.getState().init();
Object.assign(window, { localMcpQA: { useSettings, useLocalMcpRuntime, useLocalMcpTasks,
  populate: () => {
    const now = Date.now();
    const task: LocalMcpTask = { taskId: 'pending', capability: 'canvas.create_workflow', args: { nodes: [{ key: 'prompt', kind: 'prompt', data: { text: '创建三张不同构图的白猫海报' } }], edges: [] }, boardId: 'qa-board', selectedNodeIds: [], title: '建立画布工作流', review: '新增可编辑节点，仅建立连线。生成需另外提交运行任务。', status: 'awaiting_review', createdAt: now, updatedAt: now };
    useLocalMcpTasks.setState({ tasks: [...Array.from({length: 35}, (_, i) => ({ ...task, taskId: `done-${i}`, status: 'done' as const })), task] });
  },
} });
createRoot(document.getElementById('root')!).render(<SettingsDialog />);
useUi.getState().openSettings('mcp');
