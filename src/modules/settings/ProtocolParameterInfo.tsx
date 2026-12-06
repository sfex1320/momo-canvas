import { useSettings } from '../../core/stores/settingsStore';
import { submitTemplateUses } from '../../core/protocolTemplate';

/** 仅展示协议参数接入情况，不展示鉴权或请求正文。 */
export function ProtocolParameterInfo({ protocol }: { protocol: string }) {
  const protocols = useSettings(s => s.settings.customProtocols);
  const backups = useSettings(s => s.settings.protocolBackups);
  const proto = protocols?.find(p => `custom:${p.id}` === protocol);
  if (!proto) return null;
  const label = (known: boolean | undefined) => known === undefined ? '模板能力未知，保留参数入口' : known ? '跟随节点设置' : '未接入，使用模板固定值或默认值';
  const backup = backups?.find(b => b.protocolId === proto.id && b.restoredAt == null);
  return <details className="set-hint">
    <summary>当前图片协议：{proto.name} · 参数接入</summary>
    <p>比例：{label(submitTemplateUses(proto, ['aspect', 'size']))}；分辨率：{label(submitTemplateUses(proto, ['resolution', 'size']))}。</p>
    {backup ? <><p>已修正旧版固定规格，原值已备份。恢复后可能忽略所选规格，且不再自动迁移。</p><button className="btn sm" onClick={() => useSettings.getState().restoreProtocolBackup(proto.id)}>恢复迁移前规格</button></> : null}
  </details>;
}
