export interface VaultConfig {
  token: string;
  owner: string;
  repo: string;
  branch: string;
}

export interface SiteMeta {
  headerTitle?: string;
  authorName?: string;
  authorBio?: string;
  homeTitle?: string;
  homeSubtitle?: string;
  footerByline?: string;
  aboutContact?: string;
  aboutName?: string;
  aboutAka?: string;
  aboutBio?: string;
  aboutProjects?: string;
  aboutInspiration?: string;
  aboutCoffee?: string;
  aboutMoon?: string;
  aboutPoem?: string;
  footerMotto?: string;
  footerCredit?: string;
  coffeeLogs?: Array<{ type?: string; name: string; date?: string; note?: string }>;
  computerLogs?: Array<{ title: string; date?: string; note?: string }>;
  [key: string]: unknown;
}

export interface PostItem {
  file: string;
  title: string;
  date: string;
  updated?: string;
  edits?: number;
  description?: string;
  categories?: string;
  tags?: string;
  cover?: string;
  content: string;
  isDraft?: boolean;
}

export interface CollectionItem {
  name: string;
  slug: string;
  cover?: string;
  desc?: string;
}

export type DynamicTag = "note" | "coffee" | "teardown";

export interface DynamicItem {
  tag?: DynamicTag;
  title?: string;
  text: string;
  image?: string;
  date: string;
  editedAt?: string;
  publishedAt?: string;
}

export type AnimeFormat = "tv" | "movie";
export type AnimeStatus = "watching" | "finished" | "preparing" | "dropped";

export interface AnimeItem {
  id?: string;
  title: string;
  format: AnimeFormat;
  status: AnimeStatus;
  progress?: string;
  total?: string;
  rating?: string;
  finishedAt?: string;
  series?: string;
  cover?: string;
  pageUrl?: string;
  note?: string;
  savedAt?: string;
  summary?: string;
  tags?: string;
  airDate?: string;
  studio?: string;
  original?: string;
  director?: string;
  cast?: string;
}

export interface GalleryPhoto {
  caption?: string;
  date?: string;
  src: string;
  thumb?: string;
  previewData?: string;
  exifSummary?: string;
}

export interface GalleryAlbum {
  name: string;
  desc?: string;
  images: GalleryPhoto[];
}

export interface GalleryData {
  albums: GalleryAlbum[];
}

export interface PinnedItem {
  type: "post" | "dynamic";
  file?: string;
  index?: number;
}

export interface FriendItem {
  name: string;
  url: string;
  avatar?: string;
  desc?: string;
}

export interface MusicTrack {
  title: string;
  url: string;
}

export interface BlogState {
  site: SiteMeta;
  posts: PostItem[];
  collections: CollectionItem[];
  dynamics: DynamicItem[];
  dynamicsDrafts: DynamicItem[];
  watching: AnimeItem[];
  watchingDrafts: AnimeItem[];
  gallery: GalleryData;
  galleryDrafts: GalleryData;
  pinned: PinnedItem[];
  friends: FriendItem[];
  music: MusicTrack[];
}

export interface StagedChange {
  path: string;
  kind: "text" | "binary" | "delete";
  content: string | null;
  summary: string;
  updatedAt: string;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  danger?: boolean;
}

export type TabKey = "overview" | "posts" | "moments" | "anime" | "gallery" | "settings";
