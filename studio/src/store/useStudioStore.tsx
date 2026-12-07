import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type {
  AnimeItem,
  BlogState,
  CollectionItem,
  ConfirmOptions,
  DynamicItem,
  FriendItem,
  GalleryData,
  MusicTrack,
  PinnedItem,
  SiteMeta,
  StagedChange,
  VaultConfig,
} from "../types/blog";
import {
  githubLatestDeploy,
  githubPullBlog,
  githubPushAtomic,
  githubVerifyRepo,
  vaultClear,
  vaultLoad,
  vaultSave,
} from "../lib/tauri";
import { parsePostMarkdown } from "../lib/markdown";
import { nowDateTimeStr } from "../lib/time";

const EMPTY_BLOG: BlogState = {
  site: {},
  posts: [],
  collections: [],
  dynamics: [],
  dynamicsDrafts: [],
  watching: [],
  watchingDrafts: [],
  gallery: { albums: [] },
  galleryDrafts: { albums: [] },
  pinned: [],
  friends: [],
  music: [],
};

export interface DeployStatus {
  state: "idle" | "building" | "success" | "failed";
  url?: string;
  sha?: string;
}

interface StudioContextValue {
  vault: VaultConfig | null;
  booting: boolean;
  syncing: boolean;
  deployStatus: DeployStatus;
  blog: BlogState;
  setBlog: React.Dispatch<React.SetStateAction<BlogState>>;
  staged: Record<string, StagedChange>;
  stagedCount: number;
  stageFile: (path: string, content: string | null, summary: string, kind?: "text" | "binary") => void;
  unstageFile: (path: string) => void;
  clearStaging: () => void;
  connectVault: (cfg: VaultConfig) => Promise<void>;
  disconnectVault: () => Promise<void>;
  syncFromGitHub: (overrideCfg?: VaultConfig) => Promise<void>;
  pushToGitHub: (message: string) => Promise<string>;
  toast: { text: string; isError: boolean } | null;
  showToast: (text: string, isError?: boolean, durationMs?: number) => void;
  confirmState: ConfirmOptions | null;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  resolveConfirm: (ok: boolean) => void;
}

const StudioContext = createContext<StudioContextValue | null>(null);

export function StudioProvider({ children }: { children: React.ReactNode }) {
  const [vault, setVault] = useState<VaultConfig | null>(null);
  const [booting, setBooting] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [deployStatus, setDeployStatus] = useState<DeployStatus>({ state: "idle" });
  const [blog, setBlog] = useState<BlogState>(EMPTY_BLOG);
  const [staged, setStaged] = useState<Record<string, StagedChange>>({});
  const [toast, setToast] = useState<{ text: string; isError: boolean } | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmOptions | null>(null);
  const confirmResolverRef = useRef<((ok: boolean) => void) | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const deployPollRef = useRef<number | null>(null);

  const showToast = useCallback((text: string, isError = false, durationMs = 3200) => {
    setToast({ text, isError });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), durationMs);
  }, []);

  const confirm = useCallback((opts: ConfirmOptions): Promise<boolean> => {
    setConfirmState(opts);
    return new Promise((resolve) => {
      confirmResolverRef.current = resolve;
    });
  }, []);

  const resolveConfirm = useCallback((ok: boolean) => {
    setConfirmState(null);
    const fn = confirmResolverRef.current;
    confirmResolverRef.current = null;
    if (fn) fn(ok);
  }, []);

  const stageFile = useCallback(
    (path: string, content: string | null, summary: string, kind: "text" | "binary" = "text") => {
      setStaged((prev) => ({
        ...prev,
        [path]: {
          path,
          kind: content === null ? "delete" : kind,
          content,
          summary,
          updatedAt: nowDateTimeStr().slice(11, 19),
        },
      }));
    },
    []
  );

  const unstageFile = useCallback((path: string) => {
    setStaged((prev) => {
      const next = { ...prev };
      delete next[path];
      return next;
    });
  }, []);

  const clearStaging = useCallback(() => setStaged({}), []);

  const syncFromGitHub = useCallback(
    async (overrideCfg?: VaultConfig) => {
      const cfg = overrideCfg || vault;
      if (!cfg) return;
      setSyncing(true);
      try {
        const pulled = await githubPullBlog(cfg);
        const parsedPosts = [
          ...(pulled.draft_posts || []).map((p) => ({ ...parsePostMarkdown(p.name, p.content), isDraft: true })),
          ...(pulled.posts || []).map((p) => ({ ...parsePostMarkdown(p.name, p.content), isDraft: false })),
        ].sort((a, b) => (b.date || "").localeCompare(a.date || ""));

        setBlog({
          site: (pulled.site || {}) as SiteMeta,
          posts: parsedPosts,
          collections: (Array.isArray(pulled.collections) ? pulled.collections : []) as CollectionItem[],
          dynamics: (Array.isArray(pulled.dynamics) ? pulled.dynamics : []) as DynamicItem[],
          dynamicsDrafts: (Array.isArray(pulled.dynamics_drafts) ? pulled.dynamics_drafts : []) as DynamicItem[],
          watching: (Array.isArray(pulled.watching) ? pulled.watching : []) as AnimeItem[],
          watchingDrafts: (Array.isArray(pulled.watching_drafts) ? pulled.watching_drafts : []) as AnimeItem[],
          gallery: {
            albums: Array.isArray(pulled.gallery?.albums) ? (pulled.gallery.albums as GalleryData["albums"]) : [],
          },
          galleryDrafts: {
            albums: Array.isArray(pulled.gallery_drafts?.albums)
              ? (pulled.gallery_drafts.albums as GalleryData["albums"])
              : [],
          },
          pinned: (Array.isArray(pulled.pinned) ? pulled.pinned : []) as PinnedItem[],
          friends: (Array.isArray(pulled.friends) ? pulled.friends : []) as FriendItem[],
          music: (Array.isArray(pulled.music) ? pulled.music : []) as MusicTrack[],
        });
        showToast("已从 GitHub 同步最新数据");
      } catch (err) {
        showToast(`同步失败：${String(err)}`, true);
      } finally {
        setSyncing(false);
      }
    },
    [vault, showToast]
  );

  const connectVault = useCallback(
    async (cfg: VaultConfig) => {
      await githubVerifyRepo(cfg);
      await vaultSave(cfg);
      setVault(cfg);
      await syncFromGitHub(cfg);
    },
    [syncFromGitHub]
  );

  const disconnectVault = useCallback(async () => {
    await vaultClear();
    setVault(null);
    setStaged({});
    setBlog(EMPTY_BLOG);
    showToast("已清除本地凭证并断开连接");
  }, [showToast]);

  const pushToGitHub = useCallback(
    async (message: string): Promise<string> => {
      if (!vault) throw new Error("尚未连接 GitHub");
      const list = Object.values(staged);
      if (!list.length) throw new Error("待推送队列为空");
      const res = await githubPushAtomic(
        vault,
        message || "chore: update content via Straycat Studio",
        list.map((item) => ({
          path: item.path,
          kind: item.kind,
          content: item.content,
        }))
      );
      setStaged({});
      const shortSha = res.commit_sha.slice(0, 7);
      showToast(`推送成功 (${res.files_count} 个文件 · ${shortSha})，正在监测部署…`);

      if (deployPollRef.current) window.clearInterval(deployPollRef.current);
      const siteUrl = `https://${vault.owner}.github.io/`;
      setDeployStatus({ state: "building", sha: shortSha, url: `https://github.com/${vault.owner}/${vault.repo}/actions` });

      let attempts = 0;
      const activeVault = vault;
      deployPollRef.current = window.setInterval(async () => {
        attempts += 1;
        if (attempts > 25) {
          if (deployPollRef.current) window.clearInterval(deployPollRef.current);
          deployPollRef.current = null;
          setDeployStatus({ state: "idle" });
          return;
        }
        try {
          const run = await githubLatestDeploy(activeVault);
          if (!run || !run.head_sha.startsWith(shortSha)) return;
          if (run.status === "completed") {
            if (deployPollRef.current) window.clearInterval(deployPollRef.current);
            deployPollRef.current = null;
            if (run.conclusion === "success") {
              setDeployStatus({ state: "success", sha: shortSha, url: siteUrl });
              showToast("博客已部署上线 ✓", false, 4500);
            } else {
              setDeployStatus({ state: "failed", sha: shortSha, url: run.html_url || siteUrl });
              showToast("博客部署失败，请检查 Actions", true, 5000);
            }
          }
        } catch {
          // Ignore transient poll errors
        }
      }, 6000);

      return res.commit_sha;
    },
    [vault, staged, showToast]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const saved = await vaultLoad();
        if (saved && active) {
          setVault(saved);
          await syncFromGitHub(saved);
        }
      } catch {
        // Ignore on first launch
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  return (
    <StudioContext.Provider
      value={{
        vault,
        booting,
        syncing,
        deployStatus,
        blog,
        setBlog,
        staged,
        stagedCount: Object.keys(staged).length,
        stageFile,
        unstageFile,
        clearStaging,
        connectVault,
        disconnectVault,
        syncFromGitHub,
        pushToGitHub,
        toast,
        showToast,
        confirmState,
        confirm,
        resolveConfirm,
      }}
    >
      {children}
    </StudioContext.Provider>
  );
}

export function useStudio() {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error("useStudio must be used inside StudioProvider");
  return ctx;
}
