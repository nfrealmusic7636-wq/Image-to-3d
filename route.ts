import { NextResponse } from "next/server";
import { CAPABILITIES, type Capability, type Options } from "@/lib/adapters/types";
import { createJob } from "@/lib/jobs";
import { BadImageError, normalizeUpload } from "@/lib/prep";

export const runtime = "nodejs";

const num = (v: unknown, min: number, max: number, d: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d;
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const file = form?.get("image");
  if (!form || !(file instanceof File)) return fail("No image uploaded.");
  const maxMb = Number(process.env.MAX_UPLOAD_MB) || 20;
  if (file.size > maxMb * 1024 * 1024) return fail(`Image is over the ${maxMb} MB limit.`, 413);

  let body: { capabilities?: unknown; options?: Record<string, unknown> };
  try { body = JSON.parse(String(form.get("config"))); } catch { return fail("Invalid config."); }
  const caps = CAPABILITIES.filter((c) => Array.isArray(body?.capabilities) && body.capabilities.includes(c)) as Capability[];
  if (!caps.length) return fail("Pick at least one output.");
  const o = body.options ?? {};
  const options: Options = {
    removeBackground: o.removeBackground === true,
    detail: o.detail === "low" || o.detail === "high" ? o.detail : "medium",
    relief: num(o.relief, 0.05, 0.6, 0.3),
    pixelSize: Math.round(num(o.pixelSize, 16, 256, 64)),
    svgColors: Math.round(num(o.svgColors, 2, 32, 12)),
  };

  try {
    const image = await normalizeUpload(Buffer.from(await file.arrayBuffer()));
    return NextResponse.json(await createJob(file.name, image, caps, options), { status: 202 });
  } catch (e) {
    if (e instanceof BadImageError) return fail(e.message, 415);
    throw e;
  }
}
