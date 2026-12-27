/**
 * Paylaşılan prosedürel gürültü.
 *
 * Shader içinde hash tabanlı gürültü hesaplamak yerine 32³'lük tek bir 3B doku
 * örneklenir: oktav başına tek texture okuması (mobil/tümleşik GPU'da kat kat ucuz) ve
 * mipmap sayesinde uzaktaki gezegenlerde titreme (aliasing) olmaz.
 */
import {
  Data3DTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RedFormat,
  RepeatWrapping,
} from "three";

const SIZE = 32;
const MASK = SIZE - 1;

/** Deterministik 0..1 üreteç (mulberry32). */
export function createRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createNoiseField(seed = 7): Uint8Array<ArrayBuffer> {
  const random = createRandom(seed);
  const field = new Uint8Array(SIZE * SIZE * SIZE);
  for (let i = 0; i < field.length; i++) field[i] = Math.floor(random() * 256);
  return field;
}

/** CPU tarafı: nebula dokusunu yüklemede bir kez pişirmek için. 0..1 döner. */
export function sampleNoise(field: Uint8Array, x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fy = y - iy;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const x0 = ix & MASK;
  const x1 = (ix + 1) & MASK;
  const y0 = (iy & MASK) * SIZE;
  const y1 = ((iy + 1) & MASK) * SIZE;
  const z0 = (iz & MASK) * SIZE * SIZE;
  const z1 = ((iz + 1) & MASK) * SIZE * SIZE;
  const a = field[x0 + y0 + z0] * (1 - fx) + field[x1 + y0 + z0] * fx;
  const b = field[x0 + y1 + z0] * (1 - fx) + field[x1 + y1 + z0] * fx;
  const c = field[x0 + y0 + z1] * (1 - fx) + field[x1 + y0 + z1] * fx;
  const d = field[x0 + y1 + z1] * (1 - fx) + field[x1 + y1 + z1] * fx;
  return ((a * (1 - fy) + b * fy) * (1 - fz) + (c * (1 - fy) + d * fy) * fz) / 255;
}

export function createNoiseTexture(field: Uint8Array<ArrayBuffer>): Data3DTexture {
  const texture = new Data3DTexture(field, SIZE, SIZE, SIZE);
  texture.format = RedFormat;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** `OCTAVES` tanımı materyalin `defines` alanından gelir. */
export const NOISE_GLSL = /* glsl */ `
uniform sampler3D uNoise;

float noise(vec3 p) {
  // Koordinatı yumuşatmak, donanım filtresinin doğrusal kırıklarını gizler.
  vec3 i = floor(p);
  vec3 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return texture(uNoise, (i + f + 0.5) / 32.0).r;
}

/* Dallarin icinde guvenle cagrilabilir: mip duzeyi disaridan verilir, ortuk turev yok. */
float noiseLod(vec3 p, float lod) {
  vec3 i = floor(p);
  vec3 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return textureLod(uNoise, (i + f + 0.5) / 32.0, lod).r;
}

float fbm(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  float total = 0.0;
  for (int i = 0; i < OCTAVES; i++) {
    sum += amp * noise(p);
    total += amp;
    p = p * 2.03 + vec3(17.3, 5.1, 11.7);
    amp *= 0.5;
  }
  return sum / total;
}
`;
