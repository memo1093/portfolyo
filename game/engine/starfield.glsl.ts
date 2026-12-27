/** Yıldız alanı shader'ları. Tüm renkler görüntü (sRGB) uzayında hesaplanıp en sonda çevrilir. */
import { CAMERA } from "../constants";

/** Görüntü uzayındaki rengi, renderer'ın çıktı uzayına sorunsuz bağlar. */
const DISPLAY_TO_OUTPUT = /* glsl */ `
  gl_FragColor.rgb = sRGBTransferEOTF(vec4(gl_FragColor.rgb, 1.0)).rgb;
  #include <colorspace_fragment>
`;

export const nebulaVertex = /* glsl */ `
varying vec3 vDir;
varying vec2 vView;

void main() {
  // Tam ekran üçgen: köşeden bakış yönü çıkarılır, küre ağı gerekmez.
  vec2 p = position.xy;
  vec3 view = vec3(p.x / projectionMatrix[0][0], p.y / projectionMatrix[1][1], -1.0);
  vView = view.xy;
  vDir = transpose(mat3(viewMatrix)) * view;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

export const nebulaFragment = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uBase;
uniform vec3 uTintA;
uniform vec3 uTintB;
uniform vec3 uTintC;
uniform float uWarp;
varying vec3 vDir;
varying vec2 vView;

void main() {
  vec3 d = normalize(vDir);
  vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
  // Mipmap yok: atan dikişinde türev sıçraması görünmez.
  vec4 m = texture2D(uMap, uv);
  vec3 col = uBase + uTintA * m.r + uTintB * m.g + uTintC * m.b;
  // Alfa kanali: yildiz kumelerinin cozulmemis isigi
  col += vec3(0.42, 0.5, 0.72) * m.a * (1.0 - uWarp);
  float r2 = dot(vView, vView);
  col *= 1.0 - 0.45 * uWarp;
  col += vec3(0.10, 0.26, 0.48) * uWarp * exp(-r2 * 5.0) + vec3(0.32, 0.38, 0.42) * uWarp * exp(-r2 * 60.0);
  // Koyu geçişlerdeki 8 bit bantlaşmasını kıran sabit gren.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  col += (grain - 0.5) / 160.0;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
  ${DISPLAY_TO_OUTPUT}
}
`;

export const starVertex = /* glsl */ `
attribute vec3 aColor;
// x: boyut (CSS px), y: parlaklik, z: parildama evresi, w: 0 nokta .. 1 haleli dev
attribute vec4 aStar;
uniform float uTime;
uniform float uTwinkle;
uniform float uPixelRatio;
uniform float uWarp;
varying vec3 vColor;
varying float vAlpha;
varying float vGiant;

void main() {
  // Yalnızca kamera dönüşü uygulanır → yıldızlar sonsuzda.
  vec3 v = mat3(viewMatrix) * position;
  // Işık hızında yıldızlar kaçış noktasından dışa doğru süzülür.
  v.z += uWarp * uWarp * 0.62;
  gl_Position = projectionMatrix * vec4(v * 100.0, 1.0);

  float size = aStar.x * uPixelRatio;
  float drawn = max(size, 1.6);
  gl_PointSize = drawn;
  float tw = 1.0 - uTwinkle * (0.5 + 0.5 * sin(uTime * (0.6 + fract(aStar.z * 7.13) * 1.9) + aStar.z * 6.2831853));
  // 1.6 pikselden küçükler küçültülmek yerine soluklaşır (kamera dönerken titremez).
  vAlpha = aStar.y * tw * min(1.0, (size * size) / (drawn * drawn)) * (1.0 - mix(0.75, 1.0, step(0.01, aStar.w)) * uWarp);
  vGiant = aStar.w;
  vColor = mix(aColor, vec3(0.62, 0.84, 1.0), uWarp * 0.7);
}
`;

export const starFragment = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vGiant;

void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(c, c);
  if (d2 > 1.0) discard;
  float fall = 1.0 - d2;
  float core = fall * fall;
  if (vGiant > 0.01) {
    // Dev yildiz: kucuk parlak cekirdek + yumusak hale; en parlaklarda ince kirinim kollari
    vec2 a = abs(c);
    float spikes = exp(-a.x * 34.0) * (1.0 - smoothstep(0.0, 0.95, a.y))
      + exp(-a.y * 34.0) * (1.0 - smoothstep(0.0, 0.95, a.x));
    core = exp(-d2 * 95.0) * 1.3 + exp(-d2 * 15.0) * 0.3 * fall + core * fall * 0.09
      + spikes * spikes * 0.4 * smoothstep(0.45, 1.0, vGiant);
    core = min(core, 1.0);
  }
  gl_FragColor = vec4(mix(vColor, vec3(1.0), core * 0.35), core * vAlpha);
  ${DISPLAY_TO_OUTPUT}
}
`;

/** Çizginin kamera önündeki derinlik periyodu (dünya birimi). */
export const STREAK_DEPTH = 1400;

export const streakVertex = /* glsl */ `
#define NEAR ${(CAMERA.near * 1.1).toFixed(2)}
// x: aci, y: eksene uzaklik, z: derinlik evresi 0..1, w: rastgele
attribute vec4 aStreak;
attribute vec3 aColor;
uniform float uTravel;
uniform float uWarp;
uniform float uGain;
uniform vec2 uResolution;
uniform float uPixelRatio;
varying vec3 vColor;
varying vec2 vUv;
varying float vAlpha;

void main() {
  float span = ${STREAK_DEPTH.toFixed(1)};
  float len = (0.03 + 0.97 * uWarp * uWarp) * (180.0 + 320.0 * aStreak.w);
  // Baş kameranın arkasına "len" kadar geçebilsin ki kuyruk görünürken sıçramasın.
  float z = fract(aStreak.z + uTravel) * (span + len) - span;
  float headZ = min(z, -NEAR);
  float tailZ = min(z - len, -NEAR);
  vec2 xy = vec2(cos(aStreak.x), sin(aStreak.x)) * aStreak.y;

  vec4 head = projectionMatrix * vec4(xy, headZ, 1.0);
  vec4 tail = projectionMatrix * vec4(xy, tailZ, 1.0);
  // Kaçış noktası eksende olduğundan ekrandaki çizgi yönü hep radyaldir.
  vec2 side = vec2(-sin(aStreak.x), cos(aStreak.x));

  float t = position.x;
  vec4 clip = mix(tail, head, t);
  float depth = -mix(tailZ, headZ, t);
  float px = clamp(260.0 / depth, 0.9, 2.6 + aStreak.w * 1.6) * uPixelRatio;
  clip.xy += side * position.y * px / uResolution * clip.w;
  gl_Position = clip;

  vUv = vec2(t, position.y);
  float fadeIn = smoothstep(-span, -span * 0.55, z);
  vAlpha = uGain * fadeIn * (0.3 + 0.7 * aStreak.w);
  vColor = mix(aColor, mix(vec3(0.45, 0.72, 1.0), vec3(0.85, 0.95, 1.0), aStreak.w), uWarp * 0.8);
}
`;

export const streakFragment = /* glsl */ `
varying vec3 vColor;
varying vec2 vUv;
varying float vAlpha;

void main() {
  float across = 1.0 - vUv.y * vUv.y;
  float along = vUv.x * vUv.x * (1.0 - smoothstep(0.94, 1.0, vUv.x));
  gl_FragColor = vec4(mix(vColor, vec3(1.0), along * 0.4), across * along * vAlpha);
  ${DISPLAY_TO_OUTPUT}
}
`;
