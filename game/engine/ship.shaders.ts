/** Roketin shader parçaları: gövde kaplaması (MeshStandardMaterial'e eklenir), egzoz, parıltı. */

/** Yüzey türleri (`aSurface.x`). */
export const SURFACE = {
  plain: 0,
  hull: 1,
  panel: 2,
  wing: 3,
  glass: 4,
  /** İtkiyle kızaran motor içi. */
  hot: 5,
} as const;

/**
 * Solucan deliği bükülmesi (değerler: ship.distortion.ts). Gemi uzayında çalışır; `t`, geminin
 * ağızdan uzak ucunda 0, ağza bakan ucunda 1'dir ve yer değiştirme t² ile büyür: yakın
 * parçalar uzaktakilerden çok daha fazla çekilir. `uWarpOn` 0 iken köşeler hiç değişmez.
 */
export const warpVertexPars = /* glsl */ `
uniform float uWarpOn;
uniform vec3 uWarpDir;
uniform vec3 uWarpShape;
uniform vec3 uWarpWave;
uniform float uWarpExtent;
varying float vWarp;

const float WARP_LENGTH = 28.0;

float warpDepth(vec3 p) {
  return clamp((dot(p, uWarpDir) + uWarpExtent) / (2.0 * uWarpExtent), 0.0, 1.0);
}
float warpRate(float t) {
  return max(1.0 + uWarpShape.x * t * WARP_LENGTH / uWarpExtent, 0.25);
}
/** Uzayan kesit, hacmi korurcasına incelir. */
float warpWidth(float t) {
  return inversesqrt(warpRate(t)) * (1.0 - uWarpShape.y * smoothstep(-uWarpShape.y, 0.8, t + 1e-4));
}
vec3 warpTwist(vec3 q, float t) {
  float angle = uWarpShape.z * t * t;
  return q * cos(angle) + cross(uWarpDir, q) * sin(angle);
}
vec3 warpPoint(vec3 p) {
  float t = warpDepth(p);
  vWarp = t;
  if (uWarpOn < 0.5) return p;
  float s = dot(p, uWarpDir);
  vec3 q = warpTwist(p - uWarpDir * s, t) * warpWidth(t);
  vec3 u = normalize(cross(uWarpDir, abs(uWarpDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 v = cross(uWarpDir, u);
  // Girdaba kapılan uç sarmal çizer; tünelde ise boydan boya yumuşak dalga ilerler.
  float coil = t * 3.4 + uWarpWave.z * 1.6;
  q += (u * cos(coil) + v * sin(coil)) * uWarpWave.x * t * t;
  float phase = s * 0.24 + uWarpWave.z * 5.0;
  q += (v * sin(phase) + u * 0.6 * cos(phase * 0.8)) * uWarpWave.y * smoothstep(0.0, 0.7, t);
  return q + uWarpDir * (s + uWarpShape.x * t * t * WARP_LENGTH);
}
vec3 warpNormal(vec3 n, vec3 p) {
  if (uWarpOn < 0.5) return n;
  float t = warpDepth(p);
  float s = dot(n, uWarpDir);
  return normalize(warpTwist(n - uWarpDir * s, t) / warpWidth(t) + uWarpDir * (s / warpRate(t)));
}
`;

export const warpFragmentPars = /* glsl */ `
uniform float uWarpSwallow;
varying float vWarp;

/** Işık önce kızıla kayar, sonra söner; ağza bakan uçtan geriye doğru ilerler. */
vec3 swallowLight(vec3 color) {
  if (uWarpSwallow <= 0.0) return color;
  float front = 1.15 - 1.55 * uWarpSwallow;
  float k = clamp((vWarp - front) / 0.4, 0.0, 1.0);
  float light = dot(color, vec3(0.3, 0.5, 0.2));
  vec3 red = light * vec3(1.35, 0.34, 0.2);
  return mix(color, red, smoothstep(0.0, 0.6, k)) * mix(1.0, 0.16, smoothstep(0.25, 1.0, k));
}
`;

export const hullVertexPars = /* glsl */ `
${warpVertexPars}
attribute vec4 aSurface;
varying vec4 vSurface;
varying vec3 vShip;
varying vec3 vShipNormal;
`;

export const hullVertexMain = /* glsl */ `
vSurface = aSurface;
// Kaplama deseni bükülmemiş gemiye aittir; gövdeyle birlikte uzar.
vShip = position;
vShipNormal = normal;
transformed = warpPoint(transformed);
`;

export const hullFragmentPars = /* glsl */ `
${warpFragmentPars}
uniform float uReveal;
uniform float uHeat;
uniform vec3 uEdge;
uniform vec3 uAccent;
varying vec4 vSurface;
varying vec3 vShip;
varying vec3 vShipNormal;

float shipHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
/** Eşit aralıklı ek yeri; piksel altına inince titremek yerine solar. */
float seam(float x, float period, float halfWidth, float px) {
  float d = abs(fract(x / period - 0.5) - 0.5) * period;
  float w = max(halfWidth, px * 0.7);
  return (1.0 - smoothstep(w * 0.5, w * 1.5, d)) * (halfWidth / w);
}
float band(float x, float a, float b, float px) {
  return smoothstep(a - px, a + px, x) * (1.0 - smoothstep(b - px, b + px, x));
}
/** Tuğla dizilimli ısı kalkanı karoları. */
vec3 heatTiles(vec2 uv, float px) {
  float row = floor(uv.y / 0.42);
  vec2 cell = vec2(uv.x + mod(row, 2.0) * 0.21, uv.y);
  float gap = max(seam(cell.x, 0.42, 0.014, px), seam(uv.y, 0.42, 0.014, px));
  float tone = shipHash(vec2(floor(cell.x / 0.42 + 0.5), row));
  vec3 tile = vec3(0.022, 0.023, 0.03) * (0.7 + 0.9 * tone * tone);
  return tile * (1.0 - 0.75 * gap);
}
`;

/** `beginnormal_vertex` sonrasına girer. */
export const hullVertexNormal = /* glsl */ `
objectNormal = warpNormal(objectNormal, position);
`;

/** `metalnessmap_fragment` sonrasına girer: renk/pürüz/metal değerlerini yüzeye göre belirler. */
export const hullFragmentSurface = /* glsl */ `
if (vShip.z < uReveal) discard;
float kind = vSurface.x;
metalnessFactor = vSurface.y;
roughnessFactor = vSurface.z;
float axis = PIVOT_AXIS - vShip.z;
float px = length(fwidth(vShip));
if (kind > 0.5 && kind < 1.5) {
  float r = max(length(vShip.xy), 0.05);
  float angle = atan(vShip.y, vShip.x);
  float side = vShip.y / r;
  // Isı kalkanı burunda yukarı tırmanır; sınırı karo adımlarıyla kırıklıdır.
  float limit = mix(-0.2, 0.12, smoothstep(14.0, 22.0, floor(axis / 0.42) * 0.42));
  float belly = 1.0 - smoothstep(limit - px / r, limit + px / r, side);

  vec2 panel = vec2(floor(axis / 1.7), floor(angle / 0.5236));
  float tone = shipHash(panel);
  vec3 paint = diffuseColor.rgb * (0.9 + 0.1 * tone);
  float lines = max(seam(axis, 1.7, 0.018, px), seam(angle * r, 0.5236 * r, 0.014, px) * step(axis, 19.0));
  paint *= 1.0 - 0.62 * lines;
  // Perçin sıraları
  paint *= 1.0 - 0.3 * seam(axis - 0.12, 1.7, 0.02, px) * seam(angle * r, 0.17, 0.03, px);

  float ring = band(axis, 11.3, 12.3, px);
  paint = mix(paint, vec3(0.05, 0.055, 0.075), ring);
  paint = mix(paint, uAccent, band(axis, 12.42, 12.62, px) + band(axis, 10.98, 11.18, px));
  // Yan boy şeridi
  paint = mix(paint, uAccent * 0.9, band(side, 0.2, 0.31, px / r) * band(axis, 12.9, 18.4, px));
  // Motorların yakınında is
  float soot = smoothstep(4.6, 0.0, axis + 1.2 * shipHash(vec2(floor(angle * 7.0), 3.0)));
  paint *= 1.0 - 0.6 * soot;
  roughnessFactor = mix(roughnessFactor + 0.12 * tone + 0.25 * soot, 0.4, ring);

  diffuseColor.rgb = mix(paint, heatTiles(vec2(angle * BODY_RADIUS, axis), px), belly);
  roughnessFactor = mix(roughnessFactor, 0.78, belly);
  metalnessFactor *= 1.0 - belly;
} else if (kind > 1.5 && kind < 3.5) {
  float reach = length(vShip.xy);
  float lines = max(seam(axis, 1.35, 0.016, px), seam(reach, 1.15, 0.016, px));
  float tone = shipHash(vec2(floor(axis / 1.35), floor(reach / 1.15)));
  diffuseColor.rgb *= (0.88 + 0.12 * tone) * (1.0 - 0.6 * lines);
  // Kumanda yüzeyi menteşesi
  diffuseColor.rgb *= 1.0 - 0.7 * band(axis, 1.32, 1.4, px);
  if (kind > 2.5 && vShipNormal.y < -0.35) {
    diffuseColor.rgb = heatTiles(vec2(vShip.x, axis), px);
    roughnessFactor = 0.78;
    metalnessFactor = 0.0;
  }
}
`;

/** `emissivemap_fragment` sonrasına girer. */
export const hullFragmentEmissive = /* glsl */ `
float glowAmount = vSurface.w * (kind > 4.5 ? 0.12 + 1.6 * uHeat : 1.0);
totalEmissiveRadiance += diffuseColor.rgb * glowAmount;
totalEmissiveRadiance += uEdge * 2.0 * (1.0 - smoothstep(0.0, 1.3, vShip.z - uReveal));
`;

/**
 * `opaque_fragment` öncesine girer. Ortam haritası yerine çözümsel uzay yansıması:
 * üstte nebula parıltısı, ufukta ince ışık kuşağı, altta karanlık.
 */
export const hullFragmentReflection = /* glsl */ `
{
  vec3 toEye = normalize(vViewPosition);
  vec3 bounce = inverseTransformDirection(reflect(-toEye, normal), viewMatrix);
  float gloss = 1.0 - roughnessFactor;
  vec3 space = mix(vec3(0.02, 0.025, 0.06), vec3(0.42, 0.48, 0.78), smoothstep(-0.35, 0.95, bounce.y));
  float width = mix(2.5, 9.0, gloss);
  space += vec3(0.75, 0.7, 0.85) * exp(-pow((bounce.y - 0.12) * width, 2.0)) * gloss;
  vec3 f0 = mix(vec3(0.045), diffuseColor.rgb, metalnessFactor);
  float edge = pow(1.0 - saturate(dot(normal, toEye)), 5.0);
  vec3 fresnel = f0 + (max(vec3(gloss), f0) - f0) * edge;
  outgoingLight += space * fresnel * (0.35 + 0.95 * gloss);
}
outgoingLight = swallowLight(outgoingLight);
`;

export const plumeVertex = /* glsl */ `
  ${warpVertexPars}
  // Alev geometrisinin gemi uzayındaki başlangıcı.
  uniform float uOriginZ;
  attribute vec3 aJet; // xy: jet ekseni, z: 0 dış zarf · 1 tek motor jeti
  uniform float uThrust;
  uniform float uTime;
  uniform float uFlicker;
  varying float vT;
  varying float vJet;
  varying float vDistance;
  varying vec3 vNormalView;
  varying vec3 vView;
  void main() {
    vec3 p = position;
    vT = p.z;
    vJet = aJet.z;
    float size = mix(7.0 + 31.0 * uThrust, 3.4 + 15.0 * uThrust, vJet);
    vDistance = vT * size;
    float wave = sin(uTime * 41.0 - vT * 11.0 + aJet.x * 3.0) + 0.6 * sin(uTime * 67.0 - vT * 19.0);
    p.xy *= 1.0 + 0.06 * uFlicker * wave * vT;
    // Çevre jetleri uzaklaştıkça eksene toplanıp tek alevde birleşir.
    p.xy += aJet.xy * (1.0 - 0.55 * vT);
    p.z = vDistance;
    p.z += uOriginZ;
    vec3 bent = warpNormal(normal, p);
    p = warpPoint(p);
    p.z -= uOriginZ;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vNormalView = normalMatrix * bent;
    vView = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;

export const plumeFragment = /* glsl */ `
  ${warpFragmentPars}
  uniform float uIntensity;
  uniform float uThrust;
  uniform vec3 uCore;
  uniform vec3 uMid;
  uniform vec3 uTail;
  varying float vT;
  varying float vJet;
  varying float vDistance;
  varying vec3 vNormalView;
  varying vec3 vView;
  void main() {
    float facing = abs(dot(normalize(vNormalView), normalize(vView)));
    float fade = 1.0 - clamp(vT, 0.0, 1.0);

    vec3 envelope = mix(uMid, uTail, smoothstep(0.05, 0.7, vT)) * pow(fade, 2.2)
      * smoothstep(0.0, 0.14, vT) * pow(facing, 5.0) * 0.26
      // Uzun alev kovalayan kameraya değer; yakından kenarları şerit gibi görünürdü.
      * smoothstep(12.0, 42.0, length(vView));

    // Şok elmasları: aralık itkiyle açılır, uzaklaştıkça söner.
    float diamonds = pow(0.5 + 0.5 * cos(6.2832 * vDistance / (1.5 + 0.9 * uThrust)), 5.0);
    vec3 jet = mix(uCore, uMid, smoothstep(0.0, 0.45, vT)) * pow(fade, 1.6) * (0.03 + 0.17 * facing);
    jet += uCore * diamonds * pow(fade, 2.5) * facing * 0.42 * uThrust;

    gl_FragColor = vec4(swallowLight(mix(envelope, jet, vJet) * uIntensity), 1.0);
    #include <colorspace_fragment>
  }
`;

export const glowVertex = /* glsl */ `
  ${warpVertexPars}
  uniform float uOriginZ;
  uniform float uSize;
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 2.0;
    // Her zaman kameraya dönük kare.
    vec3 center = warpPoint(vec3(0.0, 0.0, uOriginZ));
    center.z -= uOriginZ;
    vec4 mv = modelViewMatrix * vec4(center, 1.0);
    mv.xy += position.xy * uSize * (uWarpOn < 0.5 ? 1.0 : warpWidth(vWarp));
    gl_Position = projectionMatrix * mv;
  }
`;

export const glowFragment = /* glsl */ `
  ${warpFragmentPars}
  uniform float uIntensity;
  uniform vec3 uCore;
  uniform vec3 uMid;
  varying vec2 vUv;
  void main() {
    float d = clamp(1.0 - length(vUv), 0.0, 1.0);
    vec3 color = uMid * d * d * 0.24 + uCore * pow(d, 9.0) * 0.3;
    gl_FragColor = vec4(swallowLight(color * uIntensity), 1.0);
    #include <colorspace_fragment>
  }
`;
