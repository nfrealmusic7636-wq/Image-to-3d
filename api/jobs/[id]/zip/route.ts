import { readFile } from "fs/promises";
import path from "path";
import JSZip from "jszip";
import { getJob, jobDir } from "@/lib/jobs";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const job = getJob((await params).id);
  if (!job) return new Response("Not found", { status: 404 });
  const only = new URL(req.url).searchParams.get("only");
  const steps = job.steps.filter((s) => !only || s.capability === only);
  const zip = new JSZip();
  for (const f of steps.flatMap((s) => s.files)) zip.file(f.name, await readFile(path.join(jobDir(job.id), f.name)));
  if (!Object.keys(zip.files).length) return new Response("No files", { status: 404 });
  return new Response(new Uint8Array(await zip.generateAsync({ type: "uint8array" })), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="image-to-3d-${only === "mesh" ? "obj" : only ?? "all"}.zip"`,
    },
  });
}
