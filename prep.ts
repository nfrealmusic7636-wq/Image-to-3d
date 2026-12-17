import sharp from "sharp";
import { raw, toPng } from "./adapters/mock/util";

export class BadImageError extends Error {}

export async function normalizeUpload(bytes: Buffer): Promise<Buffer> {
  try {
    const img = sharp(bytes, { limitInputPixels: 40_000_000 });
    const { format } = await img.metadata();
    if (!["png", "jpeg", "webp"].includes(format ?? "")) throw new Error();
    return await img.rotate().resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).ensureAlpha().png().toBuffer();
  } catch {
    throw new BadImageError("That file isn't a readable PNG, JPG or WebP (max 40 megapixels).");
  }
}

/** Demo background removal: flood-fills from the edges by color similarity. Best on plain backgrounds. */
export async function removeBackground(png: Buffer, tolerance = 28): Promise<Buffer> {
  const { data, w, h } = await raw(png);
  const border: number[] = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1);
  if (border.filter((i) => data[i * 4 + 3] < 16).length > border.length * 0.2) return png; // already transparent
  const med = [0, 1, 2].map((c) => border.map((i) => data[i * 4 + c]).sort((a, b) => a - b)[border.length >> 1]);
  const like = (i: number) =>
    Math.hypot(data[i * 4] - med[0], data[i * 4 + 1] - med[1], data[i * 4 + 2] - med[2]) < tolerance * 1.732;
  const seen = new Uint8Array(w * h), stack = border.filter(like);
  stack.forEach((i) => (seen[i] = 1));
  let removed = 0;
  while (stack.length) {
    const i = stack.pop()!, x = i % w;
    data[i * 4 + 3] = 0;
    removed++;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
      if (j >= 0 && j < w * h && !seen[j] && like(j)) { seen[j] = 1; stack.push(j); }
  }
  return removed > w * h * 0.995 ? png : toPng(data, w, h, 4);
}
