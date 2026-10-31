import { useSettings } from '../../../core/stores/settingsStore';
import { Switch } from '../../../ui/kit';
import { IcDownload, IcUpload } from '../../../ui/icons';
import { ImageRequestSettings } from '../ImageRequestSettings';
import { exportCfg, importCfg } from '../cfgIO';

/** 绘画请求和连接选项；服务商、模型与默认选择仍留在「模型配置」。 */
export function GenerationConnectionTab() {
  const directAll = useSettings(s => s.settings.network.directAll);
  const update = useSettings(s => s.update);
  return <div className="set-page model-runtime-page">
    <div className="set-page-h">
      <div className="set-page-t">生成与连接</div>
      <div className="set-page-d">调整绘画请求、上传图片和公网连接。修改后对新请求生效。</div>
    </div>

    <ImageRequestSettings />

    <div className="set-card model-runtime-card" data-testid="model-network-settings">
      <div className="set-card-h">网络连接</div>
      <div className="model-setting-toggle">
        <Switch label="公网请求直连" on={directAll} onChange={on => update('network', { directAll: on })} />
        <div className="model-setting-copy">
          <div className="model-setting-name">公网请求直连</div>
          <div className="set-hint">开启后绕过 Windows 系统代理。中转站需要代理时请关闭。</div>
        </div>
      </div>
      <div className="set-hint model-setting-footnote">本机和局域网地址始终直连，不受此开关影响。</div>
    </div>

    <div className="set-card model-runtime-card" data-testid="model-backup-settings">
      <div className="set-card-h">配置备份</div>
      <div className="model-backup-actions">
        <button className="btn sm" title="导出设置，不包含 API Key" onClick={() => void exportCfg(true)}><IcDownload size={15} /> 导出配置</button>
        <button className="btn sm" title="导出含密钥的加密配置包" onClick={() => void exportCfg(false)}><IcDownload size={15} /> 加密分享包</button>
        <button className="btn sm" title="从 .json 或 .momocfg 文件恢复设置" onClick={() => void importCfg()}><IcUpload size={15} /> 导入配置</button>
      </div>
      <div className="set-hint model-setting-footnote">普通导出不含密钥；加密分享包含密钥，请仅发送给信任的人。</div>
    </div>
  </div>;
}
