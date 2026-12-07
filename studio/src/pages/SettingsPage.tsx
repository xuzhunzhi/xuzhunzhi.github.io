import { useCallback, useEffect, useMemo, useState } from "react";
import { useStudio } from "../store/useStudioStore";
import {
  downloadStudioUpdate,
  getStudioVersion,
  githubLatestRelease,
  onUpdateDownloadProgress,
  openExternalUrl,
  type StudioReleaseInfo,
  type UpdateDownloadProgress,
} from "../lib/tauri";
import {
  getAppLockEnabled,
  getBiometricStatus,
  getPushGuardEnabled,
  requestBiometricAuth,
  setAppLockEnabled,
  setPushGuardEnabled,
} from "../lib/biometric";
import { compressImageAsWebp, resolveBlogAssetUrl } from "../lib/image";
import type { FriendItem, MusicTrack, SiteMeta } from "../types/blog";

function parseVerTuple(v: string): [number, number, number] {
  const m = String(v || "").match(/(\d+)\.(\d+)\.(\d+)/);
  if (!m) return [0, 0, 0];
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function isRemoteNewer(remoteTag: string, currentVer: string): boolean {
  const r = parseVerTuple(remoteTag);
  const c = parseVerTuple(currentVer);
  for (let i = 0; i < 3; i++) {
    if (r[i] > c[i]) return true;
    if (r[i] < c[i]) return false;
  }
  return false;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取音频文件失败"));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

export function SettingsPage() {
  const { blog, setBlog, staged, stagedCount, vault, stageFile, disconnectVault, confirm, showToast } = useStudio();
  const [site, setSite] = useState<SiteMeta>(blog.site);
  const [friends, setFriends] = useState<FriendItem[]>(blog.friends);
  const [music, setMusic] = useState<MusicTrack[]>(blog.music);
  const [appVer, setAppVer] = useState<string>("1.1.1");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [latestRel, setLatestRel] = useState<StudioReleaseInfo | null>(null);
  const [updateMsg, setUpdateMsg] = useState<string>("");
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [dlProgress, setDlProgress] = useState<UpdateDownloadProgress | null>(null);
  const [downloadedApkPath, setDownloadedApkPath] = useState<string>("");
  const isAndroid = /Android/i.test(navigator.userAgent || "");

  const fmtMb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

  const triggerAndroidInstall = (apkPath: string) => {
    const bridge = (window as unknown as { AndroidUpdater?: { installApk?: (p: string) => string } }).AndroidUpdater;
    if (!bridge?.installApk) return "NO_BRIDGE";
    return bridge.installApk(apkPath);
  };

  const handleInAppUpdate = async (url: string, filename: string) => {
    if (downloadingUpdate) return;
    setDownloadingUpdate(true);
    setDlProgress({ downloaded: 0, total: 0, percent: 0 });
    let unlisten: (() => void) | null = null;
    try {
      unlisten = await onUpdateDownloadProgress((p) => setDlProgress(p));
      const res = await downloadStudioUpdate(url, filename);
      if (isAndroid) {
        setDownloadedApkPath(res.path);
        const status = triggerAndroidInstall(res.path);
        if (status === "OK") {
          showToast("安装包已下载，正在打开系统安装界面…");
        } else if (status === "NEED_PERMISSION") {
          showToast("请先开启「允许安装未知应用」权限，返回后点击「安装已下载 APK」", false, 5500);
        } else {
          showToast("安装包已下载完成，如未自动弹出安装请改用浏览器下载", true, 5000);
        }
      } else {
        showToast(res.launched ? "安装包已下载并启动 Windows 安装向导" : `已下载至 ${res.path}`);
      }
    } catch (err) {
      showToast(`下载更新失败：${String(err)}`, true, 5000);
    } finally {
      if (unlisten) unlisten();
      setDownloadingUpdate(false);
    }
  };
  const [bioAppLock, setBioAppLock] = useState<boolean>(() => getAppLockEnabled());
  const [bioPushGuard, setBioPushGuard] = useState<boolean>(() => getPushGuardEnabled());
  const [bioBusy, setBioBusy] = useState<boolean>(false);

  const toggleBiometricSetting = async (kind: "app" | "push") => {
    if (bioBusy) return;
    const current = kind === "app" ? bioAppLock : bioPushGuard;
    const next = !current;
    setBioBusy(true);
    try {
      if (next) {
        const st = await getBiometricStatus();
        if (!st.isAvailable) {
          showToast(`当前设备暂不可用生物识别：${st.error || "请先在系统设置中录入指纹或面容"}`, true);
          return;
        }
      }
      await requestBiometricAuth(
        next ? "开启生物验证保护" : "关闭生物验证保护",
        kind === "app"
          ? next
            ? "验证通过后，启动与切后台超时将自动锁定 Studio"
            : "验证通过后将关闭应用生物识别锁"
          : next
            ? "验证通过后，推送到 GitHub 前将要求确认身份"
            : "验证通过后将关闭推送前生物验证"
      );
      if (kind === "app") {
        setAppLockEnabled(next);
        setBioAppLock(next);
        showToast(next ? "已开启应用生物识别锁" : "已关闭应用生物识别锁");
      } else {
        setPushGuardEnabled(next);
        setBioPushGuard(next);
        showToast(next ? "已开启推送前生物验证" : "已关闭推送前生物验证");
      }
    } catch (err) {
      const msg = String(err || "");
      showToast(/cancel/i.test(msg) ? "已取消验证" : `验证失败：${msg}`, true);
    } finally {
      setBioBusy(false);
    }
  };

  useEffect(() => {
    getStudioVersion().then(setAppVer);
  }, []);

  const handleCheckUpdate = async () => {
    if (!vault) return;
    setCheckingUpdate(true);
    setUpdateMsg("");
    try {
      const rel = await githubLatestRelease(vault);
      setLatestRel(rel);
      if (!rel) {
        setUpdateMsg("仓库暂无已发布的 Studio Release");
      } else if (isRemoteNewer(rel.tag_name, appVer)) {
        setUpdateMsg(`发现新版本 ${rel.tag_name.replace(/^studio-/, "")}`);
      } else {
        setUpdateMsg(`当前已是最新版本（${rel.tag_name.replace(/^studio-/, "")}）`);
      }
    } catch (e) {
      showToast(String(e), true);
    } finally {
      setCheckingUpdate(false);
    }
  };

  useEffect(() => {
    setSite(blog.site);
    setFriends(blog.friends);
    setMusic(blog.music);
  }, [blog.site, blog.friends, blog.music]);

  const isDirty = useMemo(() => {
    return (
      JSON.stringify(site) !== JSON.stringify(blog.site) ||
      JSON.stringify(friends) !== JSON.stringify(blog.friends) ||
      JSON.stringify(music) !== JSON.stringify(blog.music)
    );
  }, [site, friends, music, blog.site, blog.friends, blog.music]);

  const handleSaveAll = useCallback(() => {
    const cleanMusic = music.filter((m) => m.title.trim() || m.url.trim());
    const cleanFriends = friends
      .map((f) => {
        let u = f.url.trim();
        if (u && !/^(https?:\/\/|\/\/|mailto:)/i.test(u)) {
          u = `https://${u}`;
        }
        const av = (f.avatar || "").trim();
        return {
          name: f.name.trim(),
          url: u,
          ...(av ? { avatar: av } : {}),
          desc: (f.desc || "").trim(),
        };
      })
      .filter((f) => f.name || f.url);

    const siteChanged = JSON.stringify(site) !== JSON.stringify(blog.site);
    const friendsChanged = JSON.stringify(cleanFriends) !== JSON.stringify(blog.friends);
    const musicChanged = JSON.stringify(cleanMusic) !== JSON.stringify(blog.music);

    if (!siteChanged && !friendsChanged && !musicChanged) {
      showToast("当前没有需要保存的配置修改");
      return;
    }

    setSite(site);
    setFriends(cleanFriends);
    setMusic(cleanMusic);
    setBlog((prev) => ({ ...prev, site, friends: cleanFriends, music: cleanMusic }));

    const savedLabels: string[] = [];
    if (siteChanged) {
      stageFile("source/_data/site.json", JSON.stringify(site, null, 2), "更新站点与关于页设置");
      savedLabels.push("站点配置");
    }
    if (friendsChanged) {
      stageFile("source/_data/friends.json", JSON.stringify(cleanFriends, null, 2), "更新友链列表");
      savedLabels.push("友链");
    }
    if (musicChanged) {
      stageFile("source/_data/music.json", JSON.stringify(cleanMusic, null, 2), "更新背景音乐歌单");
      savedLabels.push("歌单");
    }
    showToast(`${savedLabels.join("、")}已加入待推送队列，请点击右上角「待推送」推送`);
  }, [music, site, friends, blog.site, blog.friends, blog.music, setBlog, stageFile, showToast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSaveAll();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleSaveAll]);

  const handleUploadAudio = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      showToast("音频超过 25MB，建议压缩为 mp3/ogg 后再上传", true);
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const safeName = file.name.replace(/[^\w.\-\u4e00-\u9fa5]/g, "-").replace(/-+/g, "-");
      const repoPath = `source/audio/${safeName}`;
      const title = file.name.replace(/\.[^.]+$/, "");
      stageFile(repoPath, dataUrl, `上传背景音乐 ${safeName}`, "binary");
      setMusic((prev) => [...prev, { title, url: `/audio/${safeName}` }]);
      showToast(`已暂存音频 ${safeName}，记得点击「保存全部配置」`);
    } catch (err) {
      showToast(String(err), true);
    }
  };

  return (
    <div>
      <div className="page-hd">
        <div>
          <h1>
            配置 <em>Settings</em>
          </h1>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {isDirty && (
            <span style={{ fontFamily: "var(--font-mono)", fontSize: 11.5, color: "var(--accent)" }}>
              ● 有未保存修改
            </span>
          )}
          <button
            type="button"
            className="btn btn-ghost"
            style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}
            disabled={checkingUpdate}
            onClick={handleCheckUpdate}
          >
            {checkingUpdate ? "检查中…" : `v${appVer} · 检查更新`}
          </button>
          <button type="button" className="btn btn-pub" onClick={handleSaveAll}>
            保存全部配置
          </button>
        </div>
      </div>

      {(updateMsg || latestRel) && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
            padding: "12px 16px",
            marginBottom: 22,
            border: `1px solid ${latestRel && isRemoteNewer(latestRel.tag_name, appVer) ? "var(--border-accent)" : "var(--border)"}`,
            borderRadius: "var(--r-sm)",
            background: latestRel && isRemoteNewer(latestRel.tag_name, appVer) ? "rgba(212, 162, 78, 0.08)" : "var(--surface)",
          }}
        >
          <span
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: 12,
              color: latestRel && isRemoteNewer(latestRel.tag_name, appVer) ? "var(--accent)" : "var(--text-m)",
            }}
          >
            {updateMsg || `最新版本 ${latestRel?.tag_name}`}
          </span>
          {latestRel && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              {!isAndroid && latestRel.msi_url && (
                <button
                  type="button"
                  className="btn btn-pub"
                  style={{ padding: "5px 11px", fontSize: 12 }}
                  onClick={() => openExternalUrl(latestRel.msi_url!)}
                >
                  下载 Windows MSI ↗
                </button>
              )}
              {isAndroid && latestRel.apk_url && (
                <button
                  type="button"
                  className="btn btn-pub"
                  style={{ padding: "5px 11px", fontSize: 12 }}
                  onClick={() => openExternalUrl(latestRel.apk_url!)}
                >
                  下载 Android APK ↗
                </button>
              )}
              <button
                type="button"
                className="btn-text"
                onClick={() => openExternalUrl(latestRel.html_url)}
              >
                Release 详情 ↗
              </button>
            </div>
          )}
        </div>
      )}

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
              placeholder="用 / 分隔多个名字可随机显示"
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

          <div className="settings-row">
            <label className="settings-k">页脚格言</label>
            <input
              type="text"
              className="settings-inp"
              placeholder="流浪猫不需要和家猫走一样的路（同步作为友链本站简介）"
              value={site.footerMotto || ""}
              onChange={(e) => setSite({ ...site, footerMotto: e.target.value })}
            />
          </div>

          <div className="settings-row">
            <label className="settings-k">页脚致谢</label>
            <input
              type="text"
              className="settings-inp"
              placeholder="留空则显示默认 Hexo / GitHub Pages / RSS 致谢行"
              value={site.footerCredit || ""}
              onChange={(e) => setSite({ ...site, footerCredit: e.target.value })}
            />
          </div>

          <div className="settings-row" style={{ alignItems: "center" }}>
            <label className="settings-k">站点头像</label>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <img
                src={resolveBlogAssetUrl("/images/avatar.webp", staged, vault)}
                alt="站点头像"
                loading="lazy"
                decoding="async"
                style={{ width: 38, height: 38, borderRadius: "50%", objectFit: "cover", border: "1px solid var(--border)" }}
              />
              <label className="btn btn-ghost" style={{ cursor: "pointer", padding: "5px 11px", fontSize: 12 }}>
                更换头像 (WebP)
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    const { dataUrl } = await compressImageAsWebp(f, 512, 0.86);
                    stageFile("source/images/avatar.webp", dataUrl, "更换站点头像", "binary");
                    showToast("新头像已压缩为 WebP 并加入待推送队列");
                  }}
                />
              </label>
            </div>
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
            <label className="settings-k">关于页名字</label>
            <input
              type="text"
              className="settings-inp"
              placeholder="许纯之"
              value={site.aboutName || ""}
              onChange={(e) => setSite({ ...site, aboutName: e.target.value })}
            />
          </div>

          <div className="settings-row">
            <label className="settings-k">别名 / AKA</label>
            <input
              type="text"
              className="settings-inp mono"
              placeholder="Xu Zhunzhi / 流浪猫不是LLM / 幼儿班的小超超"
              value={site.aboutAka || ""}
              onChange={(e) => setSite({ ...site, aboutAka: e.target.value })}
            />
          </div>

          <div className="settings-row">
            <label className="settings-k">顶部引言诗</label>
            <textarea
              className="settings-inp settings-ta"
              rows={3}
              value={site.aboutPoem || ""}
              placeholder="支持换行，留空使用默认三行诗…"
              onChange={(e) => setSite({ ...site, aboutPoem: e.target.value })}
            />
          </div>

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
            <label className="settings-k">统计 · 项目数</label>
            <input
              type="text"
              className="settings-inp mono"
              placeholder="03"
              value={site.aboutProjects || ""}
              onChange={(e) => setSite({ ...site, aboutProjects: e.target.value })}
            />
          </div>

          <div className="settings-row">
            <label className="settings-k">统计 · 深夜灵感</label>
            <input
              type="text"
              className="settings-inp mono"
              placeholder="∞"
              value={site.aboutInspiration || ""}
              onChange={(e) => setSite({ ...site, aboutInspiration: e.target.value })}
            />
          </div>

          <div className="settings-row">
            <label className="settings-k">统计 · 喝掉咖啡</label>
            <input
              type="text"
              className="settings-inp mono"
              placeholder="42"
              value={site.aboutCoffee || ""}
              onChange={(e) => setSite({ ...site, aboutCoffee: e.target.value })}
            />
          </div>

          <div className="settings-row">
            <label className="settings-k">统计 · 窗外月亮</label>
            <input
              type="text"
              className="settings-inp mono"
              placeholder="01"
              value={site.aboutMoon || ""}
              onChange={(e) => setSite({ ...site, aboutMoon: e.target.value })}
            />
          </div>
        </div>
      </section>

      {/* 03 · 背景音乐 */}
      <section className="settings-sec">
        <div className="settings-sec-hd" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
            <span className="settings-sec-eyebrow">03 · BACKGROUND MUSIC</span>
            <span className="settings-sec-title">背景音乐 ({music.length})</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <label className="btn btn-ghost" style={{ cursor: "pointer", padding: "5px 11px", fontSize: 12 }}>
              + 上传音频
              <input
                type="file"
                accept="audio/*"
                style={{ display: "none" }}
                onChange={async (e) => {
                  await handleUploadAudio(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: "5px 11px", fontSize: 12 }}
              onClick={() => setMusic((prev) => [...prev, { title: "", url: "" }])}
            >
              + 添加链接
            </button>
          </div>
        </div>

        {music.length === 0 ? (
          <div className="settings-empty-card">
            <span>歌单为空，可上传本地音频（.flac / .mp3）或添加音频链接</span>
          </div>
        ) : (
          <div className="track-list">
            {music.map((m, idx) => (
              <div key={idx} className="track-card">
                <div className="track-idx">{String(idx + 1).padStart(2, "0")}</div>
                <div className="track-fields">
                  <input
                    type="text"
                    className="track-title-inp"
                    placeholder="曲目名称（如 Artist · Track）"
                    value={m.title}
                    onChange={(e) =>
                      setMusic((prev) => prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)))
                    }
                  />
                  <input
                    type="text"
                    className="track-url-inp"
                    placeholder="/audio/xxx.flac 或完整音频 URL"
                    value={m.url}
                    onChange={(e) =>
                      setMusic((prev) => prev.map((x, i) => (i === idx ? { ...x, url: e.target.value } : x)))
                    }
                  />
                </div>
                <div className="track-actions">
                  {idx > 0 && (
                    <button
                      type="button"
                      className="btn-text"
                      title="上移"
                      onClick={() =>
                        setMusic((prev) => {
                          const next = [...prev];
                          [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                          return next;
                        })
                      }
                    >
                      ↑
                    </button>
                  )}
                  {idx < music.length - 1 && (
                    <button
                      type="button"
                      className="btn-text"
                      title="下移"
                      onClick={() =>
                        setMusic((prev) => {
                          const next = [...prev];
                          [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                          return next;
                        })
                      }
                    >
                      ↓
                    </button>
                  )}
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
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 04 · 友链 */}
      <section className="settings-sec">
        <div className="settings-sec-hd" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
            <span className="settings-sec-eyebrow">04 · FRIENDS</span>
            <span className="settings-sec-title">友情链接 ({friends.length})</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ padding: "5px 11px", fontSize: 12 }}
            onClick={() => setFriends((prev) => [...prev, { name: "", url: "", desc: "" }])}
          >
            + 添加友链
          </button>
        </div>

        {friends.length === 0 ? (
          <div className="settings-empty-card">
            <span>暂无友链，点击右上角「+ 添加友链」建立站点名录</span>
          </div>
        ) : (
          <div className="friends-grid">
            {friends.map((f, idx) => (
              <div key={idx} className="friend-card">
                <div className="friend-card-top">
                  <input
                    type="text"
                    className="friend-name-inp"
                    placeholder="站点名称"
                    value={f.name}
                    onChange={(e) =>
                      setFriends((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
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
                <input
                  type="text"
                  className="friend-url-inp"
                  placeholder="https://example.com"
                  value={f.url}
                  onChange={(e) =>
                    setFriends((prev) => prev.map((x, i) => (i === idx ? { ...x, url: e.target.value } : x)))
                  }
                />
                <input
                  type="text"
                  className="friend-url-inp"
                  placeholder="头像链接（可选，留空自动获取网站图标）"
                  value={f.avatar || ""}
                  onChange={(e) =>
                    setFriends((prev) => prev.map((x, i) => (i === idx ? { ...x, avatar: e.target.value } : x)))
                  }
                />
                <input
                  type="text"
                  className="friend-desc-inp"
                  placeholder="一句话介绍…"
                  value={f.desc || ""}
                  onChange={(e) =>
                    setFriends((prev) => prev.map((x, i) => (i === idx ? { ...x, desc: e.target.value } : x)))
                  }
                />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 05 · 应用版本与更新 */}
      <section className="settings-sec">
        <div className="settings-sec-hd" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
            <span className="settings-sec-eyebrow">05 · STUDIO UPDATES</span>
            <span className="settings-sec-title">应用版本与更新</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ padding: "5px 12px", fontSize: 12 }}
            disabled={checkingUpdate}
            onClick={handleCheckUpdate}
          >
            {checkingUpdate ? "检查中…" : "检查更新"}
          </button>
        </div>

        <div className="settings-sheet">
          <div className="settings-row" style={{ alignItems: "center" }}>
            <span className="settings-k">当前版本</span>
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <span style={{ fontFamily: "var(--font-mono)", fontSize: 13, color: "var(--text-p)" }}>
                v{appVer}
              </span>
              {updateMsg && (
                <span
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontSize: 12,
                    color: latestRel && isRemoteNewer(latestRel.tag_name, appVer) ? "var(--accent)" : "var(--text-m)",
                  }}
                >
                  {updateMsg}
                </span>
              )}
            </div>
          </div>

          {latestRel && (
            <div className="settings-row" style={{ alignItems: "flex-start" }}>
              <span className="settings-k" style={{ paddingTop: 5 }}>最新 Release</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 10, width: "100%" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  {isAndroid && latestRel.apk_url && (
                    <>
                      <button
                        type="button"
                        className="btn btn-pub"
                        style={{ padding: "5px 12px", fontSize: 12 }}
                        disabled={downloadingUpdate}
                        onClick={() =>
                          handleInAppUpdate(
                            latestRel.apk_url!,
                            latestRel.apk_name || `straycat-studio-${latestRel.tag_name}.apk`
                          )
                        }
                      >
                        {downloadingUpdate
                          ? `下载中 ${dlProgress?.percent ?? 0}%…`
                          : "应用内下载并安装 APK"}
                      </button>
                      {downloadedApkPath && !downloadingUpdate && (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ padding: "5px 12px", fontSize: 12 }}
                          onClick={() => {
                            const status = triggerAndroidInstall(downloadedApkPath);
                            if (status === "NEED_PERMISSION") {
                              showToast("请先在系统设置中允许 Studio 安装更新", false, 4500);
                            } else if (status !== "OK") {
                              showToast(`拉起安装失败（${status}）`, true);
                            }
                          }}
                        >
                          安装已下载 APK
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-text"
                        onClick={() => openExternalUrl(latestRel.apk_url!)}
                      >
                        浏览器下载 ↗
                      </button>
                    </>
                  )}
                  {!isAndroid && latestRel.msi_url && (
                    <>
                      <button
                        type="button"
                        className="btn btn-pub"
                        style={{ padding: "5px 12px", fontSize: 12 }}
                        disabled={downloadingUpdate}
                        onClick={() =>
                          handleInAppUpdate(
                            latestRel.msi_url!,
                            latestRel.msi_name || `Straycat.Studio_${latestRel.tag_name}.msi`
                          )
                        }
                      >
                        {downloadingUpdate
                          ? `下载中 ${dlProgress?.percent ?? 0}%…`
                          : "应用内下载并安装 MSI"}
                      </button>
                      <button
                        type="button"
                        className="btn-text"
                        onClick={() => openExternalUrl(latestRel.msi_url!)}
                      >
                        浏览器下载 ↗
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn-text"
                    onClick={() => openExternalUrl(latestRel.html_url)}
                  >
                    查看 Release 详情 ↗
                  </button>
                </div>

                {(downloadingUpdate || (dlProgress && dlProgress.percent === 100)) && dlProgress && (
                  <div className="update-progress-wrap">
                    <div className="update-progress-track">
                      <div className="update-progress-fill" style={{ width: `${dlProgress.percent}%` }} />
                    </div>
                    <div className="update-progress-meta">
                      <span>{dlProgress.percent}%</span>
                      <span>
                        {fmtMb(dlProgress.downloaded)}
                        {dlProgress.total > 0 ? ` / ${fmtMb(dlProgress.total)}` : ""}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {isAndroid && (
            <>
              <div className="settings-row" style={{ alignItems: "center" }}>
                <span className="settings-k">应用生物锁</span>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, width: "100%" }}>
                  <span style={{ fontSize: 12.5, color: "var(--text-m)" }}>
                    启动 App 或切后台超过 1 分钟自动要求指纹 / 面容解锁
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={bioAppLock}
                    disabled={bioBusy}
                    className={`bio-switch${bioAppLock ? " is-on" : ""}`}
                    onClick={() => toggleBiometricSetting("app")}
                  >
                    <span className="bio-switch-thumb" />
                  </button>
                </div>
              </div>

              <div className="settings-row" style={{ alignItems: "center" }}>
                <span className="settings-k">推送前验证</span>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, width: "100%" }}>
                  <span style={{ fontSize: 12.5, color: "var(--text-m)" }}>
                    点击「一键推送」提交到 GitHub 前要求指纹 / 面容确认
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={bioPushGuard}
                    disabled={bioBusy}
                    className={`bio-switch${bioPushGuard ? " is-on" : ""}`}
                    onClick={() => toggleBiometricSetting("push")}
                  >
                    <span className="bio-switch-thumb" />
                  </button>
                </div>
              </div>
            </>
          )}

          {vault && (
            <div className="settings-row" style={{ alignItems: "center" }}>
              <span className="settings-k">仓库连接</span>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", width: "100%" }}>
                <span style={{ fontFamily: "var(--font-mono)", fontSize: 12.5, color: "var(--text-m)" }}>
                  {vault.owner}/{vault.repo} ({vault.branch})
                </span>
                <button
                  type="button"
                  className="btn btn-danger"
                  style={{ padding: "5px 12px", fontSize: 12 }}
                  onClick={async () => {
                    const ok = await confirm({
                      title: "断开连接并清除本地凭证？",
                      message:
                        stagedCount > 0
                          ? `当前还有 ${stagedCount} 项未推送更改将会丢失，并且需要重新输入 GitHub Token。`
                          : "将移除本机保存的 GitHub Token，下次打开需重新连接。",
                      confirmText: "确认断开",
                    });
                    if (ok) await disconnectVault();
                  }}
                >
                  断开仓库连接
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {isDirty && (
        <div className="settings-dirty-bar">
          <span className="settings-dirty-label">● 有未保存的配置修改</span>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setSite(blog.site);
                setFriends(blog.friends);
                setMusic(blog.music);
                showToast("已撤销未保存修改");
              }}
            >
              还原
            </button>
            <button type="button" className="btn btn-pub" onClick={handleSaveAll}>
              保存并加入待推送
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
