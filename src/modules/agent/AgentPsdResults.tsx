import { useRef, useState } from 'react';
import type { AgentRuntimeRun, AppNode } from '../../core/types';
import type { AgentPsdFile } from '../../core/agentRuntime/psdExportHost';
import './psdResults.css';

/** 普通文件成果卡；只有用户点击时才加载保存或系统文件夹接口。 */
export function PsdFileCard({ file }: { file: AgentPsdFile }) {
  const [error, setError] = useState('');
  const reveal = async () => {
    setError('');
    try { await (await import('@tauri-apps/plugin-opener')).revealItemInDir(file.path); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  return <div className="ag-psd-file" aria-label={`PSD 成果：${file.title}`}>
    {file.preview ? <img className="ag-psd-preview" src={file.preview} alt={file.title + '分层预览'} /> : null}
    <div className="ag-psd-info"><b>{`PSD · ${file.layerCount} 层（文字 ${file.editableTextCount} 层可编辑）`}</b>
      {file.pendingVerification ? <span className="gp-hint" role="status">文件已写入，本次导出检查尚未完成。</span> : null}
      <span className="gp-hint">{file.title}</span>
      <span className="gp-hint">{file.resolutionNote ?? `实际尺寸 ${file.width}×${file.height} 像素。`}</span>
      <span className="gp-hint ag-psd-path" title={file.storage === 'file' ? file.path : file.fileName}>{file.storage === 'file' ? file.path : '已交给浏览器下载 · ' + file.fileName}</span>
      {file.storage === 'file' ? <button className="btn sm" onClick={() => void reveal()}>打开所在文件夹</button> : <a className="btn sm" href={file.path} download={file.fileName}>再次下载 PSD</a>}
      {file.fallbackText.length ? <details><summary className="gp-hint">{file.fallbackText.length} 处文字保留为位图</summary><ul className="gp-hint">{file.fallbackText.map((text, i) => <li key={i}>{text}</li>)}</ul></details> : null}
      {file.notices?.length ? <details><summary className="gp-hint">配字处理说明（{file.notices.length}）</summary><ul className="gp-hint">{file.notices.map((text, i) => <li key={i}>{text}</li>)}</ul></details> : null}
      {error ? <p className="gp-hint" role="alert">{error}</p> : null}
    </div>
  </div>;
}

export function PsdNodeFiles({ data }: { data: Record<string, unknown> }) {
  const files = Array.isArray(data.psdExports) ? data.psdExports as AgentPsdFile[] : [];
  return <div className="ag-psd-results nodrag nowheel">{files.map(file => <PsdFileCard key={file.id} file={file} />)}<p className="gp-hint">本地免费；普通组按原图分辨率保留排版与配字，缺字体时保留位图。</p></div>;
}

export function AgentPsdResults({ run, nodes, activeBoardId }: { run: AgentRuntimeRun; nodes: AppNode[]; activeBoardId: string }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const acting = useRef(false);
  const taskIds = new Set(run.tasks.map(t => t.nodeId)), own = nodes.filter(n => taskIds.has(n.id) || n.data.psdRunId === run.id);
  const files = own.flatMap(n => Array.isArray(n.data.psdExports) ? n.data.psdExports as AgentPsdFile[] : []);
  const designGroups = run.designBinding ? Object.values(run.designBinding.current).flatMap(id => { const d = run.designBinding!.deliveries.find(d => d.id === id && d.status === 'current'); return d ? [d.groupId] : []; }) : [];
  const mediaKinds = new Set(['imageGen', 'imageEdit', 'enhanceLocal', 'comfy', 'vectorize', 'sceneComposite', 'relight', 'multiAngle']);
  const generated = run.tasks.filter(t => t.status === 'succeeded' && t.kind !== 'psdExport' && (mediaKinds.has(t.kind) || ['prompt', 'llmText'].includes(t.kind) && /标题|正文|文案/u.test(t.goal) && !/提示词|要求/u.test(t.goal))).map(t => t.nodeId);
  const sources = designGroups.length ? designGroups : generated;
  const sameBoard = activeBoardId === run.boardId, enabled = sameBoard && sources.length > 0 && sources.every(id => nodes.some(n => n.id === id)) && !['planning', 'running', 'canceled'].includes(run.status);
  if (!files.length && !sources.length) return null;
  const exportNow = async () => {
    if (acting.current || !enabled) return;
    acting.current = true; setBusy(true); setError('');
    try {
      const { useBoard } = await import('../../core/stores/boardStore'), { exportCanvasPsd } = await import('../../core/agentRuntime/psdExportHost');
      const b = useBoard.getState(); if (b.activeId !== run.boardId) throw Error('请回到原画布导出 PSD');
      const selected = b.nodes.filter(n => sources.includes(n.id));
      const nodeId = b.addNode('imageEdit', { x: Math.max(...selected.map(n => n.position.x + (n.measured?.width ?? 320))) + 48, y: selected[0].position.y }, { agentCapability: 'psdExport', operation: 'psdExport', psdRunId: run.id, status: 'running', progress: '正在导出分层 PSD…' }, run.boardId);
      try { await exportCanvasPsd({ boardId: run.boardId, nodeIds: sources, recordNodeId: nodeId }); useBoard.getState().updateData(nodeId, { status: 'done', progress: undefined, productionReady: true }, { result: true }); }
      catch (e) { const { discardFailedPsdRecord } = await import('../../core/canvasPsdTool'); await discardFailedPsdRecord(run.boardId, nodeId, e); throw e; }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { acting.current = false; setBusy(false); }
  };
  return <section className="ag-psd-results" aria-label="分层 PSD 成果">
    {sameBoard ? files.map(file => <PsdFileCard key={file.id} file={file} />) : files.length ? <p className="gp-hint">PSD 路径记录保留在原画布，请回到原画布查看。</p> : null}
    <button className="btn sm" disabled={!enabled || busy} onClick={() => void exportNow()}>{busy ? '正在导出 PSD…' : files.length ? '重新导出 PSD' : '导出 PSD'}</button>
    <p className="gp-hint">本地免费；普通组、表情包按原图分辨率保留排版，配字另成一层。</p>
    {error ? <p className="gp-hint" role="alert">{error}</p> : null}
  </section>;
}
