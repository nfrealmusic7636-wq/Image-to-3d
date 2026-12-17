import { NodeIO } from "@gltf-transform/core";
import JSZip from "jszip";

export const FORMATS = ["stl", "3mf", "ply"] as const;
export type Format = (typeof FORMATS)[number];

/** Flattens a GLB into one indexed mesh in millimeters, longest side = sizeMm, resting on z = 0. */
async function readGeometry(glb: Buffer, sizeMm: number) {
  const doc = await new NodeIO().readBinary(new Uint8Array(glb));
  const verts: number[] = [], tris: number[] = [], seen = new Map<string, number>();
  for (const node of doc.getRoot().listNodes()) {
    const m = node.getWorldMatrix();
    for (const prim of node.getMesh()?.listPrimitives() ?? []) {
      const p = prim.getAttribute("POSITION");
      if (!p || prim.getMode() !== 4) continue;
      const remap: number[] = [], e: number[] = [];
      for (let i = 0; i < p.getCount(); i++) {
        const [x, y, z] = p.getElement(i, e);
        const v = [0, 1, 2].map((k) => m[k] * x + m[k + 4] * y + m[k + 8] * z + m[k + 12]);
        const key = v.map((n) => n.toFixed(6)).join();
        let id = seen.get(key);
        if (id === undefined) { id = verts.length / 3; verts.push(...v); seen.set(key, id); }
        remap.push(id);
      }
      const ind = prim.getIndices();
      const n = ind ? ind.getCount() : p.getCount();
      for (let i = 0; i < n; i++) tris.push(remap[ind ? ind.getScalar(i) : i]);
    }
  }
  if (!tris.length) throw new Error("The model has no triangles");
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < verts.length; i++) { min[i % 3] = Math.min(min[i % 3], verts[i]); max[i % 3] = Math.max(max[i % 3], verts[i]); }
  const s = sizeMm / (Math.max(...max.map((v, k) => v - min[k])) || 1);
  for (let i = 0; i < verts.length; i++) verts[i] = (verts[i] - min[i % 3]) * s;
  return { verts, tris };
}

export async function convertGlb(glb: Buffer, format: Format, sizeMm: number): Promise<Buffer> {
  const { verts, tris } = await readGeometry(glb, sizeMm);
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
    const lines = ["ply", "format ascii 1.0", `element vertex ${verts.length / 3}`, "property float x", "property float y", "property float z",
      `element face ${tris.length / 3}`, "property list uchar int vertex_indices", "end_header"];
    for (let i = 0; i < verts.length; i += 3) lines.push(verts.slice(i, i + 3).map((x) => x.toFixed(4)).join(" "));
    for (let t = 0; t < tris.length; t += 3) lines.push(`3 ${tris[t]} ${tris[t + 1]} ${tris[t + 2]}`);
    return Buffer.from(lines.join("\n") + "\n");
  }
  const xml = ['<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model"><mesh><vertices>'];
  for (let i = 0; i < verts.length; i += 3) xml.push(`<vertex x="${verts[i].toFixed(5)}" y="${verts[i + 1].toFixed(5)}" z="${verts[i + 2].toFixed(5)}"/>`);
  xml.push("</vertices><triangles>");
  for (let t = 0; t < tris.length; t += 3) xml.push(`<triangle v1="${tris[t]}" v2="${tris[t + 1]}" v3="${tris[t + 2]}"/>`);
  xml.push('</triangles></mesh></object></resources><build><item objectid="1"/></build></model>');
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>');
  zip.file("_rels/.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>');
  zip.file("3D/3dmodel.model", xml.join(""));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
