import { useStudio } from "../store/useStudioStore";
import { compressImageFile, parseExifFromArrayBuffer, resolveBlogAssetUrl } from "../lib/image";
import { todayDateStr } from "../lib/time";
import type { GalleryAlbum } from "../types/blog";

export function GalleryPage() {
  const { blog, setBlog, staged, vault, stageFile, confirm, showToast } = useStudio();

  const updateAlbums = (nextAlbums: GalleryAlbum[], summary: string) => {
    const nextGallery = { albums: nextAlbums };
    setBlog((prev) => ({ ...prev, gallery: nextGallery }));
    stageFile("source/_data/gallery.json", JSON.stringify(nextGallery, null, 2), summary);
  };

  const handleNewAlbum = () => {
    const next = [{ name: `新相册 ${todayDateStr().slice(0, 7)}`, desc: "", images: [] }, ...blog.gallery.albums];
    updateAlbums(next, "新建相册");
    showToast("已新建相册");
  };

  const handleUploadPhotos = async (aIdx: number, files: File[]) => {
    if (!files.length) return;
    const album = blog.gallery.albums[aIdx];
    const folder = (album.name || "album").replace(/[\\/:*?"<>|]+/g, "_");
    const newPhotos = [...album.images];

    for (const f of files) {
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
      const safeName = f.name.replace(/[\\/:*?"<>|\s]+/g, "_");
      const dataUrl = await compressImageFile(f, 1600);
      const pubPath = `/images/${folder}/${safeName}`;
      stageFile(`source${pubPath}`, dataUrl, `上传相册照片 ${safeName}`, "binary");
      newPhotos.unshift({
        caption: f.name.replace(/\.[^.]+$/, ""),
        date: dateStr,
        src: pubPath,
        exifSummary: exifParts.join(" · "),
      });
    }

    const next = blog.gallery.albums.map((a, i) => (i === aIdx ? { ...a, images: newPhotos } : a));
    updateAlbums(next, `向相册「${album.name}」添加 ${files.length} 张照片`);
    showToast(`已解析 EXIF 并添加 ${files.length} 张照片`);
  };

  const handleDeleteAlbum = async (aIdx: number) => {
    const album = blog.gallery.albums[aIdx];
    const ok = await confirm({
      title: `删除相册「${album.name}」？`,
      message: `包含 ${album.images.length} 张照片记录，删除后将从相册列表中移除。`,
      confirmText: "确认删除相册",
    });
    if (!ok) return;
    updateAlbums(
      blog.gallery.albums.filter((_, i) => i !== aIdx),
      `删除相册「${album.name}」`
    );
    showToast("相册已删除");
  };

  const handleDeletePhoto = async (aIdx: number, pIdx: number) => {
    const album = blog.gallery.albums[aIdx];
    const photo = album.images[pIdx];
    const ok = await confirm({
      title: "移除这张照片？",
      message: `将从相册「${album.name}」中移除 ${photo.caption || photo.src}。`,
      confirmText: "确认移除",
    });
    if (!ok) return;
    const next = blog.gallery.albums.map((a, i) =>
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
        <button type="button" className="btn btn-pub" onClick={handleNewAlbum}>
          + 新建相册
        </button>
      </div>

      {blog.gallery.albums.map((album, aIdx) => (
        <div
          key={aIdx}
          style={{
            paddingBottom: 28,
            marginBottom: 28,
            borderBottom: "1px solid var(--border)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, marginBottom: 10 }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 16, flex: 1 }}>
              <input
                type="text"
                className="hairline-input"
                style={{ fontFamily: "var(--font-serif)", fontSize: 22, width: 220 }}
                value={album.name}
                onChange={(e) => {
                  const val = e.target.value;
                  updateAlbums(
                    blog.gallery.albums.map((a, i) => (i === aIdx ? { ...a, name: val } : a)),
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
                    blog.gallery.albums.map((a, i) => (i === aIdx ? { ...a, desc: val } : a)),
                    "修改相册简介"
                  );
                }}
              />
            </div>

            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <label className="btn btn-ghost" style={{ cursor: "pointer" }}>
                + 上传照片
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  style={{ display: "none" }}
                  onChange={async (e) => {
                    await handleUploadPhotos(aIdx, Array.from(e.target.files || []));
                    e.target.value = "";
                  }}
                />
              </label>
              <button type="button" className="btn-text danger" onClick={() => handleDeleteAlbum(aIdx)}>
                删除相册
              </button>
            </div>
          </div>

          <div className="photo-grid">
            {album.images.map((img, pIdx) => {
              const url = resolveBlogAssetUrl(img.src, staged, vault);
              return (
                <div key={pIdx} className="photo-card">
                  <div className="photo-thumb">
                    <img src={url} alt={img.caption || ""} loading="lazy" />
                  </div>
                  <div style={{ padding: "8px 10px" }}>
                    <input
                      type="text"
                      className="hairline-input"
                      value={img.caption || ""}
                      placeholder="无标题"
                      onChange={(e) => {
                        const val = e.target.value;
                        const next = blog.gallery.albums.map((a, i) =>
                          i === aIdx
                            ? { ...a, images: a.images.map((x, j) => (j === pIdx ? { ...x, caption: val } : x)) }
                            : a
                        );
                        updateAlbums(next, "修改照片标题");
                      }}
                    />
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 }}>
                      <span style={{ fontFamily: "var(--font-mono)", fontSize: 10.5, color: "var(--text-m)" }}>
                        {img.date || "—"}
                      </span>
                      <button type="button" className="btn-text danger" onClick={() => handleDeletePhoto(aIdx, pIdx)}>
                        移除
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
