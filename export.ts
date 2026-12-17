import { NodeIO, type Material } from "@gltf-transform/core";
import JSZip from "jszip";
import sharp from "sharp";

export const FORMATS = ["stl", "3mf", "ply"] as const;
export type Format = (typeof FORMATS)[number];

type RGB = number[]; // sRGB, 0-255
interface Image { data: Buffer; w: number; h: number }
/** One triangle corner: welded vertex index, texture position and vertex color (linear, 0-1). */
interface Corner { v: number; uv: number[]; col: number[] }
interface Tri { c: Corner[]; tex?: Image; factor: number[] }

const toSrgb = (v: number) => 255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
const toLinear = (b: number) => (b <= 10.31475 ? b / 3294.6 : ((b / 255 + 0.055) / 1.055) ** 2.4);

/** Flattens a GLB into one welded mesh in millimeters, longest side = sizeMm, resting on z = 0. Keeps the colors. */
async function readGeometry(glb: Buffer, sizeMm: number, upright: boolean) {
  const doc = await new NodeIO().readBinary(new Uint8Array(glb));
  const verts: number[] = [], tris: Tri[] = [], seen = new Map<string, number>();
  const images = new Map<Material, Image>();
  for (const material of doc.getRoot().listMaterials()) {
    const png = material.getBaseColorTexture()?.getImage();
    if (!png) continue;
    const { data, info } = await sharp(Buffer.from(png)).toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    images.set(material, { data, w: info.width, h: info.height });
  }
  for (const node of doc.getRoot().listNodes()) {
    const m = node.getWorldMatrix();
    // A mirrored node turns triangles inside out unless their winding is flipped back.
    const mirrored = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0;
    for (const prim of node.getMesh()?.listPrimitives() ?? []) {
      const p = prim.getAttribute("POSITION");
      if (!p || prim.getMode() !== 4) continue;
      const material = prim.getMaterial();
      const tex = material ? images.get(material) : undefined;
      const factor = material?.getBaseColorFactor() ?? [1, 1, 1, 1];
      const uv = prim.getAttribute(`TEXCOORD_${material?.getBaseColorTextureInfo()?.getTexCoord() ?? 0}`);
      const col = prim.getAttribute("COLOR_0");
      const corners: Corner[] = [], e: number[] = [];
      for (let i = 0; i < p.getCount(); i++) {
        const [x, y, z] = p.getElement(i, e);
        const v = [0, 1, 2].map((k) => m[k] * x + m[k + 4] * y + m[k + 8] * z + m[k + 12]);
        // glTF has Y pointing up, slicers have Z. Without this a standing figure prints lying on its back.
        if (upright) [v[1], v[2]] = [-v[2], v[1]];
        const key = v.map((n) => n.toFixed(6)).join();
        let id = seen.get(key);
        if (id === undefined) { id = verts.length / 3; verts.push(...v); seen.set(key, id); }
        corners.push({ v: id, uv: uv ? uv.getElement(i, []).slice(0, 2) : [0, 0], col: col ? col.getElement(i, []).slice(0, 3) : [1, 1, 1] });
      }
      const ind = prim.getIndices();
      const n = ind ? ind.getCount() : p.getCount();
      for (let i = 0; i + 2 < n; i += 3) {
        const c = [0, 1, 2].map((k) => corners[ind ? ind.getScalar(i + k) : i + k]);
        if (mirrored) c.reverse();
        // 3MF does not allow a triangle that uses the same vertex twice.
        if (c[0].v !== c[1].v && c[1].v !== c[2].v && c[0].v !== c[2].v) tris.push({ c, tex: uv ? tex : undefined, factor });
      }
    }
  }
  if (!tris.length) throw new Error("The model has no triangles");
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < verts.length; i++) { min[i % 3] = Math.min(min[i % 3], verts[i]); max[i % 3] = Math.max(max[i % 3], verts[i]); }
  const s = sizeMm / (Math.max(...max.map((v, k) => v - min[k])) || 1);
  for (let i = 0; i < verts.length; i++) verts[i] = (verts[i] - min[i % 3]) * s;
  return { verts, tris };
}

const MAX_TRIS = 500_000;
const TEXELS_PER_EDGE = 4;

/**
 * Color in STL-style meshes lives on triangles, so picture detail needs small triangles.
 * Splits textured edges until they span only a few texture pixels. Neighbors split the same
 * edge, so the mesh stays watertight, and the shape itself does not change.
 */
function refine(verts: number[], tris: Tri[]) {
  const edge = (a: Corner, b: Corner) => (a.v < b.v ? `${a.v},${b.v}` : `${b.v},${a.v}`);
  for (let pass = 0; pass < 6; pass++) {
    const split = new Set<string>();
    for (const { c, tex } of tris) {
      if (!tex) continue;
      for (let k = 0; k < 3; k++) {
        const a = c[k], b = c[(k + 1) % 3];
        if (Math.hypot((a.uv[0] - b.uv[0]) * tex.w, (a.uv[1] - b.uv[1]) * tex.h) > TEXELS_PER_EDGE) split.add(edge(a, b));
      }
    }
    if (!split.size) break;
    let count = 0;
    for (const { c } of tris) count += 1 + [0, 1, 2].filter((k) => split.has(edge(c[k], c[(k + 1) % 3]))).length;
    if (count > MAX_TRIS) break;
    const mids = new Map<string, number>();
    const mid = (a: Corner, b: Corner): Corner => {
      const key = edge(a, b);
      let v = mids.get(key);
      if (v === undefined) {
        v = verts.length / 3;
        for (let k = 0; k < 3; k++) verts.push((verts[a.v * 3 + k] + verts[b.v * 3 + k]) / 2);
        mids.set(key, v);
      }
      return { v, uv: a.uv.map((n, i) => (n + b.uv[i]) / 2), col: a.col.map((n, i) => (n + b.col[i]) / 2) };
    };
    const next: Tri[] = [];
    for (const t of tris) {
      const add = (...c: Corner[]) => next.push({ ...t, c });
      const marked = [0, 1, 2].map((k) => split.has(edge(t.c[k], t.c[(k + 1) % 3])));
      const n = marked.filter(Boolean).length;
      if (!n) { next.push(t); continue; }
      // Rotate so the pattern always starts the same way: one split edge is a-b, two are a-b and b-c.
      const r = n === 1 ? marked.indexOf(true) : n === 2 ? (marked.indexOf(false) + 1) % 3 : 0;
      const [a, b, c] = [0, 1, 2].map((k) => t.c[(r + k) % 3]);
      const ab = mid(a, b);
      if (n === 1) { add(a, ab, c); add(ab, b, c); continue; }
      const bc = mid(b, c);
      if (n === 2) { add(ab, b, bc); add(a, ab, bc); add(a, bc, c); continue; }
      const ca = mid(c, a);
      add(a, ab, ca); add(ab, b, bc); add(ca, bc, c); add(ab, bc, ca);
    }
    tris = next;
  }
  return tris;
}

/** The color of a triangle at the given corner weights, as the preview's material defines it (without lighting). */
function sample({ c, tex, factor }: Tri, w: number[]): RGB {
  const at = (f: (x: Corner) => number) => f(c[0]) * w[0] + f(c[1]) * w[1] + f(c[2]) * w[2];
  let texel = [255, 255, 255];
  if (tex) {
    const wrap = (n: number) => (n >= 0 && n <= 1 ? n : n - Math.floor(n));
    const x = Math.min(tex.w - 1, Math.floor(wrap(at((q) => q.uv[0])) * tex.w));
    const y = Math.min(tex.h - 1, Math.floor(wrap(at((q) => q.uv[1])) * tex.h));
    const i = (y * tex.w + x) * 4;
    texel = [tex.data[i], tex.data[i + 1], tex.data[i + 2]];
  }
  return texel.map((t, k) => Math.round(toSrgb(toLinear(t) * factor[k] * at((q) => q.col[k]))));
}

/** Reduces triangle colors to at most `max` (weighted k-means), so a slicer can map them to filaments. */
function palette(colors: RGB[], weights: number[], max: number) {
  const bins = new Map<number, number[]>(); // [r, g, b, weight]
  const keyOf = ([r, g, b]: RGB) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
  colors.forEach((c, i) => {
    const key = keyOf(c), bin = bins.get(key) ?? bins.set(key, [0, 0, 0, 0]).get(key)!;
    for (let k = 0; k < 3; k++) bin[k] += c[k] * weights[i];
    bin[3] += weights[i];
  });
  const points = [...bins].map(([key, b]) => ({ key, c: [b[0] / b[3], b[1] / b[3], b[2] / b[3]], w: b[3] }));
  const dist = (a: RGB, b: RGB) => 2 * (a[0] - b[0]) ** 2 + 4 * (a[1] - b[1]) ** 2 + 3 * (a[2] - b[2]) ** 2;
  const nearest = (c: RGB, list: RGB[]) => list.reduce((best, p, i) => (dist(c, p) < dist(c, list[best]) ? i : best), 0);
  // Start with the most common color, then keep adding the one that is furthest off, so small details survive.
  const centers = [points.reduce((a, b) => (b.w > a.w ? b : a)).c];
  const gap = points.map((p) => dist(p.c, centers[0]));
  while (centers.length < Math.min(max, points.length)) {
    let pick = 0;
    for (let i = 1; i < points.length; i++) if (gap[i] * Math.sqrt(points[i].w) > gap[pick] * Math.sqrt(points[pick].w)) pick = i;
    const c = points[pick].c;
    centers.push(c);
    points.forEach((p, i) => (gap[i] = Math.min(gap[i], dist(p.c, c))));
  }
  for (let pass = 0; pass < 8; pass++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    for (const p of points) {
      const s = sum[nearest(p.c, centers)];
      for (let k = 0; k < 3; k++) s[k] += p.c[k] * p.w;
      s[3] += p.w;
    }
    sum.forEach((s, i) => { if (s[3]) centers[i] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  const index = new Map(points.map((p) => [p.key, nearest(p.c, centers)]));
  return {
    hex: centers.map((c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase()),
    of: colors.map((c) => index.get(keyOf(c))!),
  };
}

export async function convertGlb(glb: Buffer, format: Format, sizeMm: number, maxColors = 16, upright = false): Promise<Buffer> {
  const geometry = await readGeometry(glb, sizeMm, upright);
  const { verts } = geometry;
  // STL has no color, so it keeps the original triangles.
  const faces = format === "stl" ? geometry.tris : refine(verts, geometry.tris);
  const tris = faces.flatMap((t) => t.c.map((c) => c.v));
  if (format === "stl") {
    const out = Buffer.alloc(84 + (tris.length / 3) * 50);
    out.writeUInt32LE(tris.length / 3, 80);
    for (let t = 0, o = 84; t < tris.length; t += 3, o += 50) {
      const c = [0, 1, 2].map((j) => verts.slice(tris[t + j] * 3, tris[t + j] * 3 + 3));
      const u = [0, 1, 2].map((k) => c[1][k] - c[0][k]), v = [0, 1, 2].map((k) => c[2][k] - c[0][k]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...n) || 1;
      [...n.map((x) => x / l), ...c.flat()].forEach((x, k) => out.writeFloatLE(x, o + k * 4));
    }
    return out;
  }
  if (format === "ply") {
    const colors = new Map<number, RGB>();
    // Textured faces go last so they win on the vertices they share with plain faces.
    for (const t of [...faces.filter((f) => !f.tex), ...faces.filter((f) => f.tex)])
      t.c.forEach((c, k) => colors.set(c.v, sample(t, [0, 1, 2].map((j) => (j === k ? 1 : 0)))));
    const lines = ["ply", "format ascii 1.0", `element vertex ${verts.length / 3}`, "property float x", "property float y", "property float z",
      "property uchar red", "property uchar green", "property uchar blue",
      `element face ${tris.length / 3}`, "property list uchar int vertex_indices", "end_header"];
    for (let i = 0; i < verts.length; i += 3) lines.push([...verts.slice(i, i + 3).map((x) => x.toFixed(4)), ...(colors.get(i / 3) ?? [255, 255, 255])].join(" "));
    for (let t = 0; t < tris.length; t += 3) lines.push(`3 ${tris[t]} ${tris[t + 1]} ${tris[t + 2]}`);
    return Buffer.from(lines.join("\n") + "\n");
  }
  const centroid = [1 / 3, 1 / 3, 1 / 3];
  const area = faces.map((_, f) => {
    const [a, b, c] = [0, 1, 2].map((j) => tris[f * 3 + j] * 3);
    const u = [0, 1, 2].map((k) => verts[b + k] - verts[a + k]), v = [0, 1, 2].map((k) => verts[c + k] - verts[a + k]);
    return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) || 1e-9;
  });
  const { hex, of } = palette(faces.map((t) => sample(t, centroid)), area, maxColors);
  const xml = ['<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"><resources><m:colorgroup id="2">',
    ...hex.map((c) => `<m:color color="${c}FF"/>`),
    '</m:colorgroup><object id="1" type="model" pid="2" pindex="0"><mesh><vertices>'];
  for (let i = 0; i < verts.length; i += 3) xml.push(`<vertex x="${verts[i].toFixed(5)}" y="${verts[i + 1].toFixed(5)}" z="${verts[i + 2].toFixed(5)}"/>`);
  xml.push("</vertices><triangles>");
  for (let t = 0; t < tris.length; t += 3) xml.push(`<triangle v1="${tris[t]}" v2="${tris[t + 1]}" v3="${tris[t + 2]}" pid="2" p1="${of[t / 3]}"/>`);
  xml.push('</triangles></mesh></object></resources><build><item objectid="1"/></build></model>');
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>');
  zip.file("_rels/.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>');
  zip.file("3D/3dmodel.model", xml.join(""));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
