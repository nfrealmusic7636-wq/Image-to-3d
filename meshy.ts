import type { Adapter } from "./types";

/**
 * Real image-to-3D through Meshy (https://docs.meshy.ai/en/api/image-to-3d): a full model with
 * sides and back, not an inflated outline. Needs MESHY_API_KEY from a paid Meshy plan.
 */
const FACES = { low: 10_000, medium: 30_000, high: 100_000 };
const POLL_MS = Number(process.env.MESHY_POLL_MS) || 5_000;

interface Task {
  status: "PENDING" | "IN_PROGRESS" | "SUCCEEDED" | "FAILED" | "CANCELED";
  progress?: number;
  model_urls?: { glb?: string };
  task_error?: { message?: string };
}

export const meshy: Adapter = {
  id: "meshy",
  async run({ image, options, signal, onProgress }) {
    const key = process.env.MESHY_API_KEY;
    if (!key) throw new Error("MESHY_API_KEY is not set");
    const url = `${process.env.MESHY_BASE_URL || "https://api.meshy.ai"}/openapi/v1/image-to-3d`;
    const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };

    const created = await fetch(url, {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify({
        image_url: `data:image/png;base64,${image.toString("base64")}`,
        should_texture: true,
        enable_pbr: false,
        should_remesh: true,
        topology: "triangle",
        target_polycount: FACES[options.detail],
        target_formats: ["glb"],
      }),
    });
    if (!created.ok) {
      const why = created.status === 401 ? "the API key was rejected"
        : created.status === 402 ? "your account needs a paid plan or more credits"
        : (await created.text()).slice(0, 300);
      throw new Error(`Meshy (${created.status}): ${why}`);
    }
    const { result: id } = (await created.json()) as { result: string };

    // The task is paid for once it exists, so a brief network or server hiccup must not abandon it.
    let failures = 0;
    for (;;) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      if (signal.aborted) throw new Error("Meshy took too long. Raise ADAPTER_TIMEOUT_MS and try again.");
      const res = await fetch(`${url}/${id}`, { headers, signal }).catch(() => null);
      if (!res?.ok) {
        if (++failures > 10) throw new Error(`Lost contact with Meshy${res ? ` (${res.status})` : ""}`);
        continue;
      }
      failures = 0;
      const task = (await res.json()) as Task;
      onProgress?.((task.progress ?? 0) / 100);
      if (task.status === "FAILED" || task.status === "CANCELED") throw new Error(task.task_error?.message || "Meshy could not build this model");
      if (task.status !== "SUCCEEDED") continue;
      if (!task.model_urls?.glb) throw new Error("Meshy returned no model");
      const glb = await fetch(task.model_urls.glb, { signal });
      if (!glb.ok) throw new Error(`Couldn't download the model (${glb.status})`);
      return [{ name: "model.glb", mime: "model/gltf-binary", data: Buffer.from(await glb.arrayBuffer()) }];
    }
  },
};
