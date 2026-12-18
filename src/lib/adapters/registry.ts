import type { Adapter, Capability } from "./types";
import { httpAdapter } from "./http";
import { meshy } from "./meshy";
import { trellis } from "./trellis";
import { falTrellis } from "./fal";
import { mesh } from "./mock/mesh";
import { svg, cutout, pixel } from "./mock/assets2d";
import { depth, normal, pbr } from "./mock/maps";

const mocks: Record<Capability, Adapter> = { mesh, svg, cutout, pixel, depth, normal, pbr };

/** Names of the settings that switch 3D models to real generation, in priority order. */
const MESH_KEYS = [["FAL_KEY", "fal"], ["TRELLIS_SPACE", "trellis"], ["MESHY_API_KEY", "meshy"]] as const;
const has = (name: string) => Boolean(process.env[name]?.trim());

/** Which engine makes the 3D model, and why. Used by getAdapter and by /api/engine. */
export function chooseMesh() {
  const forced = process.env.ADAPTER_MESH?.trim().toLowerCase();
  if (forced && forced !== "auto") return { kind: forced, why: `ADAPTER_MESH is set to "${forced}", which overrides the keys. Remove that line to pick automatically.` };
  for (const [name, kind] of MESH_KEYS) if (has(name)) return { kind, why: `${name} was found` };
  return { kind: "mock", why: "No FAL_KEY, TRELLIS_SPACE or MESHY_API_KEY reached the server." };
}

/** Pick per capability with env vars, e.g. ADAPTER_MESH=http. Add your own adapters here. */
export function getAdapter(cap: Capability): Adapter {
  const kind = cap === "mesh" ? chooseMesh().kind : process.env[`ADAPTER_${cap.toUpperCase()}`]?.trim().toLowerCase() || "mock";
  if (cap === "mesh") console.log(`[adapter] mesh -> ${kind} (${chooseMesh().why})`);
  if (kind === "fal" && cap === "mesh") return falTrellis;
  if (kind === "meshy" && cap === "mesh") return meshy;
  if (kind === "trellis" && cap === "mesh") return trellis;
  if (kind === "mock") return mocks[cap];
  if (kind === "http") return httpAdapter(cap);
  throw new Error(`Unknown adapter "${kind}" for ${cap}. Use "mock", "http" or (mesh only) "fal" / "meshy" / "trellis".`);
}
