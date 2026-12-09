import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { VaultConfig } from "../types/blog";

export interface RepoInfo {
  full_name: string;
  default_branch: string;
  private: boolean;
}

export interface RawPostFile {
  name: string;
  content: string;
}

export interface PulledBlogData {
  head_sha: string;
  site: Record<string, unknown>;
  dynamics: unknown[];
  dynamics_drafts?: unknown[];
  watching: unknown[];
  watching_drafts: unknown[];
  gallery: { albums?: unknown[] };
  gallery_drafts?: { albums?: unknown[] };
  collections: unknown[];
  pinned: unknown[];
  friends: unknown[];
  music: unknown[];
  posts: RawPostFile[];
  draft_posts?: RawPostFile[];
}

export interface PushResult {
  commit_sha: string;
  files_count: number;
  noop: boolean;
}

export interface DeployRunStatus {
  status: string;
  conclusion: string | null;
  html_url: string;
  head_sha: string;
}

export interface StudioReleaseInfo {
  tag_name: string;
  name: string;
  html_url: string;
  published_at: string;
  apk_url: string | null;
  apk_name: string | null;
  msi_url: string | null;
  msi_name: string | null;
}

export interface MoegirlResult {
  found: boolean;
  title: string;
  page_url: string;
  search_url: string;
  cover: string;
  total_episodes: string;
  extract: string;
}

export const vaultLoad = () => invoke<VaultConfig | null>("vault_load");
export const vaultSave = (config: VaultConfig) => invoke<void>("vault_save", { config });
export const vaultClear = () => invoke<void>("vault_clear");

export const githubVerifyRepo = (config: VaultConfig) =>
  invoke<RepoInfo>("github_verify_repo", { config });

export const githubPullBlog = (config: VaultConfig) =>
  invoke<PulledBlogData>("github_pull_blog", { config });

export const githubPushAtomic = (
  config: VaultConfig,
  message: string,
  changes: Array<{ path: string; kind: string; content: string | null }>,
  expectedHeadSha: string | null
) => invoke<PushResult>("github_push_atomic", { config, message, changes, expectedHeadSha });

export const githubLatestDeploy = (config: VaultConfig) =>
  invoke<DeployRunStatus | null>("github_latest_deploy", { config });

export const githubLatestRelease = (config: VaultConfig) =>
  invoke<StudioReleaseInfo | null>("github_latest_release", { config });

export async function getStudioVersion(): Promise<string> {
  try {
    return await getVersion();
  } catch {
    return "1.1.1";
  }
}

export const moegirlFetch = (query: string) =>
  invoke<MoegirlResult>("moegirl_fetch", { query });

export interface UpdateDownloadProgress {
  downloaded: number;
  total: number;
  percent: number;
}

export interface UpdateDownloadResult {
  path: string;
  launched: boolean;
}

export const downloadStudioUpdate = (url: string, filename: string) =>
  invoke<UpdateDownloadResult>("download_studio_update", { url, filename });

export const onUpdateDownloadProgress = (cb: (p: UpdateDownloadProgress) => void): Promise<UnlistenFn> =>
  listen<UpdateDownloadProgress>("update-download-progress", (e) => cb(e.payload));

export async function openExternalUrl(url: string): Promise<void> {
  try {
    await openUrl(url);
  } catch {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
