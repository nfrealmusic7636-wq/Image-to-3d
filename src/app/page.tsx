"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { CAPABILITIES, type Capability, type Options } from "@/lib/adapters/types";
import type { Job } from "@/lib/jobs";
import { GROUPS, LABELS } from "@/components/labels";
import Results from "@/components/Results";

const TYPES = ["image/png", "image/jpeg", "image/webp"];

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>();
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [caps, setCaps] = useState<Capability[]>([...CAPABILITIES]);
  const [opts, setOpts] = useState<Options>({ removeBackground: true, detail: "medium", relief: 0.3, pixelSize: 64, svgColors: 12 });
  const [jobs, setJobs] = useState<Job[]>([]);
  const [selected, setSelected] = useState<string>();
  const input = useRef<HTMLInputElement>(null);

  const take = useCallback((f?: File | null) => {
    if (!f) return;
    if (!TYPES.includes(f.type)) return setError("Please choose a PNG, JPG or WebP image.");
    setError(undefined); setFile(f);
  }, []);

  useEffect(() => {
    if (!file) return setPreview(undefined);
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  useEffect(() => {
    const stop = (e: DragEvent) => e.preventDefault();
    window.addEventListener("dragover", stop); window.addEventListener("drop", stop);
    return () => { window.removeEventListener("dragover", stop); window.removeEventListener("drop", stop); };
  }, []);

  const active = jobs.filter((j) => j.status === "queued" || j.status === "running").map((j) => j.id).join();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(async () => {
      const updates = await Promise.all(active.split(",").map(async (id) => {
        try {
          const r = await fetch(`/api/jobs/${id}`, { cache: "no-store" });
          if (r.status === 404) return { id, status: "failed" as const, error: "Job lost (server restarted)." };
          return r.ok ? ((await r.json()) as Job) : null;
        } catch { return null; }
      }));
      setJobs((js) => js.map((j) => ({ ...j, ...updates.find((u) => u?.id === j.id) })));
    }, 700);
    return () => clearInterval(t);
  }, [active]);

  async function convert() {
    if (!file) return;
    setBusy(true); setError(undefined);
    try {
      const form = new FormData();
      form.set("image", file);
      form.set("config", JSON.stringify({ capabilities: caps, options: opts }));
      const r = await fetch("/api/jobs", { method: "POST", body: form });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `Upload failed (${r.status})`);
      setJobs((js) => [data as Job, ...js]);
      setSelected((data as Job).id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally { setBusy(false); }
  }

  async function sample() {
    const c = document.createElement("canvas"); c.width = c.height = 640;
    const g = c.getContext("2d")!;
    g.fillStyle = "#f4f4f5"; g.fillRect(0, 0, 640, 640);
    const grad = g.createRadialGradient(240, 220, 20, 320, 320, 280);
    grad.addColorStop(0, "#f0abfc"); grad.addColorStop(0.5, "#8b5cf6"); grad.addColorStop(1, "#312e81");
    g.fillStyle = grad; g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 140 : 275, a = -Math.PI / 2 + (i * Math.PI) / 5;
      g.lineTo(320 + r * Math.cos(a), 335 + r * Math.sin(a));
    }
    g.closePath(); g.fill();
    c.toBlob((b) => b && take(new File([b], "sample-star.png", { type: "image/png" })));
  }

  const job = jobs.find((j) => j.id === selected);
  const set = <K extends keyof Options>(k: K, v: Options[K]) => setOpts({ ...opts, [k]: v });
  const card = "rounded-3xl border border-zinc-800 bg-zinc-900/50 p-5";

  return (
    <div className="min-h-svh bg-[radial-gradient(60rem_30rem_at_50%_-10%,rgba(139,92,246,.18),transparent)]">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <div className="flex items-center gap-2 font-semibold">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-500">◆</span>
          Image to 3D
        </div>
        {file && <button className="text-sm text-zinc-400 hover:text-white" onClick={() => setFile(null)}>New image</button>}
      </header>
      <input ref={input} type="file" accept={TYPES.join()} hidden data-testid="file"
        onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} />

      <main className="mx-auto max-w-6xl px-5 pb-20"
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false); }}
        onDrop={(e) => { e.preventDefault(); setDrag(false); take(e.dataTransfer.files[0]); }}>
        {!file && !jobs.length ? (
          <div className="mx-auto max-w-3xl pt-8 text-center sm:pt-16">
            <h1 className="text-5xl font-semibold tracking-tight sm:text-7xl">Image to <span className="bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">3D</span></h1>
            <p className="mx-auto mt-5 max-w-xl text-lg text-zinc-400">One picture in. 3D models, game-ready sprites, vectors and texture maps out.</p>
            <button onClick={() => input.current?.click()}
              className={`mt-10 flex min-h-64 w-full flex-col items-center justify-center gap-4 rounded-[2rem] border-2 border-dashed p-8 transition sm:min-h-80 ${drag ? "border-violet-400 bg-violet-500/10" : "border-zinc-700 bg-zinc-900/40 hover:border-violet-500"}`}>
              <span className="grid h-16 w-16 place-items-center rounded-2xl bg-violet-500 text-3xl">↑</span>
              <span className="text-xl font-medium"><span className="hidden sm:inline">Drop an image here, or </span>tap to browse</span>
              <span className="text-sm text-zinc-500">PNG, JPG or WebP, up to 20 MB</span>
            </button>
            <button onClick={sample} className="mt-5 text-sm text-violet-300 hover:text-violet-200">No image handy? Try a sample</button>
            {error && <p role="alert" className="mt-4 text-sm text-red-400">{error}</p>}
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
            <aside className="space-y-4">
              <div className={card}>
                <button onClick={() => input.current?.click()}
                  className={`checker grid h-52 w-full place-items-center overflow-hidden rounded-2xl border-2 border-dashed ${drag ? "border-violet-400" : "border-zinc-700"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {preview ? <img src={preview} alt="Your upload" className="max-h-48 max-w-full object-contain" /> : <span className="text-sm text-zinc-400">Drop or choose an image</span>}
                </button>
                {file && <p className="mt-2 truncate text-xs text-zinc-500">{file.name}</p>}
                <label className="mt-4 flex items-center justify-between text-sm">
                  <span>Remove background<span className="block text-xs text-zinc-500">Demo works best on plain backgrounds</span></span>
                  <input type="checkbox" className="h-5 w-5 accent-violet-500" checked={opts.removeBackground} onChange={(e) => set("removeBackground", e.target.checked)} />
                </label>
              </div>
              <div className={card}>
                {GROUPS.map((gr) => (
                  <fieldset key={gr.title} className="mb-4">
                    <legend className="mb-2 text-xs font-medium uppercase tracking-wider text-zinc-500">{gr.title}</legend>
                    {gr.caps.map((c) => (
                      <label key={c} className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 hover:bg-zinc-800/60">
                        <input type="checkbox" className="h-4 w-4 accent-violet-500" checked={caps.includes(c)}
                          onChange={() => setCaps(caps.includes(c) ? caps.filter((x) => x !== c) : [...caps, c])} />
                        <span className="text-sm">{LABELS[c].name}<span className="block text-xs text-zinc-500">{LABELS[c].hint}</span></span>
                      </label>
                    ))}
                  </fieldset>
                ))}
                <div className="space-y-3 border-t border-zinc-800 pt-4 text-sm">
                  {caps.includes("mesh") && <>
                    <label className="block">Polycount / detail
                      <select className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-900 p-2" value={opts.detail} onChange={(e) => set("detail", e.target.value as Options["detail"])}>
                        <option value="low">Low (up to ~5k triangles)</option><option value="medium">Medium (up to ~25k)</option><option value="high">High (up to ~100k)</option>
                      </select></label>
                    <label className="block">Thickness: {opts.relief.toFixed(2)}
                      <input type="range" className="w-full accent-violet-500" min={0.05} max={0.6} step={0.05} value={opts.relief} onChange={(e) => set("relief", +e.target.value)} /></label>
                  </>}
                  {caps.includes("svg") && <label className="block">SVG colors: {opts.svgColors}
                    <input type="range" className="w-full accent-violet-500" min={2} max={32} value={opts.svgColors} onChange={(e) => set("svgColors", +e.target.value)} /></label>}
                  {caps.includes("pixel") && <label className="block">Sprite size: {opts.pixelSize}px
                    <input type="range" className="w-full accent-violet-500" min={16} max={256} step={16} value={opts.pixelSize} onChange={(e) => set("pixelSize", +e.target.value)} /></label>}
                </div>
                <button onClick={convert} disabled={!file || !caps.length || busy}
                  className="mt-5 w-full rounded-2xl bg-violet-500 py-3 font-medium transition hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-40">
                  {busy ? "Uploading…" : "Convert"}
                </button>
                {error && <p role="alert" className="mt-3 text-sm text-red-400">{error}</p>}
              </div>
              {!!jobs.length && (
                <div className={card}>
                  <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-zinc-500">Queue</h2>
                  <ul className="space-y-2">
                    {jobs.map((j) => (
                      <li key={j.id}>
                        <button onClick={() => setSelected(j.id)} className={`w-full rounded-xl border p-3 text-left ${j.id === selected ? "border-violet-500" : "border-zinc-800"}`}>
                          <span className="flex justify-between gap-3 text-sm"><span className="truncate">{j.filename}</span><span className="text-zinc-500" data-testid="status">{j.status}</span></span>
                          <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-zinc-800">
                            <span className={`block h-full transition-all ${j.status === "failed" ? "bg-red-500" : "bg-violet-500"}`} style={{ width: `${j.progress}%` }} /></span>
                          {j.error && <span className="mt-2 block text-xs text-red-400">{j.error}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </aside>
            <div className="min-w-0">
              {job?.status === "done" ? <Results key={job.id} job={job} /> : (
                <div className="grid min-h-64 place-items-center rounded-3xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-500 lg:min-h-[30rem]">
                  {job?.status === "failed" ? job.error || "This conversion failed." : job ? `Converting… ${job.progress}%` : "Pick your outputs and hit Convert. Results appear here."}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
