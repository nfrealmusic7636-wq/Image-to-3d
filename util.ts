import sharp from "sharp";

export async function raw(png: Buffer, maxSide?: number) {
  let s = sharp(png).ensureAlpha();
  if (maxSide) s = s.resize(maxSide, maxSide, { fit: "inside", withoutEnlargement: true });
  const { data, info } = await s.raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

export const toPng = (data: Uint8Array, w: number, h: number, channels: 1 | 3 | 4) =>
  sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width: w, height: h, channels } })
    .png().toBuffer();

/** Heuristic height field: blurred luminance blended with blurred silhouette. 0 = far, 255 = near. */
export async function heightField(png: Buffer, maxSide?: number) {
  const { data, w, h } = await raw(png, maxSide);
  const lum = Buffer.alloc(w * h), alpha = Buffer.alloc(w * h);
  for (let i = 0; i < w * h; i++) {
    alpha[i] = data[i * 4 + 3];
    lum[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  }
  const blur = (b: Buffer, sigma: number) =>
    sharp(b, { raw: { width: w, height: h, channels: 1 } }).blur(sigma).extractChannel(0).raw().toBuffer();
  const side = Math.max(w, h);
  const [l, a] = await Promise.all([blur(lum, Math.max(0.6, side / 400)), blur(alpha, Math.max(1, side / 35))]);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = alpha[i] < 16 ? 0 : Math.round(0.4 * l[i] + 0.6 * a[i]);
  return { height: out, alpha, lum, rgba: data, w, h };
}

export function normalsFrom(height: Uint8Array, w: number, h: number, strength = 3) {
  const out = new Uint8Array(w * h * 3);
  const at = (x: number, y: number) =>
    height[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))] / 255;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const nx = -(at(x + 1, y) - at(x - 1, y)) * strength;
      const ny = (at(x, y + 1) - at(x, y - 1)) * strength; // OpenGL convention, +Y up
      const len = Math.hypot(nx, ny, 1);
      out.set([nx, ny, 1].map((v) => Math.round((v / len * 0.5 + 0.5) * 255)), (y * w + x) * 3);
    }
  return out;
}
