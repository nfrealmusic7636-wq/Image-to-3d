import type { Adapter, Capability } from "./types";
import { httpAdapter } from "./http";
import { meshy } from "./meshy";
import { trellis } from "./trellis";
import { falTrellis } from "./fal";
import { mesh } from "./mock/mesh";
import { svg, cutout, pixel } from "./mock/assets2d";
import { depth, normal, pbr } from "./mock/maps";

const mocks: Record<Capability, Adapter> = { mesh, svg, cutout, pixel, depth, normal, pbr };

/** Pick per capability with env vars, e.g. ADAPTER_MESH=http. Add your own adapters here. */
export function getAdapter(cap: Capability): Adapter {
  // A FAL_KEY (paid, per use), TRELLIS_SPACE (free) or a Meshy key (paid) on its own is enough
  // to switch 3D models to real generation. FAL_KEY wins if more than one is set.
  const fallback = cap === "mesh" && process.env.FAL_KEY ? "fal"
    : cap === "mesh" && process.env.TRELLIS_SPACE ? "trellis"
    : cap === "mesh" && process.env.MESHY_API_KEY ? "meshy" : "mock";
  const kind = process.env[`ADAPTER_${cap.toUpperCase()}`] || fallback;
  if (kind === "fal" && cap === "mesh") return falTrellis;
  if (kind === "meshy" && cap === "mesh") return meshy;
  if (kind === "trellis" && cap === "mesh") return trellis;
  if (kind === "mock") return mocks[cap];
  if (kind === "http") return httpAdapter(cap);
  throw new Error(`Unknown adapter "${kind}" for ${cap}. Use "mock", "http" or (mesh only) "fal" / "meshy" / "trellis".`);
}
