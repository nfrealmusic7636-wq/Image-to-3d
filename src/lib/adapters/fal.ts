import { fal } from "@fal-ai/client";
import type { Adapter } from "./types";

/**
 * Paid-per-use image-to-3D through fal.ai (hosted TRELLIS).
 * FAL_KEY  your fal.ai API key (server side only, put it in .env)
 */
const QUALITY = {
  low: { steps: 8, simplify: 0.97, texture: 512 },
  medium: { steps: 12, simplify: 0.95, texture: 1024 },
  high: { steps: 12, simplify: 0.95, texture: 2048 },
} as const;

export const falTrellis: Adapter = {
  id: "fal",
  async run({ image, options, signal, onProgress }) {
    const key = process.env.FAL_KEY;
    if (!key) throw new Error("FAL_KEY is not set");
    fal.config({ credentials: key });
    const q = QUALITY[options.detail];

    try {
      // 1. Upload the picture so fal can read it.
      const imageUrl = await fal.storage.upload(new Blob([new Uint8Array(image)], { type: "image/png" }));
      onProgress?.(0.1);

      // 2. Generate the model (the slow step).
      const result = await fal.subscribe("fal-ai/trellis", {
        input: {
          image_url: imageUrl,
          ss_sampling_steps: q.steps,
          slat_sampling_steps: q.steps,
          mesh_simplify: q.simplify,
          texture_size: q.texture,
        },
        abortSignal: signal,
        logs: false,
      });
      onProgress?.(0.8);

      // 3. Download the GLB.
      const url = (result.data as { model_mesh?: { url?: string } })?.model_mesh?.url;
      if (!url) throw new Error("fal.ai returned no 3D model");
      const res = await fetch(url, { signal });
      const data = Buffer.from(await res.arrayBuffer());
      if (!res.ok || data.subarray(0, 4).toString("latin1") !== "glTF") {
        throw new Error(`fal.ai sent a file that is not a valid GLB (${res.status}, ${data.length} bytes)`);
      }
      return [{ name: "model.glb", mime: "model/gltf-binary", data }];
    } catch (e) {
      console.error("[fal] raw error:", e);
      if (signal.aborted) throw new Error("The 3D model took too long. Raise ADAPTER_TIMEOUT_MS and try again.");
      const err = e as { message?: string; status?: number; body?: unknown; name?: string };
      const msg = err?.message || "";
      let detail = "";
      try { detail = err?.body ? JSON.stringify(err.body).slice(0, 400) : ""; } catch { /* ignore */ }
      const full = [err?.status ? `HTTP ${err.status}` : "", msg, detail].filter(Boolean).join(" | ") || `${err?.name ?? "Unknown error"} (no details)`;
      if (/unauthorized|401|403|forbidden|invalid.*key/i.test(full)) throw new Error(`fal.ai rejected the key. Check FAL_KEY. (${full.slice(0, 200)})`);
      if (/balance|credit|payment|402|exhausted|locked/i.test(full)) throw new Error(`fal.ai says your account is out of credit: ${full.slice(0, 300)}`);
      throw new Error(`fal.ai failed: ${full.slice(0, 600)}`);
    }
  },
};
