import React, { useEffect, useRef, useState } from "react";
import { useStudio } from "../store/useStudioStore";
import { compressImageAsWebp, replaceImageExt, resolveBlogAssetUrl } from "../lib/image";
import { nowMinuteStr } from "../lib/time";
import type { DynamicItem, DynamicTag } from "../types/blog";

const MOMENT_DRAFT_KEY = "straycat_draft_moment_v1";

const DEFAULT_TAGS = ["note", "coffee", "teardown"] as const;
const TAG_LABELS: Record<string, string> = {
  note: "随笔",
  coffee: "Coffee · 奶茶",
  teardown: "拆机日志",
};
function formatTagLabel(tag?: string): string {
  const k = (tag || "note").trim() || "note";
  return TAG_LABELS[k] || k;
}

function renderMomentHtml(text: string): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const inl = (l: string) => {
    let s = esc(l);
    s = s.replace(/`([^`\n]+)`/g, '<code style="font-family:var(--font-mono);font-size:12px;padding:1px 4px;border-radius:3px;background:rgba(212,162,78,0.08);border:1px solid rgba(212,162,78,0.2);color:var(--accent)">$1</code>');
    s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
    s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
    s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:var(--accent)">$1</a>');
    return s;
  };
  return String(text || "")
    .split(/\r?\n/)
    .map((line) => {
      const q = line.match(/^\s*>\s?(.*)$/);
      if (q) return `<span style="display:block;padding-left:10px;border-left:2px solid var(--accent);color:var(--text-m)">${inl(q[1])}</span>`;
      const li = line.match(/^\s*[-*]\s+(.*)$/);
      if (li) return `<span style="display:block;padding-left:4px">• ${inl(li[1])}</span>`;
      return inl(line);
    })
    .join("<br />");
}

export function MomentsPage() {
  const { blog, setBlog, staged, vault, stageFile, confirm, showToast, blogEpoch } = useStudio();
  const [tag, setTag] = useState<DynamicTag>("note");
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [customDate, setCustomDate] = useState("");
  const [liveNow, setLiveNow] = useState(() => nowMinuteStr());
  const [showDateRow, setShowDateRow] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setLiveNow(nowMinuteStr()), 10000);
    return () => window.clearInterval(timer);
  }, []);
  const [images, setImages] = useState<string[]>([]);
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const [editIsDraft, setEditIsDraft] = useState(false);
  const [filter, setFilter] = useState<string>("all");
  const [customTags, setCustomTags] = useState<string[]>([]);
  const [addingTag, setAddingTag] = useState(false);
  const [newTagInput, setNewTagInput] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const allTags = (() => {
    const set = new Set<string>(DEFAULT_TAGS);
    blog.dynamics.forEach((d) => { if (d.tag && d.tag.trim()) set.add(d.tag.trim()); });
    blog.dynamicsDrafts.forEach((d) => { if (d.tag && d.tag.trim()) set.add(d.tag.trim()); });
    customTags.forEach((t) => { if (t.trim()) set.add(t.trim()); });
    if (tag && tag.trim()) set.add(tag.trim());
    return Array.from(set);
  })();

  const handleCommitNewTag = () => {
    const clean = newTagInput.trim();
    if (clean) {
      setCustomTags((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
      setTag(clean);
    }
    setNewTagInput("");
    setAddingTag(false);
  };
  const hydratedDraftRef = useRef(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(MOMENT_DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && (d.text || d.subject || (Array.isArray(d.images) && d.images.length))) {
          if (typeof d.tag === "string" && d.tag.trim()) setTag(d.tag.trim());
          if (typeof d.subject === "string") setSubject(d.subject);
          if (typeof d.text === "string") setText(d.text);
          if (typeof d.customDate === "string") setCustomDate(d.customDate);
          if (Array.isArray(d.images)) setImages(d.images);
          showToast("已自动恢复上次未发布的动态草稿");
        }
      }
    } catch {
      // ignore corrupted draft
    } finally {
      hydratedDraftRef.current = true;
    }
  }, []);

  useEffect(() => {
    if (!hydratedDraftRef.current || editIdx !== null) return;
    try {
      if (!text.trim() && !subject.trim() && images.length === 0) {
        localStorage.removeItem(MOMENT_DRAFT_KEY);
      } else {
        localStorage.setItem(
          MOMENT_DRAFT_KEY,
          JSON.stringify({ tag, subject, text, customDate, images })
        );
      }
    } catch {
      // ignore quota errors
    }
  }, [tag, subject, text, customDate, images, editIdx]);

  const resetComposer = () => {
    setTag("note");
    setSubject("");
    setText("");
    setCustomDate("");
    setShowDateRow(false);
    setImages([]);
    setEditIdx(null);
    setEditIsDraft(false);
    try {
      localStorage.removeItem(MOMENT_DRAFT_KEY);
    } catch {
      // ignore
    }
    if (bodyRef.current) bodyRef.current.style.height = "92px";
  };

  // 只有 store 明确回滚/同步（epoch 变化）时才复位；首次挂载保留已保存草稿
  const lastEpochRef = useRef(blogEpoch);
  useEffect(() => {
    if (lastEpochRef.current === blogEpoch) return;
    lastEpochRef.current = blogEpoch;
    resetComposer();
  }, [blogEpoch]);

  const handleAddFiles = async (files: File[]) => {
    if (!files.length) return;
    const added: string[] = [];
    const stamp = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const { dataUrl, ext } = await compressImageAsWebp(f, 1600, 0.84);
      const safeName = replaceImageExt(`${stamp}_${i}_${f.name || "moment"}`, ext);
      const pubPath = `/images/dynamics/${safeName}`;
      stageFile(`source${pubPath}`, dataUrl, `动态配图 ${safeName}`, "binary");
      added.push(pubPath);
    }
    setImages((prev) => [...prev, ...added]);
    showToast(`已压缩为 WebP 并添加 ${files.length} 张配图`);
  };

  const handlePublish = () => {
    const cleanText = text.trim();
    const cleanSub = subject.trim();
    if (!cleanText && !cleanSub) {
      showToast("动态内容不能为空", true);
      return;
    }
    const now = nowMinuteStr();
    const dateVal = customDate.trim() || now;
    const imgStr = images.join("|");

    let nextDynamics: DynamicItem[];
    if (editIdx !== null && !editIsDraft) {
      nextDynamics = blog.dynamics.map((d, i) =>
        i === editIdx
          ? {
              ...d,
              tag,
              title: cleanSub || undefined,
              text: cleanText,
              image: imgStr,
              date: dateVal,
              editedAt: now,
            }
          : d
      );
    } else {
      const entry: DynamicItem = {
        tag,
        text: cleanText,
        image: imgStr,
        date: dateVal,
        editedAt: now,
        publishedAt: dateVal,
      };
      if (cleanSub) entry.title = cleanSub;
      nextDynamics = [entry, ...blog.dynamics];
      const nextDrafts =
        editIdx !== null && editIsDraft
          ? blog.dynamicsDrafts.filter((_, i) => i !== editIdx)
          : blog.dynamicsDrafts;
      const nextPinned = blog.pinned.map((p) =>
        p.type === "dynamic" ? { ...p, index: Number(p.index || 0) + 1 } : p
      );
      setBlog((prev) => ({ ...prev, dynamics: nextDynamics, dynamicsDrafts: nextDrafts, pinned: nextPinned }));
      stageFile("source/_data/pinned.json", JSON.stringify(nextPinned, null, 2), "顺延置顶动态索引");
      stageFile("source/_data/dynamics.json", JSON.stringify(nextDynamics, null, 2), "发布新动态");
      if (editIdx !== null && editIsDraft) {
        stageFile("source/_data/dynamics-drafts.json", JSON.stringify(nextDrafts, null, 2), "动态草稿转正式发布");
      }
      resetComposer();
      showToast("动态已保存到待推送队列");
      return;
    }

    setBlog((prev) => ({ ...prev, dynamics: nextDynamics }));
    stageFile("source/_data/dynamics.json", JSON.stringify(nextDynamics, null, 2), "更新动态");
    resetComposer();
    showToast("动态修改已保存");
  };

  const handleSaveMomentDraft = () => {
    const cleanText = text.trim();
    const cleanSub = subject.trim();
    if (!cleanText && !cleanSub) {
      showToast("草稿内容不能为空", true);
      return;
    }
    const now = nowMinuteStr();
    const dateVal = customDate.trim() || now;
    const imgStr = images.join("|");
    const entry: DynamicItem = {
      tag,
      text: cleanText,
      image: imgStr,
      date: dateVal,
      editedAt: now,
      ...(cleanSub ? { title: cleanSub } : {}),
    };
    let nextDrafts: DynamicItem[];
    if (editIdx !== null && editIsDraft) {
      nextDrafts = blog.dynamicsDrafts.map((d, i) => (i === editIdx ? entry : d));
    } else {
      nextDrafts = [entry, ...blog.dynamicsDrafts];
    }
    setBlog((prev) => ({ ...prev, dynamicsDrafts: nextDrafts }));
    stageFile("source/_data/dynamics-drafts.json", JSON.stringify(nextDrafts, null, 2), "暂存动态草稿");
    resetComposer();
    setFilter("drafts");
    showToast("动态草稿已加入待推送队列（不会公开上线）");
  };

  const handlePublishDraftItem = (dIdx: number) => {
    const d = blog.dynamicsDrafts[dIdx];
    if (!d) return;
    const now = nowMinuteStr();
    const entry: DynamicItem = { ...d, date: d.date || now, editedAt: now, publishedAt: now };
    const nextDynamics = [entry, ...blog.dynamics];
    const nextDrafts = blog.dynamicsDrafts.filter((_, i) => i !== dIdx);
    const nextPinned = blog.pinned.map((p) =>
      p.type === "dynamic" ? { ...p, index: Number(p.index || 0) + 1 } : p
    );
    setBlog((prev) => ({ ...prev, dynamics: nextDynamics, dynamicsDrafts: nextDrafts, pinned: nextPinned }));
    stageFile("source/_data/pinned.json", JSON.stringify(nextPinned, null, 2), "顺延置顶动态索引");
    stageFile("source/_data/dynamics.json", JSON.stringify(nextDynamics, null, 2), "从草稿发布动态");
    stageFile("source/_data/dynamics-drafts.json", JSON.stringify(nextDrafts, null, 2), "移除已发布的动态草稿");
    showToast("草稿已转为正式动态");
  };

  const handleEdit = (idx: number, fromDraft = false) => {
    const d = fromDraft ? blog.dynamicsDrafts[idx] : blog.dynamics[idx];
    if (!d) return;
    setEditIdx(idx);
    setEditIsDraft(fromDraft);
    setTag(d.tag || "note");
    setSubject(d.title || "");
    setText(d.text || "");
    setCustomDate(d.date || "");
    setImages(String(d.image || "").split("|").filter(Boolean));
    bodyRef.current?.focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleDelete = async (idx: number, fromDraft = false) => {
    const d = fromDraft ? blog.dynamicsDrafts[idx] : blog.dynamics[idx];
    const snippet = (d?.title || d?.text || "").slice(0, 42);
    const ok = await confirm({
      title: `删除这条${fromDraft ? "草稿" : "动态"}？`,
      message: snippet ? `「${snippet}${snippet.length >= 42 ? "…" : ""}」` : "该条目将被移除。",
      confirmText: "确认删除",
    });
    if (!ok) return;
    if (fromDraft) {
      const next = blog.dynamicsDrafts.filter((_, i) => i !== idx);
      setBlog((prev) => ({ ...prev, dynamicsDrafts: next }));
      stageFile("source/_data/dynamics-drafts.json", JSON.stringify(next, null, 2), "删除一条动态草稿");
      showToast("草稿已删除并加入待推送队列");
    } else {
      const next = blog.dynamics.filter((_, i) => i !== idx);
      const nextPinned = blog.pinned
        .filter((p) => !(p.type === "dynamic" && Number(p.index) === idx))
        .map((p) =>
          p.type === "dynamic" && Number(p.index) > idx
            ? { ...p, index: Number(p.index) - 1 }
            : p
        );
      const pinnedChanged = JSON.stringify(nextPinned) !== JSON.stringify(blog.pinned);
      setBlog((prev) => ({
        ...prev,
        dynamics: next,
        pinned: pinnedChanged ? nextPinned : prev.pinned,
      }));
      stageFile("source/_data/dynamics.json", JSON.stringify(next, null, 2), "删除一条动态");
      if (pinnedChanged) {
        stageFile(
          "source/_data/pinned.json",
          JSON.stringify(nextPinned, null, 2),
          "删除动态后修正置顶索引"
        );
      }
      showToast("动态已删除并加入待推送队列");
    }
  };

  const handleTogglePin = (idx: number) => {
    const exists = blog.pinned.some((p) => p.type === "dynamic" && Number(p.index) === idx);
    const nextPinned = exists
      ? blog.pinned.filter((p) => !(p.type === "dynamic" && Number(p.index) === idx))
      : [...blog.pinned, { type: "dynamic" as const, index: idx }];
    setBlog((prev) => ({ ...prev, pinned: nextPinned }));
    stageFile("source/_data/pinned.json", JSON.stringify(nextPinned, null, 2), "更新动态置顶状态");
    showToast(exists ? "已取消置顶" : "已置顶到首页");
  };

  const filtered = blog.dynamics
    .map((d, idx) => ({ d, idx }))
    .filter(({ d }) => filter === "all" || (d.tag || "note") === filter);

  return (
    <div>
      <div className="page-hd">
        <div>
          <h1>
            动态 <em>Moments</em>
          </h1>
        </div>
      </div>

      <div className="moment-composer">
        <div className="moment-composer-top">
          <div className="moment-tag-tabs" style={{ flexWrap: "wrap", height: "auto", gap: "6px 14px" }}>
            {allTags.map((t) => (
              <button
                key={t}
                type="button"
                className={`moment-tag-tab${tag === t ? " active" : ""}`}
                onClick={() => {
                  setTag(t);
                  bodyRef.current?.focus();
                }}
              >
                {formatTagLabel(t)}
              </button>
            ))}
            {addingTag ? (
              <input
                type="text"
                className="hairline-input"
                autoFocus
                style={{ width: 92, fontSize: 12, padding: "2px 4px" }}
                placeholder="输入标签名"
                value={newTagInput}
                onChange={(e) => setNewTagInput(e.target.value)}
                onBlur={handleCommitNewTag}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleCommitNewTag();
                  } else if (e.key === "Escape") {
                    setAddingTag(false);
                    setNewTagInput("");
                  }
                }}
              />
            ) : (
              <button
                type="button"
                className="btn-text"
                style={{ fontSize: 11.5, color: "var(--accent)", padding: "2px 4px" }}
                onClick={() => setAddingTag(true)}
              >
                + 新标签
              </button>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <input
              type="text"
              className={`hairline-input moment-subject-inp${tag !== "note" || subject ? " show" : ""}`}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={tag === "coffee" ? "饮品 / 店铺（可选）" : tag === "teardown" ? "设备型号（可选）" : "小标题（可选）"}
            />
            {editIdx !== null && (
              <button type="button" className="btn-text" onClick={resetComposer}>
                取消编辑 #{editIdx + 1}
              </button>
            )}
          </div>
        </div>

        <textarea
          ref={bodyRef}
          className="moment-body-inp"
          value={text}
          placeholder={
            tag === "coffee"
              ? "记录这杯的味道与心情…（支持粘贴截图，Ctrl + Enter 发布）"
              : tag === "teardown"
              ? "记录这次拆机或折腾的过程…（支持粘贴截图，Ctrl + Enter 发布）"
              : "记录此刻的想法…（支持直接粘贴截图，Ctrl + Enter 发布）"
          }
          onChange={(e) => {
            setText(e.target.value);
            if (!e.target.value) {
              e.target.style.height = "92px";
            } else {
              e.target.style.height = "auto";
              e.target.style.height = `${Math.max(92, Math.min(e.target.scrollHeight, 360))}px`;
            }
          }}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
              e.preventDefault();
              handlePublish();
            }
          }}
          onPaste={async (e) => {
            const imgFiles = Array.from(e.clipboardData.items || [])
              .filter((it) => it.type.startsWith("image/"))
              .map((it) => it.getAsFile())
              .filter((f): f is File => Boolean(f));
            if (imgFiles.length) {
              e.preventDefault();
              await handleAddFiles(imgFiles);
            }
          }}
        />

        {images.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
            {images.map((src, i) => {
              const url = resolveBlogAssetUrl(src, staged, vault);
              return (
                <span
                  key={`${src}-${i}`}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "4px 8px 4px 5px",
                    background: "var(--surface2)",
                    border: "1px solid var(--border)",
                    borderRadius: "var(--r-xs)",
                    fontFamily: "var(--font-mono)",
                    fontSize: 11,
                    color: "var(--text-b)",
                  }}
                >
                  {url && <img src={url} alt="" loading="lazy" decoding="async" style={{ width: 22, height: 22, objectFit: "cover", borderRadius: 2 }} />}
                  <span>{src.split("/").pop()}</span>
                  <button
                    type="button"
                    className="btn-text danger"
                    onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                  >
                    ×
                  </button>
                </span>
              );
            })}
          </div>
        )}

        {showDateRow && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, paddingTop: 10, borderTop: "1px dashed var(--border)" }}>
            <span style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--text-m)" }}>TIME</span>
            <input
              type="text"
              className="hairline-input"
              style={{ width: 170, fontFamily: "var(--font-mono)" }}
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              placeholder="YYYY-MM-DD HH:mm"
            />
            <button
              type="button"
              className="btn-text"
              onClick={() => {
                setCustomDate("");
                setShowDateRow(false);
              }}
            >
              设为现在
            </button>
          </div>
        )}

        <div className="moment-composer-foot">
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <label className="btn-text" style={{ cursor: "pointer" }}>
              <span>+ 图片</span>
              <input
                type="file"
                accept="image/*"
                multiple
                style={{ display: "none" }}
                onChange={async (e) => {
                  await handleAddFiles(Array.from(e.target.files || []));
                  e.target.value = "";
                }}
              />
            </label>
            <button
              type="button"
              className="btn-text"
              onClick={() => {
                setShowDateRow((v) => !v);
              }}
            >
              时间 · {customDate || liveNow}
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="moment-composer-shortcut" style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "rgba(140,134,123,0.55)", whiteSpace: "nowrap" }}>
              Ctrl + Enter
            </span>
            <button type="button" className="btn btn-ghost" style={{ whiteSpace: "nowrap" }} onClick={handleSaveMomentDraft}>
              {editIdx !== null && editIsDraft ? "保存草稿" : "暂存草稿"}
            </button>
            <button type="button" className="btn btn-pub" style={{ whiteSpace: "nowrap" }} onClick={handlePublish}>
              {editIdx !== null && !editIsDraft ? "保存修改" : "发布动态"}
            </button>
          </div>
        </div>
      </div>

      <div style={{ marginTop: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, borderBottom: "1px solid var(--border)", paddingBottom: 12, marginBottom: 18 }}>
          <span style={{ fontFamily: "var(--font-serif)", fontSize: 19 }}>
            {filter === "drafts" ? `草稿箱 (${blog.dynamicsDrafts.length})` : `动态流 (${filtered.length})`}
          </span>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn-text"
              style={{ color: filter === "all" ? "var(--accent-bright)" : "var(--text-m)" }}
              onClick={() => setFilter("all")}
            >
              全部
            </button>
            {allTags.map((t) => (
              <button
                key={t}
                type="button"
                className="btn-text"
                style={{ color: filter === t ? "var(--accent-bright)" : "var(--text-m)" }}
                onClick={() => setFilter(t)}
              >
                {formatTagLabel(t)}
              </button>
            ))}
            <button
              type="button"
              className="btn-text"
              style={{ color: filter === "drafts" ? "var(--accent-bright)" : "var(--text-m)" }}
              onClick={() => setFilter("drafts")}
            >
              草稿箱 ({blog.dynamicsDrafts.length})
            </button>
          </div>
        </div>

        <div className="moment-feed-list">
        {filter === "drafts" ? (
          blog.dynamicsDrafts.length === 0 ? (
            <div style={{ padding: "28px 0", fontSize: 13, color: "var(--text-m)" }}>
              暂无动态草稿，写一半可以点「暂存草稿」跨设备同步。
            </div>
          ) : (
            blog.dynamicsDrafts.map((d, idx) => {
              const imgs = String(d.image || "").split("|").filter(Boolean);
              const avatarUrl = resolveBlogAssetUrl("/images/avatar.webp", staged, vault);
              const authorLabel = String(blog.site.authorName || "许纯之").split(/[/|｜]+/)[0].trim();
              return (
                <article key={idx} className="moment-feed-card">
                  <div className="moment-card-hd">
                    <div className="moment-card-author">
                      <img className="moment-card-avatar" src={avatarUrl} alt="" loading="lazy" decoding="async" />
                      <div className="moment-card-meta">
                        <div className="moment-card-name-row">
                          <strong>{authorLabel}</strong>
                          <span className="tag-badge">草稿</span>
                          <span className="tag-badge">{formatTagLabel(d.tag)}</span>
                        </div>
                        <time>{d.date || "—"}</time>
                      </div>
                    </div>
                    <div className="moment-row-actions">
                      <button type="button" className="btn-text" style={{ color: "var(--accent)" }} onClick={() => handlePublishDraftItem(idx)}>
                        发布
                      </button>
                      <button type="button" className="btn-text" onClick={() => handleEdit(idx, true)}>
                        编辑
                      </button>
                      <button type="button" className="btn-text danger" onClick={() => handleDelete(idx, true)}>
                        删除
                      </button>
                    </div>
                  </div>
                  {d.title && <div className="moment-card-title">{d.title}</div>}
                  {d.text && (
                    <div
                      className="moment-card-body"
                      dangerouslySetInnerHTML={{ __html: renderMomentHtml(d.text) }}
                    />
                  )}
                  {imgs.length > 0 && (
                    <div className={`moment-img-grid cols-${imgs.length === 1 ? 1 : imgs.length <= 4 ? 2 : 3}`}>
                      {imgs.map((src, i) => (
                        <div key={i} className="moment-img-tile">
                          <img src={resolveBlogAssetUrl(src, staged, vault)} alt="" loading="lazy" decoding="async" />
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              );
            })
          )
        ) : filtered.map(({ d, idx }) => {
          const isPinned = blog.pinned.some((p) => p.type === "dynamic" && Number(p.index) === idx);
          const imgs = String(d.image || "").split("|").filter(Boolean);
          const avatarUrl = resolveBlogAssetUrl("/images/avatar.webp", staged, vault);
          const authorLabel = String(blog.site.authorName || "许纯之").split(/[/|｜]+/)[0].trim();
          return (
            <article key={idx} className="moment-feed-card">
              <div className="moment-card-hd">
                <div className="moment-card-author">
                  <img className="moment-card-avatar" src={avatarUrl} alt="" loading="lazy" decoding="async" />
                  <div className="moment-card-meta">
                    <div className="moment-card-name-row">
                      <strong>{authorLabel}</strong>
                      <span className="tag-badge">{formatTagLabel(d.tag)}</span>
                      {isPinned && <span className="tag-badge">★ 置顶</span>}
                    </div>
                    <time>{d.date || "—"}</time>
                  </div>
                </div>
                <div className="moment-row-actions">
                  <button type="button" className="btn-text" onClick={() => handleTogglePin(idx)}>
                    {isPinned ? "取消置顶" : "置顶"}
                  </button>
                  <button type="button" className="btn-text" onClick={() => handleEdit(idx)}>
                    编辑
                  </button>
                  <button type="button" className="btn-text danger" onClick={() => handleDelete(idx)}>
                    删除
                  </button>
                </div>
              </div>
              {d.title && <div className="moment-card-title">{d.title}</div>}
              {d.text && (
                <div
                  className="moment-card-body"
                  dangerouslySetInnerHTML={{ __html: renderMomentHtml(d.text) }}
                />
              )}
              {imgs.length > 0 && (
                <div className={`moment-img-grid cols-${imgs.length === 1 ? 1 : imgs.length <= 4 ? 2 : 3}`}>
                  {imgs.map((src, i) => (
                    <div key={i} className="moment-img-tile">
                      <img src={resolveBlogAssetUrl(src, staged, vault)} alt="" loading="lazy" decoding="async" />
                    </div>
                  ))}
                </div>
              )}
            </article>
          );
        })}
        </div>
      </div>
    </div>
  );
}
