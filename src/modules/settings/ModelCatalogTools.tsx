import { useState } from "react";
import { refreshGptProviders, type ModelRefreshResult } from "../../core/modelCatalog";
import { openExternal } from "../../core/external";

export function ModelCatalogTools() {
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<ModelRefreshResult[]>([]);
  const [error, setError] = useState("");
  const refresh = async () => {
    setBusy(true); setError("");
    try { setResults(await refreshGptProviders()); }
    catch { setError("同步未完成，请稍后重试"); }
    finally { setBusy(false); }
  };
  /* 外层折叠由所在页面的“高级”区负责，这里只渲染内容 */
  return <div className="set-card model-catalog-tools">
    <div className="set-card-h"><span className="set-card-title">GPT Image 型号维护</span></div>
    <p className="set-hint">查询已配置服务商的 GPT Image 2.5 与 2.6 型号，保留现有模型和默认选择，不发起图片生成。</p>
    <p className="set-hint">2.6：Flare 快速、Sunburst 复杂创作；支持动图 GIF、矢量 SVG、复杂度与标注引导。</p>
    <div className="set-actions"><button className="btn sm" disabled={busy} onClick={() => void refresh()}>{busy ? "正在查询…" : "更新模型列表"}</button>
    <button className="btn sm" onClick={() => void openExternal("https://developers.openai.com/api/docs/guides/image-generation")}>查看官方说明</button></div>
    {results.length > 0 && <div className="set-hint" role="status">{results.map(r => <details key={r.id}><summary>{r.name} · {r.models.length ? `已同步 ${r.models.length} 个型号` : "未更新"}</summary><p style={{ whiteSpace: "pre-wrap" }}>{r.note}</p></details>)}</div>}
    {error && <p className="set-hint danger" role="alert">{error}</p>}
  </div>;
}
