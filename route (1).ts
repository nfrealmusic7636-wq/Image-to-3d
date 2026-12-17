import { NextResponse } from "next/server";
import { getJob } from "@/lib/jobs";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const job = getJob((await params).id);
  return job ? NextResponse.json(job) : NextResponse.json({ error: "Job not found (the server may have restarted)." }, { status: 404 });
}
