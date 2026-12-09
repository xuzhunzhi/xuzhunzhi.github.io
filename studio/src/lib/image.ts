import type { StagedChange, VaultConfig } from "../types/blog";

export function resolveBlogAssetUrl(
  src: string | undefined,
  staged: Record<string, StagedChange>,
  vault: VaultConfig | null
): string {
  const s = (src || "").trim();
  if (!s) return "";
  if (/^(data:|blob:|https?:\/\/)/i.test(s)) return s;
  const repoPath = s.startsWith("/") ? `source${s}` : s;
  const hit = staged[repoPath];
  if (hit && hit.content && hit.content.startsWith("data:")) {
    return hit.content;
  }
  const owner = vault?.owner || "xuzhunzhi";
  if (s.startsWith("/")) {
    return encodeURI(`https://${owner}.github.io${s}`);
  }
  return encodeURI(s);
}

export interface CompressedImage {
  dataUrl: string;
  ext: "webp" | "jpg";
}

export function replaceImageExt(name: string, ext: "webp" | "jpg"): string {
  const clean = (name || `img_${Date.now()}`).replace(/[\\/:*?"<>|\s]+/g, "_");
  const base = clean.replace(/\.[^.]+$/, "");
  return `${base || `img_${Date.now()}`}.${ext}`;
}

export function compressImageAsWebp(
  file: File,
  maxDim = 1600,
  quality = 0.84
): Promise<CompressedImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("解析图片失败"));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas 初始化失败"));
        ctx.drawImage(img, 0, 0, width, height);
        const webpUrl = canvas.toDataURL("image/webp", quality);
        if (webpUrl.startsWith("data:image/webp")) {
          resolve({ dataUrl: webpUrl, ext: "webp" });
        } else {
          resolve({ dataUrl: canvas.toDataURL("image/jpeg", Math.min(0.9, quality + 0.02)), ext: "jpg" });
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export async function compressImageFile(file: File, maxDim = 1400, quality = 0.86): Promise<string> {
  const res = await compressImageAsWebp(file, maxDim, quality);
  return res.dataUrl;
}

export interface SimpleExif {
  Model?: string;
  DateTimeOriginal?: string;
  FNumber?: string;
  ExposureTime?: string;
  ISO?: string;
  FocalLength?: string;
}

export function parseExifFromArrayBuffer(buf: ArrayBuffer): SimpleExif {
  const out: SimpleExif = {};
  if (!buf || buf.byteLength < 12) return out;
  const view = new DataView(buf);
  if (view.getUint8(0) !== 0xff || view.getUint8(1) !== 0xd8) return out;
  let offset = 2;
  let tiff = 0;
  while (offset + 4 < view.byteLength) {
    if (view.getUint8(offset) !== 0xff) {
      offset++;
      continue;
    }
    const marker = view.getUint8(offset + 1);
    const size = view.getUint16(offset + 2, false);
    if (marker === 0xe1 && offset + 10 < view.byteLength) {
      const sig = String.fromCharCode(
        view.getUint8(offset + 4),
        view.getUint8(offset + 5),
        view.getUint8(offset + 6),
        view.getUint8(offset + 7)
      );
      if (sig === "Exif") {
        tiff = offset + 10;
        break;
      }
    }
    offset += 2 + size;
  }
  if (!tiff || tiff + 8 >= view.byteLength) return out;
  const little = view.getUint16(tiff, false) === 0x4949;
  const firstIfd = tiff + view.getUint32(tiff + 4, little);

  const readAscii = (start: number, count: number) => {
    let s = "";
    for (let i = 0; i < count && start + i < view.byteLength; i++) {
      const c = view.getUint8(start + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s.trim();
  };

  const readRational = (start: number) => {
    if (start + 8 > view.byteLength) return null;
    const num = view.getUint32(start, little);
    const den = view.getUint32(start + 4, little);
    return den ? num / den : null;
  };

  // 每种 EXIF 类型占用的字节数（1=BYTE, 2=ASCII, 3=SHORT, 4=LONG, 5=RATIONAL, 7=UNDEFINED, 9=SLONG, 10=SRATIONAL）
  const TYPE_BYTES: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

  const parseIfd = (ifdOffset: number) => {
    if (ifdOffset + 2 > view.byteLength) return;
    const entries = view.getUint16(ifdOffset, little);
    for (let i = 0; i < entries; i++) {
      const eOff = ifdOffset + 2 + i * 12;
      if (eOff + 12 > view.byteLength) break;
      const tag = view.getUint16(eOff, little);
      const type = view.getUint16(eOff + 2, little);
      const count = view.getUint32(eOff + 4, little);
      // 是否内联取决于“值总字节数”，不是 count：RATIONAL 单元素 8 字节应走偏移
      const valueBytes = (TYPE_BYTES[type] || 1) * count;
      const valOff = valueBytes > 4 ? tiff + view.getUint32(eOff + 8, little) : eOff + 8;

      if (tag === 0x0110) out.Model = readAscii(valOff, count);
      else if (tag === 0x8769) parseIfd(tiff + view.getUint32(eOff + 8, little));
      else if (tag === 0x9003) out.DateTimeOriginal = readAscii(valOff, count);
      else if (tag === 0x8827) out.ISO = String(view.getUint16(eOff + 8, little));
      else if (tag === 0x829d) {
        const f = readRational(valOff);
        if (f) out.FNumber = `f/${f.toFixed(1)}`;
      } else if (tag === 0x920a) {
        const fl = readRational(valOff);
        if (fl) out.FocalLength = `${Math.round(fl)}mm`;
      } else if (tag === 0x829a) {
        const exp = readRational(valOff);
        if (exp) out.ExposureTime = exp < 1 ? `1/${Math.round(1 / exp)}s` : `${exp.toFixed(1)}s`;
      }
    }
  };
  parseIfd(firstIfd);
  return out;
}
