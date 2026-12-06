import { useEffect, useState } from 'react';
import { isTauri, errMsg } from '../../core/utils';
import { useSkills } from '../../core/stores/skillStore';
import type { MomoSkill } from '../../core/skillTypes';
import { scanSkillDirectories, importSkillDirectory, checkSkillSourceUpdate, applySkillSourceUpdate } from '../../core/skillDirectory';
import { AskCard } from '../director/AskCard';
import {IcCheck,IcWarn,IcUpload,IcRefresh} from '../../ui/icons';

type SourceCheck = Awaited<ReturnType<typeof checkSkillSourceUpdate>>;
export function SkillDirectoryTools({ onImport, onWarnings }: { onImport: (skill: MomoSkill) => void; onWarnings: (warnings: string[]) => void }) {
  const skills = useSkills(s => s.skills);
  const loaded = useSkills(s => s.loaded);
  const [folders, setFolders] = useState<Array<{ path: string; name: string }>>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [checks, setChecks] = useState<Record<string, SourceCheck>>({});
  const [busy, setBusy] = useState(false);
  const [update, setUpdate] = useState<{ skill: MomoSkill; check: SourceCheck }>();
  const check = async () => {
    if (!isTauri) return;
    setBusy(true);
    try {
      const result: Record<string, SourceCheck> = {};
      for (const skill of useSkills.getState().skills.filter(s => s.sourceDirectory)) result[skill.id] = await checkSkillSourceUpdate(skill);
      setChecks(result);
    } catch (e) { onWarnings([errMsg(e)]); }
    finally { setBusy(false); }
  };
  useEffect(() => { if(loaded)void check(); }, [loaded]);
  const pick = async () => {
    setBusy(true);
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const path = await open({ directory: true, multiple: false, title: '选择 Skill 目录或包含多个 Skill 的目录' });
      if (typeof path !== 'string') return;
      const rows = await scanSkillDirectories(path);
      setFolders(rows); setSelected(rows.map(r => r.path));
      if (!rows.length) onWarnings(['此目录没有找到 SKILL.md。请选择 Skill 本身或其上级目录。']);
    } catch (e) { onWarnings([errMsg(e)]); }
    finally { setBusy(false); }
  };
  return <div className="skill-directory-tools">
    <div className="skill-tool-actions">
      <button className="btn sm" disabled={!isTauri || busy} onClick={() => void pick()}><IcUpload size={13}/>从文件夹导入</button>
      <button className="btn sm" disabled={!isTauri || busy} onClick={() => void check()}><IcRefresh size={13}/>{busy ? '正在检查…' : '检查来源更新'}</button>
      {!isTauri && <span className="set-hint">文件夹导入与来源同步需要桌面版；浏览器可导入 ZIP。</span>}
    </div>
    {folders.length > 0 && <div className="skill-import-list">
      <b>选择要导入的 Skill</b>
      <div className="skill-folder-rows">{folders.map(f => {const on=selected.includes(f.path);return <button type="button" role="checkbox" aria-checked={on} key={f.path} className={`skill-ctx skill-folder-row${on?' on':''}`} title={f.path} onClick={()=>setSelected(on?selected.filter(p=>p!==f.path):[...selected,f.path])}><span className="skill-ctx-box">{on&&<IcCheck size={10}/>}</span><span>{f.name}</span></button>;})}</div>
      <button className="btn sm primary" disabled={busy || !selected.length} onClick={() => void (async () => {
        setBusy(true);
        try { for (const path of selected) { const result = await importSkillDirectory(path); onWarnings(result.warnings); onImport(result.skill); } setFolders([]); }
        catch (e) { onWarnings([errMsg(e)]); } finally { setBusy(false); }
      })()}>预览职能与位置</button>
      <button className="btn sm" onClick={() => setFolders([])}>取消</button>
    </div>}
    {skills.filter(s => s.sourceDirectory).map(skill => {
      const result = checks[skill.id];
      return <div key={skill.id} className="skill-source-row" title={result?.warnings.join('\n')}>
        {result?.status==='missing'?<IcWarn size={14} className="skill-source-warning"/>:result?.status==='updated'?<IcRefresh size={14}/>:<IcCheck size={14}/>}
        <span className="set-hint skill-source-copy">
        <b>{skill.name}</b> · {result?.status === 'updated' ? '来源有更新' : result?.status === 'missing' ? '来源不可用' : result ? '来源已同步' : '尚未检查'}
        {result?.locallyModified && ' · MOMO 内有修改'}</span>
        {result?.status === 'updated' && <button className="btn sm" onClick={() => setUpdate({ skill, check: result })}>查看并更新</button>}
      </div>;
    })}
    {update && <AskCard text={<div className="skill-update-confirm"><b>更新「{update.skill.name}」</b><p className="set-hint">正文 {update.check.summary.beforeChars} → {update.check.summary.afterChars} 字</p><dl className="skill-update-summary"><dt>新增参考</dt><dd>{update.check.summary.added.join('、') || '无'}</dd><dt>移除参考</dt><dd>{update.check.summary.removed.join('、') || '无'}</dd></dl>{update.check.locallyModified && <p className="set-hint warn" title="取消可保留当前版本"><IcWarn size={14}/>你在 MOMO 内改过此 Skill，更新将覆盖修改。</p>}{update.check.warnings.map(w=><p className="set-hint" key={w}>{w}</p>)}</div>} okText={update.check.locallyModified ? '覆盖本地修改并更新' : '更新 Skill'} onCancel={() => setUpdate(undefined)} onConfirm={async () => {
      try { const next = applySkillSourceUpdate(update.skill, update.check, true); await useSkills.getState().install(next); setUpdate(undefined); setChecks(old => ({ ...old, [next.id]: { ...update.check, status: 'current', locallyModified: false } })); }
      catch (e) { onWarnings([errMsg(e)]); }
    }}/>} 
  </div>;
}
