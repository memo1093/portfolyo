/**
 * Güneş sistemi: güneş, gezegenler + arşiv, haleler, halkalar, yörünge izleri, istasyon.
 *
 * Toplam 7 çizim çağrısı. Aynı türden gövdeler tek örneklenmiş (instanced) ağda toplanır;
 * varyant farkları örnek özniteliklerinden gelir, böylece tek gezegen shader'ı derlenir.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LineSegments,
  Mesh,
  RingGeometry,
  ShaderMaterial,
  Sphere,
  Vector3,
} from "three";
import type { PlanetVariant } from "@/data/profile";
import { COLORS } from "../constants";
import type { ArchiveBody, BeaconBody, PlanetBody, SunBody } from "../types";
import type { CreateSolarSystem, FrameState } from "./contracts";
import {
  RING_INNER,
  RING_OUTER,
  haloFragment,
  haloVertex,
  orbitFragment,
  orbitVertex,
  planetFragment,
  planetVertex,
  ringFragment,
  ringVertex,
  sunFragment,
  sunVertex,
} from "./solar.glsl";
import { SIGNAL_HEIGHT, createStation } from "./solar.station";
import { createNoiseField, createNoiseTexture } from "./starfield.noise";

type Globe = PlanetBody | ArchiveBody;

interface Look {
  index: number;
  hi: number;
  mid: number;
  lo: number;
  /** yatay frekans, dikey frekans, bükülme, bulut */
  shape: readonly [number, number, number, number];
  /** Dönüş hızı (rad/sn). */
  spin: number;
}

/** Renkler components/ui/Planet.tsx paletleriyle aynıdır. */
const LOOKS: Record<PlanetVariant | "archive", Look> = {
  ember: { index: 0, hi: 0xffd29b, mid: 0xf97316, lo: 0x7c2d12, shape: [2.6, 2.6, 0.55, 0], spin: 0.011 },
  ocean: { index: 1, hi: 0xa5e8ff, mid: 0x0ea5e9, lo: 0x0c2f6b, shape: [1.8, 1.8, 0.45, 0.9], spin: 0.012 },
  violet: { index: 2, hi: 0xe3d4ff, mid: 0x8b5cf6, lo: 0x2e1065, shape: [1.1, 6.5, 0.5, 0], spin: 0.018 },
  ice: { index: 3, hi: 0xffffff, mid: 0x93c5fd, lo: 0x1e3a8a, shape: [2.2, 2.2, 0.8, 0.12], spin: 0.009 },
  jade: { index: 4, hi: 0xc8ffe6, mid: 0x10b981, lo: 0x064e3b, shape: [2.3, 2.3, 0.5, 0.42], spin: 0.011 },
  gold: { index: 5, hi: 0xfff3b0, mid: 0xeab308, lo: 0x713f12, shape: [1.3, 4.2, 0.7, 0.25], spin: 0.015 },
  archive: { index: 6, hi: 0xe8d6b3, mid: 0xa88a62, lo: 0x4a3826, shape: [1.9, 2.3, 0.4, 0.3], spin: 0.006 },
};

const ORBIT_SEGMENTS = 256;

/** Tohumdan türetilen, y eksenine yakın dönüş ekseni; halka da buna diktir. */
function axisOf(body: Globe): Vector3 {
  const angle = body.seed * Math.PI * 2;
  const tilt = body.kind === "planet" && body.ring ? 0.42 : 0.1 + body.seed * 0.22;
  return new Vector3(Math.sin(tilt) * Math.cos(angle), Math.cos(tilt), Math.sin(tilt) * Math.sin(angle));
}

/**
 * Kameraya bakan küre yaması: x/y birim çember, z 0 (merkez) → 1 (ufuk). Köşe shader'ı
 * bunu kürenin görünen kapağına sarar; bu yüzden düz bir disk gibi kurulur.
 */
function buildPatch(segments: number, rings: number): BufferGeometry {
  const positions = new Float32Array((segments + 1) * (rings + 1) * 3);
  const index: number[] = [];
  let v = 0;
  for (let r = 0; r <= rings; r++) {
    for (let s = 0; s <= segments; s++) {
      const angle = ((s % segments) / segments) * Math.PI * 2;
      positions[v++] = Math.cos(angle);
      positions[v++] = Math.sin(angle);
      positions[v++] = r / rings;
      if (r === rings || s === segments) continue;
      const a = r * (segments + 1) + s;
      const b = a + segments + 1;
      if (r > 0) index.push(a, b + 1, a + 1);
      index.push(a, b, b + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.boundingSphere = new Sphere(new Vector3(), 1);
  return geometry;
}

/** Örnek başına değerleri toplayan küçük yardımcı. */
function setInstanced(geometry: InstancedBufferGeometry, name: string, size: number, rows: number[][]) {
  geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(rows.flat()), size));
}

export const createSolarSystem: CreateSolarSystem = (ctx) => {
  const { world, quality, reducedMotion } = ctx;
  const bodies = world.bodies.filter((b) => b.zone === "solar");
  const suns = bodies.filter((b): b is SunBody => b.kind === "sun");
  const globes = bodies.filter((b): b is Globe => b.kind === "planet" || b.kind === "archive");
  const ringed = globes.filter((b): b is PlanetBody => b.kind === "planet" && b.ring);
  const beacons = bodies.filter((b): b is BeaconBody => b.kind === "beacon");

  const root = new Group();
  root.name = "solarSystem";
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const uTime = { value: 0 };
  const uPulse = { value: 1 };
  const uOrbitFade = { value: 1 };
  const uNoise = { value: track(createNoiseTexture(createNoiseField())) };
  const rgb = (hex: number) => new Color(hex).toArray();

  // Arka yüz çizilmediğinden aynı üçgen bütçesiyle ufuk iki kat sık dilimlenir.
  const sphere = track(buildPatch(quality.sphereSegments * 2, Math.round(quality.sphereSegments / 4)));
  const defines: Record<string, number> = { OCTAVES: Math.max(2, Math.round(quality.noiseOctaves)) };
  // Yakın plan dokusu: 1 = iki okuma, 2 = üç okuma + güneşe göre kabartma.
  if (quality.tier !== "low") defines.FINE = quality.tier === "high" ? 2 : 1;

  /* Güneş */
  const sunMaterial = track(
    new ShaderMaterial({
      vertexShader: sunVertex,
      fragmentShader: sunFragment,
      defines: { ...defines },
      uniforms: {
        uTime,
        uNoise,
        uHot: { value: new Color(0xfff3cf) },
        uMain: { value: new Color(COLORS.sun).lerp(new Color(COLORS.ember), 0.35) },
        uDeep: { value: new Color(0xe8480a) },
      },
    }),
  );
  for (const sun of suns) {
    const mesh = new Mesh(sphere, sunMaterial);
    mesh.position.fromArray(sun.position);
    mesh.scale.setScalar(sun.radius);
    root.add(mesh);
  }

  /* Gezegenler + arşiv */
  if (globes.length > 0) {
    const looks = globes.map((b) => LOOKS[b.kind === "archive" ? "archive" : b.variant]);
    const geometry = track(new InstancedBufferGeometry());
    geometry.setIndex(sphere.getIndex());
    geometry.setAttribute("position", sphere.getAttribute("position"));
    setInstanced(geometry, "aCenter", 4, globes.map((b) => [...b.position, b.radius]));
    setInstanced(geometry, "aAxis", 4, globes.map((b, i) => [...axisOf(b).toArray(), looks[i].spin]));
    setInstanced(geometry, "aHi", 3, looks.map((l) => rgb(l.hi)));
    setInstanced(geometry, "aMid", 3, looks.map((l) => rgb(l.mid)));
    setInstanced(geometry, "aLo", 3, looks.map((l) => rgb(l.lo)));
    setInstanced(geometry, "aRim", 3, globes.map((b) => rgb(b.color)));
    setInstanced(geometry, "aShape", 4, looks.map((l) => [...l.shape]));
    setInstanced(
      geometry,
      "aInfo",
      3,
      globes.map((b, i) => [looks[i].index, b.seed, b.kind === "planet" && b.ring ? 1 : 0]),
    );
    geometry.instanceCount = globes.length;

    // Telefonda oyuncu en çok ekranı dolduran bir gezegenin yanında durur: LITE bükülme ve
    // bulutu tek okumaya indirir; ikinci bir fbm isteyen kabartma dokunmatikte atlanır.
    const planetDefines = { ...defines };
    if (quality.tier === "low") planetDefines.LITE = 1;
    if (quality.tier === "high" || (quality.tier === "medium" && !quality.touch)) planetDefines.RELIEF = 1;
    const material = track(
      new ShaderMaterial({
        vertexShader: planetVertex,
        fragmentShader: planetFragment,
        defines: planetDefines,
        uniforms: { uTime, uNoise },
      }),
    );
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false; // sınır küresi örnek konumlarını bilmez
    root.add(mesh);
  }

  /* Haleler: korona, atmosferler ve istasyon sinyali tek ağda */
  const halos: Array<{ center: number[]; color: number; info: number[] }> = [
    ...suns.map((b) => ({ center: [...b.position, b.radius], color: COLORS.ember, info: [1, 4.2] })),
    ...globes.map((b) => ({ center: [...b.position, b.radius], color: b.color, info: [0, 0] })),
    ...beacons.map((b) => ({
      center: [b.position[0], b.position[1] + b.radius * SIGNAL_HEIGHT, b.position[2], b.radius * 0.07],
      color: b.color,
      info: [2, 9],
    })),
  ];
  const haloGeometry = track(new InstancedBufferGeometry());
  haloGeometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
  );
  haloGeometry.setIndex([0, 1, 2, 0, 2, 3]);
  setInstanced(haloGeometry, "aCenter", 4, halos.map((h) => h.center));
  setInstanced(haloGeometry, "aColor", 3, halos.map((h) => rgb(h.color)));
  setInstanced(haloGeometry, "aHalo", 2, halos.map((h) => h.info));
  haloGeometry.instanceCount = halos.length;
  const haloMaterial = track(
    new ShaderMaterial({
      vertexShader: haloVertex,
      fragmentShader: haloFragment,
      uniforms: { uTime, uPulse, uNoise },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  const haloMesh = new Mesh(haloGeometry, haloMaterial);
  haloMesh.frustumCulled = false;
  // Negatif sıra: geminin alevi gibi diğer saydamlar bunların üstüne çizilir.
  haloMesh.renderOrder = -2;
  root.add(haloMesh);

  /* Halkalar */
  if (ringed.length > 0) {
    const flat = new RingGeometry(RING_INNER, RING_OUTER, quality.tier === "low" ? 72 : 144, 1);
    const geometry = track(new InstancedBufferGeometry());
    geometry.setIndex(flat.getIndex());
    geometry.setAttribute("position", flat.getAttribute("position"));
    setInstanced(geometry, "aCenter", 4, ringed.map((b) => [...b.position, b.radius]));
    setInstanced(geometry, "aAxis", 3, ringed.map((b) => axisOf(b).toArray()));
    setInstanced(geometry, "aColor", 3, ringed.map((b) => rgb(b.color)));
    setInstanced(geometry, "aSeed", 1, ringed.map((b) => [b.seed]));
    geometry.instanceCount = ringed.length;
    const material = track(
      new ShaderMaterial({
        vertexShader: ringVertex,
        fragmentShader: ringFragment,
        defines: { ...defines },
        uniforms: { uNoise },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
      }),
    );
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    root.add(mesh);
  }

  /* Yörünge izleri: gezegenin ardından sönen kuyruk; toplamalı olduğu için siyah = görünmez */
  if (globes.length > 0) {
    const total = globes.length * ORBIT_SEGMENTS * 2;
    const positions = new Float32Array(total * 3);
    const colors = new Float32Array(total * 3);
    const normals = new Float32Array(total * 3);
    const normal = new Vector3();
    const toBody = new Vector3();
    const side = new Vector3();
    const point = new Vector3();
    const tint = new Color();
    let v = 0;
    for (const body of globes) {
      // Gezegenler ekliptiğin biraz üstünde/altında: daire, tam merkezlerinden geçecek kadar eğilir.
      toBody.fromArray(body.position);
      const radius = toBody.length();
      toBody.normalize();
      side.set(-toBody.z, 0, toBody.x).normalize();
      normal.crossVectors(toBody, side);
      for (let i = 0; i < ORBIT_SEGMENTS; i++) {
        for (let e = 0; e < 2; e++) {
          const t = (i + e) / ORBIT_SEGMENTS;
          const angle = t * Math.PI * 2;
          point
            .copy(toBody)
            .multiplyScalar(Math.cos(angle) * radius)
            .addScaledVector(side, -Math.sin(angle) * radius);
          point.toArray(positions, v * 3);
          // Çizgi gezegenin içinden/atmosferinden değil, biraz açığından başlar.
          const gap = 2 * radius * Math.sin(angle / 2);
          const clear = Math.min(1, Math.max(0, gap / body.radius - 1.4) / 1.6);
          tint.set(body.color).multiplyScalar(clear * (0.12 + 0.6 * Math.pow(1 - t, 2)));
          tint.toArray(colors, v * 3);
          normal.toArray(normals, v * 3);
          v++;
        }
      }
    }
    const geometry = track(new BufferGeometry());
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setAttribute("aColor", new BufferAttribute(colors, 3));
    geometry.setAttribute("aNormal", new BufferAttribute(normals, 3));
    const material = track(
      new ShaderMaterial({
        vertexShader: orbitVertex,
        fragmentShader: orbitFragment,
        uniforms: { uFade: uOrbitFade },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    );
    const lines = new LineSegments(geometry, material);
    lines.renderOrder = -3;
    root.add(lines);
  }

  /* İletişim istasyonu */
  const stations = beacons.map((b) => {
    const station = track(createStation(b.radius));
    station.object.position.fromArray(b.position);
    root.add(station.object);
    return station.object;
  });

  return {
    object: root,
    update(frame: FrameState) {
      // Güneş uzak düzlemin ötesine geçince tüm sistem görünmez sayılır (merkez orijinde).
      const visible = frame.zone === "solar" || frame.camera.position.length() < frame.camera.far;
      root.visible = visible;
      if (!visible) return;

      uTime.value = frame.time;

      // Bir gezegenin yanındayken manzara onundur: yörünge izleri yaklaştıkça silinir.
      const eye = frame.camera.position;
      let nearest = Infinity;
      for (const { position, radius } of globes) {
        const gap = Math.hypot(eye.x - position[0], eye.y - position[1], eye.z - position[2]);
        nearest = Math.min(nearest, gap / radius);
      }
      const open = Math.min(1, Math.max(0, (nearest - 3.2) / 3.6));
      uOrbitFade.value = open * open * (3 - 2 * open);
      if (reducedMotion) {
        uPulse.value = 0.7 + 0.12 * Math.sin(frame.time * 0.9);
      } else {
        // Çift vuruşlu deniz feneri ritmi
        const beat = (frame.time * 0.55) % 1;
        const a = Math.max(0, 1 - Math.abs(beat - 0.12) * 11);
        const b = Math.max(0, 1 - Math.abs(beat - 0.32) * 11);
        uPulse.value = 0.22 + 0.78 * Math.max(a, b * 0.7);
      }
      for (const station of stations) station.rotation.y = frame.time * 0.035;
    },
    dispose() {
      for (const item of disposables) item.dispose();
    },
  };
};
