export const CAPABILITIES = ["mesh", "svg", "cutout", "pixel", "depth", "normal", "pbr"] as const;
export type Capability = (typeof CAPABILITIES)[number];

export interface Options {
  removeBackground: boolean;
  detail: "low" | "medium" | "high";
  relief: number; // 0.05 - 0.6, demo mesh depth
  pixelSize: number; // 16 - 256, longest side of the sprite
  svgColors: number; // 2 - 32
}

export interface AdapterInput {
  /** PNG, RGBA, auto-rotated, max 1024px, background already removed if requested */
  image: Buffer;
  options: Options;
  signal: AbortSignal;
  /** Optional: report 0 to 1 while a slow step runs. */
  onProgress?: (done: number) => void;
}

export interface OutputFile {
  name: string;
  mime: string;
  data: Buffer;
}

/** The one interface every backend implements: mock, hosted API, or local model. */
export interface Adapter {
  id: string;
  run(input: AdapterInput): Promise<OutputFile[]>;
}
