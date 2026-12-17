"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import type { Job } from "@/lib/jobs";
import Compare from "./Compare";
import { LABELS } from "./labels";

const Viewer3D = dynamic(() => import("./Viewer3D"), { ssr: false });
const btn = "rounded-xl px-4 py-2 text-sm font-medium transition";

export default function Results({ job }: { job: Job }) {
  const [tab, setTab] = useState(job.steps[0].capability);
  const [picked, setPicked] = useState<string>();
  const [size, setSize] = useState("100");
  const [colors, setColors] = useState("16");
  const step = job.steps.find((s) => s.capability === tab)!;
  const url = (n: string) => `/api/jobs/${job.id}/files/${encodeURIComponent(n)}`;
  const images = step.files.filter((f) => f.mime.startsWith("image/"));
  const file = images.find((f) => f.name === picked) ?? images[0];
  const glb = step.files.find((f) => f.name.toLowerCase().endsWith(".glb"));
  return (
    <section className="space-y-4" data-testid="results">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {job.steps.map((s) => (
          <button key={s.capability} onClick={() => { setTab(s.capability); setPicked(undefined); }}
            className={`${btn} shrink-0 ${s.capability === tab ? "bg-zinc-100 text-zinc-900" : "bg-zinc-900 text-zinc-400 hover:text-white"}`}>
            {LABELS[s.capability].name}
          </button>
        ))}
      </div>
      {step.status === "failed" ? (
        <p className="rounded-2xl border border-red-900 bg-red-950/50 p-6 text-sm text-red-300">{step.error}</p>
      ) : glb ? (
        <>
          {step.engine === "mock" && (
            <p className="rounded-2xl border border-amber-700 bg-amber-950/40 p-4 text-sm text-amber-200">
              This is the demo generator: it only puffs up the outline of your picture. For a full 3D model, add MESHY_API_KEY to the server and convert again.
            </p>
          )}
          <Viewer3D key={job.id} url={url(glb.name)} />
        </>
      ) : file ? (
        <>
          <Compare key={file.name} before={url("_original.png")} after={url(file.name)} pixelated={tab === "pixel"} />
          {images.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {images.map((f) => (
                <button key={f.name} onClick={() => setPicked(f.name)}
                  className={`rounded-full border px-3 py-1.5 text-xs ${f === file ? "border-violet-400 bg-violet-500/20" : "border-zinc-700 text-zinc-400"}`}>
                  {f.name}
                </button>
              ))}
            </div>
          )}
        </>
      ) : <p className="p-6 text-sm text-zinc-400">No preview for these files.</p>}
      {glb && (
        <div className="space-y-3 rounded-2xl border border-zinc-800 p-4">
          <p className="text-sm font-medium">For 3D printing</p>
          <label className="flex items-center gap-2 text-sm text-zinc-400">Size (longest side)
            <input type="number" min={5} max={1000} value={size} onChange={(e) => setSize(e.target.value)}
              onBlur={() => setSize(String(Math.min(1000, Math.max(5, Number(size) || 100))))}
              className="w-20 rounded-lg border border-zinc-700 bg-zinc-900 p-1.5 text-white" /> mm</label>
          <label className="flex items-center gap-2 text-sm text-zinc-400">3MF colors
            <select value={colors} onChange={(e) => setColors(e.target.value)} className="rounded-lg border border-zinc-700 bg-zinc-900 p-1.5 text-white">
              {["4", "8", "16", "32", "64"].map((n) => <option key={n}>{n}</option>)}
            </select></label>
          <div className="flex flex-wrap gap-2">
            {["stl", "3mf", "ply"].map((f) => (
              <a key={f} className={`${btn} bg-violet-500 hover:bg-violet-400`}
                href={`/api/jobs/${job.id}/export?format=${f}&size=${encodeURIComponent(size)}&colors=${colors}`}>Download {f.toUpperCase()}</a>
            ))}
          </div>
          <p className="text-xs text-zinc-500">3MF and PLY include color. STL is shape only. Match the color count to your printer’s filaments.</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {glb ? <>
          <a className={`${btn} bg-violet-500 hover:bg-violet-400`} href={`${url(glb.name)}?download`}>Download GLB</a>
          {step.files.some((f) => f.name.endsWith(".obj")) && <a className={`${btn} bg-zinc-800 hover:bg-zinc-700`} href={`/api/jobs/${job.id}/zip?only=mesh`}>Download OBJ (.zip)</a>}
        </> : file && <>
          <a className={`${btn} bg-violet-500 hover:bg-violet-400`} href={`${url(file.name)}?download`}>Download {file.name}</a>
          {step.files.length > 1 && <a className={`${btn} bg-zinc-800 hover:bg-zinc-700`} href={`/api/jobs/${job.id}/zip?only=${tab}`}>Download pack (.zip)</a>}
        </>}
        <a className={`${btn} bg-zinc-800 hover:bg-zinc-700`} href={`/api/jobs/${job.id}/zip`}>Download everything</a>
      </div>
    </section>
  );
}
