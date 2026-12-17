import type { Adapter } from "../types";
import { heightField, normalsFrom, toPng } from "./util";

const png = "image/png";

export const depth: Adapter = {
  id: "mock",
  async run({ image }) {
    const f = await heightField(image);
    return [{ name: "depth.png", mime: png, data: await toPng(f.height, f.w, f.h, 1) }];
  },
};

export const normal: Adapter = {
  id: "mock",
  async run({ image }) {
    const f = await heightField(image);
    return [{ name: "normal.png", mime: png, data: await toPng(normalsFrom(f.height, f.w, f.h), f.w, f.h, 3) }];
  },
};

export const pbr: Adapter = {
  id: "mock",
  async run({ image }) {
    const f = await heightField(image);
    const n = f.w * f.h;
    const rough = new Uint8Array(n), metal = new Uint8Array(n), ao = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      rough[i] = 235 - f.lum[i] * 0.55;
      ao[i] = 110 + f.height[i] * 0.56;
    }
    const maps: [string, Uint8Array, 1 | 3 | 4][] = [
      ["basecolor", f.rgba, 4], ["normal", normalsFrom(f.height, f.w, f.h), 3], ["roughness", rough, 1],
      ["metallic", metal, 1], ["ao", ao, 1], ["height", f.height, 1],
    ];
    return Promise.all(maps.map(async ([k, d, c]) => ({ name: `pbr_${k}.png`, mime: png, data: await toPng(d, f.w, f.h, c) })));
  },
};
