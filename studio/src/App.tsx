import { useEffect, useRef, useState } from "react";
import { StudioProvider, useStudio } from "./store/useStudioStore";
import { VaultGate } from "./components/VaultGate";
import { BiometricLock } from "./components/BiometricLock";
import { StagingModal } from "./components/StagingModal";
import { ConfirmModal } from "./components/ConfirmModal";
import { BIO_BACKGROUND_TIMEOUT_MS, getAppLockEnabled } from "./lib/biometric";
import { OverviewPage } from "./pages/OverviewPage";
import { PostsPage } from "./pages/PostsPage";
import { MomentsPage } from "./pages/MomentsPage";
import { AnimePage } from "./pages/AnimePage";
import { GalleryPage } from "./pages/GalleryPage";
import { SettingsPage } from "./pages/SettingsPage";
import type { TabKey } from "./types/blog";

const NAV_ITEMS: Array<{ key: TabKey; label: string }> = [
  { key: "overview", label: "总览" },
  { key: "posts", label: "文章" },
  { key: "moments", label: "动态" },
  { key: "anime", label: "番剧" },
  { key: "gallery", label: "图片" },
  { key: "settings", label: "配置" },
];

function DockIcon({ tab }: { tab: TabKey }) {
  switch (tab) {
    case "overview":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 10.5 12 3l9 7.5" />
          <path d="M5.5 9.5V20h13V9.5" />
        </svg>
      );
    case "posts":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 4h9l4 4v12H6z" />
          <path d="M15 4v4h4" />
          <path d="M9 12h6M9 16h4" />
        </svg>
      );
    case "moments":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-4 3v-6.15A7.5 7.5 0 1 1 20 11.5Z" />
          <path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01" />
        </svg>
      );
    case "anime":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="m10 9.5 5 2.5-5 2.5z" />
        </svg>
      );
    case "gallery":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <circle cx="8.5" cy="10" r="1.5" />
          <path d="m21 15-4.5-4.5L9 18" />
        </svg>
      );
    case "settings":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
        </svg>
      );
  }
}

function StudioShell() {
  const { vault, booting, syncing, stagedCount, syncFromGitHub, confirm, toast } = useStudio();
  const [tab, setTab] = useState<TabKey>("overview");
  const [stagingOpen, setStagingOpen] = useState(false);
  const [postCreateToken, setPostCreateToken] = useState(0);
  const [locked, setLocked] = useState<boolean>(() => getAppLockEnabled());
  const [privacyCurtain, setPrivacyCurtain] = useState<boolean>(false);
  const hiddenAtRef = useRef<number | null>(null);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        hiddenAtRef.current = Date.now();
        if (getAppLockEnabled()) setPrivacyCurtain(true);
      } else {
        const leftAt = hiddenAtRef.current;
        hiddenAtRef.current = null;
        if (leftAt && getAppLockEnabled() && Date.now() - leftAt >= BIO_BACKGROUND_TIMEOUT_MS) {
          setLocked(true);
        }
        setPrivacyCurtain(false);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    if (stagedCount === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [stagedCount]);

  if (booting) {
    return (
      <div className="vault-gate">
        <div style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--text-m)", letterSpacing: "0.14em" }}>
          LOADING STRAYCAT STUDIO…
        </div>
      </div>
    );
  }

  if (!vault) {
    return (
      <>
        <VaultGate />
        <ConfirmModal />
        {toast && <div className={`toast${toast.isError ? " is-error" : ""}`}>{toast.text}</div>}
      </>
    );
  }

  const handleSync = async () => {
    if (stagedCount > 0) {
      const ok = await confirm({
        title: "同步远端将刷新当前数据",
        message: `待推送队列中还有 ${stagedCount} 项未推送更改，确认继续从 GitHub 拉取吗？`,
        confirmText: "继续同步",
        danger: false,
      });
      if (!ok) return;
    }
    await syncFromGitHub();
  };

  return (
    <div className="studio-shell">
      <header className="topbar">
        <div className="topbar-left">
          <button type="button" className="brand-btn" onClick={() => setTab("overview")}>
            <span>避难所</span>
            <em>Studio</em>
          </button>
          <span className="status-pill">{vault.owner}/{vault.branch}</span>
        </div>

        <nav className="nav-tabs">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`nav-tab${tab === item.key ? " active" : ""}`}
              onClick={() => setTab(item.key)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="topbar-right">
          <button type="button" className="btn btn-ghost" style={{ minWidth: 74 }} disabled={syncing} onClick={handleSync}>
            {syncing ? "同步中…" : "同步"}
          </button>
          <button
            type="button"
            className={stagedCount > 0 ? "btn btn-pub" : "btn btn-ghost"}
            onClick={() => setStagingOpen(true)}
          >
            待推送 {stagedCount}
          </button>
        </div>
      </header>

      <main className="main-content">
        {tab === "overview" && (
          <OverviewPage
            onNavigate={setTab}
            onQuickNewPost={() => {
              setTab("posts");
              setPostCreateToken((n) => n + 1);
            }}
          />
        )}
        {tab === "posts" && <PostsPage autoCreateToken={postCreateToken} />}
        {tab === "moments" && <MomentsPage />}
        {tab === "anime" && <AnimePage />}
        {tab === "gallery" && <GalleryPage />}
        {tab === "settings" && <SettingsPage />}
      </main>

      <div className="mobile-dock-fade" aria-hidden="true" />
      <nav className="mobile-dock" aria-label="移动端导航">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`dock-item${tab === item.key ? " is-active" : ""}`}
            onClick={() => {
              setTab(item.key);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            <DockIcon tab={item.key} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <StagingModal open={stagingOpen} onClose={() => setStagingOpen(false)} />
      <ConfirmModal />
      {privacyCurtain && !locked && (
        <div className="bio-privacy-curtain" aria-hidden="true">
          <span>STRAYCAT STUDIO</span>
        </div>
      )}
      {locked && <BiometricLock onUnlocked={() => setLocked(false)} />}
      {toast && <div className={`toast${toast.isError ? " is-error" : ""}`}>{toast.text}</div>}
    </div>
  );
}

export default function App() {
  return (
    <StudioProvider>
      <StudioShell />
    </StudioProvider>
  );
}
