import React, { useState } from "react";
import { useStudio } from "../store/useStudioStore";
import shelterEmblem from "../assets/shelter-emblem.jpg";

export function VaultGate() {
  const { connectVault } = useStudio();
  const [owner, setOwner] = useState("xuzhunzhi");
  const [repo, setRepo] = useState("xuzhunzhi.github.io");
  const [branch, setBranch] = useState("main");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) {
      setError("请输入 GitHub Token");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await connectVault({
        owner: owner.trim() || "xuzhunzhi",
        repo: repo.trim() || "xuzhunzhi.github.io",
        branch: branch.trim() || "main",
        token: token.trim(),
      });
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="vault-gate">
      <form className="vault-card" onSubmit={handleSubmit}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 14 }}>
          <img
            src={shelterEmblem}
            alt="Straycat Shelter"
            style={{
              width: 52,
              height: 52,
              borderRadius: "var(--r-xs)",
              border: "1px solid rgba(212, 162, 78, 0.35)",
              objectFit: "cover",
              flexShrink: 0,
            }}
          />
          <div>
            <div
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: 10.5,
                letterSpacing: "0.18em",
                color: "var(--accent)",
                marginBottom: 4,
              }}
            >
              STRAYCAT STUDIO · OS KEYCHAIN
            </div>
            <h1
              style={{
                fontFamily: "var(--font-serif)",
                fontSize: 26,
                fontWeight: 400,
                color: "var(--text-p)",
                margin: 0,
              }}
            >
              连接 GitHub 仓库
            </h1>
          </div>
        </div>
        <p style={{ fontSize: 12.5, color: "var(--text-m)", marginBottom: 22 }}>
          Token 安全保存于本机凭证区，下次打开自动登录。
        </p>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14 }}>
          <div>
            <label className="field-label">Owner</label>
            <input type="text" value={owner} onChange={(e) => setOwner(e.target.value)} />
          </div>
          <div>
            <label className="field-label">Branch</label>
            <input type="text" value={branch} onChange={(e) => setBranch(e.target.value)} />
          </div>
        </div>

        <div style={{ marginBottom: 14 }}>
          <label className="field-label">Repository</label>
          <input type="text" value={repo} onChange={(e) => setRepo(e.target.value)} />
        </div>

        <div style={{ marginBottom: 18 }}>
          <label className="field-label">GitHub Token (Fine-grained / PAT)</label>
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="github_pat_... 或 ghp_..."
            autoFocus
          />
        </div>

        {error && (
          <div style={{ fontSize: 12, color: "var(--rose)", marginBottom: 14, lineHeight: 1.5 }}>
            {error}
          </div>
        )}

        <button type="submit" className="btn btn-pub" style={{ width: "100%", padding: "9px 14px" }} disabled={busy}>
          {busy ? "正在验证并拉取数据…" : "连接并进入 Studio"}
        </button>
      </form>
    </div>
  );
}
