import type { Adapter, Capability, OutputFile } from "./types";

/**
 * Generic adapter. POSTs multipart {image, options, capability} to <CAP>_ENDPOINT
 * and expects: { "files": [{ "name": "model.glb", "mime": "model/gltf-binary", "base64": "..." }] }
 */
export function httpAdapter(cap: Capability): Adapter {
  const prefix = cap.toUpperCase();
  return {
    id: "http",
    async run({ image, options, signal }) {
      const url = process.env[`${prefix}_ENDPOINT`];
      if (!url) throw new Error(`${prefix}_ENDPOINT is not set`);
      const form = new FormData();
      form.set("image", new Blob([new Uint8Array(image)], { type: "image/png" }), "input.png");
      form.set("options", JSON.stringify(options));
      form.set("capability", cap);
      const key = process.env[`${prefix}_API_KEY`];
      const res = await fetch(url, {
        method: "POST",
        body: form,
        headers: key ? { Authorization: `Bearer ${key}` } : {},
        signal,
      });
      if (!res.ok) throw new Error(`${cap} endpoint returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const json = (await res.json()) as { files?: { name: string; mime: string; base64: string }[] };
      if (!json.files?.length) throw new Error(`${cap} endpoint returned no files`);
      return json.files.map((f): OutputFile => ({ name: f.name, mime: f.mime, data: Buffer.from(f.base64, "base64") }));
    },
  };
}
