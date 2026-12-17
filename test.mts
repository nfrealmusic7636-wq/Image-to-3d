import { readFileSync, readdirSync } from "fs";
import { trellis } from "../../src/lib/adapters/trellis.ts";
import sharp from "sharp";

const png = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 200, g: 50, b: 50, alpha: 1 } } }).png().toBuffer();
const opts = (detail: "low" | "medium" | "high") => ({ removeBackground: false, detail, relief: 0.3, pixelSize: 64, svgColors: 12 });

process.env.TRELLIS_SPACE = process.env.SPACE_URL!;
const prog: number[] = [];
const t0 = Date.now();
try {
  const files = await trellis.run({ image: png, options: opts((process.env.DETAIL as any) || "medium"), signal: AbortSignal.timeout(Number(process.env.TIMEOUT_MS) || 60_000), onProgress: (d) => prog.push(d) });
  console.log("OK", files.map((f) => `${f.name} ${f.mime} ${f.data.length}B`), "progress", prog, `${Date.now() - t0}ms`);
} catch (e) { console.log("ERR:", (e as Error).message); }
