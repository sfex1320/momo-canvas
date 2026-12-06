import { useState } from 'react';
import { useSkills } from '../../../core/stores/skillStore';
import { useDirector } from '../../../core/stores/directorStore';
import { useUi } from '../../../core/stores/uiStore';
import { buildH3SuiteProposal, confirmH3SuiteProposal } from '../../../core/studio/h3SkillKit';
import { AskCard } from '../../director/AskCard';
import {IcCheck,IcWarn,IcWand} from '../../../ui/icons';
import type { DirectorProject } from '../../../core/types';

export function H3SuiteOffer({project}: {project: DirectorProject}) {
  const skills = useSkills(s => s.skills);
  const [show, setShow] = useState(false);
  const proposal = buildH3SuiteProposal(skills);
  return <>
    <button className="st-btn sm" onClick={() => setShow(true)}><IcWand size={12}/>一键套用 H3 拍片套件</button>
    {show && <AskCard text={<div className="h3-suite-confirm"><b>一键套用 H3 拍片套件</b><p className="ds-hint">确认后绑定到本项目，已有绑定保留。</p><div className="h3-suite-stages">{proposal.stages.map((s,i) => <div className="h3-suite-stage" key={s.id}><span className="h3-suite-number">{i+1}</span><div><b>{s.label}</b><span className="ds-hint">{s.skill?.name ?? '未设置'}</span></div>{s.skill?<IcCheck size={14} className="h3-status ok"/>:<IcWarn size={14} className="h3-status warning"/>}</div>)}</div>{!proposal.complete && <p className="ds-hint">缺少 {proposal.missing.join('、')}，请先确认职能。</p>}</div>} okText={proposal.complete ? '确认套用' : '打开 Skill 管理器'} onCancel={() => setShow(false)} onConfirm={() => {
      if (!proposal.complete) { useUi.getState().setSkillMgrOpen(true); setShow(false); return; }
      const bindings = confirmH3SuiteProposal(proposal, true);
      const current = useDirector.getState().getById(project.id);
      if (bindings && current) useDirector.getState().updateProject(project.id, {skillBindings: [...(current.skillBindings ?? []), ...bindings.filter(b => !current.skillBindings?.some(x => x.skillId === b.skillId))]});
      setShow(false);
    }}/>} 
  </>;
}
