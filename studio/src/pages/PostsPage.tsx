import React, { useEffect, useRef, useState } from "react";
import { useStudio } from "../store/useStudioStore";
import { CustomSelect } from "../components/CustomSelect";
import { htmlToMarkdown, markdownToHtml, serializePostMarkdown } from "../lib/markdown";
import { compressImageAsWebp, replaceImageExt, resolveBlogAssetUrl } from "../lib/image";
import { nowDateTimeStr } from "../lib/time";
import type { CollectionItem, PostItem } from "../types/blog";

const isListElement = (el: Element | null): el is HTMLElement =>
  Boolean(el && (el.tagName === "UL" || el.tagName === "OL"));

const directSubList = (li: HTMLElement): HTMLElement | null =>
  (Array.from(li.children).find(
    (c) => c.tagName === "UL" || c.tagName === "OL"
  ) as HTMLElement | undefined) ?? null;

const listItemText = (li: HTMLElement) =>
  (li.textContent || "").replace(/[\u200B\u00A0]/g, " ").trim();

const placeCaretAtStart = (el: HTMLElement) => {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  const first = el.firstElementChild;
  if (first && first.tagName === "INPUT") {
    range.setStartAfter(first);
    range.collapse(true);
    const t = first.nextSibling;
    if (t && t.nodeType === Node.TEXT_NODE && (t as Text).data.startsWith(" ")) {
      range.setStart(t, 1);
    }
  } else {
    range.selectNodeContents(el);
    range.collapse(true);
  }
  sel.removeAllRanges();
  sel.addRange(range);
};

const insertSiblingListItem = (li: HTMLElement) => {
  const next = document.createElement("li");
  if (li.classList.contains("task-item")) {
    next.className = "task-item";
    next.innerHTML = '<input type="checkbox" /> <br />';
  } else {
    next.innerHTML = "<br />";
  }
  li.parentNode?.insertBefore(next, li.nextSibling);
  placeCaretAtStart(next);
};

const caretAtEndOfOwnText = (li: HTMLElement, sel: Selection) => {
  if (!sel.rangeCount) return false;
  const range = sel.getRangeAt(0);
  const sub = directSubList(li);
  const tail = document.createRange();
  try {
    tail.setStart(range.startContainer, range.startOffset);
    if (sub) tail.setEndBefore(sub);
    else tail.selectNodeContents(li);
  } catch {
    return false;
  }
  return tail.toString().replace(/[\u200B\u00A0\s]/g, "") === "";
};

const exitListToParagraph = (li: HTMLElement) => {
  const parent: Element | null = li.parentElement;
  const list = isListElement(parent) ? parent : parent?.closest("ul, ol") ?? null;
  const p = document.createElement("p");
  p.innerHTML = "<br />";
  li.remove();
  const listParent = list?.parentNode ?? null;
  if (list && listParent) {
    listParent.insertBefore(p, list.nextSibling);
    if (!list.children.length) list.remove();
  } else if (parent?.parentNode) {
    parent.parentNode.insertBefore(p, parent.nextSibling);
  }
  placeCaretAtStart(p);
};

const handleEmptyListItem = (li: HTMLElement) => {
  // 1) 同层后面还有项：删掉空项，光标到下一项（列表保持完整）
  const next = li.nextElementSibling;
  if (next && next.tagName === "LI") {
    li.remove();
    placeCaretAtStart(next as HTMLElement);
    return;
  }
  // 2) 嵌套列表：提升一级到宿主 li 之后（Typora 行为）
  const parent = li.parentElement;
  const ownerLi = parent && parent.tagName === "LI" ? parent : parent?.closest("li") ?? null;
  if (ownerLi) {
    const outer = ownerLi.parentElement;
    if (isListElement(outer)) {
      outer.insertBefore(li, ownerLi.nextSibling);
      if (isListElement(parent) && !parent.children.length) parent.remove();
      placeCaretAtStart(li);
      return;
    }
  }
  // 3) 顶层空项但带子列表：在子列表之后新开一项，别删掉子列表
  if (directSubList(li)) {
    insertSiblingListItem(li);
    return;
  }
  // 4) 顶层末项：退出列表
  exitListToParagraph(li);
};

const postDraftKey = (file: string) => `straycat_draft_post_v1::${file}`;
const UNSAVED_NEW_POST_KEY = "straycat_unsaved_new_post_v1";

interface UnsavedNewDraft {
  file: string;
  title: string;
  desc: string;
  category: string;
  tags: string;
  cover: string;
  date: string;
  markdown: string;
  savedAt: string;
}

export function PostsPage({ autoCreateToken = 0 }: { autoCreateToken?: number }) {
  const { blog, setBlog, staged, vault, stageFile, confirm, showToast, blogEpoch } = useStudio();
  const [search, setSearch] = useState("");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [selectedFile, setSelectedFile] = useState<string>("");
  const [sourceMode, setSourceMode] = useState(false);
  const [showCollsModal, setShowCollsModal] = useState(false);
  const [draftColls, setDraftColls] = useState<CollectionItem[]>([]);
  const [assignNewCollOnSave, setAssignNewCollOnSave] = useState(false);
  const [mobileMetaOpen, setMobileMetaOpen] = useState(false);
  const [recoverableNewDraft, setRecoverableNewDraft] = useState<UnsavedNewDraft | null>(() => {
    try {
      const raw = localStorage.getItem(UNSAVED_NEW_POST_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as UnsavedNewDraft;
      if (parsed && (parsed.markdown?.trim() || (parsed.title && parsed.title !== "未命名文章"))) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  });
  const handledAutoCreateRef = useRef<number>(0);
  // 页面重挂载时以当前 epoch 为基线，只有 store 明确回滚/同步后才复位编辑器
  const lastBlogEpochRef = useRef(blogEpoch);

  // Active editor fields
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [category, setCategory] = useState("");
  const [tags, setTags] = useState("");
  const [cover, setCover] = useState("");
  const [date, setDate] = useState("");
  const [liveDate, setLiveDate] = useState(false);
  const [fileName, setFileName] = useState("");
  const [autoFileName, setAutoFileName] = useState(false);
  const [markdown, setMarkdown] = useState("");
  const [draftTick, setDraftTick] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);
  const wysiwygRef = useRef<HTMLDivElement>(null);
  const sourceTextareaRef = useRef<HTMLTextAreaElement>(null);
  const postImgInputRef = useRef<HTMLInputElement>(null);

  const normalizeCat = (raw?: string) =>
    String(raw || "")
      .trim()
      .replace(/^\[|\]$/g, "")
      .split(",")[0]
      .trim()
      .replace(/^["']|["']$/g, "");

  const resolveCollectionLabel = (raw?: string, isDraft?: boolean) => {
    if (isDraft) return { key: "__drafts__", label: "草稿箱 · DRAFTS" };
    const key = normalizeCat(raw);
    if (!key) return { key: "__uncategorized__", label: "零散篇章 · 未分类" };
    const hit = blog.collections.find((c) => c.name === key || c.slug === key);
    return hit ? { key: hit.slug || hit.name, label: hit.name } : { key, label: key };
  };

  const filteredPosts = blog.posts.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const grp = resolveCollectionLabel(p.categories, p.isDraft);
    return (
      p.title.toLowerCase().includes(q) ||
      p.file.toLowerCase().includes(q) ||
      grp.label.toLowerCase().includes(q)
    );
  });

  const postGroups = (() => {
    const map = new Map<string, { key: string; label: string; posts: PostItem[] }>();
    for (const c of blog.collections) {
      const k = c.slug || c.name;
      if (!map.has(k)) map.set(k, { key: k, label: c.name, posts: [] });
    }
    for (const p of filteredPosts) {
      const { key, label } = resolveCollectionLabel(p.categories, p.isDraft);
      if (!map.has(key)) map.set(key, { key, label, posts: [] });
      map.get(key)!.posts.push(p);
    }
    const list = Array.from(map.values()).filter((g) => g.posts.length > 0 || !search.trim());
    // Put drafts first, uncategorized last
    list.sort((a, b) => {
      if (a.key === "__drafts__") return -1;
      if (b.key === "__drafts__") return 1;
      if (a.key === "__uncategorized__") return 1;
      if (b.key === "__uncategorized__") return -1;
      return 0;
    });
    return list;
  })();

  const toggleTreeGroup = (key: string) =>
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));

  const activePost = selectedFile ? blog.posts.find((p) => p.file === selectedFile) || null : null;

  const liveWordStats = (() => {
    const raw = !sourceMode && wysiwygRef.current ? wysiwygRef.current.innerText || "" : markdown;
    const plain = raw
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/!\[[^\]]*\]\([^)]+\)/g, " ")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[#>*`~_\-\s]/g, "");
    const count = plain.length;
    const minutes = Math.max(1, Math.ceil(count / 400));
    return { count, minutes };
  })();

  const handleCopyPostUrl = async () => {
    if (!activePost || activePost.isDraft) return;
    const owner = vault?.owner || "xuzhunzhi";
    const m = String(date || activePost.date || "").match(/^(\d{4})-(\d{2})/);
    const slug = (fileName || activePost.file).replace(/\.md$/i, "");
    const url = m
      ? `https://${owner}.github.io/${m[1]}/${m[2]}/${encodeURIComponent(slug)}/`
      : `https://${owner}.github.io/`;
    try {
      await navigator.clipboard.writeText(url);
      showToast("已复制文章线上链接");
    } catch {
      showToast(url);
    }
  };

  const resolveUrl = (u: string) => resolveBlogAssetUrl(u, staged, vault);

  // Chromium/WebView2 默认段落分隔符是 div：在标题、引用等块后按 Enter 会生成 <div>，
  // 而编辑器只给 <p> 设了段间距，视觉上就成了"只换行"。统一成 <p>。
  // 注意：这是 document 级设置，全应用只有这一个 contentEditable。
  useEffect(() => {
    try {
      document.execCommand("defaultParagraphSeparator", false, "p");
    } catch {
      // 老 WebView 不支持时忽略，靠 CSS 兜底
    }
  }, []);

  useEffect(() => {
    if (!liveDate || !activePost) return;
    const timer = window.setInterval(() => {
      setDate(nowDateTimeStr());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [liveDate, activePost?.file]);

  useEffect(() => {
    const epochChanged = lastBlogEpochRef.current !== blogEpoch;
    if (epochChanged) lastBlogEpochRef.current = blogEpoch;

    if (epochChanged) {
      // 队列整体回滚/同步后：丢弃当前文件的本地草稿，避免切回时复活已回滚内容
      const targetFile = selectedFile || activePost?.file || "";
      try {
        if (targetFile) localStorage.removeItem(postDraftKey(targetFile));
        if (/^new-post-[a-z0-9]+\.md$/i.test(targetFile)) {
          localStorage.removeItem(UNSAVED_NEW_POST_KEY);
          setRecoverableNewDraft(null);
        }
      } catch {
        // ignore
      }
    }

    if (!activePost) {
      if (!epochChanged) return;
      setTitle("");
      setDesc("");
      setCategory("");
      setTags("");
      setCover("");
      setDate("");
      setLiveDate(false);
      setFileName("");
      setAutoFileName(false);
      setMarkdown("");
      setSelectedFile("");
      if (wysiwygRef.current) wysiwygRef.current.innerHTML = "<p><br></p>";
      return;
    }
    if (selectedFile !== activePost.file) setSelectedFile(activePost.file);
    let nextTitle = activePost.title || "";
    let nextDesc = activePost.description || "";
    let nextCat = activePost.categories || "";
    let nextTags = activePost.tags || "";
    let nextCover = activePost.cover || "";
    let nextDate = activePost.date || nowDateTimeStr();
    let nextMd = activePost.content || "";
    try {
      if (!epochChanged) {
        const raw = localStorage.getItem(postDraftKey(activePost.file));
        if (raw) {
          const d = JSON.parse(raw);
          if (
            d &&
            (d.title !== nextTitle ||
              d.desc !== nextDesc ||
              d.category !== nextCat ||
              (typeof d.tags === "string" && d.tags !== nextTags) ||
              (typeof d.cover === "string" && d.cover !== nextCover) ||
              d.markdown !== nextMd)
          ) {
            nextTitle = typeof d.title === "string" ? d.title : nextTitle;
            nextDesc = typeof d.desc === "string" ? d.desc : nextDesc;
            nextCat = typeof d.category === "string" ? d.category : nextCat;
            nextTags = typeof d.tags === "string" ? d.tags : nextTags;
            nextCover = typeof d.cover === "string" ? d.cover : nextCover;
            nextDate = typeof d.date === "string" ? d.date : nextDate;
            nextMd = typeof d.markdown === "string" ? d.markdown : nextMd;
            showToast(`已恢复《${nextTitle || activePost.file}》的本地未保存草稿`);
          }
        }
      }
    } catch {
      // ignore
    }
    setTitle(nextTitle);
    setDesc(nextDesc);
    setCategory(nextCat);
    setTags(nextTags);
    setCover(nextCover);
    const isDraftOrNew = Boolean(activePost.isDraft) || /^new-post-[a-z0-9]+\.md$/i.test(activePost.file || "");
    setDate(isDraftOrNew ? nowDateTimeStr() : nextDate);
    setLiveDate(isDraftOrNew);
    setFileName(activePost.file || "");
    setAutoFileName(/^new-post-[a-z0-9]+\.md$/i.test(activePost.file || ""));
    setMarkdown(nextMd);
    if (wysiwygRef.current && !sourceMode) {
      wysiwygRef.current.innerHTML = markdownToHtml(nextMd, resolveUrl);
    }
  }, [activePost?.file, blogEpoch]);

  useEffect(() => {
    if (!activePost) return;
    const timer = window.setTimeout(() => {
      const curMd = !sourceMode && wysiwygRef.current ? htmlToMarkdown(wysiwygRef.current) : markdown;
      const isDirty =
        title !== (activePost.title || "") ||
        desc !== (activePost.description || "") ||
        category !== (activePost.categories || "") ||
        tags !== (activePost.tags || "") ||
        cover !== (activePost.cover || "") ||
        curMd !== (activePost.content || "");
      const isUnsavedNew = /^new-post-[a-z0-9]+\.md$/i.test(activePost.file || "");
      try {
        if (!isDirty) {
          localStorage.removeItem(postDraftKey(activePost.file));
          if (isUnsavedNew) localStorage.removeItem(UNSAVED_NEW_POST_KEY);
        } else {
          const payload = { title, desc, category, tags, cover, date, markdown: curMd };
          localStorage.setItem(postDraftKey(activePost.file), JSON.stringify(payload));
          if (isUnsavedNew) {
            localStorage.setItem(
              UNSAVED_NEW_POST_KEY,
              JSON.stringify({ file: activePost.file, ...payload, savedAt: nowDateTimeStr() })
            );
          }
        }
      } catch {
        // ignore
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [activePost?.file, title, desc, category, tags, cover, date, markdown, sourceMode, draftTick]);

  const toggleSourceMode = () => {
    if (!sourceMode && wysiwygRef.current) {
      const md = htmlToMarkdown(wysiwygRef.current);
      setMarkdown(md);
      setSourceMode(true);
    } else {
      setSourceMode(false);
      setTimeout(() => {
        if (wysiwygRef.current) {
          wysiwygRef.current.innerHTML = markdownToHtml(markdown, resolveUrl);
        }
      }, 0);
    }
  };

  const handleCreatePost = () => {
    const ts = nowDateTimeStr();
    const fname = `new-post-${Date.now().toString(36)}.md`;
    const item: PostItem = {
      file: fname,
      title: "未命名文章",
      date: ts,
      description: "",
      categories: "",
      content: "",
      isDraft: true,
    };
    setBlog((prev) => ({ ...prev, posts: [item, ...prev.posts] }));
    setSelectedFile(fname);
    setTitle(item.title);
    setDesc("");
    setCategory("");
    setTags("");
    setCover("");
    setDate(ts);
    setLiveDate(true);
    setFileName(fname);
    setAutoFileName(true);
    setMarkdown("");
    if (wysiwygRef.current && !sourceMode) {
      wysiwygRef.current.innerHTML = "<p><br></p>";
    }
  };

  useEffect(() => {
    if (autoCreateToken > 0 && handledAutoCreateRef.current !== autoCreateToken) {
      handledAutoCreateRef.current = autoCreateToken;
      handleCreatePost();
    }
  }, [autoCreateToken]);

  const handleRecoverNewDraft = () => {
    if (!recoverableNewDraft) return;
    const d = recoverableNewDraft;
    const item: PostItem = {
      file: d.file || `new-post-${Date.now().toString(36)}.md`,
      title: d.title || "未命名文章",
      date: d.date || nowDateTimeStr(),
      description: d.desc || "",
      categories: d.category || "",
      tags: d.tags || "",
      cover: d.cover || "",
      content: d.markdown || "",
      isDraft: true,
    };
    setBlog((prev) => ({
      ...prev,
      posts: [item, ...prev.posts.filter((p) => p.file !== item.file)],
    }));
    setSelectedFile(item.file);
    setRecoverableNewDraft(null);
    showToast(`已恢复未保存草稿《${item.title}》`);
  };

  const handleDismissNewDraft = () => {
    try {
      if (recoverableNewDraft?.file) localStorage.removeItem(postDraftKey(recoverableNewDraft.file));
      localStorage.removeItem(UNSAVED_NEW_POST_KEY);
    } catch {
      // ignore
    }
    setRecoverableNewDraft(null);
  };

  const savePostWithTarget = (asDraft: boolean) => {
    if (!activePost) return;
    const finalMd = !sourceMode && wysiwygRef.current ? htmlToMarkdown(wysiwygRef.current) : markdown;
    const cleanFile = (fileName.trim() || activePost.file).endsWith(".md")
      ? fileName.trim() || activePost.file
      : `${fileName.trim()}.md`;
    const wasDraft = Boolean(activePost.isDraft);
    const oldDir = wasDraft ? "source/_drafts" : "source/_posts";
    const newDir = asDraft ? "source/_drafts" : "source/_posts";
    const oldPath = `${oldDir}/${activePost.file}`;
    const newPath = `${newDir}/${cleanFile}`;

    const updated: PostItem = {
      ...activePost,
      file: cleanFile,
      title: title.trim() || "未命名文章",
      description: desc.trim(),
      categories: category,
      tags: tags.trim(),
      cover: cover.trim(),
      date: (liveDate ? nowDateTimeStr() : date.trim()) || nowDateTimeStr(),
      updated: nowDateTimeStr(),
      edits: (activePost.edits || 0) + 1,
      content: finalMd,
      isDraft: asDraft,
    };

    const isUnsavedPlaceholder = /^new-post-[a-z0-9]+\.md$/i.test(activePost.file);
    if (oldPath !== newPath && !isUnsavedPlaceholder) {
      stageFile(
        oldPath,
        null,
        wasDraft && !asDraft
          ? `草稿转正式发布移除 ${activePost.file}`
          : !wasDraft && asDraft
            ? `退回草稿移除正式文件 ${activePost.file}`
            : `重命名移除旧文件 ${activePost.file}`
      );
    }
    setBlog((prev) => ({
      ...prev,
      posts: prev.posts.map((p) => (p.file === activePost.file && Boolean(p.isDraft) === wasDraft ? updated : p)),
    }));
    setSelectedFile(cleanFile);
    setMarkdown(finalMd);
    stageFile(
      newPath,
      serializePostMarkdown(updated),
      asDraft ? `暂存草稿《${updated.title}》` : `保存文章《${updated.title}》`
    );
    try {
      localStorage.removeItem(postDraftKey(activePost.file));
      localStorage.removeItem(postDraftKey(cleanFile));
      if (isUnsavedPlaceholder) localStorage.removeItem(UNSAVED_NEW_POST_KEY);
    } catch {
      // ignore
    }
    showToast(
      asDraft
        ? `草稿《${updated.title}》已加入待推送队列（不会公开上线）`
        : `《${updated.title}》已加入待推送队列`
    );
  };

  const handleSavePost = () => savePostWithTarget(false);
  const handleSaveDraft = () => savePostWithTarget(true);

  const isPostPinned = Boolean(
    activePost && !activePost.isDraft && blog.pinned.some((p) => p.type === "post" && p.file === activePost.file)
  );

  const handleTogglePinPost = () => {
    if (!activePost || activePost.isDraft) {
      showToast("草稿需先正式发布后才能置顶到首页", true);
      return;
    }
    const exists = blog.pinned.some((p) => p.type === "post" && p.file === activePost.file);
    const nextPinned = exists
      ? blog.pinned.filter((p) => !(p.type === "post" && p.file === activePost.file))
      : [{ type: "post" as const, file: activePost.file }, ...blog.pinned];
    setBlog((prev) => ({ ...prev, pinned: nextPinned }));
    stageFile("source/_data/pinned.json", JSON.stringify(nextPinned, null, 2), exists ? "取消文章置顶" : "置顶文章到首页");
    showToast(exists ? "已取消文章首页置顶" : "已将文章置顶到首页");
  };

  const handleUploadPostCover = async (file?: File) => {
    if (!file) return;
    const { dataUrl, ext } = await compressImageAsWebp(file, 1600, 0.84);
    const safeName = replaceImageExt(`cover_${Date.now()}`, ext);
    const pubPath = `/images/posts/${safeName}`;
    stageFile(`source${pubPath}`, dataUrl, `上传文章封面 ${safeName}`, "binary");
    setCover(pubPath);
    showToast("文章封面已压缩为 WebP");
  };

  const handleDeletePost = async () => {
    if (!activePost) return;
    const isDraft = Boolean(activePost.isDraft);
    const ok = await confirm({
      title: `删除${isDraft ? "草稿" : "文章"}《${activePost.title}》？`,
      message: `文件 ${activePost.file} 将被标记删除，推送到 GitHub 后永久移除。`,
      confirmText: "确认删除",
    });
    if (!ok) return;
    setBlog((prev) => ({
      ...prev,
      posts: prev.posts.filter((p) => !(p.file === activePost.file && Boolean(p.isDraft) === isDraft)),
    }));
    if (!/^new-post-[a-z0-9]+\.md$/i.test(activePost.file)) {
      stageFile(
        `${isDraft ? "source/_drafts" : "source/_posts"}/${activePost.file}`,
        null,
        `删除${isDraft ? "草稿" : "文章"}《${activePost.title}》`
      );
    }
    setSelectedFile("");
    showToast(`已将删除《${activePost.title}》加入待推送队列`);
  };

  const insertPostImages = async (files: File[]) => {
    const imgFiles = files.filter((f) => f.type.startsWith("image/"));
    if (!imgFiles.length) return;
    const insertedMd: string[] = [];
    const insertedHtml: string[] = [];
    for (let i = 0; i < imgFiles.length; i++) {
      const f = imgFiles[i];
      const { dataUrl, ext } = await compressImageAsWebp(f, 1600, 0.84);
      const baseName = f.name ? f.name.replace(/\.[^.]+$/, "") : `post_${Date.now()}_${i}`;
      const safeName = replaceImageExt(`${baseName}_${Date.now()}${i ? `_${i}` : ""}`, ext);
      const pubPath = `/images/posts/${safeName}`;
      stageFile(`source${pubPath}`, dataUrl, `文章插图 ${safeName}`, "binary");
      insertedMd.push(`![](${pubPath})`);
      insertedHtml.push(`<img src="${dataUrl}" data-raw-src="${pubPath}" alt="" loading="lazy" decoding="async" />`);
    }
    if (sourceMode) {
      const snippet = `\n${insertedMd.join("\n\n")}\n`;
      const ta = sourceTextareaRef.current;
      if (ta && typeof ta.selectionStart === "number") {
        const start = ta.selectionStart;
        const end = ta.selectionEnd ?? start;
        setMarkdown((prev) => prev.slice(0, start) + snippet + prev.slice(end));
        requestAnimationFrame(() => {
          ta.focus();
          const pos = start + snippet.length;
          ta.setSelectionRange(pos, pos);
        });
      } else {
        setMarkdown((prev) => `${prev}\n${snippet}`);
      }
    } else if (wysiwygRef.current) {
      wysiwygRef.current.focus();
      document.execCommand("insertHTML", false, insertedHtml.join("<br />"));
      setDraftTick((n) => n + 1);
    }
    showToast(`已压缩为 WebP 并插入 ${imgFiles.length} 张图片`);
  };

  const looksLikeMarkdown = (text: string) =>
    /(^|\n)\s*(#{1,6}\s+|>\s+|[-*+]\s+|\d+\.\s+|---+\s*$|```|\|?\s*:?-{3,}:?\s*\|)/m.test(text) ||
    /\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]]+\]\([^)]+\)/.test(text);

  const handlePasteImage = async (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData.items || []);
    const imgFiles = items
      .filter((it) => it.type.startsWith("image/"))
      .map((it) => it.getAsFile())
      .filter((f): f is File => Boolean(f));
    if (imgFiles.length) {
      e.preventDefault();
      await insertPostImages(imgFiles);
      return;
    }
    if (!sourceMode && wysiwygRef.current) {
      const plain = e.clipboardData.getData("text/plain") || "";
      if (plain && looksLikeMarkdown(plain)) {
        e.preventDefault();
        const rendered = markdownToHtml(plain, resolveUrl);
        document.execCommand("insertHTML", false, rendered);
        setDraftTick((n) => n + 1);
        showToast("已自动渲染粘贴的 Markdown");
      }
    }
  };

  const applyInlineMarkdownAtCursor = () => {
    const root = wysiwygRef.current;
    const sel = window.getSelection();
    if (!root || !sel || !sel.isCollapsed || !sel.anchorNode) return;
    const node = sel.anchorNode;
    if (node.nodeType !== Node.TEXT_NODE) return;
    const parentEl = node.parentElement;
    if (!parentEl || !root.contains(parentEl) || parentEl.closest("code, pre")) return;

    const textNode = node as Text;
    const offset = sel.anchorOffset;
    const before = textNode.data.slice(0, offset);
    const after = textNode.data.slice(offset);

    const rules: Array<{ re: RegExp; make: (m: RegExpMatchArray) => HTMLElement }> = [
      {
        re: /\*\*([^*\n]+)\*\*$/,
        make: (m) => {
          const el = document.createElement("strong");
          el.textContent = m[1];
          return el;
        },
      },
      {
        re: /~~([^~\n]+)~~$/,
        make: (m) => {
          const el = document.createElement("del");
          el.textContent = m[1];
          return el;
        },
      },
      {
        re: /`([^`\n]+)`$/,
        make: (m) => {
          const el = document.createElement("code");
          el.textContent = m[1];
          return el;
        },
      },
      {
        re: /\[([^\]\n]+)\]\(([^)\s]+)\)$/,
        make: (m) => {
          const el = document.createElement("a");
          el.href = m[2];
          el.textContent = m[1];
          return el;
        },
      },
      {
        re: /(?:^|[^*])\*([^*\n]+)\*$/,
        make: (m) => {
          const el = document.createElement("em");
          el.textContent = m[1];
          return el;
        },
      },
    ];

    for (const rule of rules) {
      const m = before.match(rule.re);
      if (!m) continue;
      let matchText = m[0];
      let prefixLen = before.length - matchText.length;
      if (rule.re.source.startsWith("(?:^|[^*])") && matchText.length > 0 && !matchText.startsWith("*")) {
        prefixLen += 1;
        matchText = matchText.slice(1);
      }
      const prefix = before.slice(0, prefixLen);
      const el = rule.make(m);
      const trail = document.createTextNode(after ? after : "\u200B");
      const frag = document.createDocumentFragment();
      if (prefix) frag.appendChild(document.createTextNode(prefix));
      frag.appendChild(el);
      frag.appendChild(trail);
      textNode.parentNode?.replaceChild(frag, textNode);

      const range = document.createRange();
      range.setStart(trail, after ? 0 : 1);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      break;
    }
  };

  const handleWysiwygInput = (e: React.FormEvent<HTMLDivElement>) => {
    const native = e.nativeEvent as InputEvent;
    if (!native?.isComposing) {
      applyInlineMarkdownAtCursor();
    }
    setDraftTick((n) => n + 1);
  };

  const handleDragOverEditor = (e: React.DragEvent) => {
    if (Array.from(e.dataTransfer.types || []).includes("Files")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      if (!isDragOver) setIsDragOver(true);
    }
  };

  const handleDropEditor = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length) await insertPostImages(files);
  };

  const focusEditor = () => {
    if (sourceMode) sourceTextareaRef.current?.focus();
    else wysiwygRef.current?.focus();
  };

  const applySourceWrap = (before: string, after = "", placeholder = "") => {
    const ta = sourceTextareaRef.current;
    if (!ta) return;
    const start = ta.selectionStart ?? markdown.length;
    const end = ta.selectionEnd ?? start;
    const selected = markdown.slice(start, end) || placeholder;
    const next = markdown.slice(0, start) + before + selected + after + markdown.slice(end);
    setMarkdown(next);
    requestAnimationFrame(() => {
      ta.focus();
      const s = start + before.length;
      ta.setSelectionRange(s, s + selected.length);
    });
  };

  const toggleHeadingBlock = (level: 0 | 1 | 2 | 3 | 4 | 5 | 6) => {
    if (sourceMode) {
      if (level === 0) return;
      applySourceWrap(`${"#".repeat(level)} `, "", "标题");
      return;
    }
    const root = wysiwygRef.current;
    if (!root) return;
    root.focus();
    const tag = level === 0 ? "P" : `H${level}`;
    const sel = window.getSelection();
    const curBlock = sel?.anchorNode
      ? (sel.anchorNode.nodeType === Node.ELEMENT_NODE
          ? (sel.anchorNode as HTMLElement)
          : sel.anchorNode.parentElement
        )?.closest("h1, h2, h3, h4, h5, h6, p, div, blockquote")
      : null;
    const targetTag = curBlock && curBlock.tagName.toUpperCase() === tag && level !== 0 ? "P" : tag;
    document.execCommand("formatBlock", false, targetTag);
    setDraftTick((n) => n + 1);
  };

  const stepHeadingLevel = (delta: 1 | -1) => {
    const root = wysiwygRef.current;
    if (!root) return;
    root.focus();
    const sel = window.getSelection();
    const curBlock = sel?.anchorNode
      ? (sel.anchorNode.nodeType === Node.ELEMENT_NODE
          ? (sel.anchorNode as HTMLElement)
          : sel.anchorNode.parentElement
        )?.closest("h1, h2, h3, h4, h5, h6, p, div")
      : null;
    const m = curBlock?.tagName.toUpperCase().match(/^H([1-6])$/);
    const cur = m ? Number(m[1]) : 0;
    // delta = -1 (Ctrl+= 提升标题级别, 如 P->H6 or H3->H2), delta = +1 (Ctrl+- 降低标题级别, 如 H2->H3, H6->P)
    let next: number;
    if (delta === -1) {
      next = cur === 0 ? 6 : Math.max(1, cur - 1);
    } else {
      next = cur === 0 ? 0 : cur >= 6 ? 0 : cur + 1;
    }
    document.execCommand("formatBlock", false, next === 0 ? "P" : `H${next}`);
    setDraftTick((n) => n + 1);
  };

  const execWysiwygCmd = (cmd: string, value?: string) => {
    if (sourceMode) {
      const map: Record<string, [string, string, string]> = {
        bold: ["**", "**", "加粗文字"],
        italic: ["*", "*", "斜体文字"],
        strikeThrough: ["~~", "~~", "删除线"],
        insertUnorderedList: ["- ", "", "列表项"],
        insertOrderedList: ["1. ", "", "列表项"],
        taskList: ["- [ ] ", "", "待办事项"],
        blockquote: ["> ", "", "引用内容"],
        inlineCode: ["`", "`", "code"],
        codeBlock: ["```\n", "\n```", ""],
        table: ["\n| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |\n", "", ""],
        hr: ["\n---\n", "", ""],
      };
      const entry = map[cmd];
      if (entry) applySourceWrap(entry[0], entry[1], entry[2]);
      return;
    }
    const root = wysiwygRef.current;
    if (!root) return;
    root.focus();
    if (cmd === "inlineCode") {
      const sel = window.getSelection();
      const txt = sel && !sel.isCollapsed ? sel.toString() : "code";
      document.execCommand("insertHTML", false, `<code>${txt.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</code>\u200B`);
    } else if (cmd === "codeBlock") {
      document.execCommand("insertHTML", false, "<pre><code><br /></code></pre><p><br /></p>");
    } else if (cmd === "table") {
      document.execCommand(
        "insertHTML",
        false,
        "<table><thead><tr><th>列 1</th><th>列 2</th><th>列 3</th></tr></thead><tbody><tr><td>内容</td><td>内容</td><td>内容</td></tr></tbody></table><p><br /></p>"
      );
    } else if (cmd === "taskList") {
      document.execCommand(
        "insertHTML",
        false,
        '<ul><li class="task-item"><input type="checkbox" /> 待办事项</li></ul>'
      );
    } else if (cmd === "hr") {
      document.execCommand("insertHTML", false, "<hr /><p><br /></p>");
    } else if (cmd === "blockquote") {
      const sel = window.getSelection();
      const cur = sel?.anchorNode
        ? (sel.anchorNode.nodeType === Node.ELEMENT_NODE
            ? (sel.anchorNode as HTMLElement)
            : sel.anchorNode.parentElement
          )?.closest("blockquote")
        : null;
      document.execCommand("formatBlock", false, cur ? "P" : "BLOCKQUOTE");
    } else if (cmd === "link") {
      const sel = window.getSelection();
      const label = sel && !sel.isCollapsed ? sel.toString() : "链接文字";
      const url = window.prompt("输入链接地址：", "https://");
      if (!url) return;
      document.execCommand(
        "insertHTML",
        false,
        `<a href="${url.replace(/"/g, "&quot;")}">${label.replace(/</g, "&lt;")}</a>\u200B`
      );
    } else {
      document.execCommand(cmd, false, value);
    }
    setDraftTick((n) => n + 1);
  };

  const handleQuickCopy = async () => {
    focusEditor();
    const selText = sourceMode
      ? (() => {
          const ta = sourceTextareaRef.current;
          return ta ? markdown.slice(ta.selectionStart, ta.selectionEnd) : "";
        })()
      : window.getSelection()?.toString() || "";
    const toCopy = selText || (sourceMode ? markdown : wysiwygRef.current ? htmlToMarkdown(wysiwygRef.current) : "");
    try {
      await navigator.clipboard.writeText(toCopy);
      showToast(selText ? "已复制选中内容" : "已复制全文 Markdown");
    } catch {
      document.execCommand("copy");
      showToast("已复制");
    }
  };

  const handleQuickPaste = async () => {
    focusEditor();
    try {
      const text = await navigator.clipboard.readText();
      if (!text) {
        showToast("剪贴板为空（或请用 Ctrl+V 粘贴图片）");
        return;
      }
      if (sourceMode) {
        applySourceWrap(text);
      } else if (wysiwygRef.current) {
        const html = looksLikeMarkdown(text)
          ? markdownToHtml(text, resolveUrl)
          : text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br />");
        document.execCommand("insertHTML", false, html);
        setDraftTick((n) => n + 1);
      }
      showToast("已粘贴");
    } catch {
      showToast("请使用快捷键 Ctrl+V 粘贴", true);
    }
  };

  const insertSoftLineBreak = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    range.deleteContents();
    const br = document.createElement("br");
    range.insertNode(br);
    const nextRange = document.createRange();
    // Ensure caret renders visibly on the new line when at end of block
    if (!br.nextSibling) {
      const zws = document.createTextNode("\u200B");
      br.parentNode?.insertBefore(zws, br.nextSibling);
      nextRange.setStart(zws, 1);
    } else {
      nextRange.setStartAfter(br);
    }
    nextRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nextRange);
    setDraftTick((n) => n + 1);
  };

  const handleWysiwygKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const mod = e.ctrlKey || e.metaKey;

    if (mod && e.key === "/") {
      e.preventDefault();
      toggleSourceMode();
      return;
    }
    if (mod && e.key.toLowerCase() === "s") {
      e.preventDefault();
      handleSavePost();
      return;
    }

    // Typora 标题快捷键：Ctrl + 0..6
    if (mod && !e.shiftKey && !e.altKey && /^[0-6]$/.test(e.key)) {
      e.preventDefault();
      toggleHeadingBlock(Number(e.key) as 0 | 1 | 2 | 3 | 4 | 5 | 6);
      return;
    }

    // Typora 提升/降低标题级别：Ctrl + = / Ctrl + -
    if (mod && !e.shiftKey && !e.altKey && (e.code === "Equal" || e.key === "=" || e.key === "+")) {
      e.preventDefault();
      stepHeadingLevel(-1);
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && (e.code === "Minus" || e.key === "-")) {
      e.preventDefault();
      stepHeadingLevel(1);
      return;
    }

    // Typora 清除格式：Ctrl + \
    if (mod && !e.shiftKey && (e.code === "Backslash" || e.key === "\\")) {
      e.preventDefault();
      document.execCommand("removeFormat");
      document.execCommand("formatBlock", false, "P");
      setDraftTick((n) => n + 1);
      return;
    }

    // Typora 缩进 / 减少缩进：Ctrl + ] / Ctrl + [
    if (mod && !e.shiftKey && (e.code === "BracketRight" || e.key === "]" || e.key === "】")) {
      e.preventDefault();
      document.execCommand("indent");
      setDraftTick((n) => n + 1);
      return;
    }
    if (mod && !e.shiftKey && (e.code === "BracketLeft" || e.key === "[" || e.key === "【")) {
      e.preventDefault();
      document.execCommand("outdent");
      setDraftTick((n) => n + 1);
      return;
    }

    // Typora 选中当前行/段：Ctrl + L
    if (mod && !e.shiftKey && e.key.toLowerCase() === "l") {
      e.preventDefault();
      const sel = window.getSelection();
      const block = sel?.anchorNode
        ? (sel.anchorNode.nodeType === Node.ELEMENT_NODE
            ? (sel.anchorNode as HTMLElement)
            : sel.anchorNode.parentElement
          )?.closest("p, li, h1, h2, h3, h4, h5, h6, blockquote, div")
        : null;
      if (sel && block && wysiwygRef.current?.contains(block)) {
        const range = document.createRange();
        range.selectNodeContents(block);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      return;
    }

    // Typora 列表、块级与剪贴板快捷键：
    // Ctrl+Shift+[ (有序), Ctrl+Shift+] (无序), Ctrl+Shift+Q (引用), Ctrl+Shift+K (代码块),
    // Ctrl+Shift+` (行内代码), Ctrl+Shift+I (插图), Ctrl+Shift+C (复制为 Markdown), Ctrl+Shift+V (纯文本粘贴)
    if (mod && e.shiftKey) {
      if (e.code === "BracketLeft" || e.key === "[" || e.key === "{" || e.key === "【") {
        e.preventDefault();
        execWysiwygCmd("insertOrderedList");
        return;
      }
      if (e.code === "BracketRight" || e.key === "]" || e.key === "}" || e.key === "】") {
        e.preventDefault();
        execWysiwygCmd("insertUnorderedList");
        return;
      }
      if (e.code === "KeyQ" || e.key.toLowerCase() === "q") {
        e.preventDefault();
        execWysiwygCmd("blockquote");
        return;
      }
      if (e.code === "KeyK" || e.key.toLowerCase() === "k") {
        e.preventDefault();
        execWysiwygCmd("codeBlock");
        return;
      }
      if (e.code === "Backquote" || e.key === "`" || e.key === "~") {
        e.preventDefault();
        execWysiwygCmd("inlineCode");
        return;
      }
      if (e.code === "KeyI" || e.key.toLowerCase() === "i") {
        e.preventDefault();
        postImgInputRef.current?.click();
        return;
      }
      if (e.code === "KeyC" || e.key.toLowerCase() === "c") {
        e.preventDefault();
        const sel = window.getSelection();
        let mdText = "";
        if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
          const wrap = document.createElement("div");
          wrap.appendChild(sel.getRangeAt(0).cloneContents());
          mdText = htmlToMarkdown(wrap);
        } else if (wysiwygRef.current) {
          mdText = htmlToMarkdown(wysiwygRef.current);
        }
        if (mdText) {
          navigator.clipboard?.writeText(mdText).then(
            () => showToast("已复制为 Markdown"),
            () => {}
          );
        }
        return;
      }
      if (e.code === "KeyV" || e.key.toLowerCase() === "v") {
        e.preventDefault();
        navigator.clipboard?.readText().then(
          (txt) => {
            if (!txt) return;
            document.execCommand("insertText", false, txt);
            setDraftTick((n) => n + 1);
          },
          () => {}
        );
        return;
      }
    }

    // Typora 删除线 Alt+Shift+5 / 链接 Ctrl+K
    if (e.altKey && e.shiftKey && (e.code === "Digit5" || e.key === "5" || e.key === "%")) {
      e.preventDefault();
      execWysiwygCmd("strikeThrough");
      return;
    }
    if (mod && !e.shiftKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      execWysiwygCmd("link");
      return;
    }
    if (mod && !e.shiftKey && e.key.toLowerCase() === "t") {
      e.preventDefault();
      execWysiwygCmd("table");
      return;
    }

    // Tab / Shift+Tab：表格内切格（末格自动加行）、列表内缩进、正文插两空格
    if (e.key === "Tab") {
      e.preventDefault();
      const sel = window.getSelection();
      const anchorEl = sel?.anchorNode
        ? sel.anchorNode.nodeType === Node.ELEMENT_NODE
          ? (sel.anchorNode as HTMLElement)
          : sel.anchorNode.parentElement
        : null;
      const cell = anchorEl?.closest("td, th") as HTMLElement | null;
      const table = cell?.closest("table") as HTMLTableElement | null;
      if (cell && table) {
        const allCells = Array.from(table.querySelectorAll("th, td")) as HTMLElement[];
        const idx = allCells.indexOf(cell);
        const targetCell = e.shiftKey ? allCells[idx - 1] : allCells[idx + 1];
        if (targetCell) {
          const r = document.createRange();
          r.selectNodeContents(targetCell);
          sel?.removeAllRanges();
          sel?.addRange(r);
        } else if (!e.shiftKey) {
          // At last cell: append a new row automatically
          const tbody = table.querySelector("tbody") || table;
          const colCount = cell.parentElement?.children.length || 3;
          const newTr = document.createElement("tr");
          for (let c = 0; c < colCount; c++) {
            const td = document.createElement("td");
            td.innerHTML = "<br />";
            newTr.appendChild(td);
          }
          tbody.appendChild(newTr);
          const firstTd = newTr.firstElementChild as HTMLElement | null;
          if (firstTd) {
            const r = document.createRange();
            r.selectNodeContents(firstTd);
            r.collapse(true);
            sel?.removeAllRanges();
            sel?.addRange(r);
          }
        }
        setDraftTick((n) => n + 1);
        return;
      }
      const li = anchorEl?.closest("li");
      if (li) {
        document.execCommand(e.shiftKey ? "outdent" : "indent");
      } else if (!e.shiftKey) {
        document.execCommand("insertText", false, "  ");
      }
      setDraftTick((n) => n + 1);
      return;
    }

    // Shift + Enter 短换行（不新开段落/列表项）
    if (e.key === "Enter" && e.shiftKey) {
      e.preventDefault();
      insertSoftLineBreak();
      return;
    }

    if (e.key === " ") {
      const sel = window.getSelection();
      if (!sel || !sel.anchorNode) return;
      const text = (sel.anchorNode.textContent || "").trim();
      const map: Record<string, string> = { "#": "H1", "##": "H2", "###": "H3", "####": "H4", ">": "BLOCKQUOTE" };
      if (map[text]) {
        e.preventDefault();
        sel.anchorNode.textContent = "";
        document.execCommand("formatBlock", false, map[text]);
      } else if (text === "-" || text === "*") {
        e.preventDefault();
        sel.anchorNode.textContent = "";
        document.execCommand("insertUnorderedList");
      } else if (text === "1.") {
        e.preventDefault();
        sel.anchorNode.textContent = "";
        document.execCommand("insertOrderedList");
      }
      return;
    }

    if (e.key === "Enter") {
      const sel = window.getSelection();
      if (!sel || !sel.anchorNode) return;
      const anchorEl =
        sel.anchorNode.nodeType === Node.ELEMENT_NODE
          ? (sel.anchorNode as HTMLElement)
          : sel.anchorNode.parentElement;
      const li = anchorEl?.closest("li") as HTMLElement | null;
      // 空列表项按 Enter（即双击 Enter）退出 / 提升当前列表层级
      if (li) {
        const liText = listItemText(li);
        const hasMedia = Boolean(li.querySelector("img, table, pre, hr"));
        if (!liText && !hasMedia) {
          e.preventDefault();
          handleEmptyListItem(li);
          setDraftTick((n) => n + 1);
          return;
        }
        // 光标在本项文本末尾且本项带子列表：手动新开兄弟项。
        // 否则 Chromium 会把子列表搬进新项，连续 Enter 永远退不出列表。
        if (directSubList(li) && isListElement(li.parentElement) && caretAtEndOfOwnText(li, sel)) {
          e.preventDefault();
          insertSiblingListItem(li);
          setDraftTick((n) => n + 1);
          return;
        }
      }

      const text = (sel.anchorNode.textContent || "").trim();
      if (/^(---|\*\*\*|___)$/.test(text)) {
        e.preventDefault();
        sel.anchorNode.textContent = "";
        document.execCommand("insertHTML", false, "<hr /><p><br /></p>");
        setDraftTick((n) => n + 1);
      } else if (/^```[a-zA-Z0-9_-]*$/.test(text)) {
        e.preventDefault();
        sel.anchorNode.textContent = "";
        document.execCommand("insertHTML", false, "<pre><code><br /></code></pre><p><br /></p>");
        setDraftTick((n) => n + 1);
      }
    }
  };

  const openCollections = (autoAdd = false) => {
    const base = blog.collections.map((c) => ({ ...c }));
    if (autoAdd) {
      base.push({ name: "", slug: `col-${Date.now().toString(36).slice(-5)}`, desc: "", cover: "" });
      setAssignNewCollOnSave(true);
    } else {
      setAssignNewCollOnSave(false);
    }
    setDraftColls(base);
    setShowCollsModal(true);
  };

  const handleUploadCollCover = async (idx: number, file?: File) => {
    if (!file) return;
    const { dataUrl, ext } = await compressImageAsWebp(file, 1200, 0.84);
    const safeName = replaceImageExt(`coll_${Date.now()}_${idx}`, ext);
    const pubPath = `/images/collections/${safeName}`;
    stageFile(`source${pubPath}`, dataUrl, `上传合集封面 ${safeName}`, "binary");
    setDraftColls((prev) => prev.map((x, i) => (i === idx ? { ...x, cover: pubPath } : x)));
    showToast("合集封面已压缩为 WebP");
  };

  const moveCollection = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= draftColls.length) return;
    setDraftColls((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const saveCollections = () => {
    const cleaned = draftColls
      .map((c) => {
        const name = c.name.trim();
        const slug = (c.slug || "").trim() || name.toLowerCase().replace(/\s+/g, "-");
        const desc = (c.desc || "").trim();
        const cover = (c.cover || "").trim();
        return {
          name,
          slug,
          ...(desc ? { desc } : {}),
          ...(cover ? { cover } : {}),
        };
      })
      .filter((c) => c.name);
    setBlog((prev) => ({ ...prev, collections: cleaned }));
    stageFile("source/_data/collections.json", JSON.stringify(cleaned, null, 2), "更新文章合集配置");
    if (assignNewCollOnSave && cleaned.length > 0) {
      setCategory(cleaned[cleaned.length - 1].name);
    }
    setAssignNewCollOnSave(false);
    setShowCollsModal(false);
    showToast("合集配置已加入待推送队列");
  };

  const postCollOptions = [
    { value: "", label: "未分类" },
    ...blog.collections.map((c) => ({ value: c.name, label: c.name })),
    { value: "__new_collection__", label: "+ 新建 / 管理合集…" },
  ];

  return (
    <div className={`posts-page${activePost ? " has-active-post" : ""}`}>
      <div className="page-hd posts-page-hd">
        <div>
          <h1>
            文章与合集 <em>Notes &amp; Collections</em>
          </h1>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn btn-ghost" onClick={() => openCollections(false)}>
            管理合集 ({blog.collections.length})
          </button>
          <button type="button" className="btn btn-pub" onClick={handleCreatePost}>
            + 新建文章
          </button>
        </div>
      </div>

      <div className={`posts-grid${activePost ? " has-active-post" : ""}`}>
        <aside className="posts-sidebar">
          <div style={{ marginBottom: 12 }}>
            <input
              type="text"
              placeholder="搜索文章或合集…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="posts-tree" style={{ maxHeight: "calc(100vh - 240px)", overflowY: "auto" }}>
            {postGroups.map((grp) => {
              const isSearching = Boolean(search.trim());
              const isOpen = isSearching || !collapsedGroups[grp.key];
              return (
                <div key={grp.key} className="post-tree-group">
                  <button
                    type="button"
                    className={`post-tree-hd${isOpen ? " is-open" : ""}`}
                    onClick={() => toggleTreeGroup(grp.key)}
                  >
                    <span className="post-tree-caret" aria-hidden="true">▸</span>
                    <span className="post-tree-label">{grp.label}</span>
                    <span className="post-tree-count">{String(grp.posts.length).padStart(2, "0")}</span>
                  </button>
                  {isOpen && (
                    <div className="post-tree-children">
                      {grp.posts.length === 0 ? (
                        <div className="post-tree-empty">暂无文章</div>
                      ) : (
                        grp.posts.map((p) => (
                          <button
                            key={p.file}
                            type="button"
                            className={`post-list-item post-tree-item${activePost?.file === p.file ? " active" : ""}`}
                            onClick={() => setSelectedFile((cur) => (cur === p.file ? "" : p.file))}
                          >
                            <div className="post-tree-item-title">{p.title}</div>
                            <div className="post-tree-item-date">{(p.date || "").slice(0, 10)}</div>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        <div className="post-editor-pane">
          {!activePost ? (
            <div
              style={{
                minHeight: 420,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 14,
                border: "1px dashed var(--border)",
                borderRadius: "var(--r-sm)",
                padding: "48px 24px",
                textAlign: "center",
              }}
            >
              <span style={{ fontFamily: "var(--font-mono)", fontSize: 10.5, letterSpacing: "0.18em", color: "var(--accent)" }}>
                EDITORIAL DESK
              </span>
              <div style={{ fontFamily: "var(--font-serif)", fontSize: 22, color: "var(--text-p)" }}>
                选择一篇文章开始写作
              </div>
              <p style={{ fontSize: 13, color: "var(--text-m)", maxWidth: 340, lineHeight: 1.7 }}>
                单击左侧合集树中的文章进入编辑，再次单击可收起回到空白页。
              </p>
              <button type="button" className="btn btn-pub" style={{ marginTop: 4 }} onClick={handleCreatePost}>
                + 新建文章
              </button>
              {recoverableNewDraft && (
                <div className="draft-recover-banner">
                  <div style={{ fontSize: 12.5, color: "var(--text-p)" }}>
                    发现上次未保存的新文章草稿<strong>《{recoverableNewDraft.title || "未命名文章"}》</strong>
                    <span style={{ color: "var(--text-m)", marginLeft: 6, fontFamily: "var(--font-mono)", fontSize: 11 }}>
                      {recoverableNewDraft.savedAt}
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 10 }}>
                    <button type="button" className="btn btn-pub" style={{ padding: "5px 12px", fontSize: 12 }} onClick={handleRecoverNewDraft}>
                      恢复草稿
                    </button>
                    <button type="button" className="btn btn-ghost" style={{ padding: "5px 12px", fontSize: 12 }} onClick={handleDismissNewDraft}>
                      忽略
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div>
              <div
                className="post-editor-toolbar"
                style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 14 }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                  <button
                    type="button"
                    className="btn-text mobile-back-posts"
                    onClick={() => setSelectedFile("")}
                  >
                    ← 返回列表
                  </button>
                  <span
                    className="post-editor-mode-label"
                    title={`${sourceMode ? "MARKDOWN SOURCE" : "TYPORA WYSIWYG"} · ${fileName}`}
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontSize: 11,
                      color: "var(--text-m)",
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {liveWordStats.count.toLocaleString("zh-CN")} 字 · 约 {liveWordStats.minutes} 分钟 · {fileName}
                  </span>
                </div>
                <div className="post-editor-toolbar-actions" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", flexShrink: 0 }}>
                  <input
                    ref={postImgInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    style={{ display: "none" }}
                    onChange={async (e) => {
                      const files = Array.from(e.target.files || []);
                      e.target.value = "";
                      if (files.length) await insertPostImages(files);
                    }}
                  />
                  {!activePost.isDraft && (
                    <>
                      <button
                        type="button"
                        className="btn-text"
                        onClick={handleCopyPostUrl}
                      >
                        复制链接
                      </button>
                      <button
                        type="button"
                        className="btn-text"
                        style={{ color: isPostPinned ? "var(--accent)" : undefined }}
                        onClick={handleTogglePinPost}
                      >
                        {isPostPinned ? "★ 已置顶" : "置顶"}
                      </button>
                    </>
                  )}
                  <button type="button" className="btn-text" onClick={toggleSourceMode}>
                    {sourceMode ? "切回所见即所得" : "源码模式 (Ctrl+/)"}
                  </button>
                  <button type="button" className="btn-text danger" onClick={handleDeletePost}>
                    删除
                  </button>
                  <button type="button" className="btn btn-ghost" style={{ whiteSpace: "nowrap" }} onClick={handleSaveDraft}>
                    {activePost.isDraft ? "暂存草稿" : "退回草稿"}
                  </button>
                  <button type="button" className="btn btn-pub" style={{ whiteSpace: "nowrap" }} onClick={handleSavePost}>
                    {activePost.isDraft ? "发布文章" : "保存文章"}
                  </button>
                </div>
              </div>

              <input
                type="text"
                className="post-desk-title"
                value={title}
                onChange={(e) => {
                  const val = e.target.value;
                  setTitle(val);
                  if (autoFileName) {
                    const clean = val
                      .trim()
                      .replace(/[\\/:*?"<>|]+/g, "")
                      .replace(/\s+/g, "-")
                      .replace(/-+/g, "-")
                      .replace(/^-|-$/g, "");
                    if (clean && clean !== "未命名文章") {
                      setFileName(`${clean}.md`);
                    }
                  }
                }}
                placeholder="无标题文章…"
              />
              <input
                type="text"
                className="post-desk-sub"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="添加一句话简介（可选）…"
              />

              <button
                type="button"
                className="mobile-meta-toggle"
                onClick={() => setMobileMetaOpen((v) => !v)}
              >
                <span>文章属性 · {category || "未分类"}{tags ? ` · ${tags}` : ""}</span>
                <span>{mobileMetaOpen ? "收起 ▴" : "展开 ▾"}</span>
              </button>

              <div className={`post-meta-drawer${mobileMetaOpen ? " is-open" : ""}`}>
              <div className="post-meta-bar">
                <CustomSelect
                  value={category}
                  options={postCollOptions}
                  onChange={(v) => {
                    if (v === "__new_collection__") {
                      openCollections(true);
                    } else {
                      setCategory(v);
                    }
                  }}
                />
                <input
                  type="text"
                  className="hairline-input"
                  style={{ fontFamily: "var(--font-mono)" }}
                  value={date}
                  onChange={(e) => {
                    setLiveDate(false);
                    setDate(e.target.value);
                  }}
                  placeholder="YYYY-MM-DD HH:mm:ss"
                />
                <input
                  type="text"
                  className="hairline-input"
                  style={{ fontFamily: "var(--font-mono)", color: "var(--text-m)" }}
                  value={fileName}
                  onChange={(e) => {
                    setAutoFileName(false);
                    setFileName(e.target.value);
                  }}
                  placeholder="filename.md"
                />
              </div>

              <div className="post-extra-meta">
                <input
                  type="text"
                  className="hairline-input"
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="标签（逗号分隔，如：数码, 随笔）"
                />
                <input
                  type="text"
                  className="hairline-input"
                  style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--text-m)" }}
                  value={cover}
                  onChange={(e) => setCover(e.target.value)}
                  placeholder="文章封面路径（可选）"
                />
                <label className="btn-text" style={{ cursor: "pointer", whiteSpace: "nowrap" }}>
                  + 封面
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: "none" }}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) await handleUploadPostCover(f);
                    }}
                  />
                </label>
              </div>
              </div>

              <div className="editor-quickbar" role="toolbar" aria-label="编辑快捷栏">
                <div className="editor-qb-group">
                  <button type="button" className="editor-qb-btn" title="复制 (Ctrl+C)" onMouseDown={(e) => e.preventDefault()} onClick={handleQuickCopy}>复制</button>
                  <button type="button" className="editor-qb-btn" title="粘贴 (Ctrl+V)" onMouseDown={(e) => e.preventDefault()} onClick={handleQuickPaste}>粘贴</button>
                </div>
                <span className="editor-qb-sep" aria-hidden="true" />
                <div className="editor-qb-group">
                  <button type="button" className="editor-qb-btn" title="一级标题 (Ctrl+1)" onMouseDown={(e) => e.preventDefault()} onClick={() => toggleHeadingBlock(1)}>H1</button>
                  <button type="button" className="editor-qb-btn" title="二级标题 (Ctrl+2)" onMouseDown={(e) => e.preventDefault()} onClick={() => toggleHeadingBlock(2)}>H2</button>
                  <button type="button" className="editor-qb-btn" title="三级标题 (Ctrl+3)" onMouseDown={(e) => e.preventDefault()} onClick={() => toggleHeadingBlock(3)}>H3</button>
                  <button type="button" className="editor-qb-btn" title="正文段落 (Ctrl+0)" onMouseDown={(e) => e.preventDefault()} onClick={() => toggleHeadingBlock(0)}>正文</button>
                </div>
                <span className="editor-qb-sep" aria-hidden="true" />
                <div className="editor-qb-group">
                  <button type="button" className="editor-qb-btn" title="加粗 (Ctrl+B)" onMouseDown={(e) => e.preventDefault()} onClick={() => execWysiwygCmd("bold")}><strong>B</strong></button>
                  <button type="button" className="editor-qb-btn" title="斜体 (Ctrl+I)" onMouseDown={(e) => e.preventDefault()} onClick={() => execWysiwygCmd("italic")}><em>I</em></button>
                  <button type="button" className="editor-qb-btn" title="删除线 (Alt+Shift+5)" onMouseDown={(e) => e.preventDefault()} onClick={() => execWysiwygCmd("strikeThrough")}><s>S</s></button>
                  <button type="button" className="editor-qb-btn mono" title="行内代码 (Ctrl+Shift+`)" onMouseDown={(e) => e.preventDefault()} onClick={() => execWysiwygCmd("inlineCode")}>`c`</button>
                </div>
                <span className="editor-qb-sep" aria-hidden="true" />
                <div className="editor-qb-group">
                  <button type="button" className="editor-qb-btn" title="无序列表 (Ctrl+Shift+])" onMouseDown={(e) => e.preventDefault()} onClick={() => execWysiwygCmd("insertUnorderedList")}>• 列表</button>
                  <button type="button" className="editor-qb-btn" title="有序列表 (Ctrl+Shift+[)" onMouseDown={(e) => e.preventDefault()} onClick={() => execWysiwygCmd("insertOrderedList")}>1. 列表</button>
                  <button type="button" className="editor-qb-btn" title="待办任务列表" onMouseDown={(e) => e.preventDefault()} onClick={() => execWysiwygCmd("taskList")}>☑ 待办</button>
                  <button type="button" className="editor-qb-btn" title="增加缩进 (Tab)" onMouseDown={(e) => e.preventDefault()} onClick={() => execWysiwygCmd("indent")}>→|</button>
                  <button type="button" className="editor-qb-btn" title="减少缩进 (Shift+Tab)" onMouseDown={(e) => e.preventDefault()} onClick={() => execWysiwygCmd("outdent")}>|←</button>
                </div>
                <span className="editor-qb-sep" aria-hidden="true" />
                <div className="editor-qb-group">
                  <button type="button" className="editor-qb-btn" title="引用块 (Ctrl+Shift+Q)" onMouseDown={(e) => e.preventDefault()} onClick={() => execWysiwygCmd("blockquote")}>引用</button>
                  <button type="button" className="editor-qb-btn mono" title="代码块 (Ctrl+Shift+K)" onMouseDown={(e) => e.preventDefault()} onClick={() => execWysiwygCmd("codeBlock")}>{"</>"}</button>
                  <button type="button" className="editor-qb-btn" title="插入表格 (Ctrl+T，表格内按 Tab 切格/加行)" onMouseDown={(e) => e.preventDefault()} onClick={() => execWysiwygCmd("table")}>表格</button>
                  <button type="button" className="editor-qb-btn" title="分割线 (--- + Enter)" onMouseDown={(e) => e.preventDefault()} onClick={() => execWysiwygCmd("hr")}>—</button>
                  <button type="button" className="editor-qb-btn" title="插入链接 (Ctrl+K)" onMouseDown={(e) => e.preventDefault()} onClick={() => execWysiwygCmd("link")}>链接</button>
                  <button type="button" className="editor-qb-btn" title="插入图片" onMouseDown={(e) => e.preventDefault()} onClick={() => postImgInputRef.current?.click()}>插图</button>
                </div>
              </div>

              <div
                className={`post-drop-zone ${isDragOver ? "is-dragover" : ""}`}
                onDragOver={handleDragOverEditor}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={handleDropEditor}
              >
                {sourceMode ? (
                  <textarea
                    ref={sourceTextareaRef}
                    value={markdown}
                    onChange={(e) => setMarkdown(e.target.value)}
                    onPaste={handlePasteImage}
                    style={{
                      minHeight: 460,
                      background: "transparent",
                      border: 0,
                      padding: "14px 0",
                      fontFamily: "var(--font-mono)",
                      fontSize: 13.5,
                      lineHeight: 1.85,
                    }}
                  />
                ) : (
                  <div
                    ref={wysiwygRef}
                    className="wysiwyg-surface"
                    contentEditable
                    suppressContentEditableWarning
                    onInput={handleWysiwygInput}
                    onKeyDown={handleWysiwygKeyDown}
                    onClick={(e) => {
                      const target = e.target as HTMLElement;
                      if (target.tagName === "INPUT" && (target as HTMLInputElement).type === "checkbox") {
                        const cb = target as HTMLInputElement;
                        if (cb.checked) cb.setAttribute("checked", "checked");
                        else cb.removeAttribute("checked");
                        setDraftTick((n) => n + 1);
                      }
                    }}
                    onPaste={handlePasteImage}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {showCollsModal && (
        <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && setShowCollsModal(false)}>
          <div className="modal-panel coll-modal-panel">
            <div className="coll-modal-hd">
              <div>
                <div style={{ fontFamily: "var(--font-mono)", fontSize: 10.5, letterSpacing: "0.14em", color: "var(--accent)" }}>
                  ARTICLE COLLECTIONS · {String(draftColls.length).padStart(2, "0")}
                </div>
                <h2 style={{ fontFamily: "var(--font-serif)", fontSize: 22, fontWeight: 400, marginTop: 2 }}>
                  管理文章合集
                </h2>
              </div>
              <button type="button" className="btn-text" onClick={() => setShowCollsModal(false)}>
                关闭 ×
              </button>
            </div>

            <div className="coll-modal-body">
              {draftColls.length === 0 ? (
                <div className="coll-empty">暂无合集，点击左下角「+ 新增合集」开始整理你的文章专栏。</div>
              ) : (
                draftColls.map((c, idx) => {
                  const count = blog.posts.filter((p) => {
                    const k = normalizeCat(p.categories);
                    return !p.isDraft && k && (k === c.name || k === c.slug);
                  }).length;
                  const coverUrl = c.cover ? resolveUrl(c.cover) : "";
                  return (
                    <div key={idx} className="coll-card">
                      <div className="coll-card-hd">
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <span className="coll-card-num">COLLECTION {String(idx + 1).padStart(2, "0")}</span>
                          <span className="coll-card-count">{count} 篇文章</span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <button
                            type="button"
                            className="btn-text"
                            disabled={idx === 0}
                            title="上移"
                            onClick={() => moveCollection(idx, -1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="btn-text"
                            disabled={idx === draftColls.length - 1}
                            title="下移"
                            onClick={() => moveCollection(idx, 1)}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="btn-text danger"
                            onClick={async () => {
                              const ok = await confirm({
                                title: `删除合集「${c.name || "未命名"}」？`,
                                message: "删除合集不会删除文章本身，文章会自动归回未分类。",
                                confirmText: "确认删除",
                              });
                              if (ok) setDraftColls((prev) => prev.filter((_, i) => i !== idx));
                            }}
                          >
                            删除
                          </button>
                        </div>
                      </div>

                      <div className="coll-card-grid">
                        <label className="coll-field">
                          <span>合集名称</span>
                          <input
                            type="text"
                            value={c.name}
                            placeholder="例如：避难所杂谈"
                            autoFocus={assignNewCollOnSave && idx === draftColls.length - 1}
                            onChange={(e) =>
                              setDraftColls((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                              )
                            }
                          />
                        </label>
                        <label className="coll-field">
                          <span>URL 路径 (Slug)</span>
                          <input
                            type="text"
                            value={c.slug}
                            placeholder="英文或拼音短名"
                            style={{ fontFamily: "var(--font-mono)" }}
                            onChange={(e) =>
                              setDraftColls((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, slug: e.target.value } : x))
                              )
                            }
                          />
                          <small className="coll-slug-preview">/categories/{c.slug || "..."}/</small>
                        </label>
                      </div>

                      <label className="coll-field" style={{ marginTop: 10 }}>
                        <span>合集简介（展示在合集卡片与合集页顶部）</span>
                        <input
                          type="text"
                          value={c.desc || ""}
                          placeholder="一句话介绍这个合集写些什么…"
                          onChange={(e) =>
                            setDraftColls((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, desc: e.target.value } : x))
                            )
                          }
                        />
                      </label>

                      <div className="coll-cover-row">
                        <div className="coll-cover-thumb">
                          {coverUrl ? (
                            <img src={coverUrl} alt="" loading="lazy" decoding="async" />
                          ) : (
                            <span>无封面</span>
                          )}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <input
                            type="text"
                            value={c.cover || ""}
                            placeholder="封面路径（可选，留空不显示封面）"
                            style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}
                            onChange={(e) =>
                              setDraftColls((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, cover: e.target.value } : x))
                              )
                            }
                          />
                        </div>
                        <label className="btn btn-ghost" style={{ cursor: "pointer", padding: "5px 10px", fontSize: 12, whiteSpace: "nowrap" }}>
                          上传封面
                          <input
                            type="file"
                            accept="image/*"
                            style={{ display: "none" }}
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              e.target.value = "";
                              if (f) await handleUploadCollCover(idx, f);
                            }}
                          />
                        </label>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="coll-modal-ft">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() =>
                  setDraftColls((prev) => [
                    ...prev,
                    { name: "", slug: `col-${Date.now().toString(36).slice(-5)}`, desc: "", cover: "" },
                  ])
                }
              >
                + 新增合集
              </button>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="btn btn-ghost" onClick={() => setShowCollsModal(false)}>
                  取消
                </button>
                <button type="button" className="btn btn-pub" onClick={saveCollections}>
                  保存合集配置
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
