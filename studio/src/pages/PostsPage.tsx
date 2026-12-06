import React, { useEffect, useRef, useState } from "react";
import { useStudio } from "../store/useStudioStore";
import { CustomSelect } from "../components/CustomSelect";
import { htmlToMarkdown, markdownToHtml, serializePostMarkdown } from "../lib/markdown";
import { compressImageAsWebp, replaceImageExt, resolveBlogAssetUrl } from "../lib/image";
import { nowDateTimeStr } from "../lib/time";
import type { CollectionItem, PostItem } from "../types/blog";

const postDraftKey = (file: string) => `straycat_draft_post_v1::${file}`;

export function PostsPage() {
  const { blog, setBlog, staged, vault, stageFile, confirm, showToast } = useStudio();
  const [search, setSearch] = useState("");
  const [collFilter, setCollFilter] = useState("all");
  const [selectedFile, setSelectedFile] = useState<string>("");
  const [sourceMode, setSourceMode] = useState(false);
  const [showCollsModal, setShowCollsModal] = useState(false);
  const [draftColls, setDraftColls] = useState<CollectionItem[]>([]);

  // Active editor fields
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [category, setCategory] = useState("");
  const [date, setDate] = useState("");
  const [fileName, setFileName] = useState("");
  const [markdown, setMarkdown] = useState("");
  const [draftTick, setDraftTick] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);
  const wysiwygRef = useRef<HTMLDivElement>(null);
  const sourceTextareaRef = useRef<HTMLTextAreaElement>(null);
  const postImgInputRef = useRef<HTMLInputElement>(null);

  const filteredPosts = blog.posts.filter((p) => {
    const okColl = collFilter === "all" || (p.categories || "") === collFilter;
    const q = search.trim().toLowerCase();
    const okQ = !q || p.title.toLowerCase().includes(q) || p.file.toLowerCase().includes(q);
    return okColl && okQ;
  });

  const activePost = blog.posts.find((p) => p.file === selectedFile) || filteredPosts[0] || null;

  const resolveUrl = (u: string) => resolveBlogAssetUrl(u, staged, vault);

  useEffect(() => {
    if (!activePost) return;
    if (selectedFile !== activePost.file) setSelectedFile(activePost.file);
    let nextTitle = activePost.title || "";
    let nextDesc = activePost.description || "";
    let nextCat = activePost.categories || "";
    let nextDate = activePost.date || nowDateTimeStr();
    let nextMd = activePost.content || "";
    try {
      const raw = localStorage.getItem(postDraftKey(activePost.file));
      if (raw) {
        const d = JSON.parse(raw);
        if (
          d &&
          (d.title !== nextTitle || d.desc !== nextDesc || d.category !== nextCat || d.markdown !== nextMd)
        ) {
          nextTitle = typeof d.title === "string" ? d.title : nextTitle;
          nextDesc = typeof d.desc === "string" ? d.desc : nextDesc;
          nextCat = typeof d.category === "string" ? d.category : nextCat;
          nextDate = typeof d.date === "string" ? d.date : nextDate;
          nextMd = typeof d.markdown === "string" ? d.markdown : nextMd;
          showToast(`已恢复《${nextTitle || activePost.file}》的本地未保存草稿`);
        }
      }
    } catch {
      // ignore
    }
    setTitle(nextTitle);
    setDesc(nextDesc);
    setCategory(nextCat);
    setDate(nextDate);
    setFileName(activePost.file || "");
    setMarkdown(nextMd);
    if (wysiwygRef.current && !sourceMode) {
      wysiwygRef.current.innerHTML = markdownToHtml(nextMd, resolveUrl);
    }
  }, [activePost?.file]);

  useEffect(() => {
    if (!activePost) return;
    const timer = window.setTimeout(() => {
      const curMd = !sourceMode && wysiwygRef.current ? htmlToMarkdown(wysiwygRef.current) : markdown;
      const isDirty =
        title !== (activePost.title || "") ||
        desc !== (activePost.description || "") ||
        category !== (activePost.categories || "") ||
        curMd !== (activePost.content || "");
      try {
        if (!isDirty) {
          localStorage.removeItem(postDraftKey(activePost.file));
        } else {
          localStorage.setItem(
            postDraftKey(activePost.file),
            JSON.stringify({ title, desc, category, date, markdown: curMd })
          );
        }
      } catch {
        // ignore
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [activePost?.file, title, desc, category, date, markdown, sourceMode, draftTick]);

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
    };
    setBlog((prev) => ({ ...prev, posts: [item, ...prev.posts] }));
    setSelectedFile(fname);
    setTitle(item.title);
    setDesc("");
    setCategory("");
    setDate(ts);
    setFileName(fname);
    setMarkdown("");
    if (wysiwygRef.current && !sourceMode) {
      wysiwygRef.current.innerHTML = "<p><br></p>";
    }
  };

  const handleSavePost = () => {
    if (!activePost) return;
    const finalMd = !sourceMode && wysiwygRef.current ? htmlToMarkdown(wysiwygRef.current) : markdown;
    const cleanFile = (fileName.trim() || activePost.file).endsWith(".md")
      ? fileName.trim() || activePost.file
      : `${fileName.trim()}.md`;
    const updated: PostItem = {
      ...activePost,
      file: cleanFile,
      title: title.trim() || "未命名文章",
      description: desc.trim(),
      categories: category,
      date: date.trim() || nowDateTimeStr(),
      updated: nowDateTimeStr(),
      edits: (activePost.edits || 0) + 1,
      content: finalMd,
    };

    if (cleanFile !== activePost.file) {
      stageFile(`source/_posts/${activePost.file}`, null, `重命名移除旧文件 ${activePost.file}`);
    }
    setBlog((prev) => ({
      ...prev,
      posts: prev.posts.map((p) => (p.file === activePost.file ? updated : p)),
    }));
    setSelectedFile(cleanFile);
    setMarkdown(finalMd);
    stageFile(`source/_posts/${cleanFile}`, serializePostMarkdown(updated), `保存文章《${updated.title}》`);
    try {
      localStorage.removeItem(postDraftKey(activePost.file));
      localStorage.removeItem(postDraftKey(cleanFile));
    } catch {
      // ignore
    }
    showToast(`《${updated.title}》已加入待推送队列`);
  };

  const handleDeletePost = async () => {
    if (!activePost) return;
    const ok = await confirm({
      title: `删除文章《${activePost.title}》？`,
      message: `文件 ${activePost.file} 将被标记删除，推送到 GitHub 后永久移除。`,
      confirmText: "确认删除",
    });
    if (!ok) return;
    setBlog((prev) => ({ ...prev, posts: prev.posts.filter((p) => p.file !== activePost.file) }));
    stageFile(`source/_posts/${activePost.file}`, null, `删除文章《${activePost.title}》`);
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
    /(^|\n)\s*(#{1,4}\s+|>\s+|[-*+]\s+|\d+\.\s+|---+\s*$|```)/m.test(text) ||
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

  const handleWysiwygKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "/") {
      e.preventDefault();
      toggleSourceMode();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      handleSavePost();
      return;
    }
    if (e.key === " ") {
      const sel = window.getSelection();
      if (!sel || !sel.anchorNode) return;
      const text = (sel.anchorNode.textContent || "").trim();
      const map: Record<string, string> = { "#": "H1", "##": "H2", "###": "H3", ">": "BLOCKQUOTE" };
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

  const openCollections = () => {
    setDraftColls(blog.collections.map((c) => ({ ...c })));
    setShowCollsModal(true);
  };

  const saveCollections = () => {
    setBlog((prev) => ({ ...prev, collections: draftColls }));
    stageFile("source/_data/collections.json", JSON.stringify(draftColls, null, 2), "更新文章合集配置");
    setShowCollsModal(false);
    showToast("合集配置已加入待推送队列");
  };

  const collOptions = [
    { value: "all", label: "全部合集" },
    ...blog.collections.map((c) => ({ value: c.name, label: c.name })),
  ];
  const postCollOptions = [
    { value: "", label: "未分类" },
    ...blog.collections.map((c) => ({ value: c.name, label: c.name })),
  ];

  return (
    <div>
      <div className="page-hd">
        <div>
          <h1>
            文章与合集 <em>Notes &amp; Collections</em>
          </h1>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn btn-ghost" onClick={openCollections}>
            管理合集 ({blog.collections.length})
          </button>
          <button type="button" className="btn btn-pub" onClick={handleCreatePost}>
            + 新建文章
          </button>
        </div>
      </div>

      <div className="posts-grid">
        <aside className="posts-sidebar">
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
            <input
              type="text"
              placeholder="搜索文章…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <CustomSelect value={collFilter} options={collOptions} onChange={setCollFilter} />
          </div>
          <div style={{ maxHeight: "calc(100vh - 280px)", overflowY: "auto" }}>
            {filteredPosts.map((p) => (
              <button
                key={p.file}
                type="button"
                className={`post-list-item${activePost?.file === p.file ? " active" : ""}`}
                onClick={() => setSelectedFile(p.file)}
              >
                <div style={{ fontFamily: "var(--font-serif)", fontSize: 16, color: "var(--text-p)", marginBottom: 3 }}>
                  {p.title}
                </div>
                <div style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--text-m)" }}>
                  {(p.date || "").slice(0, 10)} {p.categories ? `· ${p.categories}` : ""}
                </div>
              </button>
            ))}
          </div>
        </aside>

        <div>
          {!activePost ? (
            <div style={{ color: "var(--text-m)", padding: "40px 0" }}>暂无文章，点击右上角「新建文章」开始写作。</div>
          ) : (
            <div>
              <div
                className="post-editor-toolbar"
                style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 14 }}
              >
                <span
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
                  {sourceMode ? "MARKDOWN SOURCE" : "TYPORA WYSIWYG"} · {fileName}
                </span>
                <div className="post-editor-toolbar-actions" style={{ display: "flex", gap: 10, alignItems: "center", flexShrink: 0 }}>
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
                  <button type="button" className="btn-text" onClick={() => postImgInputRef.current?.click()}>
                    插图
                  </button>
                  <button type="button" className="btn-text" onClick={toggleSourceMode}>
                    {sourceMode ? "切回所见即所得" : "源码模式 (Ctrl+/)"}
                  </button>
                  <button type="button" className="btn-text danger" onClick={handleDeletePost}>
                    删除
                  </button>
                  <button type="button" className="btn btn-pub" style={{ whiteSpace: "nowrap" }} onClick={handleSavePost}>
                    保存文章
                  </button>
                </div>
              </div>

              <input
                type="text"
                className="post-desk-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="无标题文章…"
              />
              <input
                type="text"
                className="post-desk-sub"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="添加一句话简介（可选）…"
              />

              <div className="post-meta-bar">
                <CustomSelect value={category} options={postCollOptions} onChange={setCategory} />
                <input
                  type="text"
                  className="hairline-input"
                  style={{ fontFamily: "var(--font-mono)" }}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  placeholder="YYYY-MM-DD HH:mm:ss"
                />
                <input
                  type="text"
                  className="hairline-input"
                  style={{ fontFamily: "var(--font-mono)", color: "var(--text-m)" }}
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  placeholder="filename.md"
                />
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
          <div className="modal-panel" style={{ maxWidth: 620 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <div>
                <div style={{ fontFamily: "var(--font-mono)", fontSize: 10.5, letterSpacing: "0.14em", color: "var(--accent)" }}>
                  ARTICLE COLLECTIONS
                </div>
                <h2 style={{ fontFamily: "var(--font-serif)", fontSize: 22, fontWeight: 400 }}>管理文章合集</h2>
              </div>
              <button type="button" className="btn-text" onClick={() => setShowCollsModal(false)}>
                关闭 ×
              </button>
            </div>

            {draftColls.map((c, idx) => (
              <div key={idx} style={{ padding: "16px 0", borderBottom: "1px solid var(--border)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--accent)" }}>
                    COLLECTION 0{idx + 1}
                  </span>
                  <button
                    type="button"
                    className="btn-text danger"
                    onClick={async () => {
                      const ok = await confirm({
                        title: `删除合集「${c.name || "未命名"}」？`,
                        message: "删除合集不会删除文章本身。",
                        confirmText: "确认删除",
                      });
                      if (ok) setDraftColls((prev) => prev.filter((_, i) => i !== idx));
                    }}
                  >
                    删除
                  </button>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 8 }}>
                  <input
                    type="text"
                    value={c.name}
                    placeholder="合集名称"
                    onChange={(e) =>
                      setDraftColls((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                    }
                  />
                  <input
                    type="text"
                    value={c.slug}
                    placeholder="Slug"
                    style={{ fontFamily: "var(--font-mono)" }}
                    onChange={(e) =>
                      setDraftColls((prev) => prev.map((x, i) => (i === idx ? { ...x, slug: e.target.value } : x)))
                    }
                  />
                </div>
                <input
                  type="text"
                  value={c.desc || ""}
                  placeholder="一句话简介"
                  onChange={(e) =>
                    setDraftColls((prev) => prev.map((x, i) => (i === idx ? { ...x, desc: e.target.value } : x)))
                  }
                />
              </div>
            ))}

            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 18 }}>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() =>
                  setDraftColls((prev) => [
                    ...prev,
                    { name: "新合集", slug: `collection-${Date.now().toString(36)}`, desc: "" },
                  ])
                }
              >
                + 新增合集
              </button>
              <button type="button" className="btn btn-pub" onClick={saveCollections}>
                保存合集配置
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
