/** Uçuş boyunca açık kalan yataklar: motor ve gök cisminin çekim uğultusu. */
import { FLIGHT } from "../constants";
import { filterNode, gainNode, glide, type Mixer } from "./mixer";
import { clamp01, drone, hash, noiseLoop } from "./voices";

/** Hız oranının tam gaz / tam fren altındaki değişim hızları (1/sn). */
const FULL_ACCEL = FLIGHT.accel / FLIGHT.maxSpeed;
const FULL_BRAKE = FLIGHT.brake / FLIGHT.maxSpeed;
/** Bundan seyrek gelen örneklerden ivme çıkarılmaz (duraklatma, sabit hız sonrası). */
const MAX_SAMPLE_GAP = 0.35;

export interface EngineBed {
  /** `level`: ışık hızı/solucan deliğinde motorun geri çekilme oranı. */
  update(speed: number, level: number): void;
  dispose(): void;
}

export function createEngineBed(mixer: Mixer): EngineBed {
  const { ctx } = mixer;
  const out = gainNode(ctx, 0);
  out.connect(mixer.sfx);

  const noise = noiseLoop(mixer);
  // Egzoz: gövdeli orta bant + tiz hava.
  const jetFilter = filterNode(ctx, "bandpass", 500, 0.6);
  const jetGain = gainNode(ctx, 0);
  noise.connect(jetFilter).connect(jetGain).connect(out);
  const hissFilter = filterNode(ctx, "highpass", 3000, 0.5);
  const hissGain = gainNode(ctx, 0);
  noise.connect(hissFilter).connect(hissGain).connect(out);

  // Motorun sesi: harmonikleri küçük hoparlörde de duyulan testere dişi çifti.
  const voiceFilter = filterNode(ctx, "lowpass", 500, 1.1);
  const voiceGain = gainNode(ctx, 0);
  voiceFilter.connect(voiceGain).connect(out);
  const voiceA = drone(ctx, "sawtooth", 98, voiceFilter);
  const voiceB = drone(ctx, "sawtooth", 99, voiceFilter);
  // Alt oktav yalnızca ağırlık katar.
  const subGain = gainNode(ctx, 0);
  subGain.connect(out);
  const sub = drone(ctx, "sine", 49, subGain);

  const whineGain = gainNode(ctx, 0);
  whineGain.connect(out);
  const whine = drone(ctx, "triangle", 330, whineGain);

  let lastSpeed = -1;
  let lastTime = 0;
  let lastLevel = -1;

  /** Bütün parametreleri hıza ve itkiye (−1 fren … 1 gaz) göre hedefe kaydırır. */
  function aim(speed: number, push: number, at: number, seconds: number, reset: boolean) {
    const gas = Math.max(0, push);
    const brake = Math.max(0, -push);
    const soft = 1 - 0.55 * brake;
    const move = (param: AudioParam, value: number) => {
      if (reset) glide(param, value, at, seconds);
      else param.setTargetAtTime(value, at, seconds);
    };
    move(jetGain.gain, (0.006 + 0.26 * speed ** 1.1 + 0.18 * gas) * soft);
    move(jetFilter.frequency, (420 + 1100 * speed + 700 * gas) * soft);
    move(hissGain.gain, (0.022 * speed + 0.03 * gas) * soft);
    move(voiceGain.gain, (0.006 + 0.075 * speed ** 0.8 + 0.06 * gas) * soft);
    move(voiceFilter.frequency, 420 + 1500 * speed + 900 * gas - 150 * brake);
    move(subGain.gain, (0.01 + 0.045 * speed + 0.03 * gas) * soft);
    move(whineGain.gain, (0.022 * speed + 0.014 * gas) * soft);
    const pitch = 92 + 74 * speed + 20 * gas - 10 * brake;
    move(voiceA.frequency, pitch);
    move(voiceB.frequency, pitch * 1.009);
    move(sub.frequency, pitch / 2);
    move(whine.frequency, 330 + 760 * speed + 110 * gas - 60 * brake);
  }

  return {
    update(speed, level) {
      const now = ctx.currentTime;
      if (level !== lastLevel) {
        lastLevel = level;
        glide(out.gain, level, now, 0.35);
      }
      if (speed === lastSpeed) return;
      const gap = now - lastTime;
      const known = lastSpeed >= 0 && gap > 0.02 && gap < MAX_SAMPLE_GAP;
      const rate = known ? (speed - lastSpeed) / gap : 0;
      const push = rate > 0 ? clamp01(rate / FULL_ACCEL) : -clamp01(-rate / FULL_BRAKE);
      lastSpeed = speed;
      lastTime = now;
      aim(speed, push, now, 0.14, true);
      // Hız sabitlenince depo yazılmaz; itki payı kendiliğinden sönsün diye dönüş baştan planlanır.
      if (push !== 0) aim(speed, 0, now + 0.28, 0.4, false);
    },
    dispose() {
      for (const source of [noise, voiceA, voiceB, sub, whine]) source.stop();
    },
  };
}

export interface GravityHum {
  /** `amount`: yüzey çekimine oran (0..1) · `bodyId`: çeken gövde (perdeyi belirler). */
  update(amount: number, bodyId: string | null): void;
  dispose(): void;
}

/** Gezegenlerin perdeleri (Hz): re, mi, sol, la. */
const HUM_PITCHES = [146.8, 164.8, 196, 220] as const;
const SUN_PITCH = 110;

/** Çekim güçlendikçe yükselen, parlayan ve vuruşu hızlanan uğultu. */
export function createGravityHum(mixer: Mixer): GravityHum {
  const { ctx } = mixer;
  const gain = gainNode(ctx, 0);
  const filter = filterNode(ctx, "lowpass", 500, 0.8);
  filter.connect(gain).connect(mixer.sfx);
  const low = drone(ctx, "triangle", HUM_PITCHES[0], filter);
  const beat = drone(ctx, "sawtooth", HUM_PITCHES[0], filter);
  const high = drone(ctx, "triangle", HUM_PITCHES[0] * 3, filter);
  let lastAmount = -1;
  let lastBody: string | null = null;
  let pitch: number = HUM_PITCHES[0];

  return {
    update(amount, bodyId) {
      if (amount === lastAmount && bodyId === lastBody) return;
      // Alandan çıkarken (null) son perde korunur ki sönerken kaymasın.
      if (bodyId !== null && bodyId !== lastBody) {
        pitch = bodyId === "sun" ? SUN_PITCH : HUM_PITCHES[hash(bodyId) % HUM_PITCHES.length];
      }
      lastAmount = amount;
      lastBody = bodyId;
      const now = ctx.currentTime;
      // Depo 0,05'lik adımlarla yazılır; uzun zaman sabiti basamakları eritir.
      glide(gain.gain, 0.07 * amount ** 0.8, now, 0.4);
      glide(filter.frequency, 450 + 1500 * amount, now, 0.4);
      glide(low.frequency, pitch, now, 0.4);
      glide(beat.frequency, pitch + 0.6 + 4.5 * amount, now, 0.4);
      glide(high.frequency, pitch * 3 * (1 + 0.004 * amount), now, 0.4);
    },
    dispose() {
      for (const source of [low, beat, high]) source.stop();
    },
  };
}
