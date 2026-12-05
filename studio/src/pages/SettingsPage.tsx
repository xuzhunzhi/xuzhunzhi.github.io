import { useEffect, useState } from "react";
import { useStudio } from "../store/useStudioStore";
import type { FriendItem, MusicTrack, SiteMeta } from "../types/blog";

export function SettingsPage() {
  const { blog, setBlog, stageFile, confirm, showToast } = useStudio();
  const [site, setSite] = useState<SiteMeta>(blog.site);
  const [friends, setFriends] = useState<FriendItem[]>(blog.friends);
  const [music, setMusic] = useState<MusicTrack[]>(blog.music);

  useEffect(() => {
    setSite(blog.site);
    setFriends(blog.friends);
    setMusic(blog.music);
  }, [blog.site, blog.friends, blog.music]);

  const handleSaveAll = () => {
    const cleanMusic = music.filter((m) => m.title.trim() || m.url.trim());
    setBlog((prev) => ({ ...prev, site, friends, music: cleanMusic }));
    stageFile("source/_data/site.json", JSON.stringify(site, null, 2), "更新站点与关于页设置");
    stageFile("source/_data/friends.json", JSON.stringify(friends, null, 2), "更新友链列表");
    stageFile("source/_data/music.json", JSON.stringify(cleanMusic, null, 2), "更新背景音乐歌单");
    showToast("站点配置、友链与歌单已加入待推送队列");
  };

  return (
    <div style={{ maxWidth: 820, margin: "0 auto" }}>
      <div className="page-hd">
        <div>
          <h1>
            配置 <em>Settings</em>
          </h1>
        </div>
        <button type="button" className="btn btn-pub" onClick={handleSaveAll}>
          保存全部配置
        </button>
      </div>

      {/* 01 · 站点刊头 */}
      <section className="settings-sec">
        <div className="settings-sec-hd">
          <span className="settings-sec-eyebrow">01 · SITE COLOPHON</span>
          <span className="settings-sec-title">站点刊头与作者</span>
        </div>

        <div className="settings-sheet">
          <div className="settings-row">
            <label className="settings-k">首页主标题</label>
            <input
              type="text"
              className="settings-inp"
              value={site.homeTitle || ""}
              placeholder="流浪猫的避难所"
              onChange={(e) => setSite({ ...site, homeTitle: e.target.value })}
            />
          </div>

          <div className="settings-row">
            <label className="settings-k">首页副标题</label>
            <textarea
              className="settings-inp settings-ta"
              rows={2}
              value={site.homeSubtitle || ""}
              placeholder="一句副标题或引言…"
              onChange={(e) => setSite({ ...site, homeSubtitle: e.target.value })}
            />
          </div>

          <div className="settings-row">
            <label className="settings-k">作者名</label>
            <input
              type="text"
              className="settings-inp"
              value={site.authorName || ""}
              onChange={(e) => setSite({ ...site, authorName: e.target.value })}
            />
          </div>

          <div className="settings-row">
            <label className="settings-k">作者签名</label>
            <input
              type="text"
              className="settings-inp"
              value={site.authorBio || ""}
              onChange={(e) => setSite({ ...site, authorBio: e.target.value })}
            />
          </div>

          <div className="settings-row">
            <label className="settings-k">页脚署名</label>
            <input
              type="text"
              className="settings-inp"
              value={site.footerByline || ""}
              onChange={(e) => setSite({ ...site, footerByline: e.target.value })}
            />
          </div>
        </div>
      </section>

      {/* 02 · 关于页 */}
      <section className="settings-sec">
        <div className="settings-sec-hd">
          <span className="settings-sec-eyebrow">02 · ABOUT</span>
          <span className="settings-sec-title">关于页信息</span>
        </div>

        <div className="settings-sheet">
          <div className="settings-row">
            <label className="settings-k">自我介绍</label>
            <textarea
              className="settings-inp settings-ta"
              rows={4}
              value={site.aboutBio || ""}
              placeholder="介绍一下自己与这个避难所…"
              onChange={(e) => setSite({ ...site, aboutBio: e.target.value })}
            />
          </div>

          <div className="settings-row">
            <label className="settings-k">联系方式</label>
            <input
              type="text"
              className="settings-inp mono"
              value={site.aboutContact || ""}
              placeholder="email@example.com"
              onChange={(e) => setSite({ ...site, aboutContact: e.target.value })}
            />
          </div>

          <div className="settings-row">
            <label className="settings-k">项目 / 折腾</label>
            <input
              type="text"
              className="settings-inp"
              value={site.aboutProjects || ""}
              onChange={(e) => setSite({ ...site, aboutProjects: e.target.value })}
            />
          </div>
        </div>
      </section>

      {/* 03 · 背景音乐 */}
      <section className="settings-sec">
        <div className="settings-sec-hd" style={{ justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
            <span className="settings-sec-eyebrow">03 · BACKGROUND MUSIC</span>
            <span className="settings-sec-title">背景音乐 ({music.length})</span>
          </div>
          <button
            type="button"
            className="btn-text"
            onClick={() => setMusic((prev) => [...prev, { title: "", url: "" }])}
          >
            + 添加曲目
          </button>
        </div>

        <div className="settings-sheet">
          {music.length === 0 ? (
            <div className="settings-empty">暂无曲目，点击右上角「+ 添加曲目」</div>
          ) : (
            music.map((m, idx) => (
              <div key={idx} className="settings-list-row" style={{ gridTemplateColumns: "180px 1fr auto" }}>
                <input
                  type="text"
                  className="settings-inp"
                  placeholder="曲名"
                  value={m.title}
                  onChange={(e) =>
                    setMusic((prev) => prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)))
                  }
                />
                <input
                  type="text"
                  className="settings-inp mono"
                  placeholder="/audio/xxx.flac 或音频 URL"
                  value={m.url}
                  onChange={(e) =>
                    setMusic((prev) => prev.map((x, i) => (i === idx ? { ...x, url: e.target.value } : x)))
                  }
                />
                <button
                  type="button"
                  className="btn-text danger"
                  onClick={async () => {
                    const ok = await confirm({
                      title: `删除曲目「${m.title || "未命名"}」？`,
                      message: "移除后点击「保存全部配置」生效。",
                      confirmText: "确认删除",
                    });
                    if (ok) setMusic((prev) => prev.filter((_, i) => i !== idx));
                  }}
                >
                  删除
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* 04 · 友链 */}
      <section className="settings-sec">
        <div className="settings-sec-hd" style={{ justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
            <span className="settings-sec-eyebrow">04 · FRIENDS</span>
            <span className="settings-sec-title">友情链接 ({friends.length})</span>
          </div>
          <button
            type="button"
            className="btn-text"
            onClick={() => setFriends((prev) => [...prev, { name: "", url: "", desc: "" }])}
          >
            + 添加友链
          </button>
        </div>

        <div className="settings-sheet">
          {friends.length === 0 ? (
            <div className="settings-empty">暂无友链，点击右上角「+ 添加友链」</div>
          ) : (
            friends.map((f, idx) => (
              <div key={idx} className="settings-list-row" style={{ gridTemplateColumns: "150px 210px 1fr auto" }}>
                <input
                  type="text"
                  className="settings-inp"
                  placeholder="站点名"
                  value={f.name}
                  onChange={(e) =>
                    setFriends((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                  }
                />
                <input
                  type="text"
                  className="settings-inp mono"
                  placeholder="https://..."
                  value={f.url}
                  onChange={(e) =>
                    setFriends((prev) => prev.map((x, i) => (i === idx ? { ...x, url: e.target.value } : x)))
                  }
                />
                <input
                  type="text"
                  className="settings-inp"
                  placeholder="简介"
                  value={f.desc || ""}
                  onChange={(e) =>
                    setFriends((prev) => prev.map((x, i) => (i === idx ? { ...x, desc: e.target.value } : x)))
                  }
                />
                <button
                  type="button"
                  className="btn-text danger"
                  onClick={async () => {
                    const ok = await confirm({
                      title: `删除友链「${f.name || "未命名"}」？`,
                      message: "移除后点击「保存全部配置」生效。",
                      confirmText: "确认删除",
                    });
                    if (ok) setFriends((prev) => prev.filter((_, i) => i !== idx));
                  }}
                >
                  删除
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
