import { Client, handle_file } from "@gradio/client";
import type { Adapter } from "./types";

/**
 * Free image-to-3D through a community TRELLIS Space on Hugging Face (Gradio API).
 * TRELLIS_SPACE  "owner/name" of the Space, or a full URL (e.g. a local copy: http://127.0.0.1:7860)
 * HF_TOKEN       optional; a free account token gives a bigger ZeroGPU quota than anonymous use
 *
 * Parameter names differ a little between Space versions, so the adapter reads the Space's own
 * API description and only sends what that Space declares, filling the rest with its defaults.
 */
const QUALITY = {
  low: { steps: 8, simplify: 0.97, texture: 512 },
  medium: { steps: 12, simplify: 0.95, texture: 1024 },
  high: { steps: 16, simplify: 0.92, texture: 1024 }, // kept short so one request fits a free GPU slot
};

interface Param { parameter_name: string | null; component?: string; parameter_has_default?: boolean; parameter_default?: unknown }
type Endpoint = { parameters: Param[] };

/** Gradio returns files as {path,url} objects, sometimes nested in a list or tuple. */
function findFile(v: unknown): { url?: string; path?: string } | undefined {
  if (Array.isArray(v)) { for (const x of v) { const f = findFile(x); if (f) return f; } return; }
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (typeof o.url === "string" || typeof o.path === "string") return o as { url?: string; path?: string };
    for (const x of Object.values(o)) { const f = findFile(x); if (f) return f; }
  }
}

const friendly = (e: unknown) => {
  const msg = e instanceof Error ? e.message : typeof e === "object" && e ? String((e as { message?: unknown }).message ?? JSON.stringify(e)) : String(e);
  if (/quota|exceeded.*gpu|ZeroGPU/i.test(msg)) return "The free GPU quota is used up. Add an HF_TOKEN from a free account, or try again later.";
  if (/queue.*full|too many|busy/i.test(msg)) return "The TRELLIS Space is busy. Try again in a minute.";
  if (/paused|sleeping|runtime error|not found|404/i.test(msg)) return `The TRELLIS Space is not available (${msg.slice(0, 120)}).`;
  return msg.slice(0, 300);
};

export const trellis: Adapter = {
  id: "trellis",
  async run({ image, options, signal, onProgress }) {
    const space = process.env.TRELLIS_SPACE;
    if (!space) throw new Error("TRELLIS_SPACE is not set");
    const token = process.env.HF_TOKEN as `hf_${string}` | undefined;
    const q = QUALITY[options.detail];

    // One client = one session. The Space keeps the generated model server-side between calls.
    let client: Client;
    try { client = await Client.connect(space, token ? { token } : {}); }
    catch (e) { throw new Error(`Could not reach the TRELLIS Space "${space}": ${friendly(e)}`); }

    const eps = (await client.view_api()).named_endpoints as unknown as Record<string, Endpoint>;
    const names = Object.keys(eps);
    const has = (ps: Param[], ...keys: string[]) => keys.every((k) => ps.some((p) => p.parameter_name === k));
    // Prefer the usual endpoint name, but fall back to matching by parameters: ZeroGPU wrappers and
    // forks sometimes expose the same steps under other names.
    const pick = (preferred: string, match: (ps: Param[]) => boolean) =>
      eps[preferred] ? preferred : names.find((n) => match(eps[n].parameters));
    const startName = names.find((n) => /(^|\/)start_session(_\d+)?$/.test(n));
    const preName = pick("/preprocess_image", () => false);
    const genName = pick("/image_to_3d", (ps) => has(ps, "ss_sampling_steps", "slat_sampling_steps"));
    const glbName = pick("/extract_glb", (ps) => has(ps, "mesh_simplify", "texture_size"));
    if (!genName || !glbName) {
      throw new Error(
        `"${space}" does not look like a TRELLIS Space (no generate / GLB steps). It offers: ${names.slice(0, 12).join(", ") || "no named endpoints"}.`,
      );
    }
    const need = (name: string) => eps[name].parameters;

    const file = handle_file(new Blob([new Uint8Array(image)], { type: "image/png" }));

    /** Build named arguments: ours where the Space has that parameter, its own defaults elsewhere. */
    const args = (label: string, params: Param[], ours: Record<string, unknown>) => {
      const out: Record<string, unknown> = {};
      for (const p of params) {
        // Hidden session state (gr.State) is listed without a name; the server fills it in itself.
        if (p.component === "state" || !p.parameter_name) continue;
        const key = p.parameter_name;
        if (key in ours) out[key] = ours[key];
        else if (p.parameter_has_default) out[key] = p.parameter_default;
        else if (p.component === "image" || /^image$/i.test(key)) out[key] = file; // any required picture input
        else if (p.component === "gallery") out[key] = [];
        else throw new Error(`The Space's "${label}" step needs a "${key}" value (${p.component ?? "unknown type"}) this site does not know how to fill.`);
      }
      return out;
    };

    // predict() rejects with the Space's own message (quota, queue full, ...); submit()'s event loop
    // can end silently on errors in some client versions, so it is not used here.
    const tooSlow = () => new Error("TRELLIS took too long. Raise ADAPTER_TIMEOUT_MS and try again.");
    const call = (name: string, data: Record<string, unknown>) => {
      let onAbort = () => {};
      const aborted = new Promise<never>((_, reject) => {
        onAbort = () => reject(tooSlow());
        if (signal.aborted) onAbort(); else signal.addEventListener("abort", onAbort, { once: true });
      });
      aborted.catch(() => {});
      const work = client.predict(name, data).then((r) => (r as { data: unknown }).data);
      work.catch(() => {});
      return Promise.race([work, aborted]).finally(() => signal.removeEventListener("abort", onAbort));
    };

    // Setup steps are optional: if one fails, carry on and let the real step report any real problem.
    const soft = async <T,>(f: () => Promise<T>): Promise<T | undefined> => {
      try { return await f(); } catch (e) { if (signal.aborted) throw e; return undefined; }
    };

    try {
      let img: unknown = file;

      // 0. Open the session. The Space makes its per-session working folder here; a browser does this
      //    on page load, so an API client has to do it by hand.
      if (startName) await soft(() => call(startName, args(startName, need(startName), {})));

      // 1. Optional preprocess step (some Spaces need it to set up the session).
      if (preName) {
        const pre = (await soft(() => call(preName, args(preName, need(preName), { image: file })))) as unknown[] | undefined;
        if (pre?.[0]) img = pre[0];
      }
      onProgress?.(0.1);

      // 2. Generate (the slow, GPU-heavy step).
      await call(genName, args(genName, need(genName), {
        image: img,
        seed: 0,
        randomize_seed: false,
        ss_sampling_steps: q.steps,
        slat_sampling_steps: q.steps,
        is_multiimage: false,
        multiimages: [],
      }));
      onProgress?.(0.75);

      // 3. Extract the textured GLB.
      const out = await call(glbName, args(glbName, need(glbName), { mesh_simplify: q.simplify, texture_size: q.texture }));
      const f = findFile(out);
      const url = f?.url || (f?.path ? `${client.config?.root}/gradio_api/file=${f.path}` : undefined);
      if (!url) throw new Error("The Space returned no GLB file");
      onProgress?.(0.9);

      const res = await fetch(url, { signal, headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error(`Couldn't download the model (${res.status})`);
      const data = Buffer.from(await res.arrayBuffer());
      if (data.subarray(0, 4).toString("latin1") !== "glTF") throw new Error("The Space returned something that is not a GLB file");
      return [{ name: "model.glb", mime: "model/gltf-binary", data }];
    } catch (e) {
      throw new Error(friendly(e));
    } finally {
      // close() aborts the client's event stream, which can surface as an unhandled AbortError
      // moments later. Swallow only that, briefly, so it cannot take the server down.
      const swallow = (r: unknown) => { if ((r as Error)?.name !== "AbortError") console.error(r); };
      process.on("unhandledRejection", swallow);
      try { client.close?.(); } catch { /* already closed */ }
      setTimeout(() => process.off("unhandledRejection", swallow), 3000).unref();
    }
  },
};
