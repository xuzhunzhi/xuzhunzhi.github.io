import type { PostItem } from "../types/blog";
import { nowDateTimeStr } from "./time";

function unquote(v: string): string {
  const s = v.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

export function parsePostMarkdown(fileName: string, raw: string): PostItem {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const meta: Record<string, string> = {};
  let content = raw;
  if (match) {
    content = match[2] || "";
    const lines = match[1].split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
      if (!m) continue;
      const key = m[1].trim();
      let val = m[2].trim();
      if (!val && lines[i + 1] && /^\s*-\s+/.test(lines[i + 1])) {
        const items: string[] = [];
        while (lines[i + 1] && /^\s*-\s+/.test(lines[i + 1])) {
          items.push(unquote(lines[i + 1].replace(/^\s*-\s+/, "").trim()));
          i++;
        }
        val = items.join(", ");
      } else if (val.startsWith("[") && val.endsWith("]")) {
        val = val
          .slice(1, -1)
          .split(",")
          .map((s) => unquote(s.trim()))
          .filter(Boolean)
          .join(", ");
      }
      meta[key] = unquote(val);
    }
  }
  return {
    file: fileName,
    title: meta.title || fileName.replace(/\.md$/i, ""),
    date: meta.date || nowDateTimeStr(),
    updated: meta.updated || "",
    edits: Number(meta.edits || 0) || 0,
    description: meta.description || "",
    categories: meta.categories || "",
    tags: meta.tags || "",
    cover: meta.cover || "",
    content: content.trimStart(),
  };
}

export function serializePostMarkdown(p: PostItem): string {
  const escYaml = (s: string) => `"${String(s || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  const lines = [
    "---",
    `title: ${escYaml(p.title)}`,
    `date: ${p.date || nowDateTimeStr()}`,
  ];
  if (p.updated) lines.push(`updated: ${p.updated}`);
  if (p.edits) lines.push(`edits: ${p.edits}`);
  if (p.description) lines.push(`description: ${escYaml(p.description)}`);
  if (p.categories) lines.push(`categories: ${escYaml(p.categories)}`);
  const tagList = String(p.tags || "")
    .split(/[,，]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tagList.length) {
    lines.push(`tags: [${tagList.map(escYaml).join(", ")}]`);
  }
  if (p.cover && p.cover.trim()) lines.push(`cover: ${escYaml(p.cover.trim())}`);
  lines.push("---", "", p.content || "");
  return lines.join("\n");
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inlineMdToHtml(line: string, resolveUrl: (u: string) => string): string {
  let out = escHtml(line);
  out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, src) => {
    const resolved = resolveUrl(src);
    return `<img src="${escHtml(resolved)}" data-raw-src="${escHtml(src)}" alt="${escHtml(alt)}" loading="lazy" decoding="async" />`;
  });
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  return out;
}

export function markdownToHtml(md: string, resolveUrl: (u: string) => string): string {
  const lines = (md || "").replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let inCode = false;
  let codeBuf: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      out.push("</ul>");
      inList = false;
    }
  };

  for (const rawLine of lines) {
    if (rawLine.trim().startsWith("```")) {
      closeList();
      if (!inCode) {
        inCode = true;
        codeBuf = [];
      } else {
        out.push(`<pre><code>${escHtml(codeBuf.join("\n"))}</code></pre>`);
        inCode = false;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(rawLine);
      continue;
    }
    const line = rawLine;
    if (!line.trim()) {
      closeList();
      continue;
    }
    if (/^---+$/.test(line.trim())) {
      closeList();
      out.push("<hr />");
      continue;
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      closeList();
      const lvl = h[1].length;
      out.push(`<h${lvl}>${inlineMdToHtml(h[2], resolveUrl)}</h${lvl}>`);
      continue;
    }
    if (line.startsWith("> ")) {
      closeList();
      out.push(`<blockquote>${inlineMdToHtml(line.slice(2), resolveUrl)}</blockquote>`);
      continue;
    }
    if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) {
      closeList();
      out.push("<hr />");
      continue;
    }
    const li = line.match(/^[-*]\s+(.*)$/);
    if (li) {
      if (!inList) {
        out.push("<ul>");
        inList = true;
      }
      out.push(`<li>${inlineMdToHtml(li[1], resolveUrl)}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${inlineMdToHtml(line, resolveUrl)}</p>`);
  }
  closeList();
  if (inCode) {
    out.push(`<pre><code>${escHtml(codeBuf.join("\n"))}</code></pre>`);
  }
  return out.join("") || "<p><br></p>";
}

function serializeInlineNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent || "").replace(/\u00A0/g, " ").replace(/\u200B/g, "");
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  const children = Array.from(el.childNodes).map(serializeInlineNode).join("");
  if (tag === "br") return "\n";
  if (tag === "strong" || tag === "b") return children.trim() ? `**${children}**` : "";
  if (tag === "em" || tag === "i") return children.trim() ? `*${children}*` : "";
  if (tag === "u") return children.trim() ? `<u>${children}</u>` : "";
  if (tag === "del" || tag === "s") return children.trim() ? `~~${children}~~` : "";
  if (tag === "code") return `\`${(el.textContent || "").replace(/\u200B/g, "")}\``;
  if (tag === "a") return `[${children}](${el.getAttribute("href") || ""})`;
  if (tag === "img") {
    const src = el.getAttribute("data-raw-src") || el.getAttribute("src") || "";
    const alt = el.getAttribute("alt") || "";
    return `![${alt}](${src})`;
  }
  return children;
}

export function htmlToMarkdown(root: HTMLElement): string {
  const blocks: string[] = [];
  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const t = (child.textContent || "").trim();
      if (t) blocks.push(t);
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === "h1") blocks.push(`# ${serializeInlineNode(el).trim()}`);
    else if (tag === "h2") blocks.push(`## ${serializeInlineNode(el).trim()}`);
    else if (tag === "h3") blocks.push(`### ${serializeInlineNode(el).trim()}`);
    else if (tag === "h4") blocks.push(`#### ${serializeInlineNode(el).trim()}`);
    else if (tag === "h5") blocks.push(`##### ${serializeInlineNode(el).trim()}`);
    else if (tag === "h6") blocks.push(`###### ${serializeInlineNode(el).trim()}`);
    else if (tag === "blockquote") blocks.push(`> ${serializeInlineNode(el).trim()}`);
    else if (tag === "hr") blocks.push("---");
    else if (tag === "pre") blocks.push(`\`\`\`\n${el.textContent || ""}\n\`\`\``);
    else if (tag === "ul" || tag === "ol") {
      const serializeList = (listEl: HTMLElement, depth: number): string[] => {
        const isOrdered = listEl.tagName.toLowerCase() === "ol";
        const indent = "  ".repeat(depth);
        const lines: string[] = [];
        let num = 1;
        for (const li of Array.from(listEl.children)) {
          if (li.tagName.toLowerCase() !== "li") continue;
          const inlineParts: string[] = [];
          const nestedLists: HTMLElement[] = [];
          for (const ch of Array.from(li.childNodes)) {
            if (
              ch.nodeType === Node.ELEMENT_NODE &&
              ((ch as HTMLElement).tagName.toLowerCase() === "ul" ||
                (ch as HTMLElement).tagName.toLowerCase() === "ol")
            ) {
              nestedLists.push(ch as HTMLElement);
            } else {
              inlineParts.push(serializeInlineNode(ch));
            }
          }
          const text = inlineParts.join("").replace(/\n+$/, "").trim();
          const marker = isOrdered ? `${num++}.` : "-";
          if (text || nestedLists.length) {
            lines.push(`${indent}${marker} ${text}`.trimEnd());
          }
          for (const sub of nestedLists) {
            lines.push(...serializeList(sub, depth + 1));
          }
        }
        return lines;
      };
      const items = serializeList(el, 0);
      if (items.length) blocks.push(items.join("\n"));
    } else {
      const text = serializeInlineNode(el).replace(/\n+$/, "").trim();
      if (text) blocks.push(text);
    }
  }
  return blocks.join("\n\n");
}
