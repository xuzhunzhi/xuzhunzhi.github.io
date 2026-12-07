import { authenticate, checkStatus, type Status } from "@tauri-apps/plugin-biometric";

const KEY_APP_LOCK = "straycat_bio_app_lock";
const KEY_PUSH_GUARD = "straycat_bio_push_guard";

export const BIO_BACKGROUND_TIMEOUT_MS = 60_000;

export function isMobilePlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
}

export function getAppLockEnabled(): boolean {
  if (!isMobilePlatform()) return false;
  try {
    return localStorage.getItem(KEY_APP_LOCK) === "1";
  } catch {
    return false;
  }
}

export function setAppLockEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(KEY_APP_LOCK, enabled ? "1" : "0");
  } catch {
    // ignore storage failures
  }
}

export function getPushGuardEnabled(): boolean {
  if (!isMobilePlatform()) return false;
  try {
    return localStorage.getItem(KEY_PUSH_GUARD) === "1";
  } catch {
    return false;
  }
}

export function setPushGuardEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(KEY_PUSH_GUARD, enabled ? "1" : "0");
  } catch {
    // ignore storage failures
  }
}

export async function getBiometricStatus(): Promise<Status> {
  if (!isMobilePlatform()) {
    return { isAvailable: false, biometryType: 0, error: "仅移动端支持生物识别" };
  }
  try {
    return await checkStatus();
  } catch (err) {
    return { isAvailable: false, biometryType: 0, error: String(err) };
  }
}

export async function requestBiometricAuth(title: string, subtitle: string): Promise<void> {
  if (!isMobilePlatform()) return;
  await authenticate(subtitle, {
    allowDeviceCredential: true,
    title,
    subtitle,
    cancelTitle: "取消",
    confirmationRequired: false,
  });
}
