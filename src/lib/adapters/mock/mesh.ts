import { Document, NodeIO } from "@gltf-transform/core";
import sharp from "sharp";
import type { Adapter } from "../types";
import { heightField } from "./util";

const TARGET_TRIS = { low: 5_000, medium: 25_000, high: 100_000 };

/** Demo generator: extrudes the image silhouette into a closed, textured relief. */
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
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && f.alpha[y * w + x] > 96;

    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const ids = new Map<number, number>();
    const vert = (x: number, y: number, back: boolean) => {
      const key = (y * (w + 1) + x) * 2 + (back ? 1 : 0);
      let id = ids.get(key);
      if (id !== undefined) return id;
      let sum = 0, n = 0;
      for (const [dx, dy] of [[-1, -1], [0, -1], [-1, 0], [0, 0]])
        if (inside(x + dx, y + dy)) { sum += f.height[(y + dy) * w + x + dx]; n++; }
      const z = back ? -0.06 : 0.025 + (n ? sum / n / 255 : 0) * options.relief;
      id = pos.length / 3;
      pos.push((x - w / 2) * s, (h / 2 - y) * s, z);
      uv.push(x / w, y / h);
      ids.set(key, id);
      return id;
    };
    const wall = (x1: number, y1: number, x2: number, y2: number) => {
      const a = vert(x1, y1, false), b = vert(x2, y2, false), c = vert(x1, y1, true), d = vert(x2, y2, true);
      idx.push(a, b, c, b, d, c);
    };
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (!inside(x, y)) continue;
        const [a, b, c, d] = [vert(x, y, false), vert(x + 1, y, false), vert(x, y + 1, false), vert(x + 1, y + 1, false)];
        idx.push(a, c, b, b, c, d);
        const [e, g, i, j] = [vert(x, y, true), vert(x + 1, y, true), vert(x, y + 1, true), vert(x + 1, y + 1, true)];
        idx.push(e, g, i, g, j, i);
        if (!inside(x, y - 1)) wall(x, y, x + 1, y);
        if (!inside(x + 1, y)) wall(x + 1, y, x + 1, y + 1);
        if (!inside(x, y + 1)) wall(x + 1, y + 1, x, y + 1);
        if (!inside(x - 1, y)) wall(x, y + 1, x, y);
      }
    if (!idx.length) throw new Error("No visible subject found. Try turning background removal off.");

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

    const doc = new Document();
    const buf = doc.createBuffer();
    const acc = (type: "VEC2" | "VEC3" | "SCALAR", arr: Float32Array | Uint32Array) =>
      doc.createAccessor().setType(type).setArray(arr as Float32Array<ArrayBuffer>).setBuffer(buf);
    const tex = doc.createTexture("basecolor").setMimeType("image/png").setImage(new Uint8Array(image));
    const mat = doc.createMaterial("image").setBaseColorTexture(tex).setRoughnessFactor(0.7).setMetallicFactor(0);
    const prim = doc.createPrimitive().setMaterial(mat)
      .setAttribute("POSITION", acc("VEC3", new Float32Array(pos)))
      .setAttribute("NORMAL", acc("VEC3", nrm))
      .setAttribute("TEXCOORD_0", acc("VEC2", new Float32Array(uv)))
      .setIndices(acc("SCALAR", new Uint32Array(idx)));
    doc.createScene().addChild(doc.createNode("model").setMesh(doc.createMesh().addPrimitive(prim)));
    const glb = Buffer.from(await new NodeIO().writeBinary(doc));

    const obj = ["mtllib model.mtl", "o model", "usemtl image"];
    for (let i = 0; i < pos.length; i += 3) obj.push(`v ${pos[i].toFixed(5)} ${pos[i + 1].toFixed(5)} ${pos[i + 2].toFixed(5)}`);
    for (let i = 0; i < uv.length; i += 2) obj.push(`vt ${uv[i].toFixed(5)} ${(1 - uv[i + 1]).toFixed(5)}`);
    for (let i = 0; i < nrm.length; i += 3) obj.push(`vn ${nrm[i].toFixed(4)} ${nrm[i + 1].toFixed(4)} ${nrm[i + 2].toFixed(4)}`);
    for (let t = 0; t < idx.length; t += 3)
      obj.push("f " + [0, 1, 2].map((k) => { const n = idx[t + k] + 1; return `${n}/${n}/${n}`; }).join(" "));

    return [
      { name: "model.glb", mime: "model/gltf-binary", data: glb },
      { name: "model.obj", mime: "model/obj", data: Buffer.from(obj.join("\n")) },
      { name: "model.mtl", mime: "model/mtl", data: Buffer.from("newmtl image\nKd 1 1 1\nmap_Kd model_texture.png\n") },
      { name: "model_texture.png", mime: "image/png", data: image },
    ];
  },
};
