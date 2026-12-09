import { useState } from "react";
import { useStudio } from "../store/useStudioStore";
import { compressImageAsWebp, parseExifFromArrayBuffer, replaceImageExt, resolveBlogAssetUrl } from "../lib/image";
import { todayDateStr } from "../lib/time";
import type { GalleryAlbum } from "../types/blog";

export function GalleryPage() {
  const { blog, setBlog, staged, vault, stageFile, confirm, showToast } = useStudio();
  const [viewMode, setViewMode] = useState<"published" | "drafts">("published");
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});

  const isDraftMode = viewMode === "drafts";
  const currentAlbums = isDraftMode ? blog.galleryDrafts.albums : blog.gallery.albums;

  const toggleAlbum = (idx: number) => {
    setExpanded((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const allExpanded =
    currentAlbums.length > 0 && currentAlbums.every((_, i) => !!expanded[i]);

  const toggleAllAlbums = () => {
    const next: Record<number, boolean> = {};
    if (!allExpanded) {
      currentAlbums.forEach((_, i) => {
        next[i] = true;
      });
    }
    setExpanded(next);
  };

  const updateAlbums = (nextAlbums: GalleryAlbum[], summary: string) => {
    const nextGallery = { albums: nextAlbums };
    if (isDraftMode) {
      setBlog((prev) => ({ ...prev, galleryDrafts: nextGallery }));
      stageFile("source/_data/gallery-drafts.json", JSON.stringify(nextGallery, null, 2), summary);
    } else {
      setBlog((prev) => ({ ...prev, gallery: nextGallery }));
      stageFile("source/_data/gallery.json", JSON.stringify(nextGallery, null, 2), summary);
    }
  };

  const handleNewAlbum = (asDraft = false) => {
    const newAlbum: GalleryAlbum = { name: `${asDraft ? "草稿相册" : "新相册"} ${todayDateStr().slice(0, 7)}`, desc: "", images: [] };
    if (asDraft) {
      const next = [newAlbum, ...blog.galleryDrafts.albums];
      setBlog((prev) => ({ ...prev, galleryDrafts: { albums: next } }));
      stageFile("source/_data/gallery-drafts.json", JSON.stringify({ albums: next }, null, 2), "新建草稿相册");
      setViewMode("drafts");
    } else {
      const next = [newAlbum, ...blog.gallery.albums];
      setBlog((prev) => ({ ...prev, gallery: { albums: next } }));
      stageFile("source/_data/gallery.json", JSON.stringify({ albums: next }, null, 2), "新建相册");
      setViewMode("published");
    }
    setExpanded({ 0: true });
    showToast(asDraft ? "已新建草稿相册（不会公开上线）" : "已新建相册");
  };

  const handleTransferAlbum = (aIdx: number) => {
    const album = currentAlbums[aIdx];
    if (!album) return;
    if (isDraftMode) {
      const nextDrafts = blog.galleryDrafts.albums.filter((_, i) => i !== aIdx);
      const nextPub = [album, ...blog.gallery.albums];
      setBlog((prev) => ({ ...prev, gallery: { albums: nextPub }, galleryDrafts: { albums: nextDrafts } }));
      stageFile("source/_data/gallery.json", JSON.stringify({ albums: nextPub }, null, 2), `发布相册「${album.name}」`);
      stageFile("source/_data/gallery-drafts.json", JSON.stringify({ albums: nextDrafts }, null, 2), `移除已发布草稿相册「${album.name}」`);
      showToast(`相册「${album.name}」已移至正式发布`);
    } else {
      const nextPub = blog.gallery.albums.filter((_, i) => i !== aIdx);
      const nextDrafts = [album, ...blog.galleryDrafts.albums];
      setBlog((prev) => ({ ...prev, gallery: { albums: nextPub }, galleryDrafts: { albums: nextDrafts } }));
      stageFile("source/_data/gallery.json", JSON.stringify({ albums: nextPub }, null, 2), `将相册「${album.name}」退回草稿箱`);
      stageFile("source/_data/gallery-drafts.json", JSON.stringify({ albums: nextDrafts }, null, 2), `暂存草稿相册「${album.name}」`);
      showToast(`相册「${album.name}」已移入草稿箱`);
    }
  };

  const handleUploadPhotos = async (aIdx: number, files: File[]) => {
    if (!files.length) return;
    const album = currentAlbums[aIdx];
    const folder = (album.name || "album").replace(/[\\/:*?"<>|]+/g, "_");
    const newPhotos = [...album.images];
    const stamp = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const buf = await f.arrayBuffer();
      const exif = parseExifFromArrayBuffer(buf);
      const exifParts = [
        exif.Model,
        exif.FocalLength,
        exif.FNumber,
        exif.ExposureTime,
        exif.ISO ? `ISO ${exif.ISO}` : "",
      ].filter(Boolean);
      const dateStr =
        exif.DateTimeOriginal && /^\d{4}:\d{2}:\d{2}/.test(exif.DateTimeOriginal)
          ? exif.DateTimeOriginal.slice(0, 10).replace(/:/g, "-")
          : todayDateStr();
      const { dataUrl, ext } = await compressImageAsWebp(f, 1800, 0.84);
      const { dataUrl: thumbUrl, ext: thumbExt } = await compressImageAsWebp(f, 640, 0.76);
      const safeName = replaceImageExt(`${stamp}_${i}_${f.name || "photo"}`, ext);
      const thumbName = safeName.replace(/\.[^.]+$/, `.thumb.${thumbExt}`);
      const pubPath = `/images/${folder}/${safeName}`;
      const thumbPath = `/images/${folder}/${thumbName}`;
      stageFile(`source${pubPath}`, dataUrl, `上传相册照片 ${safeName}`, "binary");
      stageFile(`source${thumbPath}`, thumbUrl, `上传相册缩略图 ${thumbName}`, "binary");
      newPhotos.unshift({
        caption: f.name.replace(/\.[^.]+$/, ""),
        date: dateStr,
        src: pubPath,
        thumb: thumbPath,
        exifSummary: exifParts.join(" · "),
      });
    }

    const next = currentAlbums.map((a, i) => (i === aIdx ? { ...a, images: newPhotos } : a));
    updateAlbums(next, `向相册「${album.name}」添加 ${files.length} 张照片`);
    showToast(`已解析 EXIF 并添加 ${files.length} 张照片`);
  };

  const handleDeleteAlbum = async (aIdx: number) => {
    const album = currentAlbums[aIdx];
    const ok = await confirm({
      title: `删除${isDraftMode ? "草稿" : ""}相册「${album.name}」？`,
      message: `包含 ${album.images.length} 张照片记录，删除后将从列表中移除。`,
      confirmText: "确认删除相册",
    });
    if (!ok) return;
    updateAlbums(
      currentAlbums.filter((_, i) => i !== aIdx),
      `删除相册「${album.name}」`
    );
    showToast("相册已删除");
  };

  const handleDeletePhoto = async (aIdx: number, pIdx: number) => {
    const album = currentAlbums[aIdx];
    const photo = album.images[pIdx];
    const ok = await confirm({
      title: "移除这张照片？",
      message: `将从相册「${album.name}」中移除 ${photo.caption || photo.src}。`,
      confirmText: "确认移除",
    });
    if (!ok) return;
    const next = currentAlbums.map((a, i) =>
      i === aIdx ? { ...a, images: a.images.filter((_, j) => j !== pIdx) } : a
    );
    updateAlbums(next, "移除相册照片");
  };

  return (
    <div>
      <div className="page-hd">
        <div>
          <h1>
            图片与相册 <em>Gallery</em>
          </h1>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {currentAlbums.length > 0 && (
            <button type="button" className="btn btn-ghost" onClick={toggleAllAlbums}>
              {allExpanded ? "全部收起" : "全部展开"}
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={() => handleNewAlbum(true)}>
            + 草稿相册
          </button>
          <button type="button" className="btn btn-pub" onClick={() => handleNewAlbum(false)}>
            + 新建相册
          </button>
        </div>
      </div>

      <div style={{ display: "flex", gap: 16, borderBottom: "1px solid var(--border)", paddingBottom: 10, marginBottom: 18 }}>
        <button
          type="button"
          className="btn-text"
          style={{ color: !isDraftMode ? "var(--accent-bright)" : "var(--text-m)" }}
          onClick={() => {
            setViewMode("published");
            setExpanded({});
          }}
        >
          已发布 ({blog.gallery.albums.length})
        </button>
        <button
          type="button"
          className="btn-text"
          style={{ color: isDraftMode ? "var(--accent-bright)" : "var(--text-m)" }}
          onClick={() => {
            setViewMode("drafts");
            setExpanded({});
          }}
        >
          草稿箱 ({blog.galleryDrafts.albums.length})
        </button>
      </div>

      {currentAlbums.length === 0 && (
        <div style={{ padding: "28px 0", fontSize: 13, color: "var(--text-m)" }}>
          {isDraftMode ? "暂无草稿相册，点击右上角「+ 草稿相册」可先整理照片再发布。" : "暂无已发布相册。"}
        </div>
      )}

      {currentAlbums.map((album, aIdx) => {
        const isOpen = !!expanded[aIdx];
        const previewImgs = album.images.slice(0, 4);
        return (
          <div key={aIdx} className={`album-block${isOpen ? " is-open" : ""}`}>
            <div className="album-hd">
              <button
                type="button"
                className="album-toggle-btn"
                onClick={() => toggleAlbum(aIdx)}
                aria-expanded={isOpen}
              >
                <span className={`album-chevron${isOpen ? " is-open" : ""}`}>▸</span>
                <span className="album-count-pill">{album.images.length} 张</span>
              </button>

              <div className="album-hd-inputs">
                <input
                  type="text"
                  className="hairline-input album-name-inp"
                  value={album.name}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateAlbums(
                      currentAlbums.map((a, i) => (i === aIdx ? { ...a, name: val } : a)),
                      "修改相册名称"
                    );
                  }}
                />
                <input
                  type="text"
                  className="hairline-input"
                  style={{ flex: 1, color: "var(--text-m)" }}
                  value={album.desc || ""}
                  placeholder="添加相册简介…"
                  onChange={(e) => {
                    const val = e.target.value;
                    updateAlbums(
                      currentAlbums.map((a, i) => (i === aIdx ? { ...a, desc: val } : a)),
                      "修改相册简介"
                    );
                  }}
                />
              </div>

              {!isOpen && previewImgs.length > 0 && (
                <div className="album-mini-strip" onClick={() => toggleAlbum(aIdx)}>
                  {previewImgs.map((img, i) => (
                    <img
                      key={i}
                      src={resolveBlogAssetUrl(img.thumb || img.src, staged, vault)}
                      alt=""
                      loading="lazy"
                      decoding="async"
                    />
                  ))}
                </div>
              )}

              <div className="album-actions">
                <label className="btn btn-ghost" style={{ cursor: "pointer", padding: "5px 10px", fontSize: 12 }}>
                  + 上传
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    style={{ display: "none" }}
                    onChange={async (e) => {
                      await handleUploadPhotos(aIdx, Array.from(e.target.files || []));
                      setExpanded((prev) => ({ ...prev, [aIdx]: true }));
                      e.target.value = "";
                    }}
                  />
                </label>
                <button type="button" className="btn-text" onClick={() => handleTransferAlbum(aIdx)}>
                  {isDraftMode ? "发布" : "转草稿"}
                </button>
                <button type="button" className="btn-text danger" onClick={() => handleDeleteAlbum(aIdx)}>
                  删除
                </button>
              </div>
            </div>

            {isOpen && (
              <div className="photo-grid">
                {album.images.length === 0 ? (
                  <div style={{ gridColumn: "1 / -1", padding: "14px 0", fontSize: 12.5, color: "var(--text-m)" }}>
                    此相册暂无照片，点击右上角「+ 上传」添加。
                  </div>
                ) : (
                  album.images.map((img, pIdx) => {
                    const url = resolveBlogAssetUrl(img.thumb || img.src, staged, vault);
                    return (
                      <div key={pIdx} className="photo-card">
                        <div className="photo-thumb">
                          <img src={url} alt={img.caption || ""} loading="lazy" decoding="async" />
                        </div>
                        <div className="photo-card-meta">
                          <input
                            type="text"
                            className="hairline-input photo-caption-inp"
                            value={img.caption || ""}
                            placeholder="无标题"
                            onChange={(e) => {
                              const val = e.target.value;
                              const next = currentAlbums.map((a, i) =>
                                i === aIdx
                                  ? { ...a, images: a.images.map((x, j) => (j === pIdx ? { ...x, caption: val } : x)) }
                                  : a
                              );
                              updateAlbums(next, "修改照片标题");
                            }}
                          />
                          <div className="photo-card-foot">
                            <input
                              type="text"
                              className="hairline-input"
                              style={{ fontFamily: "var(--font-mono)", fontSize: 10.5, color: "var(--text-m)", padding: "1px 0", width: 92 }}
                              value={img.date || ""}
                              placeholder="YYYY-MM-DD"
                              onChange={(e) => {
                                const val = e.target.value;
                                const next = currentAlbums.map((a, i) =>
                                  i === aIdx
                                    ? { ...a, images: a.images.map((x, j) => (j === pIdx ? { ...x, date: val } : x)) }
                                    : a
                                );
                                updateAlbums(next, "修改照片日期");
                              }}
                            />
                            <button type="button" className="btn-text danger" style={{ padding: "1px 4px", fontSize: 11 }} onClick={() => handleDeletePhoto(aIdx, pIdx)}>
                              移除
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
