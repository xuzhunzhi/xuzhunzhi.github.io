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
import type { RawPostFile } from "../lib/tauri";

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

// source/_data/*.json 与 BlogState 字段的映射；撤销单个数据文件时按 slice 恢复
const DATA_FILE_SLICE: Record<string, keyof BlogState> = {
  "source/_data/site.json": "site",
  "source/_data/dynamics.json": "dynamics",
  "source/_data/dynamics-drafts.json": "dynamicsDrafts",
  "source/_data/watching.json": "watching",
  "source/_data/watching-drafts.json": "watchingDrafts",
  "source/_data/gallery.json": "gallery",
  "source/_data/gallery-drafts.json": "galleryDrafts",
  "source/_data/collections.json": "collections",
  "source/_data/pinned.json": "pinned",
  "source/_data/friends.json": "friends",
  "source/_data/music.json": "music",
};

// 形状校验：Rust 已保证是合法 JSON，这里再拒绝“合法但类型不对”的数据，避免静默降级为空
function expectArray<T>(value: unknown, label: string): T[] {
  if (!Array.isArray(value)) throw new Error(`${label} 格式异常`);
  return value as T[];
}

function expectObject<T extends object>(value: unknown, label: string): T {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} 格式异常`);
  }
  return value as T;
}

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
  blogEpoch: number;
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
  // blog 被整体回滚/替换时递增，供页面复位本地编辑器状态（不用于常规编辑）
  const [blogEpoch, setBlogEpoch] = useState(0);
  const [staged, setStaged] = useState<Record<string, StagedChange>>({});
  const [toast, setToast] = useState<{ text: string; isError: boolean } | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmOptions | null>(null);
  const confirmResolverRef = useRef<((ok: boolean) => void) | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const deployPollRef = useRef<number | null>(null);
  // 最近一次与远端一致的 blog 快照；EMPTY_BLOG 作为“尚未成功同步”的占位
  const baseBlogRef = useRef<BlogState | null>(EMPTY_BLOG);
  // 最近一次同步到的远端 HEAD，推送前做乐观并发校验
  const baseShaRef = useRef<string>("");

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

  const unstageFile = useCallback(
    (path: string) => {
      const base = baseBlogRef.current;
      const noBase = !base || base === EMPTY_BLOG;

      // 文章/草稿：整组回滚。重命名 = 旧 path 删除 + 新 path 文本，只撤一半会留下真实删除
      const isPost = path.startsWith("source/_posts/") || path.startsWith("source/_drafts/");
      if (isPost) {
        setStaged((prev) => {
          const next: Record<string, StagedChange> = {};
          for (const [k, v] of Object.entries(prev)) {
            if (k.startsWith("source/_posts/") || k.startsWith("source/_drafts/")) continue;
            next[k] = v;
          }
          return next;
        });
        if (noBase) {
          showToast("该项需要重新同步才能回滚");
          return;
        }
        setBlog((prev) => ({ ...prev, posts: base.posts }));
        setBlogEpoch((e) => e + 1);
        showToast("已回滚全部文章改动（含重命名配对）");
        return;
      }

      // 其余路径：先从队列移除该项
      setStaged((prev) => {
        const next = { ...prev };
        delete next[path];
        return next;
      });

      if (noBase) {
        showToast("该项需要重新同步才能回滚");
        return;
      }

      // 二进制图片/音频（含删除二进制时 kind 被改成 delete 的情况）：只清队列，不改 blog
      if (path.startsWith("source/images/") || path.startsWith("source/audio/")) return;

      const slice = DATA_FILE_SLICE[path];
      if (slice) {
        setBlog((prev) => {
          const next: BlogState = { ...prev };
          // 深拷贝，避免回滚后的 live 数据与 base 快照共享引用
          (next as unknown as Record<string, unknown>)[slice] = JSON.parse(
            JSON.stringify(base[slice])
          );
          return next;
        });
        setBlogEpoch((e) => e + 1);
        return;
      }

      showToast("该项需要重新同步才能回滚");
    },
    [showToast]
  );

  const clearStaging = useCallback(() => {
    setStaged({});
    const base = baseBlogRef.current;
    if (!base || base === EMPTY_BLOG) {
      showToast("请先同步后再回滚");
      return;
    }
    setBlog(base);
    setBlogEpoch((e) => e + 1);
  }, [showToast]);

  const syncFromGitHub = useCallback(
    async (overrideCfg?: VaultConfig) => {
      const cfg = overrideCfg || vault;
      if (!cfg) return;
      setSyncing(true);
      try {
        const pulled = await githubPullBlog(cfg);
        const gallery = expectObject<{ albums?: unknown }>(pulled.gallery, "gallery.json");
        const galleryDrafts = expectObject<{ albums?: unknown }>(
          pulled.gallery_drafts,
          "gallery-drafts.json"
        );
        const parsedPosts = [
          ...expectArray<RawPostFile>(pulled.draft_posts, "draft_posts").map((p) => ({
            ...parsePostMarkdown(p.name, p.content),
            isDraft: true,
          })),
          ...expectArray<RawPostFile>(pulled.posts, "posts").map((p) => ({
            ...parsePostMarkdown(p.name, p.content),
            isDraft: false,
          })),
        ].sort((a, b) => (b.date || "").localeCompare(a.date || ""));

        const nextBlog: BlogState = {
          site: expectObject<SiteMeta>(pulled.site, "site.json"),
          posts: parsedPosts,
          collections: expectArray<CollectionItem>(pulled.collections, "collections.json"),
          dynamics: expectArray<DynamicItem>(pulled.dynamics, "dynamics.json"),
          dynamicsDrafts: expectArray<DynamicItem>(pulled.dynamics_drafts, "dynamics-drafts.json"),
          watching: expectArray<AnimeItem>(pulled.watching, "watching.json"),
          watchingDrafts: expectArray<AnimeItem>(pulled.watching_drafts, "watching-drafts.json"),
          gallery: {
            albums: expectArray<GalleryData["albums"][number]>(gallery.albums, "gallery.albums"),
          },
          galleryDrafts: {
            albums: expectArray<GalleryData["albums"][number]>(
              galleryDrafts.albums,
              "gallery-drafts.albums"
            ),
          },
          pinned: expectArray<PinnedItem>(pulled.pinned, "pinned.json"),
          friends: expectArray<FriendItem>(pulled.friends, "friends.json"),
          music: expectArray<MusicTrack>(pulled.music, "music.json"),
        };
        // 顺序固定：形状校验全部通过后才写状态/快照
        setBlog(nextBlog);
        baseBlogRef.current = JSON.parse(JSON.stringify(nextBlog));
        baseShaRef.current = pulled.head_sha;
        // 同步视为“以远端为准”：未推送的本地队列必须丢弃（App 同步确认文案已提示）
        setStaged({});
        setBlogEpoch((e) => e + 1);
        showToast("已从 GitHub 同步最新数据");
      } catch (err) {
        // 失败时 blog 未被改写，base 仍与当前 blog 保持一致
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
      // 换仓库前先清空旧仓库数据、快照与队列，避免新仓库同步失败时残留/误推旧数据
      setBlog(EMPTY_BLOG);
      baseBlogRef.current = EMPTY_BLOG;
      baseShaRef.current = "";
      setStaged({});
      await syncFromGitHub(cfg);
    },
    [syncFromGitHub]
  );

  const disconnectVault = useCallback(async () => {
    await vaultClear();
    setVault(null);
    setStaged({});
    setBlog(EMPTY_BLOG);
    baseBlogRef.current = EMPTY_BLOG;
    baseShaRef.current = "";
    setBlogEpoch((e) => e + 1);
    showToast("已清除本地凭证并断开连接");
  }, [showToast]);

  const pushToGitHub = useCallback(
    async (message: string): Promise<string> => {
      if (!vault) throw new Error("尚未连接 GitHub");
      if (!baseShaRef.current) throw new Error("请先同步后再推送");
      const list = Object.values(staged);
      if (!list.length) throw new Error("待推送队列为空");
      const res = await githubPushAtomic(
        vault,
        message || "chore: update content via Straycat Studio",
        list.map((item) => ({
          path: item.path,
          kind: item.kind,
          content: item.content,
        })),
        baseShaRef.current
      );
      // 全部为“远端不存在的删除”时后端返回 noop：无需推送，也不要进入部署轮询
      if (res.noop || res.files_count === 0) {
        setStaged({});
        baseShaRef.current = res.commit_sha;
        showToast("没有需要推送的变更");
        return res.commit_sha;
      }
      setStaged({});
      // 推送成功，此刻远端 = 当前 blog；更新撤销/清空与并发校验的基准
      baseShaRef.current = res.commit_sha;
      baseBlogRef.current = JSON.parse(JSON.stringify(blog));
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
    [vault, staged, showToast, blog]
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
        blogEpoch,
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
