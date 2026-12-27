/** Yolculuk sesleri: ışık hızı ve solucan deliği. Düğümler yolculuk boyunca yaşar. */
import { WARP } from "../constants";
import type { WormholeHud } from "../types";
import { filterNode, gainNode, glide, type Mixer } from "./mixer";
import { clamp01, drone, noiseLoop, releaseWhenEnded } from "./voices";

export interface Journey {
  /** Söner ve kaynaklarını kendisi durdurur. */
  release(): void;
}

/** Sönüşten sonra kaynakları durdurup düğümleri söker. */
function retire(ctx: AudioContext, sources: AudioScheduledSourceNode[], nodes: AudioNode[], seconds: number) {
  const end = ctx.currentTime + seconds;
  releaseWhenEnded(sources[0], [...sources, ...nodes]);
  for (const source of sources) source.stop(end);
}

/* -------------------------------- ışık hızı ------------------------------- */

/**
 * Şarj (WARP.spool) boyunca tırmanan, sonra sürekli akan uğultu.
 * `cruising`: ses yolculuğun ortasında açıldıysa şarj atlanır.
 */
export function startWarpRush(mixer: Mixer, calm: boolean, cruising: boolean): Journey {
  const { ctx } = mixer;
  const level = gainNode(ctx, 0);
  const send = gainNode(ctx, 0.25);
  level.connect(mixer.sfx);
  level.connect(send).connect(mixer.reverb);

  const noise = noiseLoop(mixer);
  const body = filterNode(ctx, "bandpass", 420, 0.6);
  const bodyGain = gainNode(ctx, 0.5);
  noise.connect(body).connect(bodyGain).connect(level);
  const air = filterNode(ctx, "highpass", 3200, 0.5);
  const airGain = gainNode(ctx, 0);
  noise.connect(air).connect(airGain).connect(level);

  // Işık çizgilerinin akışı: gövdenin hafif, düzenli dalgalanması.
  const flutterDepth = gainNode(ctx, calm ? 0.03 : 0.12);
  flutterDepth.connect(bodyGain.gain);
  const flutter = drone(ctx, "sine", 3, flutterDepth);

  const toneFilter = filterNode(ctx, "lowpass", 600, 1.1);
  const toneGain = gainNode(ctx, 0.13);
  toneFilter.connect(toneGain).connect(level);
  const root = drone(ctx, "sawtooth", 110, toneFilter);
  const fifth = drone(ctx, "sawtooth", 165.4, toneFilter);
  // Alt oktav: kulaklıkta ağırlık.
  const subGain = gainNode(ctx, 0.07);
  subGain.connect(level);
  const sub = drone(ctx, "sine", 55, subGain);

  const now = ctx.currentTime;
  const spool = cruising ? 0 : WARP.spool;
  const rush = now + spool;
  const loud = calm ? 0.6 : 1.35;
  const lift = calm ? 1.12 : 2;
  if (!cruising) {
    level.gain.setTargetAtTime(loud * 0.8, now, spool * 0.5);
    body.frequency.setTargetAtTime(calm ? 700 : 2400, now, spool * 0.6);
    toneFilter.frequency.setTargetAtTime(calm ? 900 : 3200, now, spool * 0.5);
    root.frequency.setTargetAtTime(110 * lift, now, spool * 0.55);
    fifth.frequency.setTargetAtTime(165.4 * lift, now, spool * 0.55);
    flutter.frequency.setTargetAtTime(calm ? 3 : 11, now, spool * 0.5);
  }
  level.gain.setTargetAtTime(loud, rush, 0.12);
  body.frequency.setTargetAtTime(calm ? 750 : 1400, rush, 0.4);
  toneFilter.frequency.setTargetAtTime(calm ? 800 : 2000, rush, 0.5);
  airGain.gain.setTargetAtTime(calm ? 0.015 : 0.06, rush, 0.25);

  return {
    release() {
      const at = ctx.currentTime;
      glide(level.gain, 0, at, 0.32);
      glide(body.frequency, 380, at, 0.35);
      glide(toneFilter.frequency, 420, at, 0.3);
      glide(root.frequency, 82, at, 0.4);
      glide(fifth.frequency, 123, at, 0.4);
      const nodes = [level, send, body, bodyGain, air, airGain, flutterDepth, toneFilter, toneGain, subGain];
      retire(ctx, [noise, flutter, root, fifth, sub], nodes, 3);
    },
  };
}

/* ------------------------------ solucan deliği ----------------------------- */

export interface WormholeBed extends Journey {
  /** Ağza yaklaşırken: çekim gücü (`HudState.pull`); 0'da yatak susar ama hazır bekler. */
  approach(pull: number): void;
  update(stage: WormholeHud["stage"], progress: number): void;
}

/** Yakalanma sınırındaki `pull`; yutulma şiddeti buradan 1'e tırmanır. */
const CAPTURE_PULL = 0.55;

/**
 * İlk çekim hissinden çıkışa kadar tek yatak. Yaklaşma ve yutulma aynı `strength` eğrisinde
 * ilerler; bu yüzden yakalanma anında sesin karakteri kopmaz, yalnızca hızlanır.
 */
export function startWormholeBed(mixer: Mixer, calm: boolean): WormholeBed {
  const { ctx } = mixer;
  const level = gainNode(ctx, calm ? 0.8 : 1.5);
  const send = gainNode(ctx, 0.35);
  level.connect(mixer.sfx);
  level.connect(send).connect(mixer.reverb);

  // Titreyen kazanç: çekim arttıkça hızlanır, "yutulma" hissini asıl bu verir.
  const shake = gainNode(ctx, 0.75);
  shake.connect(level);
  const shakeDepth = gainNode(ctx, calm ? 0.06 : 0.25);
  shakeDepth.connect(shake.gain);
  const shaker = drone(ctx, "sine", 1.5, shakeDepth);

  const noise = noiseLoop(mixer);
  const rumble = filterNode(ctx, "lowpass", 140, 0.9);
  const rumbleGain = gainNode(ctx, 0);
  noise.connect(rumble).connect(rumbleGain).connect(shake);
  // Kükreme: gürlemenin küçük hoparlörde de duyulan orta bandı.
  const roar = filterNode(ctx, "bandpass", 380, 0.8);
  const roarGain = gainNode(ctx, 0);
  noise.connect(roar).connect(roarGain).connect(shake);
  // Emiş: daha dar, tiz rüzgâr.
  const wind = filterNode(ctx, "bandpass", 700, 2.4);
  const windGain = gainNode(ctx, 0);
  noise.connect(wind).connect(windGain).connect(level);
  const windSway = gainNode(ctx, 0);
  windSway.connect(wind.frequency);
  const sway = drone(ctx, "sine", 0.4, windSway);
  const air = filterNode(ctx, "highpass", 4500, 0.5);
  const airGain = gainNode(ctx, 0);
  noise.connect(air).connect(airGain).connect(level);

  const subFilter = filterNode(ctx, "lowpass", 400, 0.8);
  const subGain = gainNode(ctx, 0);
  subFilter.connect(subGain).connect(shake);
  const subA = drone(ctx, "sawtooth", 73, subFilter);
  const subB = drone(ctx, "triangle", 110, subFilter);

  // Deliğin şarkısı: yaklaşırken tırmanır, tünelde beşli kadar yükselmeyi sürdürür.
  const songGain = gainNode(ctx, 0);
  songGain.connect(shake);
  const songA = drone(ctx, "triangle", 220, songGain);
  const songB = drone(ctx, "triangle", 331, songGain);

  /** 0 = çekim yok · 1 = ağızdan geçiş. `seconds`: depo adımlarını eriten zaman sabiti. */
  function draw(strength: number, seconds: number) {
    const now = ctx.currentTime;
    const s = clamp01(strength);
    const hard = s * s;
    const move = (param: AudioParam, target: number) => glide(param, target, now, seconds);
    move(rumble.frequency, 140 + 400 * s);
    move(rumbleGain.gain, 0.24 * s + 0.12 * hard);
    move(roar.frequency, 380 + (calm ? 400 : 1300) * hard);
    move(roarGain.gain, 0.5 * s + 0.2 * hard);
    move(wind.frequency, 700 + (calm ? 700 : 2600) * hard);
    move(windGain.gain, 0.34 * s + 0.24 * hard);
    move(windSway.gain, 90 * s);
    move(airGain.gain, 0.05 * hard);
    move(subFilter.frequency, 300 + 700 * s);
    move(subGain.gain, 0.05 * s + 0.07 * hard);
    move(subA.frequency, 73 + (calm ? 20 : 50) * hard);
    move(subB.frequency, 110 + (calm ? 30 : 76) * hard);
    const climb = 2 ** ((calm ? 0.5 : 1.4) * s);
    move(songA.frequency, 220 * climb);
    move(songB.frequency, 331 * climb);
    move(songGain.gain, 0.12 * s + 0.01 * hard);
    move(shaker.frequency, 1.5 + (calm ? 2 : 12) * hard);
  }

  return {
    approach(pull) {
      draw(pull, 0.3);
    },
    update(stage, value) {
      if (stage === "exit") return;
      const p = clamp01(value);
      if (stage === "capture") {
        draw(CAPTURE_PULL + (1 - CAPTURE_PULL) * p, 0.13);
        return;
      }
      if (stage === "enter") {
        draw(1, 0.13);
        return;
      }
      const now = ctx.currentTime;
      const move = (param: AudioParam, target: number) => glide(param, target, now, 0.16);
      const arch = Math.sin(Math.PI * p);
      move(rumble.frequency, 260 + 160 * arch);
      move(rumbleGain.gain, 0.22);
      move(roar.frequency, 650 + 450 * arch);
      move(roarGain.gain, 0.34);
      move(wind.frequency, 1100 + 900 * arch + 1500 * p * p);
      move(windGain.gain, 0.32 + 0.16 * p);
      move(windSway.gain, calm ? 80 : 380);
      move(sway.frequency, 0.35 + 0.9 * p);
      move(airGain.gain, 0.03 + 0.03 * p);
      move(subFilter.frequency, 700);
      move(subGain.gain, 0.06);
      move(subA.frequency, 73.4 * 2 ** ((7 * p) / 12));
      move(subB.frequency, 110 * 2 ** ((7 * p) / 12));
      move(shaker.frequency, 6.5 - 3 * arch + 5 * p * p);
      move(songGain.gain, 0.09 + 0.04 * p);
      move(songA.frequency, 293.7 * 2 ** ((7 * p) / 12));
      move(songB.frequency, 441 * 2 ** ((7 * p) / 12));
    },
    release() {
      const at = ctx.currentTime;
      glide(level.gain, 0, at, 0.4);
      const nodes = [level, send, shake, shakeDepth, rumble, rumbleGain, roar, roarGain];
      nodes.push(wind, windGain, windSway, air, airGain, subFilter, subGain, songGain);
      retire(ctx, [noise, shaker, subA, subB, sway, songA, songB], nodes, 3.6);
    },
  };
}
