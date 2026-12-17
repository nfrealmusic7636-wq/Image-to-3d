import { readFile } from "fs/promises";
import path from "path";
import { getJob, jobDir } from "@/lib/jobs";
import { convertGlb, FORMATS, type Format } from "@/lib/export";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const job = getJob((await params).id);
  const step = job?.steps.find((s) => s.capability === "mesh");
  const glb = step?.files.find((f) => f.name.toLowerCase().endsWith(".glb"));
  if (!job || !glb) return new Response("Model not found. Try converting the image again.", { status: 404 });
  const q = new URL(req.url).searchParams;
  const format = q.get("format") as Format;
  if (!FORMATS.includes(format)) return new Response(`format must be one of: ${FORMATS.join(", ")}`, { status: 400 });
  const size = Math.min(1000, Math.max(5, Number(q.get("size")) || 100));
  const colors = Math.round(Math.min(64, Math.max(2, Number(q.get("colors")) || 16)));
  const data = await convertGlb(await readFile(path.join(jobDir(job.id), glb.name)), format, size, colors, step?.engine !== "mock");
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": format === "3mf" ? "model/3mf" : format === "stl" ? "model/stl" : "application/octet-stream",
      "Content-Disposition": `attachment; filename="model.${format}"`,
    },
  });
}
