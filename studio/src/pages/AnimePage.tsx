import { Fragment, useMemo, useState } from "react";
import { useStudio } from "../store/useStudioStore";
import { compressImageAsWebp, replaceImageExt, resolveBlogAssetUrl } from "../lib/image";
import { moegirlFetch, openExternalUrl, type MoegirlResult } from "../lib/tauri";
import { nowDateTimeStr } from "../lib/time";
import type { AnimeFormat, AnimeItem, AnimeStatus } from "../types/blog";

const STATUS_MAP: Record<AnimeStatus, string> = {
  watching: "在追",
  finished: "已看完",
  preparing: "准备追",
  dropped: "弃番",
};

const EMPTY_ANIME: AnimeItem = {
  title: "",
  format: "tv",
  status: "watching",
  progress: "",
  total: "",
  rating: "",
  finishedAt: "",
  series: "",
  cover: "",
  pageUrl: "",
  note: "",
};

export function AnimePage() {
  const { blog, setBlog, staged, vault, stageFile, confirm, showToast } = useStudio();
  const [filter, setFilter] = useState<"all" | AnimeStatus | "drafts">("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editIdx, setEditIdx] = useState<number>(-1);
  const [isDraftEdit, setIsDraftEdit] = useState(false);
  const [form, setForm] = useState<AnimeItem>(EMPTY_ANIME);
  const [showLinks, setShowLinks] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [moegirlRes, setMoegirlRes] = useState<MoegirlResult | null>(null);
  const [groupBySeries, setGroupBySeries] = useState(true);
  const [openSeries, setOpenSeries] = useState<Record<string, boolean>>({});

  const allSeriesNames = useMemo(() => {
    const set = new Set<string>();
    for (const w of blog.watching) {
      const s = (w.series || "").trim();
      if (s) set.add(s);
    }
    return Array.from(set);
  }, [blog.watching]);

  const openModal = (item: AnimeItem, idx: number, asDraft: boolean) => {
    setEditIdx(idx);
    setIsDraftEdit(asDraft);
    setForm({ ...EMPTY_ANIME, ...item });
    setShowLinks(false);
    setMoegirlRes(null);
    setModalOpen(true);
  };

  const handleSave = (asDraft: boolean) => {
    if (!form.title.trim()) {
      showToast("请填写番剧名称", true);
      return;
    }
    const clean: AnimeItem = { ...form, title: form.title.trim() };
    if (asDraft) {
      const draftItem: AnimeItem = {
        ...clean,
        savedAt: nowDateTimeStr(),
        id: clean.id || `watch-draft-${Date.now().toString(36)}`,
      };
      const nextDrafts =
        isDraftEdit && editIdx >= 0
          ? blog.watchingDrafts.map((d, i) => (i === editIdx ? draftItem : d))
          : [draftItem, ...blog.watchingDrafts];
      setBlog((prev) => ({ ...prev, watchingDrafts: nextDrafts }));
      stageFile("source/_data/watching-drafts.json", JSON.stringify(nextDrafts, null, 2), "保存番剧草稿");
      setFilter("drafts");
      setModalOpen(false);
      showToast("已存入番剧草稿箱");
      return;
    }

    let nextWatching = [...blog.watching];
    let nextDrafts = [...blog.watchingDrafts];
    if (isDraftEdit && editIdx >= 0) {
      nextDrafts.splice(editIdx, 1);
      nextWatching.unshift(clean);
      stageFile("source/_data/watching-drafts.json", JSON.stringify(nextDrafts, null, 2), "草稿转正");
    } else if (editIdx >= 0) {
      nextWatching[editIdx] = { ...nextWatching[editIdx], ...clean };
    } else {
      nextWatching.unshift(clean);
    }
    setBlog((prev) => ({ ...prev, watching: nextWatching, watchingDrafts: nextDrafts }));
    stageFile("source/_data/watching.json", JSON.stringify(nextWatching, null, 2), `保存番剧《${clean.title}》`);
    setModalOpen(false);
    showToast(`番剧《${clean.title}》已保存`);
  };

  const handlePlusEp = (idx: number) => {
    const item = blog.watching[idx];
    if (!item) return;
    const nextProg = String((Number(item.progress || 0) || 0) + 1);
    const next = blog.watching.map((w, i) => (i === idx ? { ...w, progress: nextProg } : w));
    setBlog((prev) => ({ ...prev, watching: next }));
    stageFile("source/_data/watching.json", JSON.stringify(next, null, 2), `更新《${item.title}》进度至 ${nextProg} 集`);
    showToast(`《${item.title}》进度 +1（${nextProg} 集）`);
  };

  const handleDelete = async (idx: number, draft: boolean) => {
    const item = draft ? blog.watchingDrafts[idx] : blog.watching[idx];
    const ok = await confirm({
      title: `删除${draft ? "草稿" : "番剧"}《${item?.title || "未命名"}》？`,
      message: "该记录将被移除并加入待推送队列。",
      confirmText: "确认删除",
    });
    if (!ok) return;
    if (draft) {
      const next = blog.watchingDrafts.filter((_, i) => i !== idx);
      setBlog((prev) => ({ ...prev, watchingDrafts: next }));
      stageFile("source/_data/watching-drafts.json", JSON.stringify(next, null, 2), "删除番剧草稿");
    } else {
      const next = blog.watching.filter((_, i) => i !== idx);
      setBlog((prev) => ({ ...prev, watching: next }));
      stageFile("source/_data/watching.json", JSON.stringify(next, null, 2), `删除番剧《${item?.title || ""}》`);
    }
    showToast("已删除记录");
  };

  const handleUploadCover = async (file: File) => {
    const { dataUrl, ext } = await compressImageAsWebp(file, 900, 0.84);
    const safeName = replaceImageExt(file.name, ext);
    const pubPath = `/images/watching/${safeName}`;
    stageFile(`source${pubPath}`, dataUrl, `上传番剧封面 ${safeName}`, "binary");
    setForm((prev) => ({ ...prev, cover: pubPath }));
    showToast("封面已压缩为 WebP 并预览");
  };

  const handleFetchMoegirl = async () => {
    let query = form.title.trim();
    if (form.pageUrl?.trim()) {
      try {
        const u = new URL(form.pageUrl.startsWith("http") ? form.pageUrl : `https://${form.pageUrl}`);
        const parts = u.pathname.split("/").filter(Boolean);
        if (parts.length) query = decodeURIComponent(parts[parts.length - 1]).replace(/_/g, " ");
      } catch {
        // fallback to title
      }
    }
    if (!query) {
      showToast("请先填写番剧名称或萌娘百科链接", true);
      return;
    }
    setFetching(true);
    try {
      const res = await moegirlFetch(query);
      setMoegirlRes(res);
      if (!res.found) {
        setShowLinks(true);
      }
    } catch (err) {
      showToast(`抓取失败：${String(err)}`, true);
      setShowLinks(true);
    } finally {
      setFetching(false);
    }
  };

  const coverPreviewUrl = resolveBlogAssetUrl(form.cover, staged, vault);

  const visibleItems =
    filter === "drafts"
      ? blog.watchingDrafts.map((w, idx) => ({ w, idx, draft: true }))
      : blog.watching
          .map((w, idx) => ({ w, idx, draft: false }))
          .filter(({ w }) => filter === "all" || w.status === filter);

  type VisibleEntry = { w: AnimeItem; idx: number; draft: boolean };
  type DisplayUnit =
    | { kind: "single"; entry: VisibleEntry }
    | { kind: "series"; name: string; entries: VisibleEntry[] };

  const displayUnits = useMemo<DisplayUnit[]>(() => {
    if (!groupBySeries || filter === "drafts") {
      return visibleItems.map((entry) => ({ kind: "single", entry }));
    }
    const counts = new Map<string, number>();
    for (const e of visibleItems) {
      const s = (e.w.series || "").trim();
      if (s) counts.set(s, (counts.get(s) || 0) + 1);
    }
    const seriesMap = new Map<string, VisibleEntry[]>();
    const out: DisplayUnit[] = [];
    for (const e of visibleItems) {
      const s = (e.w.series || "").trim();
      if (s && (counts.get(s) || 0) >= 2) {
        let bucket = seriesMap.get(s);
        if (!bucket) {
          bucket = [];
          seriesMap.set(s, bucket);
          out.push({ kind: "series", name: s, entries: bucket });
        }
        bucket.push(e);
      } else {
        out.push({ kind: "single", entry: e });
      }
    }
    return out;
  }, [visibleItems, groupBySeries, filter]);

  const toggleSeries = (name: string) => {
    setOpenSeries((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const renderAnimeCard = ({ w, idx, draft }: VisibleEntry) => {
    const posterUrl = resolveBlogAssetUrl(w.cover, staged, vault);
    return (
      <div key={`${draft ? "d" : "w"}-${idx}`} className="anime-card">
        <div className="anime-card-body">
          <div className="anime-poster" onClick={() => openModal(w, idx, draft)}>
            {posterUrl ? <img src={posterUrl} alt={w.title} loading="lazy" decoding="async" /> : <span>NO COVER</span>}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--text-m)" }}>
              <span style={{ color: "var(--accent)" }}>
                {draft ? "草稿" : STATUS_MAP[w.status] || w.status}
              </span>
              {" · "}
              {w.format === "movie" ? "剧场版" : "TV版"}
              {w.series ? ` · ${w.series}` : ""}
            </div>
            <div style={{ fontFamily: "var(--font-serif)", fontSize: 18, fontWeight: 500, marginTop: 4 }}>
              {w.title || "未命名"}
            </div>
            <div style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--accent)", marginTop: 4 }}>
              {w.format === "movie"
                ? w.finishedAt
                  ? `${w.finishedAt} 看完`
                  : "剧场版"
                : `${w.progress || "0"} / ${w.total || "?"} 集`}
              {w.rating ? ` · ★ ${w.rating}` : ""}
            </div>
            {w.note && <div className="anime-note-clamp">{w.note}</div>}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            paddingTop: 10,
            borderTop: "1px solid rgba(255,255,255,0.05)",
          }}
        >
          <div>
            {!draft && w.status === "watching" && w.format !== "movie" && (
              <button
                type="button"
                className="btn btn-pub"
                style={{ padding: "3px 10px", fontSize: 11 }}
                onClick={() => handlePlusEp(idx)}
              >
                ＋1 集
              </button>
            )}
          </div>
          <div style={{ display: "flex", gap: 12 }}>
            <button type="button" className="btn-text" onClick={() => openModal(w, idx, draft)}>
              编辑
            </button>
            <button type="button" className="btn-text danger" onClick={() => handleDelete(idx, draft)}>
              删除
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div>
      <div className="page-hd">
        <div>
          <h1>
            番剧 <em>Watching</em>
          </h1>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {allSeriesNames.length > 0 && filter !== "drafts" && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setGroupBySeries((v) => !v)}
            >
              {groupBySeries ? "合集折叠中" : "已平铺全部"}
            </button>
          )}
          <button type="button" className="btn btn-pub" onClick={() => openModal(EMPTY_ANIME, -1, false)}>
            + 添加番剧 / 剧场版
          </button>
        </div>
      </div>

      <div className="filter-tabs">
        {(
          [
            ["all", `全部 ${blog.watching.length}`],
            ["watching", `在追 ${blog.watching.filter((x) => x.status === "watching").length}`],
            ["finished", `已看完 ${blog.watching.filter((x) => x.status === "finished").length}`],
            ["preparing", `准备追 ${blog.watching.filter((x) => x.status === "preparing").length}`],
            ["drafts", `草稿箱 ${blog.watchingDrafts.length}`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={`filter-tab${filter === k ? " active" : ""}`}
            onClick={() => setFilter(k)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="anime-grid">
        {displayUnits.map((unit) => {
          if (unit.kind === "single") {
            return renderAnimeCard(unit.entry);
          }
          const isOpen = !!openSeries[unit.name];
          const covers: string[] = [];
          for (const e of unit.entries) {
            const url = resolveBlogAssetUrl(e.w.cover, staged, vault);
            if (url && !covers.includes(url)) covers.push(url);
            if (covers.length >= 3) break;
          }
          const ratings = unit.entries
            .map((e) => parseFloat(e.w.rating || ""))
            .filter((n) => !Number.isNaN(n));
          const avgRating = ratings.length
            ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1)
            : "";
          const finishedCount = unit.entries.filter((e) => e.w.status === "finished").length;

          return (
            <Fragment key={`series-${unit.name}`}>
              <div className={`anime-card anime-series-card${isOpen ? " is-open" : ""}`}>
                <div className="anime-card-body">
                  <div className="anime-stack" onClick={() => toggleSeries(unit.name)}>
                    {covers[2] && (
                      <div className="anime-stack-layer layer-2">
                        <img src={covers[2]} alt="" loading="lazy" decoding="async" />
                      </div>
                    )}
                    {covers[1] && (
                      <div className="anime-stack-layer layer-1">
                        <img src={covers[1]} alt="" loading="lazy" decoding="async" />
                      </div>
                    )}
                    <div className="anime-stack-layer">
                      {covers[0] ? <img src={covers[0]} alt={unit.name} loading="lazy" decoding="async" /> : <span>SERIES</span>}
                    </div>
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--text-m)" }}>
                      <span className="tag-badge" style={{ marginRight: 6 }}>合集</span>
                      {unit.entries.length} 部作品
                    </div>
                    <div style={{ fontFamily: "var(--font-serif)", fontSize: 19, fontWeight: 500, marginTop: 6 }}>
                      {unit.name}
                    </div>
                    <div style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--accent)", marginTop: 4 }}>
                      已看完 {finishedCount} / {unit.entries.length}
                      {avgRating ? ` · 均分 ★ ${avgRating}` : ""}
                    </div>
                    <div className="anime-note-clamp" style={{ color: "var(--text-m)" }}>
                      {unit.entries.map((e) => e.w.title).join(" / ")}
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    paddingTop: 10,
                    borderTop: "1px solid rgba(255,255,255,0.05)",
                  }}
                >
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ padding: "3px 10px", fontSize: 11.5 }}
                    onClick={() => toggleSeries(unit.name)}
                  >
                    {isOpen ? "收起合集 ↑" : `展开合集 (${unit.entries.length}) ↓`}
                  </button>
                  <button
                    type="button"
                    className="btn-text"
                    onClick={() => openModal({ ...EMPTY_ANIME, series: unit.name }, -1, false)}
                  >
                    + 添加同系列
                  </button>
                </div>
              </div>

              {isOpen && (
                <div className="anime-series-drawer">
                  <div className="anime-series-drawer-hd">
                    <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
                      <span className="tag-badge">SERIES</span>
                      <span style={{ fontFamily: "var(--font-serif)", fontSize: 18, color: "var(--text-p)" }}>
                        {unit.name}
                      </span>
                      <span style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--text-m)" }}>
                        {unit.entries.length} 部
                      </span>
                    </div>
                    <button type="button" className="btn-text" onClick={() => toggleSeries(unit.name)}>
                      收起 ×
                    </button>
                  </div>
                  <div className="anime-grid">
                    {unit.entries.map((entry) => renderAnimeCard(entry))}
                  </div>
                </div>
              )}
            </Fragment>
          );
        })}
      </div>

      {modalOpen && (
        <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && setModalOpen(false)}>
          <div className="modal-panel" style={{ maxWidth: 820 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
              <span style={{ fontFamily: "var(--font-mono)", fontSize: 10.5, letterSpacing: "0.14em", color: "var(--accent)" }}>
                {editIdx >= 0 ? "EDIT ANIME DOSSIER" : "NEW ANIME DOSSIER"}
              </span>
              <button type="button" className="btn-text" onClick={() => setModalOpen(false)}>
                关闭 ×
              </button>
            </div>

            <div className="anime-dossier">
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <label className="anime-dossier-poster" title="点击上传或更换封面">
                  {coverPreviewUrl ? <img src={coverPreviewUrl} alt="" loading="lazy" decoding="async" /> : <span>暂无封面</span>}
                  <span className="anime-dossier-poster-ov">更换封面</span>
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: "none" }}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) await handleUploadCover(f);
                      e.target.value = "";
                    }}
                  />
                </label>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ padding: "6px 8px", fontSize: 11 }}
                    disabled={fetching}
                    onClick={handleFetchMoegirl}
                  >
                    {fetching ? "抓取中…" : "抓萌娘百科"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ padding: "6px 8px", fontSize: 11 }}
                    onClick={() => setShowLinks((v) => !v)}
                  >
                    路径 / 链接
                  </button>
                </div>

                {showLinks && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingTop: 6, borderTop: "1px dashed var(--border)" }}>
                    <input
                      type="text"
                      className="hairline-input"
                      value={form.cover || ""}
                      onChange={(e) => setForm((prev) => ({ ...prev, cover: e.target.value }))}
                      placeholder="封面路径 /images/..."
                    />
                    <input
                      type="text"
                      className="hairline-input"
                      value={form.pageUrl || ""}
                      onChange={(e) => setForm((prev) => ({ ...prev, pageUrl: e.target.value }))}
                      placeholder="萌娘百科链接"
                    />
                  </div>
                )}
              </div>

              <div>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="番剧 / 剧场版名称…"
                  style={{
                    background: "transparent",
                    border: 0,
                    padding: "0 0 10px",
                    fontFamily: "var(--font-serif)",
                    fontSize: 26,
                    fontWeight: 500,
                  }}
                />

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 12,
                    paddingBottom: 14,
                    marginBottom: 14,
                    borderBottom: "1px solid rgba(255,255,255,0.06)",
                  }}
                >
                  <div style={{ display: "inline-flex", gap: 4 }}>
                    {(["tv", "movie"] as AnimeFormat[]).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        className={`seg-btn${form.format === fmt ? " active" : ""}`}
                        onClick={() => setForm((prev) => ({ ...prev, format: fmt }))}
                      >
                        {fmt === "tv" ? "TV版" : "剧场版"}
                      </button>
                    ))}
                  </div>
                  <span className="anime-dossier-sep" style={{ color: "var(--border-strong)" }}>·</span>
                  <div style={{ display: "inline-flex", gap: 4 }}>
                    {(["watching", "finished", "preparing", "dropped"] as AnimeStatus[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        className={`seg-btn${form.status === st ? " active" : ""}`}
                        onClick={() => setForm((prev) => ({ ...prev, status: st }))}
                      >
                        {STATUS_MAP[st]}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: "12px 20px", alignItems: "center", marginBottom: 16 }}>
                  {form.format !== "movie" && (
                    <div style={{ display: "inline-flex", alignItems: "baseline", gap: 6, fontSize: 12, color: "var(--text-m)" }}>
                      <span>进度</span>
                      <input
                        type="number"
                        className="hairline-input"
                        style={{ width: 46, textAlign: "center", fontFamily: "var(--font-mono)" }}
                        value={form.progress || ""}
                        onChange={(e) => setForm((prev) => ({ ...prev, progress: e.target.value }))}
                        placeholder="0"
                      />
                      <span>/</span>
                      <input
                        type="number"
                        className="hairline-input"
                        style={{ width: 46, textAlign: "center", fontFamily: "var(--font-mono)" }}
                        value={form.total || ""}
                        onChange={(e) => setForm((prev) => ({ ...prev, total: e.target.value }))}
                        placeholder="12"
                      />
                      <span>集</span>
                    </div>
                  )}
                  <div style={{ display: "inline-flex", alignItems: "baseline", gap: 6, fontSize: 12, color: "var(--text-m)" }}>
                    <span>评分 ★</span>
                    <input
                      type="text"
                      className="hairline-input"
                      style={{ width: 48, textAlign: "center", fontFamily: "var(--font-mono)" }}
                      value={form.rating || ""}
                      onChange={(e) => setForm((prev) => ({ ...prev, rating: e.target.value }))}
                      placeholder="9.5"
                    />
                  </div>
                  <div style={{ display: "inline-flex", alignItems: "baseline", gap: 6, fontSize: 12, color: "var(--text-m)" }}>
                    <span>看完</span>
                    <input
                      type="text"
                      className="hairline-input"
                      style={{ width: 96, fontFamily: "var(--font-mono)" }}
                      value={form.finishedAt || ""}
                      onChange={(e) => setForm((prev) => ({ ...prev, finishedAt: e.target.value }))}
                      placeholder="YYYY-MM-DD"
                    />
                  </div>
                  <div style={{ display: "inline-flex", alignItems: "baseline", gap: 6, fontSize: 12, color: "var(--text-m)" }}>
                    <span>系列</span>
                    <input
                      type="text"
                      list="anime-series-list"
                      className="hairline-input"
                      style={{ width: 140 }}
                      value={form.series || ""}
                      onChange={(e) => setForm((prev) => ({ ...prev, series: e.target.value }))}
                      placeholder="选择或输入合集名"
                    />
                    <datalist id="anime-series-list">
                      {allSeriesNames.map((s) => (
                        <option key={s} value={s} />
                      ))}
                    </datalist>
                  </div>
                </div>

                {moegirlRes && (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                      padding: "10px 12px",
                      marginBottom: 14,
                      background: "var(--surface2)",
                      border: "1px solid var(--border)",
                      borderRadius: "var(--r-xs)",
                      fontSize: 12,
                    }}
                  >
                    <div>
                      <strong style={{ color: "var(--accent)" }}>
                        {moegirlRes.found ? `已抓到：《${moegirlRes.title}》` : `未找到「${moegirlRes.title}」`}
                      </strong>
                      <span style={{ color: "var(--text-b)", marginLeft: 8 }}>
                        {moegirlRes.found
                          ? `${moegirlRes.cover ? "✓ 封面" : "无封面"}${moegirlRes.total_episodes ? ` · ${moegirlRes.total_episodes} 集` : ""}`
                          : "可跳转萌娘搜索并复制条目链接"}
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ padding: "4px 9px", fontSize: 11 }}
                        onClick={() => openExternalUrl(moegirlRes.search_url)}
                      >
                        去萌娘搜索 ↗
                      </button>
                      {moegirlRes.found && (
                        <button
                          type="button"
                          className="btn btn-pub"
                          style={{ padding: "4px 9px", fontSize: 11 }}
                          onClick={() => {
                            setForm((prev) => ({
                              ...prev,
                              title: prev.title || moegirlRes.title,
                              pageUrl: moegirlRes.page_url || prev.pageUrl,
                              cover: moegirlRes.cover || prev.cover,
                              total: prev.total || moegirlRes.total_episodes,
                            }));
                            setMoegirlRes(null);
                            showToast("已应用萌娘百科资料");
                          }}
                        >
                          应用
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ padding: "4px 9px", fontSize: 11 }}
                        onClick={() => setMoegirlRes(null)}
                      >
                        关闭
                      </button>
                    </div>
                  </div>
                )}

                <textarea
                  rows={5}
                  value={form.note || ""}
                  onChange={(e) => setForm((prev) => ({ ...prev, note: e.target.value }))}
                  placeholder="写下看完这部作品的真实感受…"
                  style={{
                    background: "transparent",
                    border: 0,
                    borderTop: "1px solid rgba(255,255,255,0.06)",
                    borderRadius: 0,
                    padding: "14px 0 4px",
                    fontSize: 14,
                    lineHeight: 1.85,
                  }}
                />
              </div>
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 10,
                marginTop: 20,
                paddingTop: 14,
                borderTop: "1px solid rgba(255,255,255,0.06)",
              }}
            >
              <button type="button" className="btn btn-ghost" onClick={() => handleSave(true)}>
                存入草稿箱
              </button>
              <button type="button" className="btn btn-pub" onClick={() => handleSave(false)}>
                保存番剧
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
