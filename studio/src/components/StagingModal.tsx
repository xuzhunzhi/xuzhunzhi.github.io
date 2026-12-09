import { useEffect, useState } from "react";
import { useStudio } from "../store/useStudioStore";
import { getPushGuardEnabled, requestBiometricAuth } from "../lib/biometric";
import type { StagedChange } from "../types/blog";

function buildAutoCommitMessage(items: StagedChange[]): string {
  if (!items.length) return "chore: update content via Straycat Studio";
  const summaries = Array.from(new Set(items.map((i) => i.summary.trim()).filter(Boolean)));
  if (summaries.length === 1) return `content: ${summaries[0]}`;
  if (summaries.length === 2) return `content: ${summaries[0]}；${summaries[1]}`;
  return `content: ${summaries.slice(0, 2).join("；")} 等 ${items.length} 项更新`;
}

export function StagingModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { staged, unstageFile, clearStaging, pushToGitHub, confirm, showToast } = useStudio();
  const [commitMsg, setCommitMsg] = useState("chore: update content via Straycat Studio");
  const [pushing, setPushing] = useState(false);
  const [expandedPath, setExpandedPath] = useState<string | null>(null);

  const items = Object.values(staged);

  useEffect(() => {
    if (open) {
      setCommitMsg(buildAutoCommitMessage(Object.values(staged)));
    }
  }, [open, staged]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pushing) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, pushing, onClose]);

  if (!open) return null;

  const handlePush = async () => {
    setPushing(true);
    try {
      if (getPushGuardEnabled()) {
        try {
          await requestBiometricAuth(
            "确认推送到 GitHub",
            `验证身份以提交 ${items.length} 项更改并部署博客`
          );
        } catch (bioErr) {
          const msg = String(bioErr || "");
          showToast(/cancel/i.test(msg) ? "已取消推送" : `生物验证未通过：${msg}`, true);
          return;
        }
      }
      await pushToGitHub(commitMsg.trim());
      onClose();
    } catch (err) {
      showToast(`推送失败：${String(err)}`, true);
    } finally {
      setPushing(false);
    }
  };

  const handleClear = async () => {
    if (!items.length) return;
    const ok = await confirm({
      title: `清空全部 ${items.length} 项待推送更改？`,
      message: "清空后未推送的本地改动会丢失；若已同步，界面将回滚到最近一次同步的状态。",
      confirmText: "确认清空",
    });
    if (ok) {
      clearStaging();
      showToast("已清空待推送队列");
    }
  };

  const handleUnstage = async (path: string) => {
    const isPost = path.startsWith("source/_posts/") || path.startsWith("source/_drafts/");
    const ok = await confirm({
      title: isPost ? "回滚全部文章改动？" : "撤销此项更改？",
      message: isPost
        ? `文章文件常成对出现（重命名 = 旧文件删除 + 新文件写入），单独撤销一半会留下真实删除。将回滚全部文章改动（含重命名配对），并同时移除 ${path} 等文章相关队列项。`
        : `将从待推送队列中移除 ${path} 的改动，界面恢复到最近一次同步的状态。`,
      confirmText: isPost ? "回滚文章" : "确认撤销",
    });
    if (ok) unstageFile(path);
  };

  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-panel" style={{ maxWidth: 640 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
          <div>
            <div style={{ fontFamily: "var(--font-mono)", fontSize: 10.5, letterSpacing: "0.14em", color: "var(--accent)" }}>
              ATOMIC COMMIT QUEUE
            </div>
            <h2 style={{ fontFamily: "var(--font-serif)", fontSize: 22, fontWeight: 400, marginTop: 2, display: "flex", alignItems: "baseline", gap: 8 }}>
              <span>待推送更改</span>
              <span style={{ fontFamily: "var(--font-mono)", fontSize: 13, color: "var(--text-m)" }}>
                ({items.length})
              </span>
            </h2>
          </div>
          <button type="button" className="btn-text" onClick={onClose}>
            关闭 ×
          </button>
        </div>

        <div style={{ maxHeight: 280, overflowY: "auto", borderTop: "1px solid var(--border)", marginBottom: 18 }}>
          {items.length === 0 ? (
            <div style={{ padding: "28px 0", textAlign: "center", color: "var(--text-m)", fontSize: 13 }}>
              暂无待推送的更改
            </div>
          ) : (
            items.map((item) => {
              const isExpanded = expandedPath === item.path;
              const isImageBinary = item.kind === "binary" && typeof item.content === "string" && item.content.startsWith("data:image/");
              const canPreview = item.kind === "text" || isImageBinary;
              const previewLines =
                isExpanded && item.kind === "text" && typeof item.content === "string"
                  ? item.content.split(/\r?\n/).slice(0, 60)
                  : [];
              return (
              <div
                key={item.path}
                style={{
                  padding: "11px 0",
                  borderBottom: "1px solid var(--border)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <div
                    style={{ flex: 1, minWidth: 0, cursor: canPreview ? "pointer" : "default" }}
                    onClick={() => canPreview && setExpandedPath(isExpanded ? null : item.path)}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                      <span
                        className="tag-badge"
                        style={{
                          flexShrink: 0,
                          ...(item.kind === "delete"
                            ? { color: "var(--rose)", borderColor: "rgba(214,107,107,0.4)", background: "rgba(214,107,107,0.1)" }
                            : {}),
                        }}
                      >
                        {item.kind === "delete"
                          ? "DEL"
                          : item.kind === "binary"
                            ? item.path.startsWith("source/audio/")
                              ? "AUD"
                              : "IMG"
                            : "MOD"}
                      </span>
                      <span
                        title={item.path}
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontSize: 12,
                          color: "var(--text-p)",
                          minWidth: 0,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {item.path}
                      </span>
                    </div>
                    <div
                      title={item.summary}
                      style={{
                        fontSize: 12,
                        color: "var(--text-m)",
                        marginTop: 3,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.summary} · {item.updatedAt}
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
                    {canPreview && (
                      <button
                        type="button"
                        className="btn-text"
                        style={{ fontSize: 11.5, whiteSpace: "nowrap" }}
                        onClick={() => setExpandedPath(isExpanded ? null : item.path)}
                      >
                        {isExpanded ? "收起" : "预览"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-text danger"
                      style={{ flexShrink: 0, whiteSpace: "nowrap" }}
                      onClick={() => handleUnstage(item.path)}
                    >
                      撤销
                    </button>
                  </div>
                </div>
                {isExpanded && isImageBinary && item.content && (
                  <div className="staging-preview-box">
                    <img src={item.content} alt={item.path} style={{ maxHeight: 160, maxWidth: "100%", borderRadius: 3 }} />
                  </div>
                )}
                {isExpanded && item.kind === "text" && (
                  <pre className="staging-preview-code">
                    {previewLines.map((ln, idx) => (
                      <div key={idx} className="staging-preview-line">
                        <span className="staging-preview-ln">{idx + 1}</span>
                        <span>{ln || " "}</span>
                      </div>
                    ))}
                    {typeof item.content === "string" && item.content.split(/\r?\n/).length > 60 && (
                      <div style={{ color: "var(--text-m)", paddingTop: 6 }}>
                        … 共 {item.content.split(/\r?\n/).length} 行（仅展示前 60 行）
                      </div>
                    )}
                  </pre>
                )}
              </div>
            );
            })
          )}
        </div>

        <div style={{ marginBottom: 18 }}>
          <label className="field-label">Commit Message</label>
          <input
            type="text"
            value={commitMsg}
            onChange={(e) => setCommitMsg(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && items.length && !pushing) {
                e.preventDefault();
                handlePush();
              }
            }}
          />
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <button
            type="button"
            className="btn btn-danger"
            style={{ whiteSpace: "nowrap" }}
            disabled={!items.length || pushing}
            onClick={handleClear}
          >
            清空队列
          </button>
          <button
            type="button"
            className="btn btn-pub"
            style={{ whiteSpace: "nowrap" }}
            disabled={!items.length || pushing}
            onClick={handlePush}
          >
            {pushing ? "正在推送…" : `一键推送 (${items.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
