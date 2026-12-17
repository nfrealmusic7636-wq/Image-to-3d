import sharp from "sharp";
// @ts-expect-error no types published
import ImageTracer from "imagetracerjs";
import type { Adapter } from "../types";
import { raw, toPng } from "./util";

export const svg: Adapter = {
  id: "mock",
  async run({ image, options }) {
    const { data, w, h } = await raw(image, 512);
    const out: string = ImageTracer.imagedataToSVG(
      { width: w, height: h, data },
      { numberofcolors: options.svgColors, pathomit: 6, colorsampling: 2, viewbox: true, strokewidth: 0.5 },
    );
    return [{ name: "trace.svg", mime: "image/svg+xml", data: Buffer.from(out) }];
  },
};

export const cutout: Adapter = {
  id: "mock",
  async run({ image }) {
    const base = await sharp(image)
      .extend({ top: 32, bottom: 32, left: 32, right: 32, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png().toBuffer();
    const { data, w, h } = await raw(base);
    const a = Buffer.alloc(w * h);
    for (let i = 0; i < w * h; i++) a[i] = data[i * 4 + 3];
    const grown = await sharp(a, { raw: { width: w, height: h, channels: 1 } })
      .blur(7).linear(12, -180).extractChannel(0).raw().toBuffer();
    const border = new Uint8Array(w * h * 4).fill(255);
    for (let i = 0; i < w * h; i++) border[i * 4 + 3] = Math.max(grown[i], a[i]);
    const sticker = await sharp(await toPng(border, w, h, 4)).composite([{ input: base }]).png().toBuffer();
    return [
      { name: "cutout.png", mime: "image/png", data: image },
      { name: "sticker.png", mime: "image/png", data: sticker },
    ];
  },
};

export const pixel: Adapter = {
  id: "mock",
  async run({ image, options }) {
    const small = await sharp(image)
      .resize(options.pixelSize, options.pixelSize, { fit: "inside" })
      .png({ palette: true, colours: 24, dither: 0 }).toBuffer();
    const m = await sharp(small).metadata();
    const scale = Math.max(1, Math.floor(768 / Math.max(m.width!, m.height!)));
    const big = await sharp(small).resize(m.width! * scale, null, { kernel: "nearest" }).png().toBuffer();
    return [
      { name: "pixel-art.png", mime: "image/png", data: big },
      { name: "sprite-native.png", mime: "image/png", data: small },
    ];
  },
};
