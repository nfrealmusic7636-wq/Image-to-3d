"use client";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GIFEncoder, quantize, applyPalette } from "gifenc";

const LIGHTS = {
  Studio: { env: 1, key: "#ffffff", fill: "#b8c4ff", power: 2, bg: "#18181b" },
  Sunset: { env: 0.45, key: "#ff9a4d", fill: "#6b4dff", power: 3.5, bg: "#241714" },
  Neon: { env: 0.2, key: "#22e5ff", fill: "#ff2bd6", power: 5, bg: "#0b0717" },
};
const MATERIALS = ["Original", "Clay", "Chrome", "Normals"] as const;
type Light = keyof typeof LIGHTS;
type Mat = (typeof MATERIALS)[number];

interface Ctx {
  renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls;
  key: THREE.DirectionalLight; fill: THREE.DirectionalLight;
  mesh?: THREE.Object3D; originals: Map<THREE.Mesh, THREE.Material | THREE.Material[]>; capturing: boolean;
}

export default function Viewer3D({ url }: { url: string }) {
  const host = useRef<HTMLDivElement>(null);
  const ctx = useRef<Ctx | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error" | "nowebgl">("loading");
  const [light, setLight] = useState<Light>("Studio");
  const [mat, setMat] = useState<Mat>("Original");
  const [wire, setWire] = useState(false);
  const [spin, setSpin] = useState(true);
  const [tris, setTris] = useState(0);
  const [gif, setGif] = useState<{ url?: string; progress?: number }>({});

  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch { setState("nowebgl"); return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, matchMedia("(pointer: coarse)").matches ? 1.5 : 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 100);
    camera.position.set(0, 0.25, 4);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    const key = new THREE.DirectionalLight(); key.position.set(3, 4, 5);
    const fill = new THREE.DirectionalLight(); fill.position.set(-4, 1, -3);
    scene.add(key, fill);
    const c: Ctx = { renderer, scene, camera, controls, key, fill, originals: new Map(), capturing: false };
    ctx.current = c;

    const resize = () => {
      if (c.capturing || !el.clientWidth) return;
      renderer.setSize(el.clientWidth, el.clientHeight);
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize); ro.observe(el); resize();
    let dead = false;
    new GLTFLoader().load(url, (g) => {
      if (dead) return;
      const box = new THREE.Box3().setFromObject(g.scene);
      const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
      const s = 2 / (Math.max(size.x, size.y, size.z) || 1);
      g.scene.position.sub(center);
      const pivot = new THREE.Group(); pivot.add(g.scene); pivot.scale.setScalar(s);
      let n = 0;
      g.scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          c.originals.set(o, o.material);
          n += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
        }
      });
      setTris(Math.round(n));
      c.mesh = pivot; scene.add(pivot); setState("ready");
    }, undefined, () => !dead && setState("error"));
    renderer.setAnimationLoop(() => { if (c.capturing) return; controls.update(); renderer.render(scene, camera); });
    return () => {
      dead = true; ro.disconnect(); renderer.setAnimationLoop(null); controls.dispose(); pmrem.dispose();
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); ctx.current = null;
    };
  }, [url]);

  useEffect(() => {
    const c = ctx.current; if (!c) return;
    const l = LIGHTS[light];
    c.scene.background = new THREE.Color(l.bg);
    c.scene.environmentIntensity = l.env;
    c.key.color.set(l.key); c.fill.color.set(l.fill);
    c.key.intensity = c.fill.intensity = l.power;
  }, [light, url]);

  useEffect(() => {
    const c = ctx.current; if (!c || state !== "ready") return;
    const made: THREE.Material[] = [];
    c.originals.forEach((orig, m) => {
      let next = orig;
      if (mat === "Clay") next = new THREE.MeshStandardMaterial({ color: "#c9b8a6", roughness: 0.95 });
      if (mat === "Chrome") next = new THREE.MeshStandardMaterial({ color: "#ffffff", metalness: 1, roughness: 0.12 });
      if (mat === "Normals") next = new THREE.MeshNormalMaterial();
      if (next !== orig) made.push(next as THREE.Material);
      m.material = next;
      for (const x of [next].flat()) (x as THREE.MeshStandardMaterial).wireframe = wire;
    });
    return () => made.forEach((m) => m.dispose());
  }, [mat, wire, state]);

  useEffect(() => {
    const c = ctx.current; if (!c) return;
    c.controls.autoRotate = spin; c.controls.autoRotateSpeed = 2.5;
  }, [spin, url]);

  useEffect(() => () => { if (gif.url) URL.revokeObjectURL(gif.url); }, [gif.url]);

  async function makeGif() {
    const c = ctx.current; if (!c?.mesh) return;
    const N = 36, S = 400, mesh = c.mesh;
    const ratio = c.renderer.getPixelRatio();
    c.capturing = true; setGif({ progress: 0 });
    const enc = GIFEncoder();
    const cv = document.createElement("canvas"); cv.width = cv.height = S;
    const g2 = cv.getContext("2d", { willReadFrequently: true })!;
    const cam = new THREE.PerspectiveCamera(38, 1, 0.01, 100);
    cam.position.set(0, 0.4, 4); cam.lookAt(0, 0, 0);
    try {
      c.renderer.setPixelRatio(1); c.renderer.setSize(S, S, false);
      for (let i = 0; i < N; i++) {
        if (ctx.current !== c) return;
        mesh.rotation.y = (i / N) * Math.PI * 2;
        c.renderer.render(c.scene, cam);
        g2.drawImage(c.renderer.domElement, 0, 0);
        const { data } = g2.getImageData(0, 0, S, S);
        const palette = quantize(data, 256);
        enc.writeFrame(applyPalette(data, palette), S, S, { palette, delay: 70 });
        setGif({ progress: Math.round(((i + 1) / N) * 100) });
        await new Promise((r) => setTimeout(r));
      }
      enc.finish();
      setGif({ url: URL.createObjectURL(new Blob([new Uint8Array(enc.bytes())], { type: "image/gif" })) });
    } catch {
      setGif({});
      alert("Couldn't create the GIF on this device.");
    } finally {
      mesh.rotation.y = 0;
      if (ctx.current === c) {
        c.renderer.setPixelRatio(ratio);
        const el = host.current!;
        c.renderer.setSize(el.clientWidth, el.clientHeight);
        c.capturing = false;
      }
    }
  }

  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-xs transition ${on ? "border-violet-400 bg-violet-500/20 text-white" : "border-zinc-700 text-zinc-400 hover:text-white"}`;
  return (
    <div className="space-y-3">
      <div className="relative h-[55svh] min-h-64 overflow-hidden rounded-2xl border border-zinc-800">
        <div ref={host} data-testid="viewer" className={`h-full w-full ${gif.progress !== undefined ? "opacity-30" : ""}`} />
        {state !== "ready" && (
          <p className="absolute inset-0 grid place-items-center p-8 text-center text-sm text-zinc-400">
            {state === "loading" ? "Loading model…" : state === "error" ? "Couldn't load this model." : "3D preview needs WebGL, which this browser doesn't have. Your downloads still work."}
          </p>
        )}
        {state === "ready" && <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/70 px-2 py-1 text-xs">{tris.toLocaleString()} triangles</span>}
      </div>
      {state === "ready" && <>
        <fieldset disabled={gif.progress !== undefined} className="space-y-2">
          <div className="flex flex-wrap items-center gap-2"><span className="w-16 text-xs text-zinc-500">Lighting</span>
            {(Object.keys(LIGHTS) as Light[]).map((k) => <button key={k} className={chip(k === light)} onClick={() => setLight(k)}>{k}</button>)}</div>
          <div className="flex flex-wrap items-center gap-2"><span className="w-16 text-xs text-zinc-500">Material</span>
            {MATERIALS.map((k) => <button key={k} className={chip(k === mat)} onClick={() => setMat(k)}>{k}</button>)}</div>
          <div className="flex flex-wrap items-center gap-2"><span className="w-16 text-xs text-zinc-500">View</span>
            <button className={chip(wire)} onClick={() => setWire(!wire)}>Wireframe</button>
            <button className={chip(spin)} onClick={() => setSpin(!spin)}>360° turntable</button>
            <button className={chip(false)} onClick={makeGif}>{gif.progress !== undefined ? `Rendering GIF ${gif.progress}%` : "Create GIF"}</button></div>
        </fieldset>
        {gif.url && (
          <div className="flex items-center gap-4 rounded-2xl border border-zinc-800 p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={gif.url} alt="Turntable preview" className="h-28 w-28 rounded-xl" />
            <a href={gif.url} download="turntable.gif" className="rounded-xl bg-violet-500 px-4 py-2 text-sm font-medium">Download GIF</a>
          </div>
        )}
      </>}
    </div>
  );
}
