import { invoke } from "@tauri-apps/api/core";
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
  site: Record<string, unknown>;
  dynamics: unknown[];
  watching: unknown[];
  watching_drafts: unknown[];
  gallery: { albums?: unknown[] };
  collections: unknown[];
  pinned: unknown[];
  friends: unknown[];
  music: unknown[];
  posts: RawPostFile[];
}

export interface PushResult {
  commit_sha: string;
  files_count: number;
}

export interface DeployRunStatus {
  status: string;
  conclusion: string | null;
  html_url: string;
  head_sha: string;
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
  changes: Array<{ path: string; kind: string; content: string | null }>
) => invoke<PushResult>("github_push_atomic", { config, message, changes });

export const githubLatestDeploy = (config: VaultConfig) =>
  invoke<DeployRunStatus | null>("github_latest_deploy", { config });

export const moegirlFetch = (query: string) =>
  invoke<MoegirlResult>("moegirl_fetch", { query });

export async function openExternalUrl(url: string): Promise<void> {
  try {
    await openUrl(url);
  } catch {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
