/** Güneş sistemi shader'ları. Güneş orijindedir; gezegenler ondan shader içinde aydınlanır. */
import { NOISE_GLSL } from "./starfield.noise";

const OUTPUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

/** Ekseni verilen gövde için yerel taban (y = eksen). */
const AXIS_BASIS = /* glsl */ `
mat3 axisBasis(vec3 axis) {
  // Eksenler y'ye yakındır; x ile çarpım hiçbir zaman dejenere olmaz.
  vec3 u = normalize(cross(axis, vec3(1.0, 0.0, 0.0)));
  return mat3(cross(axis, u), axis, u);
}
`;

/**
 * Kameraya bakan kure yamasi: orgu yalnizca gorunen kapagi kaplar ve son halkasi tam
 * ufuk cizgisine oturur. Yuzeye yakin ucarken bile siluet, az ucgenle puruzsuz kalir.
 */
const PATCH_VERTEX = /* glsl */ `
// pos.xy: aci (birim cember), pos.z: 0 merkez .. 1 ufuk; toCam birim, dist yaricap biriminde
vec3 patchPoint(vec3 pos, vec3 toCam, float dist) {
  float theta = acos(clamp(1.0 / dist, 0.0, 0.9999)) * pos.z;
  vec3 helper = abs(toCam.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 u = normalize(cross(helper, toCam));
  vec3 v = cross(toCam, u);
  return toCam * cos(theta) + (u * pos.x + v * pos.y) * sin(theta);
}
`;

/** Pikselin tam kure uzerindeki noktasi; orgunun kabaligi golgelemeye hic yansimaz. */
const HIT_FRAGMENT = /* glsl */ `
// Isinin merkeze en yakin noktasi (birim yaricap uzayi)
vec3 closestPoint(vec3 origin, vec3 dir) {
  return origin - dir * dot(origin, dir);
}
vec3 shellPoint(vec3 closest, vec3 dir, float radius) {
  return closest - dir * sqrt(max(radius * radius - dot(closest, closest), 0.0));
}
`;

/* --------------------------------- gezegenler --------------------------------- */

export const planetVertex = /* glsl */ `
attribute vec4 aCenter; // xyz konum, w yaricap
attribute vec4 aAxis;   // xyz donus ekseni, w donus hizi
attribute vec3 aHi;
attribute vec3 aMid;
attribute vec3 aLo;
attribute vec3 aRim;
attribute vec4 aShape;  // x yatay frekans, y dikey frekans, z bukulme, w bulut
attribute vec3 aInfo;   // x varyant, y tohum, z halka
uniform float uTime;
varying vec3 vPoint;    // yuzey noktasi, birim yaricap uzayinda
varying vec3 vCam;      // kamera, ayni uzayda
varying mat3 vToLocal;  // dunya -> donen gezegen
varying vec3 vSun;
varying vec3 vHi;
varying vec3 vMid;
varying vec3 vLo;
varying vec3 vRim;
varying vec4 vShape;
varying vec3 vInfo;
${AXIS_BASIS}
${PATCH_VERTEX}

void main() {
  vCam = (cameraPosition - aCenter.xyz) / aCenter.w;
  float dist = length(vCam);
  vPoint = patchPoint(position, vCam / dist, dist);

  float angle = uTime * aAxis.w + aInfo.y * 6.2831853;
  float c = cos(angle);
  float s = sin(angle);
  vSun = -normalize(aCenter.xyz);
  // Kure donmez, desen doner: aydinlatma dunya uzayinda sabit kalir.
  vToLocal = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c) * transpose(axisBasis(aAxis.xyz));
  vHi = aHi;
  vMid = aMid;
  vLo = aLo;
  vRim = aRim;
  vShape = aShape;
  vInfo = aInfo;
  gl_Position = projectionMatrix * viewMatrix * vec4(aCenter.xyz + vPoint * aCenter.w, 1.0);
}
`;

export const RING_INNER = 1.42;
export const RING_OUTER = 2.2;
/** Cassini benzeri ana bosluk (0..1 halka genisligi) ve gezegen yaricapi cinsinden yeri. */
const RING_GAP_U = 0.62;
const RING_GAP = RING_INNER + (RING_OUTER - RING_INNER) * RING_GAP_U;

export const planetFragment = /* glsl */ `
uniform float uTime;
varying vec3 vPoint;
varying vec3 vCam;
varying mat3 vToLocal;
varying vec3 vSun;
varying vec3 vHi;
varying vec3 vMid;
varying vec3 vLo;
varying vec3 vRim;
varying vec4 vShape;
varying vec3 vInfo;
${NOISE_GLSL}
${HIT_FRAGMENT}

// Eksenlerden dondurulmus: 32 hucrelik doku periyodu duz bakista karo gibi okunmaz.
const mat3 FINE_ROT = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);

void main() {
  vec3 ray = vPoint - vCam;
  float dist = length(ray);
  ray /= dist;
  vec3 closest = closestPoint(vCam, ray);
  vec3 n = normalize(shellPoint(closest, ray, 1.0));
  vec3 p = vToLocal * n;
  vec3 toCam = -ray;
  vec3 sunLocal = vToLocal * vSun;
  float variant = floor(vInfo.x + 0.5);
  float lat = abs(p.y);

  // Ortuk turevli okumalar dallarin DISINDA: farkli akislarda turev tanimsizdir (D3D/ANGLE).
  vec3 q = p * vShape.xyx + vInfo.y * vec3(23.0, 41.0, 13.0);
  #ifdef LITE
    float warp = (noise(q * 1.1 + 7.0) - 0.5) * 0.85;
  #else
    float warp = noise(q * 0.9 + 7.0) * 0.65 + noise(q * 2.1 + 3.0) * 0.35 - 0.5;
  #endif
  q += vec3(warp, warp * 0.35, -warp) * vShape.z * 2.0;
  float raw = fbm(q);
  float fine = 0.0;
  #ifdef LITE
    // Ek okuma yok: ayni okuma yaklasinca kaba dokudan ince dokuya gecer. Frekans, katkinin
    // sifira indigi mesafede (1.1) degistigi icin gecis gorunmez.
    bool closeUp = dist < 1.1;
    float detail = noise(closeUp ? FINE_ROT * p * 94.0 + warp * 6.0 : q * 7.3) - 0.5;
    if (closeUp) {
      fine = detail * (1.0 - smoothstep(0.45, 1.1, dist)) * (abs(variant - 2.0) < 0.5 ? 0.2 : 0.6);
      detail = 0.5;
    } else {
      detail = 0.5 + detail * smoothstep(1.1, 1.9, dist);
    }
  #else
    float detail = noise(q * 7.3);
  #endif
  float relief = 0.0;
  #ifdef RELIEF
    // Gunese dogru ikinci ornek: egim isigi, normal haritasi olmadan kabartma.
    relief = clamp((raw - fbm(q + sunLocal * 0.1)) * 5.0, -0.6, 0.6);
  #endif

  // Yakin plan dokusu: yalnizca yuzeye yaklasinca okunur, uzakta maliyeti yoktur.
  float fineRelief = 0.0;
  #ifdef FINE
    float close = 1.0 - smoothstep(0.45, 2.0, dist);
    vec3 fq = FINE_ROT * p * 62.0 + vec3(warp * 6.0);
    float fineLod = log2(max(max(length(dFdx(fq)), length(dFdy(fq))), 1e-4));
    if (close > 0.01) {
      float f1 = noiseLod(fq, fineLod);
      float f2 = noiseLod(fq * 2.9 + 11.0, fineLod + 1.54);
      #if FINE > 1
        float f3 = noiseLod(fq * 8.7 + 5.0, fineLod + 3.12);
        fine = f1 * 0.46 + f2 * 0.32 + f3 * 0.22 - 0.5;
        vec3 toward = FINE_ROT * sunLocal * 0.3;
        fineRelief = (f1 - noiseLod(fq + toward, fineLod)) * 0.9
          + (f2 - noiseLod((fq + toward * 0.35) * 2.9 + 11.0, fineLod + 1.54)) * 0.8;
      #else
        fine = f1 * 0.6 + f2 * 0.4 - 0.5;
      #endif
      // Gaz devinin yuzeyi puruzsuzdur.
      float rough = abs(variant - 2.0) < 0.5 ? 0.3 : 1.0;
      fine *= close * rough;
      fineRelief *= close * rough;
    }
  #endif
  // Kiyilar, catlaklar ve es yukselti cizgileri de yakinda ince ayrinti kazanir.
  raw += fine * 0.1;
  float h = smoothstep(0.26, 0.74, raw);

  // Bulutlar yuzeyin biraz ustundeki kabukta: ucarken zemine gore kayar.
  vec3 cloudP = vToLocal * shellPoint(closest, ray, 1.012);
  vec3 cq = cloudP * 2.6 + vec3(uTime * 0.012, warp * 1.6, vInfo.y * 9.0);
  // Turev dal disinda alinir; bulutsuz gezegenler okumalari tamamen atlar.
  float cloudLod = log2(max(max(length(dFdx(cq)), length(dFdy(cq))), 1e-4));
  float cloud = 0.0;
  if (vShape.w > 0.001) {
    #ifdef LITE
      // Ince doku, zaten okunmus "detail" degerinden gelir.
      cloud = noiseLod(cq * vec3(1.5, 2.1, 1.5), cloudLod + 0.8) * 0.72 + detail * 0.28;
    #else
      cloud = noiseLod(cq, cloudLod) * 0.52
        + noiseLod(cq * vec3(2.1, 3.2, 2.1), cloudLod + 1.3) * 0.3
        + noiseLod(cq * 5.3, cloudLod + 2.4) * 0.18;
    #endif
    cloud = smoothstep(0.48, 0.74, cloud + fine * 0.22) * vShape.w;
  }

  vec3 col;
  vec3 glow = vec3(0.0);
  vec3 cloudColor = vec3(0.76, 0.8, 0.85);
  float gloss = 0.0;

  if (variant < 0.5) {
    // ember: soguyan kabuk + erimis catlaklar
    float crack = 1.0 - abs(raw * 2.0 - 1.0) * 3.2;
    crack = pow(clamp(crack, 0.0, 1.0), 3.0) * (0.45 + 0.9 * detail);
    col = mix(vLo * 0.45, vMid * 0.75, h * h);
    col = mix(col, vHi * 0.6, smoothstep(0.8, 1.0, h) * 0.5);
    glow = mix(vMid, vHi, crack) * crack * 1.15;
  } else if (variant < 1.5) {
    // ocean: su, kitalar, kutuplar
    float land = smoothstep(0.53, 0.58, h + (detail - 0.5) * 0.06);
    vec3 sea = mix(vLo * 0.7, vMid * 0.75, smoothstep(0.05, 0.56, h));
    vec3 ground = mix(vec3(0.05, 0.2, 0.09), vec3(0.34, 0.28, 0.14), smoothstep(0.58, 0.95, h));
    col = mix(sea, ground, land);
    float cap = smoothstep(0.82, 0.9, lat + (detail - 0.5) * 0.14);
    col = mix(col, vec3(0.82, 0.92, 1.0), cap);
    gloss = (1.0 - land) * (1.0 - cap);
    relief *= land;
  } else if (variant < 2.5) {
    // violet: bantli gaz devi
    float b = p.y * 7.0 + warp * 1.7;
    float band = 0.5 + 0.5 * sin(b * 2.0 + sin(b * 3.7) * 0.8);
    col = mix(vLo * 1.6, vMid, smoothstep(0.1, 0.7, band));
    col = mix(col, vHi * 0.85, smoothstep(0.55, 1.0, band * 0.65 + h * 0.42));
    vec2 storm = vec2(atan(p.z, p.x) - 0.9, (p.y + 0.32) * 2.6);
    col = mix(col, vHi, exp(-dot(storm, storm) * 14.0) * 0.7);
    relief *= 0.35;
  } else if (variant < 3.5) {
    // ice: catlakli buz kabugu
    float crack = pow(clamp(1.0 - abs(raw * 2.0 - 1.0) * 7.0, 0.0, 1.0), 2.0);
    col = mix(vMid * 0.75, vHi * 0.72, smoothstep(0.2, 0.75, h * 0.8 + lat * 0.35));
    col = mix(col, vLo * 1.3, crack * 0.75);
    gloss = 0.4;
  } else if (variant < 4.5) {
    // jade: sik orman + sig denizler
    float land = smoothstep(0.34, 0.4, h);
    vec3 sea = mix(vLo * 0.55, vec3(0.02, 0.33, 0.36), smoothstep(0.1, 0.38, h));
    vec3 forest = mix(vLo * 1.1, vMid * 0.95, smoothstep(0.4, 0.8, h + (detail - 0.5) * 0.3));
    forest = mix(forest, vHi * 0.7, smoothstep(0.86, 1.0, h) * 0.6);
    col = mix(sea, forest, land);
    gloss = (1.0 - land) * 0.8;
    relief *= land;
  } else if (variant < 5.5) {
    // gold: toz bantlari ve kumullar
    float b = 0.5 + 0.5 * sin(p.y * 11.0 + warp * 5.0);
    col = mix(vLo * 1.5, vMid * 0.9, 0.25 + 0.55 * h + 0.2 * b);
    col = mix(col, vHi * 0.85, smoothstep(0.6, 1.0, h * 0.7 + b * 0.35));
    cloudColor = vHi;
    relief *= 0.7;
  } else {
    // arsiv: solmus sepya, eski harita gibi es yukselti cizgileri
    float line = abs(fract(raw * 13.0) - 0.5) * 2.0;
    float ink = smoothstep(0.78, 0.98, line);
    col = mix(vLo, vMid, smoothstep(0.1, 0.75, h));
    col = mix(col, vHi * 0.85, smoothstep(0.7, 1.0, h));
    col *= 0.72 + 0.4 * detail;
    col = mix(col, vLo * 0.45, ink * 0.55);
    // Asinma lekeleri
    col = mix(col, vLo * 0.6, smoothstep(0.62, 0.8, 1.0 - detail) * 0.5);
    cloudColor = vec3(0.6, 0.47, 0.32);
  }

  col *= 1.0 + fine * 1.1;
  gloss *= 1.0 + fine * 1.5;
  col = mix(col, cloudColor * (1.0 + fine * 0.2), cloud);
  gloss *= 1.0 - cloud;
  glow *= 1.0 - cloud;

  float ndl = dot(n, vSun);
  float day = smoothstep(-0.16, 0.4, ndl) * (0.4 + 0.6 * max(ndl, 0.0));
  day *= 1.0 + relief * (1.0 - cloud) * (1.0 - smoothstep(0.2, 1.1, ndl));
  day *= 1.0 + clamp(fineRelief, -0.55, 0.55) * (1.0 - cloud) * (1.0 - gloss) * (1.0 - 0.55 * smoothstep(0.2, 1.0, ndl));

  if (vInfo.z > 0.5) {
    // Halkanin gezegene dusen golgesi
    float denom = sunLocal.y;
    float t = -p.y / (abs(denom) < 0.02 ? 0.02 : denom);
    float r = length(n + vSun * t);
    float band = smoothstep(${RING_INNER.toFixed(2)}, 1.5, r) * (1.0 - smoothstep(2.05, ${RING_OUTER.toFixed(2)}, r));
    band *= smoothstep(0.012, 0.04, abs(r - ${RING_GAP.toFixed(3)}));
    day *= 1.0 - 0.5 * band * step(0.0, t);
  }

  float ndv = clamp(dot(n, toCam), 0.0, 1.0);
  // Alcak ucusta yuzeyin cogu egik gorunur; ufuk pusu ince kalsin diye us buyur.
  float fres = pow(1.0 - ndv, mix(5.0, 3.0, smoothstep(0.4, 3.0, length(vCam) - 1.0)));
  // Gece yuzu: gunese dogru ucarken gezegen siluetten ibaret kalmasin.
  vec3 sunlight = mix(vec3(1.0, 0.56, 0.34), vec3(1.0, 0.95, 0.87), smoothstep(-0.05, 0.42, ndl));
  vec3 light = sunlight * day * 1.15 + mix(vec3(0.1, 0.11, 0.17), vRim * 0.25, 0.35) * (0.35 + 0.65 * ndv);
  vec3 outCol = col * light + glow * (0.75 + 0.25 * day);

  vec3 halfDir = normalize(vSun + toCam);
  outCol += vec3(1.0, 0.92, 0.8) * pow(max(dot(n, halfDir), 0.0), 60.0) * gloss * 0.55 * day;
  outCol += vRim * fres * (0.22 + 0.95 * smoothstep(-0.45, 0.6, ndl));

  gl_FragColor = vec4(outCol, 1.0);
  ${OUTPUT}
}
`;

/* ------------------------------------ güneş ------------------------------------ */

export const sunVertex = /* glsl */ `
varying vec3 vPoint;
varying vec3 vCam;
${PATCH_VERTEX}

void main() {
  float radius = length(modelMatrix[0].xyz);
  vec3 center = modelMatrix[3].xyz;
  vCam = (cameraPosition - center) / radius;
  float dist = length(vCam);
  vPoint = patchPoint(position, vCam / dist, dist);
  gl_Position = projectionMatrix * viewMatrix * vec4(center + vPoint * radius, 1.0);
}
`;

export const sunFragment = /* glsl */ `
uniform float uTime;
uniform vec3 uHot;
uniform vec3 uMain;
uniform vec3 uDeep;
varying vec3 vPoint;
varying vec3 vCam;
${NOISE_GLSL}
${HIT_FRAGMENT}

void main() {
  vec3 ray = normalize(vPoint - vCam);
  vec3 n = normalize(shellPoint(closestPoint(vCam, ray), ray, 1.0));
  float ndv = clamp(-dot(n, ray), 0.0, 1.0);
  float t = uTime * 0.022;
  float w = noise(n * 3.0 + vec3(0.0, t, 0.0)) - 0.5;
  float a = fbm(n * 4.5 + w * 2.2 + vec3(t, 0.0, -t));
  float grain = noise(n * 34.0 + w * 4.0 + vec3(-t * 3.0, t * 2.0, 0.0));
  #ifdef FINE
    // Yorunge mesafesinde secilen ince granulasyon; uzakta mipmap duzlestirir.
    grain = grain * 0.55 + noise(n * 112.0 + w * 9.0 + vec3(t * 4.0, -t * 5.0, 0.0)) * 0.45;
  #endif
  float heat = smoothstep(0.24, 0.76, a) * 0.76 + grain * 0.24;

  vec3 col = mix(uDeep, uMain, smoothstep(0.12, 0.62, heat));
  col = mix(col, uHot, smoothstep(0.58, 1.0, heat) * 0.8);
  // Kenar kararmasi yerine kizil-turuncu isima: korona ile kaynasir.
  float limb = pow(1.0 - ndv, 2.5);
  col = mix(col, uMain * 1.1, limb * 0.75);
  gl_FragColor = vec4(col, 1.0);
  ${OUTPUT}
}
`;

/* ----------------------------------- haleler ----------------------------------- */

export const haloVertex = /* glsl */ `
attribute vec4 aCenter; // xyz konum, w yaricap
attribute vec3 aColor;
attribute vec2 aHalo;   // x tur (0 atmosfer, 1 korona, 2 sinyal), y yaricap carpani (atmosferde kullanilmaz)
varying vec2 vUv;
varying vec3 vColor;
varying vec4 vHalo;     // x tur, y carpan veya atmosfer kalinligi, zw gunes yonu (ilan duzleminde)
varying float vBack;
varying float vDist;    // kamera uzakligi (yaricap biriminde)

void main() {
  vec3 c = (viewMatrix * vec4(aCenter.xyz, 1.0)).xyz;
  float d = length(c);
  vec3 f = -c / d;
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), f) + vec3(1e-5, 0.0, 0.0));
  vec3 up = cross(f, right);
  // Yakindan bakinca kurenin gorunen siniri yaricaptan buyuktur; hale ona oturur.
  float k = aCenter.w / d;
  float limb = aCenter.w / sqrt(max(1.0 - k * k, 0.04));
  if (aHalo.x > 1.5) {
    limb = max(aCenter.w, d * 0.0028); // sinyal uzaktan da secilsin
  }

  float extent = aHalo.y;
  float spread = aHalo.y;
  vDist = d / aCenter.w;
  if (aHalo.x < 0.5) {
    // Atmosfer kalinligi dunya biriminde: buyuk gezegende yaricapla sismez. Uzaktan secilsin
    // diye mesafeyle biraz kalinlasir ama kamera hicbir zaman icinde kalmaz.
    float altitude = max(d - aCenter.w, 1.0);
    spread = min(min(46.0 + altitude * 0.035, aCenter.w * 0.22), altitude * 0.7) / aCenter.w;
    // (1 + kalinlik) yaricapina teget isinin ilan duzlemini kestigi yer
    float outer = 1.0 + spread;
    limb = aCenter.w;
    extent = outer * vDist / sqrt(max(vDist * vDist - outer * outer, 1e-4));
  }
  vUv = position.xy * extent;
  vColor = aColor;
  vec3 sun = mat3(viewMatrix) * -normalize(aCenter.xyz + vec3(0.0, 1e-4, 0.0));
  vHalo = vec4(aHalo.x, spread, dot(sun, right), dot(sun, up));
  vBack = max(0.0, -dot(sun, f));
  gl_Position = projectionMatrix * vec4(c + (right * vUv.x + up * vUv.y) * limb, 1.0);
}
`;

export const haloFragment = /* glsl */ `
uniform float uTime;
uniform float uPulse;
uniform sampler3D uNoise;
varying vec2 vUv;
varying vec3 vColor;
varying vec4 vHalo;
varying float vBack;
varying float vDist;

void main() {
  float rho = length(vUv);
  vec2 dir = vUv / max(rho, 1e-4);
  float ray = texture(uNoise, vec3(dir * 0.11, uTime * 0.0016)).r;
  float x = clamp((rho - 1.0) / (vHalo.y - 1.0), 0.0, 1.0);
  float fall = 1.0 - x;
  float a;
  vec3 col = vColor;

  if (vHalo.x < 0.5) {
    // Isinin merkeze en yakin gecisi: atmosferin gercek yuksekligi
    float height = (rho * vDist / sqrt(rho * rho + vDist * vDist) - 1.0) / vHalo.y;
    float thin = clamp(1.0 - height, 0.0, 1.0);
    float lit = smoothstep(-0.7, 0.9, dot(dir, vHalo.zw)) + vBack * 0.55;
    a = thin * thin * (0.35 + 0.65 * thin) * (0.14 + 0.62 * lit);
  } else if (vHalo.x < 1.5) {
    float soft = fall * fall;
    // Yorunge mesafesinde korona tum ekrani kaplar: sis gibi agartmasin diye kisilir.
    float calm = mix(0.5, 1.0, smoothstep(1.6, 6.0, vDist));
    a = soft * soft * (0.5 + 0.5 * ray) * calm + exp(-x * 30.0) * 0.45;
    // Kenardan yukselen plazma dilleri
    float tongue = textureLod(uNoise, vec3(dir * 0.42, x * 0.5 - uTime * 0.0035), 0.0).r;
    a += smoothstep(0.5, 0.82, tongue) * exp(-x * 13.0) * 0.5;
    a *= smoothstep(0.0, 0.25, fall);
    col = mix(vColor, vec3(1.0, 0.85, 0.6), exp(-x * 14.0));
  } else {
    float g = clamp(1.0 - rho / vHalo.y, 0.0, 1.0);
    a = (g * g * g * 0.8 + 1.0 - smoothstep(0.0, 1.0, rho)) * uPulse;
    col = mix(vColor, vec3(1.0), (1.0 - smoothstep(0.0, 1.2, rho)) * 0.8);
  }
  if (a < 0.002) discard;
  // Siddet alfada: toplamali karisim goruntu uzayinda oldugundan sonumlenme yumusak kalir.
  gl_FragColor = vec4(col, 1.0);
  ${OUTPUT}
  gl_FragColor.a = min(a, 1.0);
}
`;

/* ----------------------------------- halkalar ----------------------------------- */

export const ringVertex = /* glsl */ `
attribute vec4 aCenter;
attribute vec3 aAxis;
attribute vec3 aColor;
attribute float aSeed;
varying vec3 vPlane;
varying vec3 vSun;
varying vec3 vColor;
varying float vSeed;
varying vec3 vCam;
varying float vRadius;
varying vec3 vNormal;
${AXIS_BASIS}

void main() {
  vCam = (cameraPosition - aCenter.xyz) / aCenter.w;
  vRadius = aCenter.w;
  // Gezegen yaricapi birim alinir; golge hesabi da bu uzayda yapilir.
  vNormal = aAxis;
  vPlane = axisBasis(aAxis) * vec3(position.x, 0.0, position.y);
  vSun = -normalize(aCenter.xyz);
  vColor = aColor;
  vSeed = aSeed;
  gl_Position = projectionMatrix * viewMatrix * vec4(aCenter.xyz + vPlane * aCenter.w, 1.0);
}
`;

export const ringFragment = /* glsl */ `
uniform sampler3D uNoise;
varying vec3 vPlane;
varying vec3 vSun;
varying vec3 vColor;
varying float vSeed;
varying vec3 vCam;
varying float vRadius;
varying vec3 vNormal;

void main() {
  float r = length(vPlane);
  float u = (r - ${RING_INNER.toFixed(2)}) / ${(RING_OUTER - RING_INNER).toFixed(2)};
  float coarse = texture(uNoise, vec3(u * 0.35, vSeed, 0.5)).r;
  float fine = texture(uNoise, vec3(u * 1.7, vSeed + 0.3, 0.2)).r;
  float a = 0.25 + 0.6 * smoothstep(0.2, 0.75, coarse * 0.65 + fine * 0.35);

  vec3 view = vPlane - vCam;
  float dist = length(view);
  #ifdef FINE
    // Yakinda halka bir yuzey degil, buz ve toz tanecikleri olarak okunur.
    vec3 gq = vPlane * vRadius / 7.0;
    float grainLod = log2(max(max(length(dFdx(gq)), length(dFdy(gq))), 1e-4));
    float close = 1.0 - smoothstep(0.3, 1.3, dist);
    if (close > 0.01) {
      float grain = textureLod(uNoise, gq / 32.0, grainLod).r * 0.55
        + textureLod(uNoise, gq * 3.1 / 32.0, grainLod + 1.63).r * 0.45;
      a *= 1.0 + (grain - 0.5) * 1.7 * close;
      fine += (grain - 0.5) * close;
    }
  #endif
  // Egik bakista isin daha cok malzemeden gecer: ince halka kenardan yogunlasir.
  float slant = max(abs(dot(view, vNormal)) / dist, 0.06);
  a = 1.0 - pow(clamp(1.0 - a, 0.02, 1.0), clamp(0.6 / slant, 0.8, 3.0));
  // Duzlemi delip gecerken yakin kirpma cizgisi gorunmesin.
  a *= smoothstep(6.0, 60.0, dist * vRadius);

  // Cassini benzeri ana bosluk ve iki ince yarik
  // (ince yariklar pikselden darsa soner; egik bakista noktalanma olmaz)
  float px = fwidth(u);
  float slit = 1.0 - smoothstep(0.006, 0.03, px);
  a *= 1.0 - 0.9 * (1.0 - smoothstep(0.02, 0.045 + px, abs(u - ${RING_GAP_U}))) * (1.0 - smoothstep(0.03, 0.12, px));
  a *= 1.0 - 0.6 * (1.0 - smoothstep(0.004, 0.012 + px, abs(u - 0.27))) * slit;
  a *= 1.0 - 0.7 * (1.0 - smoothstep(0.005, 0.014 + px, abs(u - 0.83))) * slit;
  a *= smoothstep(0.0, 0.06, u) * (1.0 - smoothstep(0.88, 1.0, u));

  float along = dot(vPlane, vSun);
  float miss = length(vPlane - vSun * along);
  float shadow = along < 0.0 ? smoothstep(0.93, 1.05, miss) : 1.0;
  vec3 col = mix(vColor, vec3(1.0, 0.93, 0.82), 0.25 + 0.35 * fine) * (0.16 + 0.84 * shadow);
  gl_FragColor = vec4(col, a * 0.78);
  ${OUTPUT}
}
`;

/* -------------------------------- yorunge izleri -------------------------------- */

export const orbitVertex = /* glsl */ `
attribute vec3 aColor;
attribute vec3 aNormal; // yorunge duzleminin normali
varying vec3 vColor;
varying vec3 vRay;
varying vec3 vPlaneNormal;

void main() {
  vColor = aColor;
  vRay = position - cameraPosition;
  vPlaneNormal = aNormal;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

export const orbitFragment = /* glsl */ `
uniform float uFade;
varying vec3 vColor;
varying vec3 vRay;
varying vec3 vPlaneNormal;

void main() {
  // Duzlemine yandan bakilan yorunge daire degil, ekrani kesen basibos bir cizgi gibi gorunur.
  float tilt = abs(dot(normalize(vRay), vPlaneNormal));
  float a = 0.42 * uFade * smoothstep(0.025, 0.15, tilt);
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor, 1.0);
  ${OUTPUT}
  gl_FragColor.rgb *= a;
}
`;
