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

// 链接协议白名单：只允许 http/https/mailto 与相对路径/锚点，其它协议（javascript:、data: 等）降级为纯文本
function safeHref(raw: string): string | null {
  const probe = raw.replace(/[\u0000-\u0020\u007f]+/g, "").toLowerCase();
  if (!probe) return null;
  if (/^(https?:|mailto:)/.test(probe)) return raw;
  if (/^[a-z][a-z0-9+.-]*:/.test(probe)) return null;
  return raw; // 相对路径 / #锚点 / //host
}

function inlineMdToHtml(line: string, resolveUrl: (u: string) => string): string {
  let out = escHtml(line);
  out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, src) => {
    const resolved = resolveUrl(src);
    return `<img src="${escHtml(resolved)}" data-raw-src="${escHtml(src)}" alt="${escHtml(alt)}" loading="lazy" decoding="async" />`;
  });
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, text, url) => {
    const safe = safeHref(url);
    // 非法协议降级为纯文本，不生成 <a>
    if (safe === null) return text;
    // out 已经过 escHtml；href 不能再转义一次，否则 &amp; 会变成 &amp;amp;
    return `<a href="${safe}" target="_blank" rel="noopener">${text}</a>`;
  });
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  return out;
}

function splitTableRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  const cells: string[] = [];
  let buf = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && s[i + 1] === "|") {
      buf += "|";
      i++;
    } else if (s[i] === "|") {
      cells.push(buf.trim());
      buf = "";
    } else {
      buf += s[i];
    }
  }
  cells.push(buf.trim());
  return cells;
}

function isTableSeparator(line: string): boolean {
  const s = line.trim();
  if (!s.includes("|") && !/^:?-{3,}:?$/.test(s)) return false;
  const cells = splitTableRow(s);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c.trim()));
}

function parseTableAlignments(line: string): Array<"left" | "center" | "right" | ""> {
  return splitTableRow(line).map((c) => {
    const t = c.trim();
    if (t.startsWith(":") && t.endsWith(":")) return "center";
    if (t.endsWith(":")) return "right";
    if (t.startsWith(":")) return "left";
    return "";
  });
}

export function markdownToHtml(md: string, resolveUrl: (u: string) => string): string {
  const lines = (md || "").replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let inCode = false;
  let codeLang = "";
  let codeBuf: string[] = [];
  let listType: "ul" | "ol" | null = null;

  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = null;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    if (rawLine.trim().startsWith("```")) {
      closeList();
      if (!inCode) {
        inCode = true;
        codeLang = rawLine.trim().slice(3).trim();
        codeBuf = [];
      } else {
        const langAttr = codeLang ? ` data-lang="${escHtml(codeLang)}"` : "";
        const clsAttr = codeLang ? ` class="language-${escHtml(codeLang)}"` : "";
        out.push(`<pre${langAttr}><code${clsAttr}>${escHtml(codeBuf.join("\n"))}</code></pre>`);
        inCode = false;
        codeLang = "";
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
    // GFM Table: header row + separator row + optional body rows
    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      closeList();
      const headers = splitTableRow(line);
      const aligns = parseTableAlignments(lines[i + 1]);
      const colCount = Math.max(headers.length, aligns.length);
      const bodyRows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && lines[j].trim() && lines[j].includes("|")) {
        bodyRows.push(splitTableRow(lines[j]));
        j++;
      }
      const alignStyle = (idx: number) => (aligns[idx] ? ` style="text-align:${aligns[idx]}"` : "");
      let tbl = "<table><thead><tr>";
      for (let c = 0; c < colCount; c++) {
        tbl += `<th${alignStyle(c)}>${inlineMdToHtml(headers[c] || "", resolveUrl)}</th>`;
      }
      tbl += "</tr></thead><tbody>";
      for (const row of bodyRows) {
        tbl += "<tr>";
        for (let c = 0; c < colCount; c++) {
          tbl += `<td${alignStyle(c)}>${inlineMdToHtml(row[c] || "", resolveUrl)}</td>`;
        }
        tbl += "</tr>";
      }
      tbl += "</tbody></table>";
      out.push(tbl);
      i = j - 1;
      continue;
    }
    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) {
      closeList();
      out.push("<hr />");
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      closeList();
      const lvl = h[1].length;
      out.push(`<h${lvl}>${inlineMdToHtml(h[2], resolveUrl)}</h${lvl}>`);
      continue;
    }
    if (/^>\s?/.test(line)) {
      closeList();
      out.push(`<blockquote>${inlineMdToHtml(line.replace(/^>\s?/, ""), resolveUrl)}</blockquote>`);
      continue;
    }
    const taskLi = line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/);
    if (taskLi) {
      if (listType && listType !== "ul") closeList();
      if (!listType) {
        out.push("<ul>");
        listType = "ul";
      }
      const checked = taskLi[1].toLowerCase() === "x" ? " checked" : "";
      out.push(
        `<li class="task-item"><input type="checkbox"${checked} /> ${inlineMdToHtml(taskLi[2], resolveUrl)}</li>`
      );
      continue;
    }
    const uli = line.match(/^\s*[-*+]\s+(.*)$/);
    if (uli) {
      if (listType && listType !== "ul") closeList();
      if (!listType) {
        out.push("<ul>");
        listType = "ul";
      }
      out.push(`<li>${inlineMdToHtml(uli[1], resolveUrl)}</li>`);
      continue;
    }
    const oli = line.match(/^\s*\d+\.\s+(.*)$/);
    if (oli) {
      if (listType && listType !== "ol") closeList();
      if (!listType) {
        out.push("<ol>");
        listType = "ol";
      }
      out.push(`<li>${inlineMdToHtml(oli[1], resolveUrl)}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${inlineMdToHtml(line, resolveUrl)}</p>`);
  }
  closeList();
  if (inCode) {
    const langAttr = codeLang ? ` data-lang="${escHtml(codeLang)}"` : "";
    const clsAttr = codeLang ? ` class="language-${escHtml(codeLang)}"` : "";
    out.push(`<pre${langAttr}><code${clsAttr}>${escHtml(codeBuf.join("\n"))}</code></pre>`);
  }
  return out.join("") || "<p><br></p>";
}

const BLOCK_TAGS = new Set([
  "h1", "h2", "h3", "h4", "h5", "h6",
  "p", "div", "section", "article", "header", "footer", "main", "aside",
  "ul", "ol", "blockquote", "pre", "hr", "figure", "figcaption", "table",
]);

function isBlockElement(node: Node): node is HTMLElement {
  return node.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((node as HTMLElement).tagName.toLowerCase());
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

function serializeList(listEl: HTMLElement, depth: number, escapedBlocks: string[]): string[] {
  const isOrdered = listEl.tagName.toLowerCase() === "ol";
  const indent = "  ".repeat(depth);
  const lines: string[] = [];
  let num = 1;
  for (const li of Array.from(listEl.children)) {
    const liTag = li.tagName.toLowerCase();
    if (liTag !== "li") {
      // Defensive: if a heading or block was accidentally placed directly inside ul/ol
      collectBlocksFromNode(li, escapedBlocks);
      continue;
    }
    const inlineParts: string[] = [];
    const nestedLists: HTMLElement[] = [];
    const extraLines: string[] = [];
    let taskPrefix = "";
    for (const ch of Array.from(li.childNodes)) {
      if (ch.nodeType === Node.ELEMENT_NODE) {
        const chEl = ch as HTMLElement;
        const chTag = chEl.tagName.toLowerCase();
        if (chTag === "input" && (chEl as HTMLInputElement).type === "checkbox") {
          taskPrefix = (chEl as HTMLInputElement).checked || chEl.hasAttribute("checked") ? "[x] " : "[ ] ";
          continue;
        }
        if (chTag === "ul" || chTag === "ol") {
          nestedLists.push(chEl);
          continue;
        }
        if (/^h[1-6]$/.test(chTag)) {
          // A heading pasted inside a list item should break out as a top-level heading
          collectBlocksFromNode(ch, escapedBlocks);
          continue;
        }
        if (chTag === "p" || chTag === "div") {
          const subBlocks: string[] = [];
          collectBlocksFromNode(ch, subBlocks);
          for (const sb of subBlocks) {
            if (!inlineParts.length && !extraLines.length) inlineParts.push(sb);
            else extraLines.push(sb);
          }
          continue;
        }
      }
      inlineParts.push(serializeInlineNode(ch));
    }
    const text = inlineParts.join("").replace(/\n+$/, "").trim();
    const marker = isOrdered ? `${num++}.` : "-";
    if (text || taskPrefix || nestedLists.length || extraLines.length) {
      const normalized = text
        .split("\n")
        .map((ln, idx) =>
          idx === 0 ? `${indent}${marker} ${taskPrefix}${ln}`.trimEnd() : `${indent}  ${ln}`.trimEnd()
        )
        .join("\n");
      lines.push(normalized);
      for (const extra of extraLines) {
        lines.push(`${indent}  ${extra}`.trimEnd());
      }
    }
    for (const sub of nestedLists) {
      lines.push(...serializeList(sub, depth + 1, escapedBlocks));
    }
  }
  return lines;
}

function serializeTable(tableEl: HTMLElement): string {
  const rows = Array.from(tableEl.querySelectorAll("tr"));
  if (!rows.length) return "";
  const matrix: string[][] = [];
  const aligns: string[] = [];

  rows.forEach((tr, rIdx) => {
    const cells = Array.from(tr.children).filter((c) => {
      const t = c.tagName.toLowerCase();
      return t === "th" || t === "td";
    }) as HTMLElement[];
    if (!cells.length) return;
    if (rIdx === 0) {
      cells.forEach((c) => {
        const align = (c.style?.textAlign || c.getAttribute("align") || "").toLowerCase();
        if (align === "center") aligns.push(":---:");
        else if (align === "right") aligns.push("---:");
        else if (align === "left") aligns.push(":---");
        else aligns.push("---");
      });
    }
    matrix.push(
      cells.map((c) =>
        serializeInlineNode(c)
          .replace(/\n+/g, "<br>")
          .replace(/\|/g, "\\|")
          .trim()
      )
    );
  });

  if (!matrix.length) return "";
  const colCount = Math.max(...matrix.map((r) => r.length), aligns.length, 1);
  const padRow = (r: string[]) => {
    const copy = r.slice();
    while (copy.length < colCount) copy.push("");
    return `| ${copy.join(" | ")} |`;
  };
  const sep = Array.from({ length: colCount }, (_, i) => aligns[i] || "---");
  const lines = [padRow(matrix[0]), `| ${sep.join(" | ")} |`];
  for (let i = 1; i < matrix.length; i++) {
    lines.push(padRow(matrix[i]));
  }
  return lines.join("\n");
}

function collectBlocksFromNode(node: Node, blocks: string[]): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const t = (node.textContent || "").replace(/\u00A0/g, " ").replace(/\u200B/g, "").trim();
    if (t) blocks.push(t);
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag[1]);
    const text = serializeInlineNode(el).replace(/\n+/g, " ").trim();
    if (text) blocks.push(`${"#".repeat(level)} ${text}`);
    return;
  }
  if (tag === "hr") {
    blocks.push("---");
    return;
  }
  if (tag === "table") {
    const mdTable = serializeTable(el);
    if (mdTable) blocks.push(mdTable);
    return;
  }
  if (tag === "pre") {
    const codeEl = el.querySelector("code");
    const langFromAttr = el.getAttribute("data-lang") || "";
    const langFromClass = codeEl?.className.match(/language-([a-zA-Z0-9_+-]+)/)?.[1] || "";
    const lang = langFromAttr || langFromClass;
    const body = (el.textContent || "").replace(/\u200B/g, "").replace(/\n$/, "");
    blocks.push(`\`\`\`${lang}\n${body}\n\`\`\``);
    return;
  }
  if (tag === "blockquote") {
    const inner: string[] = [];
    collectChildBlocks(el, inner);
    if (inner.length) {
      blocks.push(
        inner
          .join("\n")
          .split("\n")
          .map((l) => `> ${l}`)
          .join("\n")
      );
    }
    return;
  }
  if (tag === "ul" || tag === "ol") {
    const escaped: string[] = [];
    const items = serializeList(el, 0, escaped);
    if (items.length) blocks.push(items.join("\n"));
    if (escaped.length) blocks.push(...escaped);
    return;
  }

  // Container elements (div, p, section, article, figure, etc.):
  // If they contain any block-level children, recurse so nested headings/lists are never flattened!
  if (Array.from(el.childNodes).some(isBlockElement)) {
    collectChildBlocks(el, blocks);
    return;
  }

  const text = serializeInlineNode(el).replace(/\n+$/, "").trim();
  if (text) blocks.push(text);
}

function collectChildBlocks(container: HTMLElement, blocks: string[]): void {
  let inlineBuf: string[] = [];
  const flushInline = () => {
    const text = inlineBuf.join("").replace(/^\n+|\n+$/g, "").trim();
    if (text) blocks.push(text);
    inlineBuf = [];
  };

  for (const child of Array.from(container.childNodes)) {
    if (isBlockElement(child)) {
      flushInline();
      collectBlocksFromNode(child, blocks);
    } else {
      inlineBuf.push(serializeInlineNode(child));
    }
  }
  flushInline();
}

export function htmlToMarkdown(root: HTMLElement): string {
  const blocks: string[] = [];
  collectChildBlocks(root, blocks);
  return blocks.join("\n\n");
}
