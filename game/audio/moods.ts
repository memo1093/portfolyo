/**
 * Bölge başına müzik karakteri. Notalar MIDI numarasıdır.
 * Taşıyıcı bant 300 Hz – 4 kHz'dir: dizüstü ve telefon hoparlörleri daha pesini vermez;
 * dip sesler yalnızca kulaklıkta ağırlık katar.
 */
import type { ZoneId } from "../types";

export interface Mood {
  /** Sürekli dip sesleri: [nota, seviye] (üç osilatör, bölgeler arasında kayarak geçer). */
  drone: ReadonlyArray<readonly [number, number]>;
  /** Dip seslerin ağır nefesinin hızı (Hz). */
  breath: number;
  /** Rastgele sırayla (art arda yinelenmeden) gezilen akorlar; yastık bir oktav üstten çalar. */
  chords: ReadonlyArray<readonly number[]>;
  /** Akor süresi aralığı (sn). */
  chordSeconds: readonly [number, number];
  padLevel: number;
  /** Yastık sesinin harmonik genlikleri (1. harmonikten başlar). */
  harmonics: readonly number[];
  /** Yastığın süzgeci: akor boyunca ilkinden ikincisine açılır (Hz). */
  padCutoff: readonly [number, number];
  /** Osilatör çiftlerinin akort farkı (sent). */
  detune: number;
  /** Ezgi notaları (pesten tize). */
  scale: readonly number[];
  bell: { ratio: number; index: number; decay: number; gain: number };
  /** Ezgi cümleleri arasındaki sessizlik (sn). */
  rest: readonly [number, number];
  /** Cümledeki nota sayısı ve notalar arası adım (sn). */
  phrase: readonly [number, number];
  step: number;
  /** Cümlenin hızlı, ışıltılı bir arpej olma olasılığı. */
  ripple: number;
  /** Akor notalarında gezinen hafif nabız: nota aralığı (sn), seviye, sönüm (sn). */
  pulse: { step: number; gain: number; decay: number };
  /** Yastığın üstündeki hava/ışıltı gürültüsünün seviyesi. */
  air: number;
}

export const MOODS: Record<ZoneId, Mood> = {
  // Güneş sistemi: re majör/lidyen; sıcak, geniş, yumuşak tokmaklar.
  solar: {
    drone: [
      [38, 0.4],
      [50, 0.3],
      [57, 0.22],
    ],
    breath: 0.05,
    chords: [
      [50, 57, 61, 66],
      [55, 59, 62, 69],
      [47, 57, 62, 66],
      [52, 59, 62, 66],
      [45, 57, 62, 64],
      [54, 57, 61, 64],
    ],
    chordSeconds: [11, 16],
    padLevel: 0.85,
    harmonics: [1, 0.5, 0.35, 0.22, 0.15, 0.1, 0.07, 0.05],
    padCutoff: [1400, 3600],
    detune: 6,
    scale: [74, 76, 78, 81, 83, 86, 88, 90, 93],
    bell: { ratio: 2, index: 0.9, decay: 0.85, gain: 0.13 },
    rest: [5, 11],
    phrase: [2, 5],
    step: 0.62,
    ripple: 0,
    pulse: { step: 0.31, gain: 0.05, decay: 0.2 },
    air: 0.034,
  },
  // Takımyıldızları: la majör; yüksek, kristal, ışıltılı arpejler.
  constellations: {
    drone: [
      [45, 0.26],
      [57, 0.22],
      [64, 0.16],
    ],
    breath: 0.09,
    chords: [
      [57, 64, 69, 71],
      [61, 64, 68, 71],
      [54, 61, 64, 69],
      [62, 66, 69, 73],
      [52, 59, 64, 71],
    ],
    chordSeconds: [8, 12],
    padLevel: 0.72,
    harmonics: [1, 0.2, 0.45, 0.1, 0.28, 0.06, 0.16, 0.04, 0.1],
    padCutoff: [2200, 6000],
    detune: 9,
    scale: [73, 76, 78, 81, 83, 85, 88, 90, 93],
    bell: { ratio: 3.5, index: 0.8, decay: 0.7, gain: 0.08 },
    rest: [2.5, 6],
    phrase: [3, 6],
    step: 0.38,
    ripple: 0.4,
    pulse: { step: 0.19, gain: 0.032, decay: 0.13 },
    air: 0.036,
  },
  // Solucan delikleri: re frigyen; pes, gergin, seyrek ve metalik.
  wormholes: {
    drone: [
      [38, 0.4],
      [50.3, 0.26],
      [56, 0.14],
    ],
    breath: 0.13,
    chords: [
      [50, 57, 62, 65],
      [51, 58, 62, 65],
      [53, 56, 60, 63],
      [48, 55, 58, 63],
      [50, 56, 63, 69],
    ],
    chordSeconds: [13, 18],
    padLevel: 0.95,
    harmonics: [1, 0.6, 0.45, 0.35, 0.28, 0.22, 0.17, 0.13, 0.1],
    padCutoff: [900, 2600],
    detune: 14,
    scale: [62, 63, 69, 70, 74, 75, 77, 81, 82],
    bell: { ratio: 1.414, index: 1.6, decay: 1.3, gain: 0.1 },
    rest: [7, 14],
    phrase: [1, 3],
    step: 1.3,
    ripple: 0,
    pulse: { step: 0.78, gain: 0.05, decay: 0.4 },
    air: 0.032,
  },
};
