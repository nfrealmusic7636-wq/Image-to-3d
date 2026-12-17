"use client";
import { useState } from "react";

export default function Compare({ before, after, pixelated }: { before: string; after: string; pixelated?: boolean }) {
  const [x, setX] = useState(50);
  const img = "absolute inset-0 h-full w-full object-contain";
  return (
    <div className="relative h-[55svh] min-h-64 w-full select-none overflow-hidden rounded-2xl border border-zinc-800">
      <div className="checker absolute inset-0" style={{ clipPath: `inset(0 0 0 ${x}%)` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={after} alt="Result" className={img} style={pixelated ? { imageRendering: "pixelated" } : undefined} />
      </div>
      <div className="checker absolute inset-0" style={{ clipPath: `inset(0 ${100 - x}% 0 0)` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={before} alt="Original" className={img} />
      </div>
      <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white" style={{ left: `${x}%` }}>
        <span className="absolute left-1/2 top-1/2 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-zinc-900 shadow-lg">⇆</span>
      </div>
      <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/70 px-2 py-1 text-xs">Before</span>
      <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-black/70 px-2 py-1 text-xs">After</span>
      <input type="range" min={0} max={100} value={x} onChange={(e) => setX(+e.target.value)}
        aria-label="Before and after comparison"
        className="absolute inset-0 h-full w-full cursor-ew-resize touch-pan-y opacity-0" />
    </div>
  );
}
