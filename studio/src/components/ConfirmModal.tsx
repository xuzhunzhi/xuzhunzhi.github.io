import { useEffect } from "react";
import { useStudio } from "../store/useStudioStore";

export function ConfirmModal() {
  const { confirmState, resolveConfirm } = useStudio();

  useEffect(() => {
    if (!confirmState) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        resolveConfirm(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmState, resolveConfirm]);

  if (!confirmState) return null;
  const danger = confirmState.danger !== false;

  return (
    <div
      className="modal-backdrop confirm-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) resolveConfirm(false);
      }}
    >
      <div className={`modal-panel confirm-panel${danger ? "" : " is-warn"}`}>
        <div
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: 10.5,
            letterSpacing: "0.16em",
            color: danger ? "var(--rose)" : "var(--accent)",
            marginBottom: 8,
          }}
        >
          {danger ? "DANGEROUS ACTION" : "CONFIRM ACTION"}
        </div>
        <div
          style={{
            fontFamily: "var(--font-serif)",
            fontSize: 21,
            fontWeight: 500,
            color: "var(--text-p)",
            lineHeight: 1.35,
            marginBottom: 10,
          }}
        >
          {confirmState.title}
        </div>
        <div style={{ fontSize: 13, color: "var(--text-b)", lineHeight: 1.7, marginBottom: 22 }}>
          {confirmState.message}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
          <button type="button" className="btn btn-ghost" onClick={() => resolveConfirm(false)}>
            取消
          </button>
          <button
            type="button"
            className={danger ? "btn btn-danger" : "btn btn-pub"}
            onClick={() => resolveConfirm(true)}
            autoFocus
          >
            {confirmState.confirmText || "确认"}
          </button>
        </div>
      </div>
    </div>
  );
}
