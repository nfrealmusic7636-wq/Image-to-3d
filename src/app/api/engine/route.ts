import { chooseMesh } from "@/lib/adapters/registry";

export const dynamic = "force-dynamic";

/** Open /api/engine in the browser to see which 3D engine the server will use. Shows only yes/no, never the keys. */
export async function GET() {
  const set = (name: string) => Boolean(process.env[name]?.trim());
  const pick = chooseMesh();
  return Response.json({
    mesh_engine: pick.kind === "mock" ? "demo generator (outline only)" : pick.kind,
    reason: pick.why,
    found: { FAL_KEY: set("FAL_KEY"), TRELLIS_SPACE: set("TRELLIS_SPACE"), MESHY_API_KEY: set("MESHY_API_KEY"), HF_TOKEN: set("HF_TOKEN"), ADAPTER_MESH: process.env.ADAPTER_MESH ?? null },
  });
}
