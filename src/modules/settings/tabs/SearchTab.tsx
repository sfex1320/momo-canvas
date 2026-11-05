/**
 * 设置面板 · 联网搜索页
 */
import { PopSelect } from "../../../ui/PopSelect";
import { useSettings } from "../../../core/stores/settingsStore";
import { SEARCH_PROVIDERS } from "../../../core/services/webSearch";
import { openExternal } from "../../../core/external";
import { IcGlobe, IcRows, IcSearch } from "../../../ui/icons";
import { type SearchProvider, type Settings } from "../../../core/types";
import { SetCard, SetPage, SetRow } from "../SetUI";

export function SearchTab() {
  const search = useSettings((s) => s.settings.search);
  const update = useSettings((s) => s.update);
  const patch = (part: Partial<Settings["search"]>) => update("search", { ...search, ...part });
  const meta = SEARCH_PROVIDERS.find((x) => x.value === search.provider);
  const site = meta?.site.replace(/^https?:\/\//, "").replace(/\/$/, "");
  return (
    <SetPage title="联网搜索" desc="开启创作助手上的 🌐 后，提问会先联网检索再作答，并给出来源。">
      <SetCard
        title="搜索接口"
        help={<>模型自带联网能力（GLM / MiniMax / 混元等）时优先用模型自己的搜索，失败自动降级到这里配置的搜索接口。<br /><br />推荐国内直连的智谱 / 博查 / LangSearch，都有免费额度或价格很低。</>}
      >
        <SetRow label="服务商" desc={meta?.desc}>
          <PopSelect
            aria-label="搜索服务商"
            value={search.provider}
            triggerIcon
            options={SEARCH_PROVIDERS.map((x) => ({ value: x.value, label: x.label, desc: x.desc, icon: <IcSearch size={13} /> }))}
            onChange={(v) => patch({ provider: v as SearchProvider })}
          />
          {meta ? (
            <button className="btn sm" title={`打开 ${meta.site}（注册 / 获取 API Key）`} onClick={() => void openExternal(meta.site)}>
              <IcGlobe size={13} /> 官网
            </button>
          ) : null}
        </SetRow>
        {meta?.needs !== "baseUrl" ? (
          <SetRow label="API Key" desc={site ? `在 ${site} 注册后获取` : undefined}>
            <input
              className="input sm set-input-wide"
              type="password"
              aria-label="搜索 API Key"
              placeholder="粘贴 API Key"
              value={search.apiKey}
              onChange={(e) => patch({ apiKey: e.target.value.trim() })}
            />
          </SetRow>
        ) : (
          <SetRow label="实例地址" desc="需开启 JSON 输出">
            <input
              className="input sm set-input-wide"
              aria-label="搜索实例地址"
              placeholder="http://127.0.0.1:8080"
              value={search.baseUrl}
              onChange={(e) => patch({ baseUrl: e.target.value.trim() })}
            />
          </SetRow>
        )}
        <SetRow label="结果条数" desc="条数越多，回答参考越全，耗时也越长">
          <PopSelect
            aria-label="搜索结果条数"
            value={String(search.maxResults)}
            triggerIcon
            options={[3, 5, 8, 10].map((n) => ({ value: String(n), label: `${n} 条`, icon: <IcRows size={13} /> }))}
            onChange={(v) => patch({ maxResults: Number(v) })}
          />
        </SetRow>
      </SetCard>
    </SetPage>
  );
}
