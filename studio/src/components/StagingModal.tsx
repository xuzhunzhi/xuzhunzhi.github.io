import { useState } from "react";
import { useStudio } from "../store/useStudioStore";

export function StagingModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { staged, unstageFile, clearStaging, pushToGitHub, confirm, showToast } = useStudio();
  const [commitMsg, setCommitMsg] = useState("chore: update content via Straycat Studio");
  const [pushing, setPushing] = useState(false);

  if (!open) return null;
  const items = Object.values(staged);

  const handlePush = async () => {
    setPushing(true);
    try {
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
      message: "清空后所有尚未推送到 GitHub 的改动都将丢弃，无法恢复。",
      confirmText: "确认清空",
    });
    if (ok) {
      clearStaging();
      showToast("已清空待推送队列");
    }
  };

  const handleUnstage = async (path: string) => {
    const ok = await confirm({
      title: "撤销此项更改？",
      message: `将从待推送队列中移除 ${path} 的改动。`,
      confirmText: "确认撤销",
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
            <h2 style={{ fontFamily: "var(--font-serif)", fontSize: 22, fontWeight: 400, marginTop: 2 }}>
              待推送更改 ({items.length})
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
            items.map((item) => (
              <div
                key={item.path}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  padding: "11px 0",
                  borderBottom: "1px solid var(--border)",
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span
                      className="tag-badge"
                      style={
                        item.kind === "delete"
                          ? { color: "var(--rose)", borderColor: "rgba(214,107,107,0.4)", background: "rgba(214,107,107,0.1)" }
                          : undefined
                      }
                    >
                      {item.kind === "delete" ? "DEL" : item.kind === "binary" ? "IMG" : "MOD"}
                    </span>
                    <span style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--text-p)" }}>
                      {item.path}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-m)", marginTop: 3 }}>
                    {item.summary} · {item.updatedAt}
                  </div>
                </div>
                <button type="button" className="btn-text danger" onClick={() => handleUnstage(item.path)}>
                  撤销
                </button>
              </div>
            ))
          )}
        </div>

        <div style={{ marginBottom: 18 }}>
          <label className="field-label">Commit Message</label>
          <input type="text" value={commitMsg} onChange={(e) => setCommitMsg(e.target.value)} />
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <button type="button" className="btn btn-danger" disabled={!items.length || pushing} onClick={handleClear}>
            清空队列
          </button>
          <button type="button" className="btn btn-pub" disabled={!items.length || pushing} onClick={handlePush}>
            {pushing ? "正在原子提交并推送…" : `一键推送 (${items.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
