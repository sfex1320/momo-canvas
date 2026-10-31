import { useState } from 'react';
import type { AgentRunLimits, AgentTextRoutingPolicy } from '../../../core/types';
import { useAgent } from '../../../core/stores/agentStore';
import { type AgentAssistantPreferences } from '../../../core/agentRuntime/preferences';
import { agentLocalTextRoutingModels } from '../../../core/agentRuntime/models';
import { createAgentTextRouting } from '../../../core/agentRuntime/modelRouting';
import { agentFingerprint } from '../../../core/agentRuntime/fingerprint';
import { ModelPicker } from '../../../ui/ModelPicker';
import { NumberInput } from '../../../ui/NumberInput';
import { Switch } from '../../../ui/kit';

/** 新目标的默认偏好；逐任务采用、返工和恢复仍留在原任务入口。 */
export function AgentTab() {
  const state = useAgent(), prefs = state.autonomousPrefs;
  const patch = (value: Partial<AgentAssistantPreferences>) => state.setAutonomousPrefs({ ...prefs, ...value });
  const limits = (value: Partial<AgentRunLimits>) => patch({ limits: { ...prefs.limits, ...value } });
  const [routingOn, setRoutingOn] = useState(!!prefs.textRouting);
  const [policy, setPolicy] = useState<AgentTextRoutingPolicy>(() => prefs.textRouting ? structuredClone(prefs.textRouting) : { schemaVersion: 1, planningModelKey: '', allowlist: [], excludeKeys: [], excludeProviders: [] });
  const [notice, setNotice] = useState('');
  const models = agentLocalTextRoutingModels();
  const changePolicy = (value: Partial<AgentTextRoutingPolicy>) => { setPolicy(p => ({ ...p, ...value })); setNotice(''); };
  const toggle = (key: 'allowlist' | 'excludeKeys' | 'excludeProviders', value: string, checked: boolean) => {
    setPolicy(p => ({ ...p, [key]: checked ? [...new Set([...p[key], value])] : p[key].filter(k => k !== value) })); setNotice('');
  };
  const saveRouting = () => {
    if (!routingOn) return;
    try {
      const checked = createAgentTextRouting(policy, agentLocalTextRoutingModels(), 'assistant-preferences', agentFingerprint);
      patch({ textRouting: checked.policy }); setNotice('已保存本地文字策略；仅用于新目标，已有任务的名单和预算保持不变。');
    } catch (error) { setNotice(String(error).replace(/^Error:\s*/, '')); }
  };
  return <div className="set-page">
    <div className="set-page-h"><div className="set-page-t">创作助手</div><div className="set-page-d">直接在对话中说出目标即可。这里保存长期偏好，不启动任务，也不修改已有成果。</div></div>
    {state.autonomousPrefsError ? <div className="set-card"><p className="set-hint danger" role="alert">{state.autonomousPrefsError}</p><button className="btn sm" aria-label="清除失效自动选模策略" onClick={() => { state.setAutonomousPrefs({ ...prefs, textRouting: undefined }); setRoutingOn(false); }}>明确清除失效策略，使用原默认模型</button></div> : null}
    <div className="set-card">
      <div className="set-card-h">模型与回答</div>
      <label className="model-setting-copy">对话模型<ModelPicker role="chat" value={state.modelId} onChange={state.setModelId} /></label>
      <label className="model-setting-copy">绘画模型<ModelPicker role="image" value={state.imageModelId} onChange={state.setImageModelId} /></label>
      <label className="model-setting-copy">视频模型<ModelPicker role="video" value={state.videoModelId} onChange={state.setVideoModelId} /></label>
      <small className="set-hint">未单独指定时沿用「模型配置」中的角色默认；不改变服务商、协议或计费来源。</small>
      <div className="model-setting-toggle"><Switch label="助手联网搜索" on={state.webSearch} onChange={value => { if (value !== state.webSearch) state.toggleWebSearch(); }} /><span>需要时联网搜索</span></div>
      <div className="model-setting-toggle"><Switch label="助手思考模式" on={state.thinkingOn} onChange={value => { if (value !== state.thinkingOn) state.toggleThinking(); }} /><span>支持时启用思考</span></div>
    </div>
    <details className="set-card model-setting-details">
      <summary>高级：运行默认、预算与调度</summary>
      <fieldset disabled={!!state.autonomousPrefsError}>
      <label>默认运行方式<select className="input" aria-label="默认运行模式" value={prefs.mode} onChange={e => patch({ mode: e.target.value as AgentAssistantPreferences['mode'] })}><option value="autonomous">自主处理，关键处确认</option><option value="confirm">规划后确认</option><option value="manual">手动协作</option></select></label>
      <div className="set-hint">以下只作为新目标的默认值。未知结果不自动重提，费用、输入变化和硬约束仍经过原检查。</div>
      <label>最多调用（含规划与审核）<NumberInput className="input" aria-label="默认最多调用" min={1} max={100} step={1} value={prefs.limits.maxCalls} onChange={e => limits({ maxCalls: Number(e.target.value) })} /></label>
      <label>已知估价上限（元）<NumberInput className="input" aria-label="默认估价上限" min={0} max={10000} value={prefs.limits.maxCost} onChange={e => limits({ maxCost: Number(e.target.value) })} /></label>
      <label>总时限（分钟）<NumberInput className="input" aria-label="默认总时限分钟" min={1} max={120} value={prefs.limits.timeoutMs / 60000} onChange={e => limits({ timeoutMs: Number(e.target.value) * 60000 })} /></label>
      <label>同时执行任务<NumberInput className="input" aria-label="默认总并发" min={1} max={4} step={1} value={prefs.limits.maxParallel} onChange={e => limits({ maxParallel: Number(e.target.value) })} /></label>
      <label>每模型同时执行<NumberInput className="input" aria-label="默认每模型并发" min={1} max={2} step={1} value={prefs.limits.perModelParallel} onChange={e => limits({ perModelParallel: Number(e.target.value) })} /></label>
      <label>明确失败或内容违规的最多修正次数<NumberInput className="input" aria-label="默认修正次数" min={0} max={3} step={1} value={prefs.limits.maxRetries} onChange={e => limits({ maxRetries: Number(e.target.value) })} /></label>
      <div className="model-setting-toggle"><Switch label="允许未知价格或会员额度" on={prefs.limits.allowUnknownCost} onChange={value => limits({ allowUnknownCost: value })} /><span>允许未知价格或会员额度调用，仍限制总次数</span></div>
      <label>同模型终态后间隔（毫秒，0关闭）<NumberInput className="input" aria-label="默认同模型间隔" min={0} max={600000} step={1} value={prefs.modelAdmissionIntervalMs} onChange={e => patch({ modelAdmissionIntervalMs: Number(e.target.value) })} /></label>
      <small className="set-hint">间隔只约束加入原准入政策的调用；Comfy沿用原服务队列，不新增Token配额或自动熔断。全局用量与重试仍在「用量与稳定性」。</small>
      </fieldset>
    </details>
    <details className="set-card model-setting-details">
      <summary>高级：本地文字模型策略</summary>
      <div className="model-setting-toggle"><Switch label="启用本地文字自动选择" on={routingOn} onChange={value => { setRoutingOn(value); setNotice(''); if (!value) patch({ textRouting: undefined }); }} /><span>仅从明确选择的本地模型自动选择</span></div>
      <small className="set-hint">仅支持原回环本地纯文字正文；不为媒体或未知费用增加备用服务。启用后须明确保存名单、规划模型和排除项。</small>
      {routingOn ? <>
        {models.map(model => <div key={model.key}><label><input type="checkbox" aria-label={`候选模型 ${model.key}`} checked={policy.allowlist.includes(model.key)} onChange={e => toggle('allowlist', model.key, e.target.checked)} />{model.name}</label><label><input type="checkbox" aria-label={`排除模型 ${model.key}`} checked={policy.excludeKeys.includes(model.key)} onChange={e => toggle('excludeKeys', model.key, e.target.checked)} />排除此模型</label></div>)}
        {!models.length ? <div className="set-hint">当前没有明确配置的回环本地文字模型，不能保存自动选择。</div> : null}
        <label>规划模型<select className="input" aria-label="默认规划模型" value={policy.planningModelKey} onChange={e => changePolicy({ planningModelKey: e.target.value })}><option value="">请明确选择</option>{models.map(model => <option key={model.key} value={model.key}>{model.name}</option>)}</select></label>
        <label>正文锁定<select className="input" aria-label="默认正文锁定" value={policy.lockKey ?? ''} onChange={e => changePolicy({ lockKey: e.target.value || undefined })}><option value="">按原已知占用与本轮分配选择</option>{models.map(model => <option key={model.key} value={model.key}>{model.name}</option>)}</select></label>
        {[...new Set(models.map(model => model.key.split('::')[0]))].map(provider => <label key={provider}><input type="checkbox" aria-label={`排除供应商 ${provider}`} checked={policy.excludeProviders.includes(provider)} onChange={e => toggle('excludeProviders', provider, e.target.checked)} />排除供应商 {provider}</label>)}
        <button className="btn sm" aria-label="保存本地文字模型策略" onClick={saveRouting}>保存本地文字模型策略</button>
      </> : null}
      {notice ? <div className="set-hint" role="status">{notice}</div> : null}
    </details>
  </div>;
}
