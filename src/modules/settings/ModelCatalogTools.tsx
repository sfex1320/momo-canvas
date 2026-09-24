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
  return <details className="set-card model-catalog-tools">
    <summary>GPT Image 模型维护<span className="set-hint">按需更新模型列表</span></summary>
    <div className="model-catalog-content">
      <p className="set-hint">查询已配置服务商的 GPT Image 型号，保留现有模型和默认选择，不发起图片生成。</p>
      <div className="model-catalog-actions"><button className="btn sm" disabled={busy} onClick={() => void refresh()}>{busy ? "正在查询…" : "更新模型列表"}</button>
      <button className="btn sm" onClick={() => void openExternal("https://developers.openai.com/api/docs/guides/image-generation")}>查看官方说明</button></div>
      {results.length > 0 && <div className="set-hint" role="status">{results.map(r => <details key={r.id}><summary>{r.name} · {r.models.length ? `已同步 ${r.models.length} 个型号` : "未更新"}</summary><p style={{ whiteSpace: "pre-wrap" }}>{r.note}</p></details>)}</div>}
      {error && <p className="set-hint danger" role="alert">{error}</p>}
    </div>
  </details>;
}
