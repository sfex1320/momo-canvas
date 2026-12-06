/**
 * 设置 → 超清模型：管理本地超分/修复/人脸 ONNX 模型（查看在位状态 / 重新下载 / 删除）
 */
import { useEffect, useState } from "react";
import { LOCAL_MODELS, modelStatus, deleteModelFile, redownloadModel, type LocalModelTask } from "../../core/localModelRegistry";
import { toast, useUi } from "../../core/stores/uiStore";
import { isWebCloudApp } from "../../platform/env";
import { IcDownload, IcLoading, IcTrash } from "../../ui/icons";
import { SetCard, SetCollapse, SetPage } from "./SetUI";

type Status = Awaited<ReturnType<typeof modelStatus>> | null;
type Model = (typeof LOCAL_MODELS)[number];

/** 模型任务分组（展示顺序即数组顺序）；optional 组收进折叠区 */
const TASK_GROUPS: { task: LocalModelTask; label: string; desc: string; optional?: boolean }[] = [
  { task: "super-resolution", label: "超分模型", desc: "本地放大自动使用 Photo S" },
  { task: "repair", label: "修复预处理", desc: "仅供矢量重建的高清参考去除压缩方块" },
  { task: "face-detect", label: "人脸检测", optional: true, desc: "用于 VOSR 的自动皮肤选区" },
  { task: "face-upscale", label: "人脸增强", optional: true, desc: "仅在 VOSR 启用皮肤质感时使用" },
];

function fmtBytes(n: number): string {
  if (!n) return "—";
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** 单一状态徽标：内置 / 已下载 / 按需下载 / 未下载 */
function statusBadge(m: Model, st: Status) {
  if (isWebCloudApp && !st) return { text: "待检测", cls: "dim", title: "等待本机引擎检测" };
  if (st?.bridgeOffline) return { text: "待连接", cls: "dim", title: "连接本机引擎后检测" };
  if (isWebCloudApp && (st?.downloaded || st?.bundled)) return { text: "已就绪 · 本机复用", cls: "ok", title: st.path || "本机模型文件已就绪" };
  if (st?.downloaded && st.bundled) return { text: "已就绪", cls: "ok", title: "AppData 有重下副本，优先于内置版生效" };
  if (st?.bundled) return { text: "内置", cls: "ok", title: "随安装包内嵌分发，不占下载流量" };
  if (st?.downloaded) return { text: "已下载", cls: "ok", title: "AppData/models 中的副本" };
  if (m.optional) return { text: "按需下载", cls: "dim", title: "首次使用对应功能时自动下载" };
  return { text: "未下载", cls: "warn", title: "节点首次运行时会自动下载" };
}

export function EnhanceModelsTab() {
  const [statuses, setStatuses] = useState<Record<string, Status>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  const refresh = async () => {
    try {
      const rows = await Promise.all(LOCAL_MODELS.map(async m => [m.id, await modelStatus(m.id)] as const));
      setStatuses(Object.fromEntries(rows));
      setError("");
    } catch (e) {
      setStatuses({});
      setError(String(e));
    }
  };
  useEffect(() => {
    void refresh();
  }, []);

  const onRedownload = async (id: string) => {
    setBusy(id);
    try {
      await redownloadModel(id);
      toast("模型已重新下载并校验", "ok");
    } catch (e) {
      toast(`下载失败：${e}`, "err");
    } finally {
      setBusy(null);
      void refresh();
    }
  };
  const onDelete = async (id: string) => {
    if (!window.confirm("删除该模型文件？节点下次运行时会自动重新下载。")) return;
    setBusy(id);
    try {
      await deleteModelFile(id);
      toast("已删除", "ok");
    } catch (e) {
      toast(`删除失败：${e}`, "err");
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  const renderItem = (m: Model) => {
    const st = statuses[m.id];
    const ok = !!(st?.downloaded || st?.bundled);
    const primaryBytes = st?.downloaded ? st.bytes : (st?.bundledBytes ?? 0);
    const sizeMismatch = ok && primaryBytes > 0 && primaryBytes !== m.size;
    const badge = statusBadge(m, st);
    return (
      <div key={m.id} className="lm-item">
        <div className="lm-info">
          <div className="lm-name">
            <span className="lm-title">{m.displayName}</span>
            <span className={`set-badge ${badge.cls}`} title={badge.title}>{badge.text}</span>
            {m.bundleByDefault ? <span className="set-badge" title="生产默认，随安装包内置">默认</span> : null}
            {m.commercialUse === "non-commercial" ? <span className="set-badge warn" title="许可不允许商业内置">仅非商用</span> : null}
            {m.commercialUse === "review" ? <span className="set-badge warn">商用需复核</span> : null}
            {sizeMismatch ? <span className="set-badge danger" title={`期望 ${fmtBytes(m.size)}`}>大小不符</span> : null}
          </div>
          <div className="lm-meta">
            {m.scale}× · {m.architecture} · {fmtBytes(primaryBytes || m.size)} · {m.tags.join(" / ")} · {m.license}
          </div>
        </div>
        <div className="lm-actions">
          <button
            className="btn sm"
            disabled={!!busy || (isWebCloudApp && (!st || st.bridgeOffline))}
            title={st?.downloaded ? "重新下载到 AppData" : "下载一份 AppData 副本（覆盖内置版）"}
            onClick={() => onRedownload(m.id)}
          >
            {busy === m.id ? <IcLoading size={13} /> : <IcDownload size={13} />} {isWebCloudApp ? (busy === m.id ? "处理中…" : ok ? "重新下载" : "NAS 镜像一键下载") : "重下"}
          </button>
          <button
            className="icon-btn danger"
            aria-label={`删除 ${m.displayName}`}
            disabled={!st?.downloaded || !!busy}
            title={st?.downloaded ? "删除 AppData 副本" : st?.bundled ? "内置模型随安装包提供，不可删除" : "未下载"}
            onClick={() => onDelete(m.id)}
          >
            <IcTrash size={14} />
          </button>
        </div>
      </div>
    );
  };

  const groupCard = (g: (typeof TASK_GROUPS)[number]) => {
    const models = LOCAL_MODELS.filter((m) => m.task === g.task);
    if (!models.length) return null;
    const ready = models.filter((m) => statuses[m.id]?.downloaded || statuses[m.id]?.bundled).length;
    return (
      <SetCard key={g.task} title={g.label} badge={<span className="set-badge dim">{ready}/{models.length} 就绪</span>} desc={g.desc}>
        <div className="lm-list">{models.map(renderItem)}</div>
      </SetCard>
    );
  };

  return (
    <SetPage title="超清模型" desc={isWebCloudApp ? "通过本机引擎检测和管理 Windows 电脑上的 ONNX 模型。" : "本地超分、去块与人脸模型（DirectML）。必需模型随安装包内置，开箱即用，通常无需管理。"}>
      {(error || Object.values(statuses).some(s => s?.bridgeOffline)) && <SetCard title={error ? "模型检测失败" : "连接本机引擎"} desc={error || "连接后即可复用这台电脑已有的模型，或从 NAS 镜像下载缺少的模型。"} actions={<button className="btn sm" onClick={() => useUi.getState().openSettings("runtimeCenter")}>本地引擎与环境</button>} />}
      {isWebCloudApp ? TASK_GROUPS.map(groupCard) : <>
      {TASK_GROUPS.filter((g) => !g.optional).map(groupCard)}
      <SetCollapse title="可选模型" hint="VOSR 皮肤质感">
        {TASK_GROUPS.filter((g) => g.optional).map(groupCard)}
      </SetCollapse>
      </>}
      <p className="set-hint">只在排查“模型损坏”或想换版本时需要手动重下；重下的副本保存在 AppData/models。</p>
    </SetPage>
  );
}
