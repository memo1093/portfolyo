/**
 * Sonsuzdaki gökyüzü: pişirilmiş nebula (1 çizim), yıldız noktaları (1 çizim) ve
 * yalnızca ışık hızında görünen çizgiler (1 çizim).
 *
 * Materyaller bilerek `transparent: false`: three saydamları opaklardan SONRA çizer, bu
 * da derinlik testi kapalı gökyüzünü gezegenlerin üstüne boyardı. Opak listede küçük
 * renderOrder ile en önce çizilirler; AdditiveBlending bu listede de geçerlidir.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  Color,
  DataTexture,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearSRGBColorSpace,
  Mesh,
  Points,
  RepeatWrapping,
  ShaderMaterial,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from "three";
import { COLORS } from "../constants";
import type { ZoneId } from "../types";
import type { BuildContext, CreateStarfield, FrameState } from "./contracts";
import {
  STREAK_DEPTH,
  nebulaFragment,
  nebulaVertex,
  starFragment,
  starVertex,
  streakFragment,
  streakVertex,
} from "./starfield.glsl";
import { createNoiseField, createRandom, sampleNoise } from "./starfield.noise";

/** Galaksi düzleminin normali; yıldız yoğunluğu ve nebula aynı kuşağı izler. */
const BAND = new Vector3(0.36, 0.84, -0.41).normalize();

/** Shader'lar görüntü uzayında çalıştığı için hex değeri dönüştürülmeden okunur. */
const displayColor = (hex: number, gain = 1) =>
  new Color().setHex(hex, LinearSRGBColorSpace).multiplyScalar(gain);

const VIOLET = 0x7c3aed;
const CYAN = 0x0ea5e9;
const MAGENTA = 0xdb2777;

/** Bölge başına üç nebula katmanının rengi (yoğunluk dahil). */
const ZONE_TINTS: Record<ZoneId, readonly [Color, Color, Color]> = {
  solar: [displayColor(VIOLET, 0.5), displayColor(COLORS.ember, 0.2), displayColor(MAGENTA, 0.22)],
  constellations: [displayColor(CYAN, 0.42), displayColor(VIOLET, 0.42), displayColor(CYAN, 0.18)],
  wormholes: [displayColor(MAGENTA, 0.48), displayColor(VIOLET, 0.36), displayColor(COLORS.plasma, 0.24)],
};

interface Cluster {
  dir: Vector3;
  /** Açısal yarıçap (radyan). */
  size: number;
  /** Yıldız bütçesinin (`starCount`) oranı. */
  share: number;
  globular: boolean;
  tint: number;
}

const cluster = (
  azimuth: number,
  elevation: number,
  size: number,
  share: number,
  globular: boolean,
  tint: number,
): Cluster => {
  const a = (azimuth * Math.PI) / 180;
  const e = (elevation * Math.PI) / 180;
  const dir = new Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
  return { dir, size, share, globular, tint };
};

/** Ufka yakın ve çepeçevre dağıtılır: hangi yöne uçulursa uçulsun kadrajda bir küme olur. */
const CLUSTERS: readonly Cluster[] = [
  cluster(-128, 17, 0.105, 0.075, true, 0xffe6bf),
  cluster(38, 22, 0.09, 0.06, true, COLORS.ice),
  cluster(-20, -14, 0.12, 0.012, false, COLORS.ice),
  cluster(-72, 26, 0.1, 0.011, false, 0xc9b8ff),
  cluster(88, -10, 0.12, 0.012, false, 0xffd9a8),
  cluster(142, 24, 0.13, 0.013, false, COLORS.ice),
  cluster(-168, -18, 0.1, 0.01, false, 0xffffff),
];

const STAR_TINTS: ReadonlyArray<readonly [number, number]> = [
  [0.5, 0xffffff],
  [0.74, COLORS.ice],
  [0.88, 0xc9b8ff],
  [1, 0xffd9a8],
];

const pickTint = (v: number) =>
  displayColor((STAR_TINTS.find(([limit]) => v <= limit) ?? STAR_TINTS[0])[1]);

/** Nebula her karede hesaplanmaz: yüklemede bir kez küresel dokuya pişirilir. */
function bakeNebula(ctx: BuildContext): DataTexture {
  const width = ctx.quality.tier === "low" ? 256 : 384;
  const height = width / 2;
  const octaves = Math.max(2, Math.min(5, ctx.quality.noiseOctaves));
  const field = createNoiseField(19);
  const data = new Uint8Array(width * height * 4);

  const fbm = (x: number, y: number, z: number, count = octaves) => {
    let sum = 0;
    let amp = 0.5;
    let total = 0;
    for (let i = 0; i < count; i++) {
      sum += amp * sampleNoise(field, x, y, z);
      total += amp;
      x = x * 2.03 + 17.3;
      y = y * 2.03 + 5.1;
      z = z * 2.03 + 11.7;
      amp *= 0.5;
    }
    return sum / total;
  };
  const cloud = (v: number, lo: number, hi: number) => {
    const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    return t * t * (3 - 2 * t);
  };

  let o = 0;
  for (let j = 0; j < height; j++) {
    const lat = ((j + 0.5) / height - 0.5) * Math.PI;
    const y = Math.sin(lat);
    const c = Math.cos(lat);
    for (let i = 0; i < width; i++) {
      const lon = ((i + 0.5) / width - 0.5) * Math.PI * 2;
      const x = Math.cos(lon) * c;
      const z = Math.sin(lon) * c;
      const off = x * BAND.x + y * BAND.y + z * BAND.z;
      const band = Math.exp(-off * off * 9);
      const w = fbm(x * 1.6 + 3, y * 1.6 + 7, z * 1.6 + 1, 2) - 0.5;
      const a = fbm(x * 1.9 + w * 2.2, y * 1.9 + w * 2.2, z * 1.9 + 9);
      const b = fbm(x * 2.4 + 21 + w, y * 2.4 + 4, z * 2.4 + w * 2);
      const d = fbm(x * 3.6 + 40 + w * 1.5, y * 3.6 + 13, z * 3.6 + 30);
      data[o++] = 255 * cloud(a, 0.36, 0.78) * (0.55 + 0.45 * band);
      data[o++] = 255 * cloud(b, 0.4, 0.8) * (0.4 + 0.6 * band);
      data[o++] = 255 * cloud(d, 0.42, 0.8) * band;
      let haze = 0;
      for (const { dir, size, globular } of CLUSTERS) {
        const gap = 1 - (x * dir.x + y * dir.y + z * dir.z); // ≈ açı² / 2
        const s2 = size * size;
        haze += globular
          ? 0.62 * Math.exp((-gap * 9) / s2) + 0.2 * Math.exp((-gap * 1.6) / s2)
          : 0.15 * Math.exp((-gap * 2) / s2);
      }
      data[o++] = 255 * Math.min(1, haze);
    }
  }

  const texture = new DataTexture(data, width, height);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function buildStarGeometry(count: number): BufferGeometry {
  const random = createRandom(4242);
  // Dev sayısı kademeden bağımsıza yakındır: gökyüzünün karakterini onlar taşır.
  const giants = Math.round(70 + count * 0.012);
  const members = CLUSTERS.map((c) => Math.round(40 + count * c.share));
  const total = count + giants + members.reduce((a, b) => a + b, 0);
  const positions = new Float32Array(total * 3);
  const colors = new Float32Array(total * 3);
  const stars = new Float32Array(total * 4);
  const dir = new Vector3();
  const tint = new Color();
  let n = 0;

  const push = (color: Color, size: number, light: number, giant: number) => {
    dir.toArray(positions, n * 3);
    color.toArray(colors, n * 3);
    stars[n * 4] = size;
    stars[n * 4 + 1] = light;
    stars[n * 4 + 2] = random();
    stars[n * 4 + 3] = giant;
    n++;
  };
  const scatter = (bandShare: number) => {
    const y = random() * 2 - 1;
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    dir.set(Math.cos(a) * r, y, Math.sin(a) * r);
    if (random() >= bandShare) return false;
    // Yönü galaksi düzlemine doğru bastır; küçük bir kalınlık bırak.
    dir.addScaledVector(BAND, -dir.dot(BAND) * (0.82 + random() * 0.14)).normalize();
    return true;
  };

  for (let i = 0; i < count; i++) {
    const inBand = scatter(0.42);
    // Çoğu sönük, bir kısmı belirgin: gerçek gökyüzüne benzeyen güç dağılımı.
    const m = Math.pow(random(), inBand ? 6 : 4);
    push(pickTint(random()), 2 + m * 5.5 + random(), 0.34 + random() * 0.4 + m * 0.5, 0);
  }

  for (let i = 0; i < giants; i++) {
    scatter(0.3);
    const m = Math.pow(random(), 2.4);
    // Alt sınır 0.05: shader "dev" dalını w > 0.01 ile seçer.
    push(pickTint(random()), 22 + m * 62, 0.7 + m * 0.3, 0.05 + 0.95 * m);
  }

  const right = new Vector3();
  const up = new Vector3();
  CLUSTERS.forEach((c, ci) => {
    right.set(-c.dir.z, 0, c.dir.x).normalize();
    up.crossVectors(right, c.dir);
    tint.copy(displayColor(c.tint));
    for (let i = 0; i < members[ci]; i++) {
      const a = random() * Math.PI * 2;
      let r: number;
      if (c.globular) {
        // Plummer profili: merkezde yoğun, kenarda seyrelen küresel küme
        const u = 0.02 + random() * 0.93;
        r = c.size * 0.3 * Math.sqrt(u / (1 - u));
        if (r > c.size * 1.5) r = c.size * random();
      } else {
        r = c.size * Math.pow(random(), 0.75);
      }
      dir
        .copy(c.dir)
        .addScaledVector(right, Math.cos(a) * r)
        .addScaledVector(up, Math.sin(a) * r)
        .normalize();
      const color = random() < 0.6 ? tint : pickTint(random());
      if (c.globular) {
        const m = Math.pow(random(), 5);
        push(color, 1.7 + m * 4 + random() * 0.7, 0.4 + random() * 0.35 + m * 0.3, 0);
      } else if (i < 7) {
        // Açık kümeyi Ülker gibi birkaç parlak üye tanımlar.
        const m = random();
        push(color, 26 + m * 22, 0.85, 0.2 + m * 0.4);
      } else {
        push(color, 2.4 + Math.pow(random(), 2) * 5, 0.5 + random() * 0.4, 0);
      }
    }
  });

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("aColor", new BufferAttribute(colors, 3));
  geometry.setAttribute("aStar", new BufferAttribute(stars, 4));
  return geometry;
}

function buildStreakGeometry(count: number): InstancedBufferGeometry {
  const random = createRandom(977);
  const streaks = new Float32Array(count * 4);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    streaks[i * 4] = random() * Math.PI * 2;
    // Eksenin hemen çevresi boş kalır: gemi ve kaçış noktası okunur.
    streaks[i * 4 + 1] = 16 + Math.pow(random(), 1.4) * 330;
    streaks[i * 4 + 2] = random();
    streaks[i * 4 + 3] = random();
    pickTint(random()).toArray(colors, i * 3);
  }
  const geometry = new InstancedBufferGeometry();
  // x: kuyruk(0) → baş(1), y: çizginin iki kenarı
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute("aStreak", new InstancedBufferAttribute(streaks, 4));
  geometry.setAttribute("aColor", new InstancedBufferAttribute(colors, 3));
  geometry.instanceCount = count;
  return geometry;
}

export const createStarfield: CreateStarfield = (ctx) => {
  const { quality, reducedMotion, world } = ctx;
  const root = new Group();
  root.name = "starfield";

  const uTime = { value: 0 };
  const uWarp = { value: 0 };
  const uPixelRatio = { value: 1 };
  const uResolution = { value: new Vector2(1, 1) };

  const nebulaMap = bakeNebula(ctx);
  const initial = ZONE_TINTS[world.start.zone];
  const tints = [initial[0].clone(), initial[1].clone(), initial[2].clone()] as const;
  const nebulaGeometry = new BufferGeometry();
  nebulaGeometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
  );
  const nebulaMaterial = new ShaderMaterial({
    vertexShader: nebulaVertex,
    fragmentShader: nebulaFragment,
    uniforms: {
      uMap: { value: nebulaMap },
      uBase: { value: displayColor(COLORS.void) },
      uTintA: { value: tints[0] },
      uTintB: { value: tints[1] },
      uTintC: { value: tints[2] },
      uWarp,
    },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const nebula = new Mesh(nebulaGeometry, nebulaMaterial);
  nebula.renderOrder = -100;

  const starGeometry = buildStarGeometry(quality.starCount);
  const starMaterial = new ShaderMaterial({
    vertexShader: starVertex,
    fragmentShader: starFragment,
    uniforms: { uTime, uWarp, uPixelRatio, uTwinkle: { value: reducedMotion ? 0 : 0.42 } },
    blending: AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const stars = new Points(starGeometry, starMaterial);
  stars.renderOrder = -99;
  // Piksel oranı çalışırken değişebildiği için doğrudan renderer'dan okunur.
  stars.onBeforeRender = (renderer: WebGLRenderer) => {
    uPixelRatio.value = renderer.getPixelRatio();
    renderer.getDrawingBufferSize(uResolution.value);
  };

  const streakCount = Math.round(Math.min(1100, Math.max(320, quality.starCount * 0.2)));
  const streakGeometry = buildStreakGeometry(streakCount);
  const uTravel = { value: 0 };
  const uGain = { value: 0 };
  const streakMaterial = new ShaderMaterial({
    vertexShader: streakVertex,
    fragmentShader: streakFragment,
    uniforms: { uTravel, uWarp, uGain, uResolution, uPixelRatio },
    blending: AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const streaks = new Mesh(streakGeometry, streakMaterial);
  streaks.renderOrder = -98;

  for (const child of [nebula, stars, streaks]) {
    child.frustumCulled = false;
    root.add(child);
  }

  return {
    object: root,
    update(frame: FrameState) {
      // Solucan deliği tüneli bu eşikte ekranı opak kaplar: altına gökyüzü çizilmez.
      root.visible = frame.tunnel < 0.98;
      root.position.copy(frame.camera.position);
      uTime.value = frame.time;

      const warp = Math.min(1, Math.max(0, frame.warp));
      uWarp.value = warp;
      // Normal uçuşta çizgilerin maliyeti sıfırdır.
      streaks.visible = warp > 0.004;
      if (streaks.visible) {
        const speed = (reducedMotion ? 420 : 1500) * (0.08 + 0.92 * warp * warp);
        uTravel.value = (uTravel.value + (frame.dt * speed) / STREAK_DEPTH) % 1;
        uGain.value = Math.min(1, warp * 2.2) * (reducedMotion ? 0.5 : 1);
      }

      const target = ZONE_TINTS[frame.zone];
      const k = 1 - Math.exp(-frame.dt * 1.1);
      tints[0].lerp(target[0], k);
      tints[1].lerp(target[1], k);
      tints[2].lerp(target[2], k);
    },
    dispose() {
      nebulaGeometry.dispose();
      nebulaMaterial.dispose();
      nebulaMap.dispose();
      starGeometry.dispose();
      starMaterial.dispose();
      streakGeometry.dispose();
      streakMaterial.dispose();
    },
  };
};
