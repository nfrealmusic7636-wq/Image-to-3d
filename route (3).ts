import { readFile } from "fs/promises";
import path from "path";
import { getJob, jobDir } from "@/lib/jobs";

export async function GET(req: Request, { params }: { params: Promise<{ id: string; name: string }> }) {
  const { id, name } = await params;
  const job = getJob(id);
  const file = name === "_input.png" || name === "_original.png" ? { name, mime: "image/png" } : job?.steps.flatMap((s) => s.files).find((f) => f.name === name);
  if (!job || !file) return new Response("Not found", { status: 404 });
  const data = await readFile(path.join(jobDir(id), file.name)).catch(() => null);
  if (!data) return new Response("Not found", { status: 404 });
  const download = new URL(req.url).searchParams.has("download");
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": file.mime,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
      ...(download ? { "Content-Disposition": `attachment; filename="${file.name}"` } : {}),
    },
  });
}
