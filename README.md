# Image to 3D

Upload a PNG, JPG or WebP and get a 3D model, 2D assets and texture maps.

## Run it
Needs Node 20+.

```bash
npm install
npm run dev
```

Open http://localhost:3000 and click **Try a sample**. No API keys needed.

Production: `npm run build && npm start`.

## What's real and what's a demo

| Output | Out of the box | For production quality, plug in |
|---|---|---|
| 3D model (GLB, OBJ) | Textured relief extruded from the silhouette | TRELLIS, Hunyuan3D, Meshy, Tripo |
| Background removal | Color flood-fill, plain backgrounds only | rembg, BiRefNet |
| SVG trace | Real trace (imagetracerjs) | VTracer, Vectorizer.AI |
| Cutout / sticker | Real, depends on the alpha mask | |
| Pixel art / sprite | Real downscale + palette reduction | |
| Depth map | Heuristic (brightness + silhouette) | Depth Anything V2 |
| Normal map | Derived from the heuristic depth | A normal estimation model |
| PBR pack | Heuristic maps, metallic is flat black | A material estimation model |
| Turntable GIF | Real, rendered in the browser from the GLB | |

## Plug in an API or local model

1. `cp .env.example .env.local`
2. Set the capability to `http` and point it at your server:
   ```
   ADAPTER_MESH=http
   MESH_ENDPOINT=http://127.0.0.1:8000/generate
   MESH_API_KEY=optional
   ```
3. Restart. Your endpoint receives a `POST` with multipart fields `image` (PNG),
   `options` (JSON) and `capability`, plus `Authorization: Bearer <key>` if a key is set.
   It returns:
   ```json
   { "files": [{ "name": "model.glb", "mime": "model/gltf-binary", "base64": "..." }] }
   ```

Capabilities: `mesh`, `svg`, `cutout`, `pixel`, `depth`, `normal`, `pbr`. Each switches independently.

Vendors with their own request format (Meshy, Tripo, Replicate, etc.) need a small wrapper
endpoint, or a new adapter implementing `Adapter` from `src/lib/adapters/types.ts`,
registered in `registry.ts`. Background removal runs before the adapters, in `src/lib/prep.ts`.

## API
- `POST /api/jobs` multipart: `image`, `config` = `{"capabilities":["mesh"],"options":{}}` → `202` job
- `GET /api/jobs/:id` → status, progress, output files
- `GET /api/jobs/:id/files/:name` (`?download` to save)
- `GET /api/jobs/:id/zip` (`?only=mesh` for one capability)

## Before you deploy publicly
This is an MVP for a single long-running Node server:
- The queue is in memory (jobs are forgotten on restart) and files pile up in `.data/`.
  Move to Redis + S3, or at least add a cleanup job. It won't work as-is on serverless hosts like Vercel.
- There is no auth or rate limiting. Add both before connecting a paid API key,
  or strangers can spend your credits.
