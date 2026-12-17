import { randomUUID } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { getAdapter } from "./adapters/registry";
import type { Capability, Options } from "./adapters/types";
import { removeBackground } from "./prep";

export interface JobFile { name: string; mime: string; size: number }
export interface Step { capability: Capability; status: "queued" | "running" | "done" | "failed"; error?: string; engine?: string; files: JobFile[] }
export interface Job {
  id: string;
  filename: string;
  status: "queued" | "running" | "done" | "failed";
  progress: number;
  error?: string;
  steps: Step[];
}

// MVP store: memory + local disk. Replace this file with Redis/BullMQ + S3 for production.
interface Store { map: Map<string, Job>; active: number; waiting: (() => void)[] }
const g = globalThis as unknown as { __jobs?: Store };
const store: Store = (g.__jobs ??= { map: new Map<string, Job>(), active: 0, waiting: [] });
const root = () => path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || ".data");
export const jobDir = (id: string) => path.join(root(), "jobs", id);
export const getJob = (id: string) => store.map.get(id);

async function acquire() {
  const max = Math.max(1, Number(process.env.MAX_CONCURRENT_JOBS) || 2);
  if (store.active < max) { store.active++; return; }
  await new Promise<void>((r) => store.waiting.push(r));
}
function release() {
  const next = store.waiting.shift();
  if (next) next(); else store.active--;
}

export async function createJob(filename: string, image: Buffer, caps: Capability[], options: Options): Promise<Job> {
  const job: Job = {
    id: randomUUID(), filename, status: "queued", progress: 0,
    steps: caps.map((capability) => ({ capability, status: "queued", files: [] })),
  };
  await mkdir(jobDir(job.id), { recursive: true });
  store.map.set(job.id, job);
  void run(job, image, options);
  return job;
}

async function save(id: string, name: string, data: Buffer) {
  await writeFile(path.join(jobDir(id), name), data);
}

async function run(job: Job, original: Buffer, options: Options) {
  await acquire();
  job.status = "running";
  try {
    await save(job.id, "_original.png", original);
    const image = options.removeBackground ? await removeBackground(original) : original;
    await save(job.id, "_input.png", image);
    job.progress = 10;
    for (const [i, step] of job.steps.entries()) {
      step.status = "running";
      try {
        const timeout = Number(process.env.ADAPTER_TIMEOUT_MS) || 900_000;
        const adapter = getAdapter(step.capability);
        step.engine = adapter.id;
        const onProgress = (done: number) => { job.progress = Math.round(10 + (90 * (i + Math.min(1, Math.max(0, done)))) / job.steps.length); };
        const files = await adapter.run({ image, options, signal: AbortSignal.timeout(timeout), onProgress });
        for (const f of files) {
          // Names can come from a remote API: never let them escape the job folder.
          const name = path.basename(f.name).replace(/[^\w.-]/g, "_").replace(/^[._]+/, "") || "output.bin";
          await save(job.id, name, f.data);
          step.files.push({ name, mime: f.mime, size: f.data.length });
        }
        step.status = "done";
      } catch (e) {
        step.status = "failed";
        step.error = e instanceof Error ? e.message : String(e);
      }
      job.progress = Math.round(10 + (90 * (i + 1)) / job.steps.length);
    }
    job.status = job.steps.some((s) => s.status === "done") ? "done" : "failed";
    if (job.status === "failed") job.error = job.steps[0]?.error;
  } catch (e) {
    job.status = "failed";
    job.error = e instanceof Error ? e.message : String(e);
  } finally {
    job.progress = 100;
    release();
  }
}
