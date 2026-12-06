import React, { useEffect, useRef, useState } from "react";
import { useStudio } from "../store/useStudioStore";
import { compressImageFile, resolveBlogAssetUrl } from "../lib/image";
import { nowMinuteStr } from "../lib/time";
import type { DynamicItem, DynamicTag } from "../types/blog";

const MOMENT_DRAFT_KEY = "straycat_draft_moment_v1";

const TAG_LABELS: Record<DynamicTag, string> = {
  note: "随笔",
  coffee: "Coffee · 奶茶",
  teardown: "拆机日志",
};

export function MomentsPage() {
  const { blog, setBlog, staged, vault, stageFile, confirm, showToast } = useStudio();
  const [tag, setTag] = useState<DynamicTag>("note");
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [customDate, setCustomDate] = useState("");
  const [showDateRow, setShowDateRow] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const [filter, setFilter] = useState<"all" | DynamicTag>("all");
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const hydratedDraftRef = useRef(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(MOMENT_DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && (d.text || d.subject || (Array.isArray(d.images) && d.images.length))) {
          if (d.tag === "note" || d.tag === "coffee" || d.tag === "teardown") setTag(d.tag);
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
    try {
      localStorage.removeItem(MOMENT_DRAFT_KEY);
    } catch {
      // ignore
    }
    if (bodyRef.current) bodyRef.current.style.height = "92px";
  };

  const handleAddFiles = async (files: File[]) => {
    if (!files.length) return;
    const added: string[] = [];
    for (const f of files) {
      const ext = f.name && f.name.includes(".") ? "" : ".jpg";
      const safeName = (f.name || `moment_${Date.now()}${ext}`).replace(/[\\/:*?"<>|\s]+/g, "_");
      const dataUrl = await compressImageFile(f, 1400);
      const pubPath = `/images/dynamics/${safeName}`;
      stageFile(`source${pubPath}`, dataUrl, `动态配图 ${safeName}`, "binary");
      added.push(pubPath);
    }
    setImages((prev) => [...prev, ...added]);
    showToast(`已添加 ${files.length} 张配图`);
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
    if (editIdx !== null) {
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
      const nextPinned = blog.pinned.map((p) =>
        p.type === "dynamic" ? { ...p, index: Number(p.index || 0) + 1 } : p
      );
      setBlog((prev) => ({ ...prev, dynamics: nextDynamics, pinned: nextPinned }));
      stageFile("source/_data/pinned.json", JSON.stringify(nextPinned, null, 2), "顺延置顶动态索引");
      stageFile("source/_data/dynamics.json", JSON.stringify(nextDynamics, null, 2), "发布新动态");
      resetComposer();
      showToast("动态已保存到待推送队列");
      return;
    }

    setBlog((prev) => ({ ...prev, dynamics: nextDynamics }));
    stageFile("source/_data/dynamics.json", JSON.stringify(nextDynamics, null, 2), "更新动态");
    resetComposer();
    showToast("动态修改已保存");
  };

  const handleEdit = (idx: number) => {
    const d = blog.dynamics[idx];
    if (!d) return;
    setEditIdx(idx);
    setTag(d.tag || "note");
    setSubject(d.title || "");
    setText(d.text || "");
    setCustomDate(d.date || "");
    setImages(String(d.image || "").split("|").filter(Boolean));
    bodyRef.current?.focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleDelete = async (idx: number) => {
    const d = blog.dynamics[idx];
    const snippet = (d?.title || d?.text || "").slice(0, 42);
    const ok = await confirm({
      title: "删除这条动态？",
      message: snippet ? `「${snippet}${snippet.length >= 42 ? "…" : ""}」` : "该动态将被移除。",
      confirmText: "确认删除",
    });
    if (!ok) return;
    const next = blog.dynamics.filter((_, i) => i !== idx);
    setBlog((prev) => ({ ...prev, dynamics: next }));
    stageFile("source/_data/dynamics.json", JSON.stringify(next, null, 2), "删除一条动态");
    showToast("动态已删除并加入待推送队列");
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
          <div className="moment-tag-tabs">
            {(["note", "coffee", "teardown"] as DynamicTag[]).map((t) => (
              <button
                key={t}
                type="button"
                className={`moment-tag-tab${tag === t ? " active" : ""}`}
                onClick={() => {
                  setTag(t);
                  bodyRef.current?.focus();
                }}
              >
                {TAG_LABELS[t]}
              </button>
            ))}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <input
              type="text"
              className={`hairline-input moment-subject-inp${tag !== "note" || subject ? " show" : ""}`}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={tag === "coffee" ? "饮品 / 店铺（可选）" : "设备型号（可选）"}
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
                  {url && <img src={url} alt="" style={{ width: 22, height: 22, objectFit: "cover", borderRadius: 2 }} />}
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
                if (!customDate) setCustomDate(nowMinuteStr());
              }}
            >
              时间 · {customDate || "现在"}
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span className="moment-composer-shortcut" style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "rgba(140,134,123,0.55)", whiteSpace: "nowrap" }}>
              Ctrl + Enter
            </span>
            <button type="button" className="btn btn-pub" style={{ whiteSpace: "nowrap" }} onClick={handlePublish}>
              {editIdx !== null ? "保存修改" : "发布动态"}
            </button>
          </div>
        </div>
      </div>

      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--border)", paddingBottom: 10, marginBottom: 4 }}>
          <span style={{ fontFamily: "var(--font-serif)", fontSize: 18 }}>已发布 ({blog.dynamics.length})</span>
          <div style={{ display: "flex", gap: 14 }}>
            {(["all", "note", "coffee", "teardown"] as const).map((f) => (
              <button
                key={f}
                type="button"
                className={`btn-text${filter === f ? "" : ""}`}
                style={{ color: filter === f ? "var(--accent-bright)" : "var(--text-m)" }}
                onClick={() => setFilter(f)}
              >
                {f === "all" ? "全部" : f === "note" ? "随笔" : f === "coffee" ? "Coffee" : "拆机"}
              </button>
            ))}
          </div>
        </div>

        {filtered.map(({ d, idx }) => {
          const isPinned = blog.pinned.some((p) => p.type === "dynamic" && Number(p.index) === idx);
          const imgs = String(d.image || "").split("|").filter(Boolean);
          return (
            <div key={idx} className="moment-row">
              <div className="moment-row-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "4px 8px", minWidth: 0 }}>
                  <span className="tag-badge">{TAG_LABELS[d.tag || "note"]}</span>
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--text-m)", whiteSpace: "nowrap" }}>{d.date}</span>
                  {d.title && <span style={{ fontSize: 12.5, color: "var(--accent-bright)" }}>· {d.title}</span>}
                  {isPinned && <span className="tag-badge">置顶</span>}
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
              <div style={{ whiteSpace: "pre-line", color: "var(--text-b)", fontSize: 14, lineHeight: 1.85 }}>
                {d.text}
              </div>
              {imgs.length > 0 && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                  {imgs.map((src, i) => (
                    <span
                      key={i}
                      style={{
                        padding: "2px 8px",
                        border: "1px solid var(--border)",
                        borderRadius: 2,
                        fontFamily: "var(--font-mono)",
                        fontSize: 11,
                        color: "var(--text-m)",
                      }}
                    >
                      ▣ {src.split("/").pop()}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
