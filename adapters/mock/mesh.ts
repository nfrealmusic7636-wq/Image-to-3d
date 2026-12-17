import { Document, NodeIO } from "@gltf-transform/core";
import sharp from "sharp";
import type { Adapter } from "../types";
import { heightField, toPng } from "./util";

const TARGET_TRIS = { low: 5_000, medium: 25_000, high: 100_000 };

/** Chamfer distance (in cells) from each inside cell to the nearest outside cell. */
function distance(mask: Uint8Array, w: number, h: number) {
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? 1e9 : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (mask[y * w + x])
      d[y * w + x] = Math.min(at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.414, at(x + 1, y - 1) + 1.414);
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) if (mask[y * w + x])
      d[y * w + x] = Math.min(d[y * w + x], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.414, at(x - 1, y + 1) + 1.414);
  return d;
}

/** Spread edge colors into transparent pixels, so the old background never shows on the rim. */
function bleed(rgba: Buffer, w: number, h: number) {
  const out = new Uint8Array(w * h * 3), done = new Uint8Array(w * h), queue = new Int32Array(w * h);
  let tail = 0;
  // Seed from pixels a few px inside the outline; the outermost ones are blended with the old background.
  for (const r of [3, 0]) {
    for (let y = 0; y < h; y++)
      seed: for (let x = 0; x < w; x++) {
        for (const [dx, dy] of [[0, 0], [-r, 0], [r, 0], [0, -r], [0, r], [-r, -r], [r, -r], [-r, r], [r, r]]) {
          const px = x + dx, py = y + dy;
          if (px >= 0 && py >= 0 && px < w && py < h && rgba[(py * w + px) * 4 + 3] <= 200) continue seed;
        }
        const i = y * w + x;
        out.set(rgba.subarray(i * 4, i * 4 + 3), i * 3); done[i] = 1; queue[tail++] = i;
      }
    if (tail) break;
  }
  for (let head = 0; head < tail; head++) {
    const i = queue[head], x = i % w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
      if (j >= 0 && j < w * h && !done[j]) { out.copyWithin(j * 3, i * 3, i * 3 + 3); done[j] = 1; queue[tail++] = j; }
  }
  return toPng(out, w, h, 3);
}

/**
 * Demo generator: inflates the silhouette into a closed, rounded, two-sided solid.
 * The image goes on the front only. The back is the subject's average color.
 */
export const mesh: Adapter = {
  id: "mock",
  async run({ image, options }) {
    const meta = await sharp(image).metadata();
    const aspect = meta.width! / meta.height!;
    const cells = TARGET_TRIS[options.detail] / 4;
    const maxSide = Math.round(Math.sqrt(cells * Math.max(aspect, 1 / aspect)));
    const f = await heightField(image, Math.min(1024, Math.max(8, maxSide)));
    const { w, h } = f;
    const s = 2 / Math.max(w, h);

    const mask = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) mask[i] = f.alpha[i] > 96 ? 1 : 0;
    // Cells touching only at a corner create non-manifold edges, which slicers reject.
    for (let changed = true; changed; ) {
      changed = false;
      for (let y = 0; y < h - 1; y++)
        for (let x = 0; x < w - 1; x++) {
          const a = y * w + x, b = a + 1, c = a + w, d = c + 1;
          if (mask[a] && mask[d] && !mask[b] && !mask[c]) { mask[b] = 1; changed = true; }
          if (mask[b] && mask[c] && !mask[a] && !mask[d]) { mask[a] = 1; changed = true; }
        }
    }
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
    const dist = distance(mask, w, h);
    const R = dist.reduce((m, v) => Math.max(m, v), 1);

    // Outline points get averaged with their neighbors, which removes the pixel stair-steps.
    const outline = new Map<number, number[]>();
    const link = (a: number, b: number) => {
      (outline.get(a) ?? outline.set(a, []).get(a)!).push(b);
      (outline.get(b) ?? outline.set(b, []).get(b)!).push(a);
    };
    const P = (x: number, y: number) => y * (w + 1) + x;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) if (inside(x, y)) {
        if (!inside(x, y - 1)) link(P(x, y), P(x + 1, y));
        if (!inside(x + 1, y)) link(P(x + 1, y), P(x + 1, y + 1));
        if (!inside(x, y + 1)) link(P(x + 1, y + 1), P(x, y + 1));
        if (!inside(x - 1, y)) link(P(x, y + 1), P(x, y));
      }
    let smooth = new Map<number, [number, number]>();
    for (const k of outline.keys()) smooth.set(k, [k % (w + 1), Math.floor(k / (w + 1))]);
    for (let pass = 0; pass < 2; pass++) {
      const next = new Map<number, [number, number]>();
      for (const [k, n] of outline) {
        const p = smooth.get(k)!;
        next.set(k, n.length === 2
          ? [0, 1].map((i) => p[i] * 0.5 + (smooth.get(n[0])![i] + smooth.get(n[1])![i]) * 0.25) as [number, number]
          : p);
      }
      smooth = next;
    }

    const pos: number[] = [], uv: number[] = [], front: number[] = [], rest: number[] = [];
    const ids = new Map<number, number>();
    const vert = (x: number, y: number, back: boolean) => {
      const key = P(x, y) * 2 + (back ? 1 : 0);
      let id = ids.get(key);
      if (id !== undefined) return id;
      let d = 0, l = 0, n = 0;
      for (const [dx, dy] of [[-1, -1], [0, -1], [-1, 0], [0, 0]])
        if (inside(x + dx, y + dy)) { const i = (y + dy) * w + x + dx; d += dist[i]; l += f.lum[i]; n++; }
      const edge = smooth.get(P(x, y));
      const t = edge ? 0 : Math.min(1, d / 4 / R);
      const puff = 0.025 + Math.sqrt(t * (2 - t)) * Math.min(options.relief, R * s);
      const detail = edge || !n ? 0 : (l / n / 255 - 0.5) * 0.04 * t;
      const [px, py] = edge ?? [x, y];
      id = pos.length / 3;
      pos.push((px - w / 2) * s, (h / 2 - py) * s, back ? -puff : puff + detail);
      uv.push(px / w, py / h);
      ids.set(key, id);
      return id;
    };
    const wall = (x1: number, y1: number, x2: number, y2: number) => {
      const a = vert(x1, y1, false), b = vert(x2, y2, false), c = vert(x1, y1, true), d = vert(x2, y2, true);
      rest.push(a, b, c, b, d, c);
    };
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (!inside(x, y)) continue;
        const [a, b, c, d] = [vert(x, y, false), vert(x + 1, y, false), vert(x, y + 1, false), vert(x + 1, y + 1, false)];
        front.push(a, c, b, b, c, d);
        const [e, g, i, j] = [vert(x, y, true), vert(x + 1, y, true), vert(x, y + 1, true), vert(x + 1, y + 1, true)];
        rest.push(e, g, i, g, j, i);
        if (!inside(x, y - 1)) wall(x, y, x + 1, y);
        if (!inside(x + 1, y)) wall(x + 1, y, x + 1, y + 1);
        if (!inside(x, y + 1)) wall(x + 1, y + 1, x, y + 1);
        if (!inside(x - 1, y)) wall(x, y + 1, x, y);
      }
    if (!front.length) throw new Error("No visible subject found. Try turning background removal off.");

    const idx = front.concat(rest);
    const nrm = new Float32Array(pos.length);
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
      const u = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]), v = [0, 1, 2].map((k) => pos[c + k] - pos[a + k]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      for (const p of [a, b, c]) for (let k = 0; k < 3; k++) nrm[p + k] += n[k];
    }
    for (let i = 0; i < nrm.length; i += 3) {
      const l = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) || 1;
      nrm[i] /= l; nrm[i + 1] /= l; nrm[i + 2] /= l;
    }

    const sum = [0, 0, 0];
    let count = 0;
    for (let i = 0; i < w * h; i++) if (f.alpha[i] > 200) { for (let k = 0; k < 3; k++) sum[k] += f.rgba[i * 4 + k]; count++; }
    const avg = sum.map((v) => (count ? v / count / 255 : 0.7));
    const lin = avg.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));

    const full = await sharp(image).raw().toBuffer({ resolveWithObject: true });
    const texture = await bleed(full.data, full.info.width, full.info.height);

    const doc = new Document();
    const buf = doc.createBuffer();
    const acc = (type: "VEC2" | "VEC3" | "SCALAR", arr: Float32Array | Uint32Array) =>
      doc.createAccessor().setType(type).setArray(arr as Float32Array<ArrayBuffer>).setBuffer(buf);
    const tex = doc.createTexture("basecolor").setMimeType("image/png").setImage(new Uint8Array(texture));
    const P3 = acc("VEC3", new Float32Array(pos)), N3 = acc("VEC3", nrm), T2 = acc("VEC2", new Float32Array(uv));
    const prim = (faces: number[], mat: ReturnType<Document["createMaterial"]>) => doc.createPrimitive().setMaterial(mat)
      .setAttribute("POSITION", P3).setAttribute("NORMAL", N3).setAttribute("TEXCOORD_0", T2)
      .setIndices(acc("SCALAR", new Uint32Array(faces)));
    const m = doc.createMesh()
      .addPrimitive(prim(front, doc.createMaterial("front").setBaseColorTexture(tex).setRoughnessFactor(0.7).setMetallicFactor(0)))
      .addPrimitive(prim(rest, doc.createMaterial("back").setBaseColorFactor([lin[0], lin[1], lin[2], 1]).setRoughnessFactor(0.7).setMetallicFactor(0)));
    doc.createScene().addChild(doc.createNode("model").setMesh(m));
    const glb = Buffer.from(await new NodeIO().writeBinary(doc));

    const obj = ["mtllib model.mtl", "o model"];
    for (let i = 0; i < pos.length; i += 3) obj.push(`v ${pos[i].toFixed(5)} ${pos[i + 1].toFixed(5)} ${pos[i + 2].toFixed(5)}`);
    for (let i = 0; i < uv.length; i += 2) obj.push(`vt ${uv[i].toFixed(5)} ${(1 - uv[i + 1]).toFixed(5)}`);
    for (let i = 0; i < nrm.length; i += 3) obj.push(`vn ${nrm[i].toFixed(4)} ${nrm[i + 1].toFixed(4)} ${nrm[i + 2].toFixed(4)}`);
    for (const [name, faces] of [["front", front], ["back", rest]] as const) {
      obj.push(`usemtl ${name}`);
      for (let t = 0; t < faces.length; t += 3)
        obj.push("f " + [0, 1, 2].map((k) => { const n = faces[t + k] + 1; return `${n}/${n}/${n}`; }).join(" "));
    }
    const mtl = `newmtl front\nKd 1 1 1\nmap_Kd model_texture.png\nnewmtl back\nKd ${avg.map((v) => v.toFixed(4)).join(" ")}\n`;

    return [
      { name: "model.glb", mime: "model/gltf-binary", data: glb },
      { name: "model.obj", mime: "model/obj", data: Buffer.from(obj.join("\n")) },
      { name: "model.mtl", mime: "model/mtl", data: Buffer.from(mtl) },
      { name: "model_texture.png", mime: "image/png", data: texture },
    ];
  },
};
