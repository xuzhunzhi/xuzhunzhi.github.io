export function nowDateTimeStr(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function nowMinuteStr(): string {
  return nowDateTimeStr().slice(0, 16);
}

export function todayDateStr(): string {
  return nowDateTimeStr().slice(0, 10);
}
