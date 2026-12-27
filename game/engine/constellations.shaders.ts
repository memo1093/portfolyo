/**
 * Takımyıldızı shader'ları. `GROUP_COUNT`, `NOISE_OCTAVES`, `STAR_EXTENT` malzemenin `defines`
 * alanından gelir. Konumlar bölge merkezine göredir ve doğrudan görüş uzayına çevrilir:
 * mutlak dünya koordinatı (±75 000) float32'de titrer, shader'a hiç girmez.
 */
import { ribbonVertexChunk } from "./wormholes.ribbon";

/** Grup parlaklığı (0..1) tepe noktası shader'ında dizinden okunur; parça shader'ında dizin aranmaz. */
const groupUniforms = /* glsl */ `
uniform float uBoost[GROUP_COUNT];
uniform float uTime;
uniform float uFade;
`;

/* ------------------------------ yetenek yıldızları ----------------------------- */

export const starVertex = /* glsl */ `
${groupUniforms}
uniform float uBufferHeight;
uniform float uTwinkle;
/** x: grup · y: 0..1 faz */
attribute vec2 aStar;
varying vec2 vP;
varying vec3 vColor;
varying float vIntensity;
varying float vCover;
varying float vPhase;
varying float vDetail;

void main() {
  vec4 mv = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
  float radius = length(instanceMatrix[0].xyz);
  float depth = -mv.z;
  float boost = uBoost[int(aStar.x + 0.5)];
  float pixel = 2.0 * max(depth, 1.0) / (projectionMatrix[1][1] * uBufferHeight);

  // Çekirdek ekranda birkaç pikselin altına inmez: uzaktan da yıldız olarak okunur.
  float shown = max(radius, pixel * uBufferHeight * 0.0042);
  mv.xy += position.xy * shown * STAR_EXTENT;
  gl_Position = projectionMatrix * mv;

  vP = position.xy * STAR_EXTENT;
  vPhase = aStar.y;
  vColor = instanceColor;
  float twinkle = 1.0 + uTwinkle * sin(uTime * (1.1 + fract(aStar.y * 7.3)) + aStar.y * 6.2831853);
  vIntensity = (0.85 + 0.35 * boost) * twinkle;
  // Katı değildir; kamera yıldızın içine girerken yüzey aniden kesilmesin.
  vCover = uFade * smoothstep(radius * 0.35, radius * 1.5, depth);
  vDetail = smoothstep(6.0, 24.0, shown / pixel);
}
`;

/** Çıktı önçarpımlıdır: çekirdek arkasını örter (alfa 1), korona yalnızca ışık ekler (alfa 0). */
export const starFragment = /* glsl */ `
uniform float uTime;
varying vec2 vP;
varying vec3 vColor;
varying float vIntensity;
varying float vCover;
varying float vPhase;
varying float vDetail;

float hash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z
  );
}

void main() {
  float r = length(vP); // çekirdek yarıçapı = 1
  if (r > STAR_EXTENT) discard;

  float edge = 1.0 - r / STAR_EXTENT;
  float outside = max(r - 1.0, 0.0);
  float a = atan(vP.y, vP.x);

  // Korona: yakın ve sıcak iç hale + geniş, düzensiz ışınlı dış hale.
  float streamers = 0.75 + 0.25 * sin(a * 7.0 + vPhase * 40.0 + uTime * 0.21)
    * sin(a * 11.0 - vPhase * 25.0 - uTime * 0.16);
  float inner = exp(-outside * 3.2);
  float outer = exp(-outside * 0.85) * 0.42 * mix(1.0, streamers, smoothstep(0.0, 0.8, outside));

  // Kırınım çizgileri: ana artı ve soluk çapraz.
  vec2 q = abs(vP);
  vec2 d = abs(vec2(vP.x + vP.y, vP.x - vP.y)) * 0.7071;
  float spikes = exp(-min(q.x, q.y) * 9.0) * 0.6 + exp(-min(d.x, d.y) * 14.0) * 0.16;

  vec3 hot = mix(vColor, vec3(1.0), 0.78);
  vec3 light = mix(vColor, hot, inner) * (inner * 0.9 + outer) * edge;
  light += mix(vColor, vec3(1.0), 0.45) * spikes * edge * edge * edge;

  float aa = max(fwidth(r), 0.001);
  float disc = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r);
  vec3 surface = hot * 1.15;
  if (disc > 0.0 && vDetail > 0.0) {
    // Yüzey deseni yıldıza bağlıdır; kamera dönünce kayar, ekrana yapışmaz.
    float h = sqrt(max(1.0 - r * r, 0.0));
    vec3 n = transpose(mat3(viewMatrix)) * vec3(vP, h);
    vec3 s = n * 3.2 + vPhase * 37.0 + 20.0;
    float cells = 0.0;
    float amp = 0.6;
    for (int i = 0; i < NOISE_OCTAVES; i++) {
      cells += noise(s + uTime * 0.07) * amp;
      s = s * 2.3 + 7.1;
      amp *= 0.5;
    }
    float limb = 0.45 + 0.55 * h;
    vec3 textured = mix(vColor * 0.95, vec3(1.0, 0.98, 0.95) * 1.2, smoothstep(0.22, 0.8, cells) * 0.65 + 0.2 * h);
    surface = mix(surface, textured * limb + vColor * (1.0 - h) * 0.55, vDetail);
  }

  gl_FragColor = vec4(mix(light, surface, disc) * vIntensity, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Renk dönüşümü doğrusal değildir; sönümleme bu yüzden ondan sonra uygulanır.
  gl_FragColor = vec4(gl_FragColor.rgb, disc) * vCover;
}
`;

/* ------------------------------- küme yıldızları ------------------------------- */

export const swarmVertex = /* glsl */ `
${groupUniforms}
uniform float uBufferHeight;
uniform float uTwinkle;
attribute vec3 aColor;
/** x: grup · y: boyut (birim) · z: 0..1 faz */
attribute vec3 aSwarm;
varying vec3 vColor;
varying float vIntensity;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;

  float boost = uBoost[int(aSwarm.x + 0.5)];
  float px = aSwarm.y * 3.4 * projectionMatrix[1][1] * uBufferHeight * 0.5 / max(-mv.z, 1.0);
  float minPx = max(uBufferHeight * 0.0042, 2.0);
  gl_PointSize = clamp(px, minPx, uBufferHeight * 0.06);

  // En küçük boyuta takılan yıldız, uzaklaştıkça küçülmek yerine kısılır.
  float dim = clamp(px / minPx, 0.45, 1.0);
  float twinkle = 1.0 + uTwinkle * 1.6 * sin(uTime * (0.8 + 1.7 * aSwarm.z) + aSwarm.z * 60.0);
  vColor = aColor;
  vIntensity = (0.75 + 0.35 * boost) * dim * twinkle * uFade;
}
`;

export const swarmFragment = /* glsl */ `
varying vec3 vColor;
varying float vIntensity;

void main() {
  float r = length(gl_PointCoord * 2.0 - 1.0);
  if (r > 1.0) discard;
  float edge = 1.0 - r;
  float core = 1.0 - smoothstep(0.12, 0.42, r);
  gl_FragColor = vec4(
    mix(vColor, vec3(1.0), core * 0.7),
    clamp((core + edge * edge * 0.55) * vIntensity, 0.0, 1.0)
  );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/* ----------------------------------- bağlar ----------------------------------- */

export const linkVertex = /* glsl */ `
${groupUniforms}
${ribbonVertexChunk}
attribute vec3 aTangent;
attribute vec3 aColor;
attribute vec4 aRibbon;
varying vec3 vColor;
varying vec2 vUvR;
varying float vAlpha;
varying float vHead;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  mv = expandRibbon(mv, mat3(modelViewMatrix) * aTangent, aRibbon.y, aRibbon.z);
  gl_Position = projectionMatrix * mv;
  float boost = uBoost[int(aRibbon.w + 0.5)];
  vColor = aColor;
  vUvR = aRibbon.xy;
  vAlpha = (0.5 + 0.3 * boost) * uFade;
  vHead = fract(uTime * 0.11 + aRibbon.w * 0.27);
}
`;

export const linkFragment = /* glsl */ `
varying vec3 vColor;
varying vec2 vUvR;
varying float vAlpha;
varying float vHead;

void main() {
  // Zincir boyunca ilerleyen ışık: başı keskin, kuyruğu yumuşak.
  float behind = fract(vHead - vUvR.x);
  float pulse = exp(-behind * 14.0);
  float across = 1.0 - abs(vUvR.y);
  float body = across * across * 0.55 + smoothstep(0.55, 0.95, across) * 0.45;
  gl_FragColor = vec4(
    mix(vColor, vec3(1.0), pulse * 0.6),
    clamp(vAlpha * body * (1.0 + pulse * 1.8), 0.0, 1.0)
  );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/* ----------------------------------- bulutsu ---------------------------------- */

export const haloVertex = /* glsl */ `
${groupUniforms}
varying vec2 vP;
varying vec3 vColor;
varying float vAlpha;
varying float vSeed;

void main() {
  // Kameraya dönük kare: merkez instance ötelemesinden, boyut ölçeğinden gelir.
  vec4 mv = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
  float radius = length(instanceMatrix[0].xyz);
  float boost = uBoost[gl_InstanceID];

  // Yaklaşınca söner: içindeyken tüm ekranı kaplayan saydam bir yüzey pahalıdır.
  vAlpha = (0.42 + 0.12 * boost) * uFade * smoothstep(0.2, 0.9, -mv.z / radius);
  mv.xy += position.xy * radius * step(0.001, vAlpha);

  gl_Position = projectionMatrix * mv;
  vP = position.xy;
  vColor = instanceColor;
  vSeed = float(gl_InstanceID) * 17.3;
}
`;

export const haloFragment = /* glsl */ `
varying vec2 vP;
varying vec3 vColor;
varying float vAlpha;
varying float vSeed;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  float r = length(vP);
  if (r > 1.0) discard;

  vec2 q = vP * 2.6 + vSeed + 40.0;
  float n = 0.0;
  float amp = 0.55;
  for (int i = 0; i < NOISE_OCTAVES; i++) {
    n += noise(q) * amp;
    q = q * 2.03 + 11.7;
    amp *= 0.5;
  }

  float edge = 1.0 - r;
  float a = edge * edge * (0.25 + 0.75 * smoothstep(0.25, 0.9, n + edge * 0.25)) * vAlpha;
  gl_FragColor = vec4(vColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
