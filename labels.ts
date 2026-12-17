import type { Capability } from "@/lib/adapters/types";

export const LABELS: Record<Capability, { name: string; hint: string }> = {
  mesh: { name: "3D model", hint: "STL, 3MF, GLB, OBJ, PLY + turntable GIF" },
  svg: { name: "SVG trace", hint: "Vectorized" },
  cutout: { name: "Cutout & sticker", hint: "Transparent PNGs" },
  pixel: { name: "Pixel art", hint: "Sprite + upscaled" },
  depth: { name: "Depth map", hint: "Grayscale" },
  normal: { name: "Normal map", hint: "OpenGL, +Y up" },
  pbr: { name: "PBR pack", hint: "6 texture maps" },
};
export const GROUPS: { title: string; caps: Capability[] }[] = [
  { title: "3D", caps: ["mesh"] },
  { title: "2D assets", caps: ["svg", "cutout", "pixel"] },
  { title: "Maps & extras", caps: ["depth", "normal", "pbr"] },
];
