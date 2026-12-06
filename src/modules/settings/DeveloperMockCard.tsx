/** 开发专用设置，必须经 DEV 动态加载，不能进入发行包。 */
import { useSyncExternalStore } from 'react';
import { getMockPreferences, subscribeMockPreferences, updateMockPreferences, type MockFailureMode } from '../../core/dev/mockPreferences';
import { NumberInput } from '../../ui/NumberInput';
import { Switch } from '../../ui/kit';
import { PopSelect } from '../../ui/PopSelect';
import { IcRefresh, IcSparkles } from '../../ui/icons';
import { SetCard, SetRow } from './SetUI';

export default function DeveloperMockCard() {
  const prefs = useSyncExternalStore(subscribeMockPreferences, getMockPreferences);
  return <div data-testid="mock-provider-settings"><SetCard title="开发者" badge={<span className="set-badge">测试</span>} desc="只在开发版出现，用于免费预览界面，结果不是真实模型生成。">
    <SetRow label="显示测试服务商" desc="在生图、生视频模型列表中显示；须主动选择才使用。">
      <Switch label="显示测试服务商" on={prefs.enabled} onChange={enabled => updateMockPreferences({ enabled })} />
    </SetRow>
    <SetRow label="延迟（秒）" desc="0–30秒，可查看进度与停止操作。">
      <NumberInput aria-label="测试延迟秒数" className="input sm" min={0} max={30} step={.5} value={prefs.delaySeconds} onChange={e => updateMockPreferences({ delaySeconds: Number(e.target.value) })} />
    </SetRow>
    <SetRow label="失败方式" desc="第一次失败后成功：同一模型、同一提示词手动重试即可成功。">
      <PopSelect aria-label="失败方式" title="失败方式" value={prefs.failureMode} onChange={failureMode => updateMockPreferences({ failureMode: failureMode as MockFailureMode })} options={[
        { value: 'none', label: '不失败', icon: <IcSparkles size={14} /> },
        { value: 'always', label: '总是失败', icon: <IcRefresh size={14} /> },
        { value: 'first', label: '第一次失败后成功', icon: <IcRefresh size={14} /> },
        { value: 'timeout', label: '超时', icon: <IcRefresh size={14} /> },
        { value: 'random', label: '30% 随机', icon: <IcSparkles size={14} /> },
      ]} />
    </SetRow>
    <SetRow label="随机种子" desc="相同种子按相同请求顺序复现随机失败。">
      <NumberInput aria-label="测试随机种子" className="input sm" min={0} max={4294967295} step={1} value={prefs.seed} onChange={e => updateMockPreferences({ seed: Number(e.target.value) })} />
    </SetRow>
  </SetCard></div>;
}
