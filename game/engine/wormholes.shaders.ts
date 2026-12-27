/**
 * Solucan deliği shader'ları. Büyük harfli sabitler malzemenin `defines` alanından gelir.
 * Konumlar bölge merkezine göredir ve doğrudan görüş uzayına çevrilir (`modelViewMatrix` CPU'da
 * çift duyarlıkla çarpılır): mutlak dünya koordinatı (±75 000) float32'de titrer, shader'a girmez.
 */
import { ribbonVertexChunk } from "./wormholes.ribbon";

/** Ağız başına durum — x: 0..1 çekim · y: birikmiş dönüş fazı (hız değişince desen sıçramasın). */
const mouthUniforms = /* glsl */ `
uniform vec2 uMouth[MOUTH_COUNT];
/** Yutarken ağız gemiye doğru açılır. */
float swell(float pull) { return 1.0 + 0.2 * pull * pull; }
`;

/* ----------------------------------- halka ---------------------------------- */

export const rimVertex = /* glsl */ `
${mouthUniforms}
varying vec3 vNormalV;
varying vec3 vViewV;
varying vec3 vColor;
varying vec2 vRing;
varying float vTube;
varying float vNear;
varying vec2 vMouth;

void main() {
  vMouth = uMouth[gl_InstanceID];
  float radius = length(instanceMatrix[0].xyz);
  float dist = length((modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz);
  // Boru uzakta kalınlaşır; ekranda bir pikselin altına inip titremez.
  float grow = clamp(dist * 0.0012 / radius - RIM_TUBE, 0.0, 0.06);
  vec3 p = position * swell(vMouth.x) + normal * grow;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);

  gl_Position = projectionMatrix * mv;
  vNormalV = mat3(modelViewMatrix) * mat3(instanceMatrix) * normal;
  vViewV = -mv.xyz;
  vColor = instanceColor;
  vRing = position.xy;
  vTube = atan(normal.z, dot(normal.xy, normalize(position.xy)));
  vNear = 1.0 - smoothstep(2.0, 12.0, dist / radius);
}
`;

export const rimFragment = /* glsl */ `
uniform float uFade;
varying vec3 vNormalV;
varying vec3 vViewV;
varying vec3 vColor;
varying vec2 vRing;
varying float vTube;
varying float vNear;
varying vec2 vMouth;

void main() {
  float facing = abs(dot(normalize(vNormalV), normalize(vViewV)));
  float a = atan(vRing.y, vRing.x);
  float t = vMouth.y;
  // Halka üzerinde dolaşan üç ışık yayı; yakında boruya sarılan plazma telleri seçilir.
  float run = 0.5 + 0.5 * sin(a * 3.0 - t * 1.6);
  run *= run;
  float strand = 0.5 + 0.5 * sin(a * 28.0 + vTube * 3.0 - t * 4.0 + 2.6 * sin(a * 5.0 + t) + 1.7 * sin(a * 13.0 - vTube * 2.0));
  strand = strand * strand * strand * strand * vNear;
  float core = facing * facing * (0.35 + 0.3 * run + 0.3 * vMouth.x) + strand * 0.4;
  vec3 col = vColor * (0.7 + 0.45 * run + 0.5 * vMouth.x) * (1.0 - 0.2 * vNear * (1.0 - strand));
  gl_FragColor = vec4(mix(col, vec3(1.0), clamp(core, 0.0, 1.0)), uFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/* ---------------------------------- girdap ---------------------------------- */

export const vortexVertex = /* glsl */ `
${mouthUniforms}
varying vec2 vP;
varying vec3 vDir;
varying vec3 vColor;
varying float vNear;
varying float vPlane;
varying float vSeed;
varying vec2 vMouth;

void main() {
  vMouth = uMouth[gl_InstanceID];
  mat3 basis = mat3(modelViewMatrix) * mat3(instanceMatrix);
  vec3 center = (modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
  float radius = length(instanceMatrix[0].xyz);
  vec3 p = center + basis * position * swell(vMouth.x);
  gl_Position = projectionMatrix * vec4(p, 1.0);

  vP = position.xy;
  // Bakış yönü ağzın yerel uzayında (dönüşün tersi = devriği; ölçek yalnızca uzunluğu etkiler).
  vDir = transpose(basis) * p / radius;
  vColor = instanceColor;
  vNear = 1.0 - smoothstep(2.0, 12.0, length(center) / radius);
  // Kamera disk düzleminden geçerken yüzey aniden kesilmesin.
  vPlane = smoothstep(4.0, 36.0, abs(dot(basis[2] / radius, center)));
  // Konumdan türetilir: örnekler derinliğe göre yer değiştirse de desen sıçramaz.
  vSeed = dot(instanceMatrix[3].xyz, vec3(0.0013, 0.0021, 0.0017));
}
`;

/**
 * Çıktı önçarpımlıdır: içerisi arka planı örter, birikim diski yalnızca ışık ekler.
 * İçeride ışın, daralan bir huninin duvarıyla kesiştirilir; derinlik ve paralaks gerçektir.
 */
export const vortexFragment = /* glsl */ `
uniform float uFade;
uniform float uFlash;
uniform vec3 uAccent;
varying vec2 vP;
varying vec3 vDir;
varying vec3 vColor;
varying float vNear;
varying float vPlane;
varying float vSeed;
varying vec2 vMouth;

float wall(float z) { return 0.17 + 0.83 * exp(-1.25 * z); }

void main() {
  float r = length(vP);
  if (r > OUTER) discard;

  float pull = vMouth.x;
  float t = vMouth.y + vSeed;
  vec3 emission;
  float cover;

  if (r < 1.0) {
    vec3 dir = normalize(vDir);
    vec2 slope = dir.xy / max(abs(dir.z), 0.2);

    float z = 0.0;
    float gap = 1.0 - r;
    float dz = FIRST_STEP;
    float hit = 0.0;
    for (int i = 0; i < MARCH_STEPS; i++) {
      float next = wall(z + dz) - length(vP + slope * (z + dz));
      if (next < 0.0) {
        z += dz * gap / max(gap - next, 0.0001);
        hit = 1.0;
        break;
      }
      z += dz;
      gap = next;
      dz *= STEP_GROWTH;
    }
    vec2 q = vP + slope * z;
    float a = atan(q.y, q.x);

    // Duvara sarılıp derine akan kollar; açısal katsayılar tam sayı olduğundan dikiş oluşmaz.
    float arms = 0.5 + 0.5 * sin(a * 3.0 - z * 5.0 + t * 1.9);
    float fine = 0.5 + 0.5 * sin(a * 8.0 - z * 12.0 + t * 3.1 + arms * 1.8);
    float wisps = 0.5 + 0.5 * sin(a * 19.0 - z * 21.0 + t * 4.3 + fine * 2.2);
    float swirl = arms * arms * 0.6 + arms * fine * 0.7 + fine * wisps * 0.45 * vNear;

    vec3 tint = mix(vColor, uAccent, 0.4 * (0.5 + 0.5 * sin(a + z * 1.4 + t * 0.4)));
    float deep = exp(-z * 0.55);
    emission = tint * swirl * deep * (0.75 + 0.3 * vNear + 0.5 * pull) * hit;
    // Boğazın en dar yerinde biriken ışık halkası.
    float ring = exp(-(z - 2.3) * (z - 2.3) * 1.8) * hit;
    emission += mix(tint, vec3(1.0), 0.65 * ring) * ring * (0.8 + 0.5 * fine);
    // Dipteki uzak ışık: normalde iğne ucu, yutarken görüşü doldurur.
    float well = length(vP + slope * 3.2);
    emission += mix(vColor, vec3(1.0), 0.7) * exp(-well * mix(22.0, 3.2, pull * pull)) * (0.35 + 1.1 * pull);
    // Kenarda bükülen ışık.
    float lens = smoothstep(0.72, 1.0, r);
    emission += mix(vColor, vec3(1.0), lens * 0.4) * lens * lens * lens * 0.9;
    emission += vColor * uFlash * pull * pull * pull * pull * 0.3;
    cover = 0.97;
  } else {
    // Birikim diski: içe doğru kıvrılan, kenara yaklaştıkça ısınan teller.
    float k = 1.0 - (r - 1.0) / (OUTER - 1.0);
    float a = atan(vP.y, vP.x);
    float l = log(r);
    float arms = 0.5 + 0.5 * sin(a * 3.0 + l * 7.0 + t * 1.9);
    float fine = 0.5 + 0.5 * sin(a * 10.0 + l * 30.0 + t * 3.4 + arms * 2.0);
    float dust = 0.5 + 0.5 * sin(a * 23.0 + l * 64.0 + t * 4.6 + fine * 2.0);
    float matter = 0.16 + arms * 0.45 + arms * fine * 0.7 + fine * dust * 0.4 * vNear;
    float hot = exp(-(r - 1.0) * 7.0);
    emission = mix(vColor, vec3(1.0), hot * 0.5) * (k * k * matter * (0.5 + 0.5 * pull) + hot * 0.55);
    emission *= smoothstep(0.0, 0.12, k);
    cover = 0.0;
  }

  gl_FragColor = vec4(emission, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Renk dönüşümü doğrusal değildir; sönümleme bu yüzden ondan sonra uygulanır.
  gl_FragColor = vec4(gl_FragColor.rgb, cover) * uFade * vPlane;
}
`;

/* -------------------------------- çekim akıntısı ------------------------------- */

/** Her örnek, çekim alanının kenarından boğaza sarmal çizen bir kuyruklu ışık şerididir. */
export const streamVertex = /* glsl */ `
${mouthUniforms}
${ribbonVertexChunk}
/** x: başlangıç fazı · y: açı (0..1) · z: düzlemden sapma (−1..1) · w: ağız dizini */
attribute vec4 aStream;
varying vec3 vColor;
varying vec2 vUvR;
varying float vAlpha;

/** u: 0 (çekim alanının kenarı) → 1 (boğaz); birim = ağız yarıçapı. */
vec3 path(float u) {
  float r = mix(PULL_EXTENT, 0.45, pow(u, 1.5));
  float a = aStream.y * 6.2831853 - log(r) * 2.33;
  return vec3(cos(a) * r, sin(a) * r, aStream.z * 0.13 * r * r);
}

void main() {
  vec2 mouth = uMouth[int(aStream.w + 0.5)];
  float s = position.x; // 0 kuyruk → 1 baş
  float head = fract(aStream.x + mouth.y * (0.07 + 0.05 * fract(aStream.y * 17.0))) * 1.25;
  float u = head - (1.0 - s) * 0.25;
  float c = clamp(u, 0.0, 1.0);

  mat4 local = modelViewMatrix * instanceMatrix;
  vec4 mv = local * vec4(path(c), 1.0);
  vec3 tangent = mat3(local) * (path(min(c + 0.01, 1.01)) - path(c - 0.01 * step(0.01, c)));
  float radius = length(instanceMatrix[0].xyz);
  mv = expandRibbon(mv, normalize(tangent), position.y, radius * (0.008 + 0.012 * mouth.x) * (0.25 + 0.75 * s));
  gl_Position = projectionMatrix * mv;

  vColor = instanceColor;
  vUvR = position.xy;
  float inside = step(0.0, u) * step(u, 1.0);
  vAlpha = inside * smoothstep(0.0, 0.2, c) * (1.0 - smoothstep(0.86, 1.0, c)) * (0.4 + 0.6 * mouth.x);
}
`;

export const streamFragment = /* glsl */ `
uniform float uFade;
varying vec3 vColor;
varying vec2 vUvR;
varying float vAlpha;

void main() {
  float across = 1.0 - abs(vUvR.y);
  float tail = vUvR.x * vUvR.x;
  gl_FragColor = vec4(mix(vColor, vec3(1.0), tail * tail * 0.75), across * across * tail * vAlpha * uFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/* ------------------------------- zaman çizgisi ------------------------------ */

export const pathVertex = /* glsl */ `
${ribbonVertexChunk}
attribute vec3 aTangent;
attribute vec3 aColor;
attribute vec4 aRibbon;
varying vec3 vColor;
varying vec3 vPath;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  mv = expandRibbon(mv, mat3(modelViewMatrix) * aTangent, aRibbon.y, aRibbon.z);
  gl_Position = projectionMatrix * mv;
  vColor = aColor;
  vPath = vec3(aRibbon.x, aRibbon.y, aRibbon.w);
}
`;

/** Tür: 0 = sabit çizgi (eksen, durak halkası) · 1 = tüp teli · 2 = tüp kaburgası */
export const pathFragment = /* glsl */ `
uniform float uTime;
uniform float uFade;
varying vec3 vColor;
varying vec3 vPath;

void main() {
  float across = 1.0 - abs(vPath.y);
  float strand = step(0.5, vPath.z) * (1.0 - step(1.5, vPath.z));
  float rib = step(1.5, vPath.z);

  // Kesikler tellerde çıkışa doğru akar.
  float s = (vPath.x - uTime * 420.0 * strand) / 300.0;
  float w = fwidth(vPath.x / 300.0);
  float f = abs(fract(s) - 0.5) * 2.0;
  float dash = smoothstep(0.4 - w, 0.4 + w, f);
  // Kesikler piksel altına inince ortalama değere geçilir (moiré olmasın).
  dash = mix(dash, 0.55, smoothstep(0.25, 0.7, w));

  // Mutlak uzunlukta aralıklı enerji paketleri: uzun yolda daha çok paket görünür.
  // Kaburgalarda vPath.x halkanın tüp üzerindeki konumudur; paket geçerken halka parlar.
  float behind = fract(uTime * 0.55 - vPath.x / 3600.0);
  float pulse = exp(-behind * 11.0) * max(strand, rib);

  float alpha = mix(0.34 * dash, 0.3 * dash + 0.08, strand);
  alpha = mix(alpha, 0.13, rib) + pulse * mix(0.75, 0.6, rib);
  alpha *= across * (0.45 + 0.55 * across);

  gl_FragColor = vec4(mix(vColor, vec3(1.0), pulse * 0.55), alpha * uFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/* ----------------------------------- tünel ---------------------------------- */

export const tunnelVertex = /* glsl */ `
/** Uzak ucun yanal kayması (birim). */
uniform vec2 uBend;
uniform vec2 uCurl;
varying vec3 vP;

void main() {
  vP = position;
  float d = clamp(-position.z / TUNNEL_AHEAD, 0.0, 1.0);
  vec3 p = position;
  // Geminin çevresi düz kalır; kıvrım yalnızca ileride büyür, kamera duvara girmez.
  p.xy += uBend * d * d + uCurl * sin(d * 6.2831853) * d * d;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

/** Ekranın tamamını kaplar: gürültü yerine birkaç sinüs ve hücre karması kullanılır. */
export const tunnelFragment = /* glsl */ `
#define TAU 6.2831853
uniform float uFlow;
uniform float uAlpha;
uniform float uStreak;
uniform float uFlash;
/** 0..1 geçişin ilerlemesi. */
uniform float uProgress;
uniform vec3 uColor;
uniform vec3 uExitColor;
uniform vec3 uDeep;
varying vec3 vP;

float hash(float n) {
  return fract(sin(n * 127.1 + 3.7) * 43758.5453);
}

void main() {
  float d = -vP.z; // ileri yönde artar
  float k = d / TUNNEL_AHEAD;
  float turn = atan(vP.y, vP.x) / TAU + d * 0.00028 + uFlow * 0.035;

  // Renk çıkışa doğru kayar; değişim önce ileride görünür, sonra gemiye ulaşır.
  vec3 tint = mix(uColor, uExitColor, smoothstep(0.25, 1.15, uProgress + k * 0.35) * 0.75);

  // d + akış sabit fazı: desen kameraya doğru gelir.
  float band = 0.5 + 0.5 * sin(d * 0.0085 + uFlow * 5.0 + sin(turn * TAU * 3.0) * 1.4);
  float mist = 0.5 + 0.5 * sin(turn * TAU * 5.0 + d * 0.004 + uFlow * 1.7 + band * 1.5);
  float vein = 0.5 + 0.5 * sin(turn * TAU * 11.0 - d * 0.006 - uFlow * 2.3 + mist * 3.0);
  vec3 col = uDeep + tint * (0.06 + 0.3 * band * mist + 0.1 * mist + 0.16 * vein * vein * vein);

  float streak = 0.0;
  for (int i = 0; i < STREAK_LAYERS; i++) {
    float layer = float(i);
    float cells = 38.0 + layer * 29.0;
    float u = fract(turn) * cells;
    float h = hash(floor(u) + layer * 71.0);
    float x = 1.0 - abs(fract(u) - 0.5) * 2.0;
    float p = fract(d * (0.0007 + 0.0005 * h) + uFlow * (1.2 + 0.9 * h) + h * 9.0);
    float tail = 1.0 - p;
    tail *= tail;
    tail *= tail;
    streak += x * x * x * tail * smoothstep(0.0, 0.03, p) * step(0.35, h);
  }
  col += mix(tint, vec3(1.0), 0.45) * streak * uStreak;

  // Çıkış ışığı: başta uzak bir parıltı, sona doğru duvarlar boyunca gemiye yaklaşır.
  // Uç kapak ve duvarlar aynı parlaklığa eridiği için kenar görünmez.
  float grow = uProgress * uProgress * uProgress;
  // 1/k ekrandaki açısal yarıçapla orantılıdır; parıltı ekranda düzgün yayılır.
  float ahead = smoothstep(0.0, 1.0, 1.0 - (1.0 / max(k, 0.001) - 1.0) / mix(4.5, 16.0, grow));
  col = mix(col, tint * mix(0.55, 1.0, uProgress), ahead);
  col = mix(col, mix(tint, vec3(1.0), 0.7) * 1.15, ahead * ahead * mix(0.6, 1.0, uProgress));
  col *= 1.0 - smoothstep(TUNNEL_BEHIND * 0.3, TUNNEL_BEHIND * 0.85, vP.z);
  col = mix(col, mix(tint, vec3(1.0), 0.15) * 1.15, uFlash);

  gl_FragColor = vec4(col, uAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
