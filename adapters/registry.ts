import type { Adapter, Capability } from "./types";
import { httpAdapter } from "./http";
import { mesh } from "./mock/mesh";
import { svg, cutout, pixel } from "./mock/assets2d";
import { depth, normal, pbr } from "./mock/maps";

const mocks: Record<Capability, Adapter> = { mesh, svg, cutout, pixel, depth, normal, pbr };

/** Pick per capability with env vars, e.g. ADAPTER_MESH=http. Add your own adapters here. */
export function getAdapter(cap: Capability): Adapter {
  const kind = process.env[`ADAPTER_${cap.toUpperCase()}`] || "mock";
  if (kind === "mock") return mocks[cap];
  if (kind === "http") return httpAdapter(cap);
  throw new Error(`Unknown adapter "${kind}" for ${cap}. Use "mock" or "http".`);
}
