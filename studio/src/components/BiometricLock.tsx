import { useCallback, useEffect, useRef, useState } from "react";
import { requestBiometricAuth } from "../lib/biometric";

interface BiometricLockProps {
  onUnlocked: () => void;
}

export function BiometricLock({ onUnlocked }: BiometricLockProps) {
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const triggeredRef = useRef(false);

  const handleUnlock = useCallback(async () => {
    if (verifying) return;
    setVerifying(true);
    setErrorMsg("");
    try {
      await requestBiometricAuth("解锁避难所 Studio", "验证指纹、面容或设备锁屏密码以进入管理台");
      onUnlocked();
    } catch (err) {
      const msg = String(err || "");
      if (/cancel/i.test(msg)) {
        setErrorMsg("已取消验证，点击下方按钮重试");
      } else {
        setErrorMsg(msg || "生物验证未通过，请重试");
      }
    } finally {
      setVerifying(false);
    }
  }, [onUnlocked, verifying]);

  useEffect(() => {
    if (triggeredRef.current) return;
    triggeredRef.current = true;
    const timer = window.setTimeout(() => {
      handleUnlock();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [handleUnlock]);

  return (
    <div className="bio-lock-screen" role="dialog" aria-modal="true" aria-label="生物识别锁定">
      <div className="bio-lock-card">
        <div className="bio-lock-eyebrow">STRAYCAT STUDIO · SECURITY</div>
        <div className="bio-lock-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M12 11a2 2 0 0 0-2 2v2a2 2 0 1 0 4 0v-2a2 2 0 0 0-2-2Z" />
            <path d="M7.5 11V8.5a4.5 4.5 0 0 1 9 0V11" />
            <rect x="4.5" y="11" width="15" height="9.5" rx="2.5" />
          </svg>
        </div>
        <h2 className="bio-lock-title">避难所已锁定</h2>
        <p className="bio-lock-desc">请使用指纹、面容或系统锁屏密码解锁后继续</p>
        {errorMsg && <div className="bio-lock-err">{errorMsg}</div>}
        <button
          type="button"
          className="btn btn-pub bio-lock-btn"
          disabled={verifying}
          onClick={handleUnlock}
        >
          {verifying ? "正在等待系统验证…" : "立即验证解锁"}
        </button>
      </div>
    </div>
  );
}
