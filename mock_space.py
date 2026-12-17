"""Local stand-in for a community TRELLIS Space: same endpoint names, parameters and
per-session state (the real one keeps the generated model server-side between calls)."""
import json, os, struct, sys, tempfile, time
import gradio as gr

VARIANT = os.environ.get("MOCK_VARIANT", "classic")  # classic | multi
QUOTA = os.environ.get("MOCK_QUOTA") == "1"
TMP = tempfile.mkdtemp()
CALLS = os.path.join(TMP, "calls.jsonl")

def log(name, **kw):
    with open(CALLS, "a") as f: f.write(json.dumps({"endpoint": name, **kw}) + "\n")

def cube_glb(path, size):
    s = size
    pos = [(-s,-s,-s),(s,-s,-s),(s,s,-s),(-s,s,-s),(-s,-s,s),(s,-s,s),(s,s,s),(-s,s,s)]
    idx = [0,1,2,0,2,3,4,6,5,4,7,6,0,4,5,0,5,1,1,5,6,1,6,2,2,6,7,2,7,3,3,7,4,3,4,0]
    pb = b"".join(struct.pack("<3f", *p) for p in pos); ib = struct.pack(f"<{len(idx)}H", *idx)
    ib += b"\0" * (-len(ib) % 4)
    j = {"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],
         "meshes":[{"primitives":[{"attributes":{"POSITION":0},"indices":1}]}],
         "accessors":[{"bufferView":0,"componentType":5126,"count":8,"type":"VEC3","min":[-s]*3,"max":[s]*3},
                      {"bufferView":1,"componentType":5123,"count":len(idx),"type":"SCALAR"}],
         "bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":len(pb),"target":34962},
                        {"buffer":0,"byteOffset":len(pb),"byteLength":len(ib),"target":34963}],
         "buffers":[{"byteLength":len(pb)+len(ib)}]}
    jb = json.dumps(j).encode(); jb += b" " * (-len(jb) % 4); bin_ = pb + ib
    total = 12 + 8 + len(jb) + 8 + len(bin_)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total))
        f.write(struct.pack("<I4s", len(jb), b"JSON") + jb)
        f.write(struct.pack("<I4s", len(bin_), b"BIN\0") + bin_)

def preprocess_image(image):
    log("/preprocess_image", has_image=image is not None)
    return image

def _gen(image, seed, randomize_seed, ss_guidance_strength, ss_sampling_steps, slat_guidance_strength, slat_sampling_steps, **extra):
    if QUOTA:
        raise gr.Error("You have exceeded your free GPU quota (60s requested vs. 0s left). Sign in or wait.")
    log("/image_to_3d", has_image=image is not None, args=dict(seed=seed, randomize_seed=randomize_seed, ss_guidance_strength=ss_guidance_strength,
        ss_sampling_steps=ss_sampling_steps, slat_guidance_strength=slat_guidance_strength, slat_sampling_steps=slat_sampling_steps, **extra))
    time.sleep(1)
    state = {"seed": 1, "when": time.time()}
    return state, "preview-ready"

def image_to_3d(image, seed, randomize_seed, ss_guidance_strength, ss_sampling_steps, slat_guidance_strength, slat_sampling_steps):
    return _gen(image, seed, randomize_seed, ss_guidance_strength, ss_sampling_steps, slat_guidance_strength, slat_sampling_steps)

def image_to_3d_multi(image, multiimages, is_multiimage, seed, randomize_seed, ss_guidance_strength, ss_sampling_steps, slat_guidance_strength, slat_sampling_steps, multiimage_algo):
    return _gen(image, seed, randomize_seed, ss_guidance_strength, ss_sampling_steps, slat_guidance_strength, slat_sampling_steps,
                is_multiimage=is_multiimage, multiimage_algo=multiimage_algo, n_multi=len(multiimages or []))

def extract_glb(state, mesh_simplify, texture_size):
    log("/extract_glb", mesh_simplify=mesh_simplify, texture_size=texture_size, has_state=bool(state))
    if not state: raise gr.Error("Generate a model first.")
    p = os.path.join(TMP, "sample.glb"); cube_glb(p, 0.5)
    return p, p

with gr.Blocks() as demo:
    img = gr.Image(type="pil", image_mode="RGBA", label="Image Prompt")
    seed = gr.Slider(0, 2**31-1, value=0, step=1)
    rnd = gr.Checkbox(True)
    ssg = gr.Slider(0.0, 10.0, value=7.5); sss = gr.Slider(1, 50, value=12, step=1)
    slg = gr.Slider(0.0, 10.0, value=3.0); sls = gr.Slider(1, 50, value=12, step=1)
    state = gr.State(); out_txt = gr.Textbox()
    simp = gr.Slider(0.9, 0.98, value=0.95, step=0.01); tex = gr.Slider(512, 2048, value=1024, step=512)
    glb_view = gr.File(); glb_dl = gr.File()
    b1, b2, b3 = gr.Button("pre"), gr.Button("gen"), gr.Button("glb")
    b1.click(preprocess_image, [img], [img], api_name="preprocess_image")
    ins, fn = [img, seed, rnd, ssg, sss, slg, sls], image_to_3d
    if VARIANT == "multi":
        multi = gr.Gallery(visible=False); is_multi = gr.Checkbox(False, visible=False)
        algo = gr.Radio(["stochastic", "multidiffusion"], value="stochastic")
        ins, fn = [img, multi, is_multi, seed, rnd, ssg, sss, slg, sls, algo], image_to_3d_multi
    b2.click(fn, ins, [state, out_txt], api_name="image_to_3d")
    b3.click(extract_glb, [state, simp, tex], [glb_view, glb_dl], api_name="extract_glb")

if __name__ == "__main__":
    print("CALLS_LOG=" + CALLS, flush=True)
    demo.launch(server_name="127.0.0.1", server_port=int(os.environ.get("PORT", 7861)))
