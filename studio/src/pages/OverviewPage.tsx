import type { TabKey } from "../types/blog";
import { useStudio } from "../store/useStudioStore";
import { openExternalUrl } from "../lib/tauri";

export function OverviewPage({ onNavigate }: { onNavigate: (tab: TabKey) => void }) {
  const { blog, vault } = useStudio();
  const totalPhotos = blog.gallery.albums.reduce((sum, a) => sum + (a.images?.length || 0), 0);
  const siteUrl = `https://${vault?.owner || "xuzhunzhi"}.github.io`;

  return (
    <div>
      <div className="page-hd">
        <div>
          <h1>
            总览 <em>Overview</em>
          </h1>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn btn-ghost" onClick={() => openExternalUrl(siteUrl)}>
            访问线上站点 ↗
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => onNavigate("moments")}>
            + 发动态
          </button>
          <button type="button" className="btn btn-pub" onClick={() => onNavigate("posts")}>
            + 写文章
          </button>
        </div>
      </div>

      <div className="stats-strip">
        <div className="stat-cell">
          <div className="stat-k">Articles</div>
          <div className="stat-v">{blog.posts.length}</div>
        </div>
        <div className="stat-cell">
          <div className="stat-k">Moments</div>
          <div className="stat-v">{blog.dynamics.length}</div>
        </div>
        <div className="stat-cell">
          <div className="stat-k">Watching</div>
          <div className="stat-v">{blog.watching.length}</div>
        </div>
        <div className="stat-cell">
          <div className="stat-k">Photographs</div>
          <div className="stat-v">{totalPhotos}</div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 32 }}>
        <div>
          <div style={{ fontFamily: "var(--font-mono)", fontSize: 10.5, letterSpacing: "0.14em", color: "var(--accent)", marginBottom: 12 }}>
            SITE COLOPHON
          </div>
          <div style={{ fontFamily: "var(--font-serif)", fontSize: 28, fontWeight: 300, color: "var(--text-p)", marginBottom: 6 }}>
            {blog.site.homeTitle || "流浪猫的避难所"}
          </div>
          <div style={{ fontSize: 13.5, color: "var(--text-b)", marginBottom: 14 }}>
            {blog.site.homeSubtitle || "—"}
          </div>
          <div style={{ fontSize: 12.5, color: "var(--text-m)", marginBottom: 18 }}>
            作者：{blog.site.authorName || "—"} · {blog.site.authorBio || "—"}
          </div>
          <button type="button" className="btn btn-ghost" onClick={() => onNavigate("settings")}>
            编辑站点信息 →
          </button>
        </div>

        <div>
          <div style={{ fontFamily: "var(--font-mono)", fontSize: 10.5, letterSpacing: "0.14em", color: "var(--accent)", marginBottom: 12 }}>
            RECENT MOMENTS
          </div>
          {blog.dynamics.slice(0, 4).map((d, i) => (
            <div key={i} style={{ padding: "10px 0", borderBottom: "1px solid var(--border)" }}>
              <div style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--text-m)", marginBottom: 3 }}>
                {d.date}
              </div>
              <div style={{ fontSize: 13, color: "var(--text-b)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {d.text.split("\n")[0]}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
