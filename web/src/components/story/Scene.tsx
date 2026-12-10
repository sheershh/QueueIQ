"use client";

// The home page's 3D scene: the night globe, one light per county (rising into columns as the
// camera descends), and the 2017-2020 cohort as particles that split by outcome. Scroll progress
// arrives through a shared store; everything per-frame is mutated through refs, never React state.
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { rampColor } from "@/lib/geo";
import { C } from "@/lib/palette";
import type { Site } from "@/lib/types";
import { STOPS } from "./chapters";

export interface StoryStore {
  /** Progress the reader has scrolled to (0 to 1). */
  target: number;
  /** Progress the camera and text have caught up to (eased towards target by the page). */
  current: number;
  reduced: boolean;
  /** Called every frame with the busiest county's position on screen, in CSS pixels. */
  onLabel?: (x: number, y: number, inView: boolean) => void;
}

interface GlobeData {
  land: number[];
  borders: number[];
}
type CountyLight = [number, number, number, number]; // lon, lat, requests, withdrawn share

const DEG = Math.PI / 180;
const US = { lat: 38, lon: -97 };
// Rotate the globe so the centre of the US faces the camera (+Z) with north up.
const TILT = new THREE.Euler(US.lat * DEG, -US.lon * DEG, 0, "XYZ");

function onSphere(lat: number, lon: number, r = 1): THREE.Vector3 {
  const la = lat * DEG;
  const lo = lon * DEG;
  return new THREE.Vector3(r * Math.cos(la) * Math.sin(lo), r * Math.sin(la), r * Math.cos(la) * Math.cos(lo));
}
const world = (lat: number, lon: number, r = 1) => onSphere(lat, lon, r).applyEuler(TILT);

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
/** 0 before a, 1 after b, smooth in between. */
const ramp = (p: number, a: number, b: number) => smooth((p - a) / (b - a));

// ---------- camera path ----------

interface Key {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  up: THREE.Vector3;
}

function cameraKeys(portrait: boolean): Key[] {
  const Y = new THREE.Vector3(0, 1, 0);
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const glideCam = world(25.5, -103.5, 1.2);
  const glide = { pos: glideCam, target: world(35.5, -114, 1.03), up: glideCam.clone().normalize() };
  if (portrait) {
    // phones: text sits at the bottom, so the subject goes in the upper part of the frame
    return [
      { pos: v(0, 0.2, 6.5), target: v(0, -0.95, 0), up: Y },
      { pos: v(0, 0.35, 3.6), target: v(0, -0.12, 0.96), up: Y },
      glide,
      { pos: v(0, 0, 3.87), target: v(0, 0, 2.15), up: Y },
      { pos: v(0.35, 0.45, 6.2), target: v(0.1, -0.85, 0), up: Y },
      { pos: v(0, 0.2, 6.6), target: v(0, -0.95, 0), up: Y },
    ];
  }
  return [
    // orbit: the planet's limb low in the frame, space above (the reference's opening)
    { pos: v(0, -0.15, 2.55), target: v(0, 0.82, 0), up: Y },
    // descent: the covered US right of centre, room for the text on the left
    { pos: v(-0.22, 0.32, 2.25), target: v(-0.22, -0.02, 0.96), up: Y },
    // glide: low over northern Mexico, looking north-west across Arizona's columns
    glide,
    // cohort: pulled back into space, the projects to the right, the planet behind them
    { pos: v(0, 0.02, 3.3), target: v(0, 0, 2.15), up: Y },
    // model: the globe on the left, the text over space on the right
    { pos: v(0.75, 0.35, 3.0), target: v(0.75, 0.1, 0), up: Y },
    // check: back to the opening view, a little higher, to close the loop
    { pos: v(0, -0.2, 2.75), target: v(0, 0.86, 0), up: Y },
  ];
}

function CameraRig({ store, portrait }: { store: StoryStore; portrait: boolean }) {
  const camera = useThree((s) => s.camera);
  const path = useMemo(() => {
    const keys = cameraKeys(portrait);
    return {
      keys,
      pos: new THREE.CatmullRomCurve3(
        keys.map((k) => k.pos),
        false,
        "centripetal",
      ),
      target: new THREE.CatmullRomCurve3(
        keys.map((k) => k.target),
        false,
        "centripetal",
      ),
    };
  }, [portrait]);
  const tmp = useMemo(() => ({ t: new THREE.Vector3(), up: new THREE.Vector3() }), []);

  useFrame(() => {
    let p = store.current;
    if (store.reduced) {
      // reduced motion: jump between chapter stops instead of travelling
      p = STOPS.reduce((best, s) => (Math.abs(s - p) < Math.abs(best - p) ? s : best), 0);
    }
    // position along the path, easing into each stop so the text can be read
    const n = STOPS.length - 1;
    let i = 0;
    while (i < n - 1 && p > STOPS[i + 1]) i++;
    const local = clamp01((p - STOPS[i]) / (STOPS[i + 1] - STOPS[i]));
    const eased = local + (smooth(local) - local) * 0.75;
    const u = (i + eased) / n;
    camera.position.copy(path.pos.getPoint(u));
    path.target.getPoint(u, tmp.t);
    tmp.up.copy(path.keys[i].up).lerp(path.keys[i + 1].up, eased).normalize();
    camera.up.copy(tmp.up);
    camera.lookAt(tmp.t);
  });
  return null;
}

// ---------- shaders ----------

const dotVertex = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  uniform float uScale;
  uniform float uMax;
  varying vec3 vColor;
  void main() {
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uScale / -mv.z, 1.0, uMax);
    gl_Position = projectionMatrix * mv;
  }
`;
const dotFragment = /* glsl */ `
  uniform float uOpacity;
  uniform float uGlow;
  varying vec3 vColor;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float core = smoothstep(1.0, 0.55, d);
    float halo = exp(-d * d * 3.0) * uGlow;
    float a = max(core, halo) * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor * (core + halo), a);
  }
`;

const atmosphereVertex = /* glsl */ `
  varying vec3 vNormal;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const atmosphereFragment = /* glsl */ `
  uniform vec3 uCool;
  uniform vec3 uWarm;
  uniform float uInside;
  varying vec3 vNormal;
  void main() {
    // back faces: strongest just outside the planet's limb, zero at the atmosphere's outer edge
    float i = pow(clamp(-vNormal.z * 2.1, 0.0, 1.0), 2.2);
    float warm = smoothstep(-0.3, 0.9, dot(-vNormal, normalize(vec3(-0.55, 0.8, 0.0))));
    vec3 c = mix(uCool, uWarm, warm * 0.6 * uInside);
    gl_FragColor = vec4(c * i * mix(1.25, 0.32, uInside), 1.0);
  }
`;
const oceanVertex = atmosphereVertex;
const oceanFragment = /* glsl */ `
  uniform vec3 uBase;
  uniform vec3 uRim;
  varying vec3 vNormal;
  void main() {
    float rim = pow(1.0 - max(dot(vNormal, vec3(0.0, 0.0, 1.0)), 0.0), 3.0);
    gl_FragColor = vec4(uBase + uRim * rim * 0.55, 1.0);
  }
`;

// Point sizes are in device pixels: one shared scale follows the canvas height and pixel ratio.
const POINT_SCALE = { value: 300 };

function dotMaterial(maxSize: number, glow: number) {
  return new THREE.ShaderMaterial({
    vertexShader: dotVertex,
    fragmentShader: dotFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uScale: POINT_SCALE, uMax: { value: maxSize }, uOpacity: { value: 1 }, uGlow: { value: glow } },
  });
}

// ---------- globe ----------

function Globe({ data }: { data: GlobeData }) {
  const land = useMemo(() => {
    const n = data.land.length / 2;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const c = new THREE.Color("#2A3A57");
    for (let i = 0; i < n; i++) {
      onSphere(data.land[2 * i + 1], data.land[2 * i], 1.002).toArray(pos, 3 * i);
      c.toArray(col, 3 * i);
      size[i] = 0.018;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    return g;
  }, [data]);

  const borders = useMemo(() => {
    const b = data.borders;
    const pos = new Float32Array((b.length / 2) * 3);
    for (let i = 0; i < b.length / 2; i++) onSphere(b[2 * i + 1], b[2 * i], 1.0015).toArray(pos, 3 * i);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    return g;
  }, [data]);

  const landMat = useMemo(() => {
    const m = dotMaterial(5, 0);
    m.blending = THREE.NormalBlending;
    return m;
  }, []);

  return (
    <group>
      <mesh>
        <sphereGeometry args={[0.998, 96, 64]} />
        <shaderMaterial
          vertexShader={oceanVertex}
          fragmentShader={oceanFragment}
          uniforms={{ uBase: { value: new THREE.Color("#081226") }, uRim: { value: new THREE.Color("#3E7BD0") } }}
        />
      </mesh>
      <points geometry={land} material={landMat} />
      <lineSegments geometry={borders}>
        <lineBasicMaterial color="#33476A" transparent opacity={0.55} />
      </lineSegments>
    </group>
  );
}

function Atmosphere() {
  const material = useRef<THREE.ShaderMaterial>(null);
  const camera = useThree((st) => st.camera);
  useFrame(() => {
    // inside the atmosphere (the glide), the glow becomes a faint, warmer horizon haze
    if (material.current) material.current.uniforms.uInside.value = 1 - ramp(camera.position.length(), 1.1, 1.35);
  });
  return (
    <mesh scale={1.14}>
      <sphereGeometry args={[1, 64, 48]} />
      <shaderMaterial
        ref={material}
        vertexShader={atmosphereVertex}
        fragmentShader={atmosphereFragment}
        side={THREE.BackSide}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={{
          uCool: { value: new THREE.Color("#3D8BFF") },
          uWarm: { value: new THREE.Color("#FFB36B") },
          uInside: { value: 0 },
        }}
      />
    </mesh>
  );
}

// ---------- county lights and columns ----------

// Columns: darker at the foot, full colour at the top, the four sides lit differently.
const columnVertex = /* glsl */ `
  varying vec3 vColor;
  varying float vH;
  varying float vShade;
  void main() {
    #ifdef USE_INSTANCING_COLOR
      vColor = instanceColor;
    #else
      vColor = vec3(1.0);
    #endif
    vH = position.y;
    vShade = normal.y > 0.5 ? 1.0 : 0.76 + 0.16 * normal.x + 0.08 * normal.z;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;
const columnFragment = /* glsl */ `
  uniform float uDim;
  varying vec3 vColor;
  varying float vH;
  varying float vShade;
  void main() {
    float lift = 0.45 + 0.55 * smoothstep(0.0, 1.0, vH);
    gl_FragColor = vec4(vColor * lift * vShade * uDim, 1.0);
  }
`;

const COLUMN_MAX = 0.1; // globe radii, for the busiest county
const UP = new THREE.Vector3(0, 1, 0);
// Scratch objects for per-frame maths (frames run one at a time, so sharing them is safe).
const scratch = { q: new THREE.Quaternion(), s: new THREE.Vector3(), m: new THREE.Matrix4(), v: new THREE.Vector3() };
const COLUMN_WIDTH = 0.005;

function Counties({ lights, store }: { lights: CountyLight[]; store: StoryStore }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const glow = useRef<THREE.Points>(null);
  const last = useRef(-1);
  const max = Math.sqrt(lights[0]?.[2] ?? 1);

  const base = useMemo(
    () =>
      lights.map(([lon, lat, req, share]) => {
        const p = onSphere(lat, lon, 1.001);
        const color = new THREE.Color(rampColor(share));
        return { p, n: p.clone().normalize(), h: Math.sqrt(req) / max, color };
      }),
    [lights, max],
  );

  const box = useMemo(() => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), []);
  const glowGeom = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(base.length * 3);
    const col = new Float32Array(base.length * 3);
    const size = new Float32Array(base.length);
    base.forEach((b, i) => {
      b.p.toArray(pos, 3 * i);
      b.color.toArray(col, 3 * i);
      size[i] = 0.022 + 0.1 * b.h;
    });
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    return g;
  }, [base]);
  const glowMat = useMemo(() => dotMaterial(18, 0.9), []);
  const columnMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: columnVertex,
        fragmentShader: columnFragment,
        uniforms: { uDim: { value: 1 } },
      }),
    [],
  );

  useEffect(() => {
    const m = mesh.current;
    if (!m) return;
    base.forEach((b, i) => m.setColorAt(i, b.color));
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    (m.material as THREE.Material).needsUpdate = true;
  }, [base]);

  useFrame(() => {
    const p = store.current;
    // columns rise during the descent, stand through the glide and cohort, then settle lower
    const grow = ramp(p, 0.08, 0.34) * (1 - 0.55 * ramp(p, 0.62, 0.8));
    const m = mesh.current;
    const g = glow.current;
    if (!m || !g) return;
    if (Math.abs(grow - last.current) > 0.0005) {
      last.current = grow;
      const positions = g.geometry.attributes.position as THREE.BufferAttribute;
      base.forEach((b, i) => {
        const h = Math.max(0.0008, COLUMN_MAX * b.h * grow);
        scratch.q.setFromUnitVectors(UP, b.n);
        scratch.s.set(COLUMN_WIDTH, h, COLUMN_WIDTH);
        scratch.m.compose(b.p, scratch.q, scratch.s);
        m.setMatrixAt(i, scratch.m);
        scratch.v.copy(b.n).multiplyScalar(h).add(b.p);
        positions.setXYZ(i, scratch.v.x, scratch.v.y, scratch.v.z);
      });
      m.instanceMatrix.needsUpdate = true;
      positions.needsUpdate = true;
    }
    m.visible = grow > 0.01;
    // the US steps back behind the cohort's projects
    const dim = 1 - 0.75 * ramp(p, 0.48, 0.56) * (1 - ramp(p, 0.68, 0.76));
    (m.material as THREE.ShaderMaterial).uniforms.uDim.value = dim;
    // lights are brightest from orbit, dimmer once the columns carry the picture
    (g.material as THREE.ShaderMaterial).uniforms.uOpacity.value = (0.95 - 0.8 * grow) * dim;
  });

  return (
    <group>
      <instancedMesh ref={mesh} args={[box, columnMat, base.length]} frustumCulled={false} />
      <points ref={glow} geometry={glowGeom} material={glowMat} frustumCulled={false} />
    </group>
  );
}

// ---------- the 2017-2020 cohort ----------

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cohortVertex = /* glsl */ `
  attribute vec3 aEnd;
  attribute float aGroup;
  attribute float aDelay;
  uniform float uSplit;
  uniform float uScale;
  uniform vec3 uColors[3];
  uniform vec3 uStart;
  varying vec3 vColor;
  varying float vFade;
  void main() {
    float t = clamp((uSplit - aDelay) / 0.55, 0.0, 1.0);
    t = t * t * (3.0 - 2.0 * t);
    vec3 p = mix(position, aEnd, t);
    vColor = mix(uStart, uColors[int(aGroup)], t);
    vFade = aGroup < 0.5 ? 1.0 - 0.5 * t : 1.0;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = clamp(uScale / -mv.z, 1.5, 14.0) * (aGroup == 1.0 ? 1.0 + 0.3 * t : 1.0);
    gl_Position = projectionMatrix * mv;
  }
`;
const cohortFragment = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vFade;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = smoothstep(1.0, 0.6, d) * uOpacity * vFade;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

function Cohort({ counts, store, portrait }: { counts: Site["hero"]["counts"]; store: StoryStore; portrait: boolean }) {
  const ref = useRef<THREE.Points>(null);
  const { geometry, material } = useMemo(() => {
    const groups: number[] = [
      ...Array(counts.withdrawn).fill(0),
      ...Array(counts.operational).fill(1),
      ...Array(counts.waiting).fill(2),
    ];
    const rand = mulberry32(2017);
    for (let i = groups.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [groups[i], groups[j]] = [groups[j], groups[i]];
    }
    const n = groups.length;
    const cols = portrait ? 62 : 73;
    const rows = Math.ceil(n / cols);
    const width = 0.42;
    const gap = width / (cols - 1);
    const height = gap * (rows - 1);
    const cx = portrait ? 0 : 0.2;
    const cy = portrait ? 0.12 : 0;
    const z = 2.15;
    const start = new Float32Array(n * 3);
    const end = new Float32Array(n * 3);
    const group = new Float32Array(n);
    const delay = new Float32Array(n);
    let op = 0;
    for (let i = 0; i < n; i++) {
      const x = cx - width / 2 + (i % cols) * gap;
      const y = cy + height / 2 - Math.floor(i / cols) * gap;
      start.set([x, y, z], 3 * i);
      group[i] = groups[i];
      delay[i] = rand() * 0.45;
      if (groups[i] === 0) {
        // withdrawn: fall away towards the planet
        end.set([x + (rand() - 0.5) * 0.06, y - 0.12 - rand() * 0.35, z - 0.15 - rand() * 0.4], 3 * i);
      } else if (groups[i] === 1) {
        // running: lift into one connected line above the rest
        const k = op++;
        const lineX = cx - width / 2 + (k / Math.max(counts.operational - 1, 1)) * width;
        end.set([lineX, cy + height / 2 + 0.045, z + 0.01], 3 * i);
      } else {
        end.set([x, y, z], 3 * i); // still waiting: stays in line
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(start, 3));
    g.setAttribute("aEnd", new THREE.BufferAttribute(end, 3));
    g.setAttribute("aGroup", new THREE.BufferAttribute(group, 1));
    g.setAttribute("aDelay", new THREE.BufferAttribute(delay, 1));
    const m = new THREE.ShaderMaterial({
      vertexShader: cohortVertex,
      fragmentShader: cohortFragment,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uSplit: { value: 0 },
        uOpacity: { value: 0 },
        uScale: { value: 4 },
        uStart: { value: new THREE.Color("#C9D2DE") },
        uColors: {
          value: [new THREE.Color(C.withdrawn), new THREE.Color("#8CC4FF"), new THREE.Color("#7C8797")],
        },
      },
    });
    return { geometry: g, material: m };
  }, [counts, portrait]);

  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  useFrame(() => {
    const p = store.current;
    const pts = ref.current;
    if (!pts) return;
    const u = (pts.material as THREE.ShaderMaterial).uniforms;
    u.uOpacity.value = ramp(p, 0.5, 0.57) * (1 - ramp(p, 0.68, 0.74));
    u.uSplit.value = ramp(p, 0.57, 0.66) * 1.45;
    u.uScale.value = (size.height / 900) * 5.4 * dpr;
    pts.visible = u.uOpacity.value > 0.001;
  });
  return <points ref={ref} geometry={geometry} material={material} frustumCulled={false} />;
}

// ---------- stars ----------

function Stars() {
  const geometry = useMemo(() => {
    const rand = mulberry32(7);
    const n = 1600;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const size = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().multiplyScalar(30);
      v.toArray(pos, 3 * i);
      const b = 0.25 + rand() * 0.55;
      col.set([b, b, b * 1.08], 3 * i);
      size[i] = 0.12 + rand() * 0.1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    return g;
  }, []);
  const material = useMemo(() => dotMaterial(2.2, 0), []);
  return <points geometry={geometry} material={material} />;
}

// ---------- label projection (busiest county) ----------

function LabelTracker({ point, store }: { point: THREE.Vector3; store: StoryStore }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    v.copy(point).project(camera);
    const visible = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
    store.onLabel?.(((v.x + 1) / 2) * size.width, ((1 - v.y) / 2) * size.height, visible);
  });
  return null;
}

// ---------- scene ----------

function World({ site, store, portrait }: { site: Site; store: StoryStore; portrait: boolean }) {
  const [globe, setGlobe] = useState<GlobeData | null>(null);
  const [lights, setLights] = useState<CountyLight[] | null>(null);
  useEffect(() => {
    fetch("/data/globe.json").then((r) => r.json()).then(setGlobe, () => undefined);
    fetch("/data/county-points.json").then((r) => r.json()).then(setLights, () => undefined);
  }, []);

  const labelPoint = useMemo(() => {
    const top = lights?.[0];
    if (!top) return new THREE.Vector3(0, 0, 0);
    return world(top[1], top[0], 1.001 + COLUMN_MAX + 0.002);
  }, [lights]);

  const size = useThree((st) => st.size);
  const dpr = useThree((st) => st.viewport.dpr);
  useFrame(() => {
    POINT_SCALE.value = 300 * dpr * (size.height / 900);
  });

  return (
    <>
      <CameraRig store={store} portrait={portrait} />
      <Stars />
      <group rotation={TILT}>
        {globe && <Globe data={globe} />}
        {lights && <Counties lights={lights} store={store} />}
      </group>
      <Atmosphere />
      <Cohort counts={site.hero.counts} store={store} portrait={portrait} />
      <LabelTracker point={labelPoint} store={store} />
    </>
  );
}

export default function Scene({ site, store }: { site: Site; store: StoryStore }) {
  const [portrait, setPortrait] = useState(false);
  useEffect(() => {
    const check = () => setPortrait(window.innerWidth / window.innerHeight < 0.8);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);
  return (
    <Canvas
      dpr={[1, 1.75]}
      camera={{ fov: 35, near: 0.005, far: 100, position: [0, 0, 3] }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => gl.setClearColor(C.night)}
      aria-hidden
    >
      <World site={site} store={store} portrait={portrait} />
    </Canvas>
  );
}
