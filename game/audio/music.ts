/**
 * Üretken uzay müziği: kesintisiz dip sesi ve hava + ağır akor yastıkları + seyrek çan
 * cümleleri + gelip giden hafif bir nabız (akor notalarında gezinen arpej).
 * Akorlar ve cümleler rastgele ama kurallıdır; bu yüzden aynı döngü iki kez duyulmaz.
 * Notalar `tick` ile kısa bir ufuk için önceden planlanır (kare başına iş yoktur).
 */
import type { ZoneId } from "../types";
import { filterNode, gainNode, glide, panNode, type Mixer } from "./mixer";
import { MOODS, type Mood } from "./moods";
import { drone, midi, noiseLoop, playBell, playTone, releaseWhenEnded } from "./voices";

const PAD_ATTACK = 4.5;
const PAD_RELEASE = 6;
/** Bölge değişince eski akorun sönme zaman sabiti (sn). */
const CROSSFADE = 1.5;
const PAD_GAIN = 0.045;
const DRONE_GAIN = 0.07;
/** Akorun kök sesinin (asıl oktavında) yastığa oranı. */
const ROOT_LEVEL = 0.7;
/** Açılışta ses hemen belli olsun: ilk akor çabuk yükselir, ezgi beklemez. */
const OPENING_ATTACK = 0.45;
const OPENING_MOTIF = [0, 2, 4, 6];
/** Nabzın çaldığı ve sustuğu bölümler (sn). */
const PULSE_ON = [18, 30] as const;
const PULSE_OFF = [8, 16] as const;

interface Pad {
  /** Bölge değişiminde akoru zarfından bağımsız söndürür. */
  fade: GainNode;
  voices: OscillatorNode[];
  end: number;
}

export interface Music {
  /** Ses ilk kez duyulur olduğunda çağrılır: açılış akoru ve cümlesi hemen başlar. */
  begin(): void;
  setZone(zone: ZoneId): void;
  /** `until` anına (ses saati) kadar başlayacak notaları planlar. */
  tick(until: number): void;
  dispose(): void;
}

function between([min, max]: readonly [number, number]): number {
  return min + Math.random() * (max - min);
}

function createWave(ctx: AudioContext, harmonics: readonly number[]): PeriodicWave {
  const imag = new Float32Array(harmonics.length + 1);
  harmonics.forEach((amplitude, i) => (imag[i + 1] = amplitude));
  return ctx.createPeriodicWave(new Float32Array(imag.length), imag);
}

export function createMusic(mixer: Mixer, zone: ZoneId, calm: boolean): Music {
  const { ctx } = mixer;
  let mood: Mood = MOODS[zone];
  let current = zone;
  const waves = {} as Record<ZoneId, PeriodicWave>;
  for (const id of Object.keys(MOODS) as ZoneId[]) waves[id] = createWave(ctx, MOODS[id].harmonics);

  /* -------------------------------- dip sesi ------------------------------- */
  const droneOut = gainNode(ctx, DRONE_GAIN);
  droneOut.connect(mixer.music);
  const droneVoices = mood.drone.map(([note, level], i) => {
    const gain = gainNode(ctx, level);
    gain.connect(droneOut);
    return { gain, osc: drone(ctx, i === 0 ? "triangle" : "sine", midi(note), gain) };
  });
  const breathDepth = gainNode(ctx, DRONE_GAIN * 0.35);
  breathDepth.connect(droneOut.gain);
  const breath = drone(ctx, "sine", mood.breath, breathDepth);

  /* ---------------------------------- hava ---------------------------------- */
  const hiss = noiseLoop(mixer);
  const airFilter = filterNode(ctx, "bandpass", 5200, 0.5);
  const airGain = gainNode(ctx, mood.air);
  hiss.connect(airFilter).connect(airGain).connect(mixer.music);
  const airSway = gainNode(ctx, 1400);
  airSway.connect(airFilter.frequency);
  const airWind = drone(ctx, "sine", 0.07, airSway);

  /* --------------------------------- akorlar -------------------------------- */
  let pads: Pad[] = [];
  let nextChord = ctx.currentTime + 0.1;
  let chordIndex = -1;
  let chord = mood.chords[0];
  let padAttack = PAD_ATTACK;

  function playChord(at: number, seconds: number) {
    // Önceki akor dışındakilerden seçilir.
    const offset = 1 + Math.floor(Math.random() * (mood.chords.length - 1));
    chordIndex = chordIndex < 0 ? 0 : (chordIndex + offset) % mood.chords.length;
    chord = mood.chords[chordIndex];
    const peak = PAD_GAIN * mood.padLevel;
    const end = at + seconds + PAD_RELEASE;

    const amp = gainNode(ctx, 0);
    amp.gain.setValueAtTime(0, at);
    amp.gain.linearRampToValueAtTime(peak, at + padAttack);
    padAttack = PAD_ATTACK;
    amp.gain.setValueAtTime(peak, at + seconds);
    amp.gain.linearRampToValueAtTime(0, end);
    const filter = filterNode(ctx, "lowpass", mood.padCutoff[0], 0.6);
    filter.frequency.setValueAtTime(mood.padCutoff[0], at);
    filter.frequency.linearRampToValueAtTime(mood.padCutoff[1], at + seconds * 0.7);
    filter.frequency.linearRampToValueAtTime(mood.padCutoff[0], end);
    const fade = gainNode(ctx, 1);
    const sides = [panNode(ctx, -0.55), panNode(ctx, 0.55)];
    for (const side of sides) side.connect(filter);
    filter.connect(amp).connect(fade).connect(mixer.music);

    const voices: OscillatorNode[] = [];
    const rootGain = gainNode(ctx, ROOT_LEVEL);
    rootGain.connect(filter);
    const root = ctx.createOscillator();
    root.frequency.value = midi(Math.min(...chord));
    root.connect(rootGain);
    root.start(at);
    root.stop(end + 0.05);
    voices.push(root);
    for (const note of chord) {
      sides.forEach((side, i) => {
        const osc = ctx.createOscillator();
        osc.setPeriodicWave(waves[current]);
        osc.frequency.value = midi(note + 12);
        osc.detune.value = (i === 0 ? -1 : 1) * mood.detune * (0.6 + Math.random() * 0.8);
        osc.connect(side);
        osc.start(at);
        osc.stop(end + 0.05);
        voices.push(osc);
      });
    }
    releaseWhenEnded(voices[voices.length - 1], [...voices, ...sides, rootGain, filter, amp, fade]);
    pads.push({ fade, voices, end });
  }

  /* ---------------------------------- ezgi ---------------------------------- */
  let nextPhrase = ctx.currentTime + 4;
  /** Son cümlenin dizi basamakları; ara sıra değiştirilerek yinelenir (tanıdıklık hissi). */
  let motif: number[] = [];
  /** Sıradaki cümle hazır verilen açılış ezgisidir. */
  let opening = false;

  function strike(degree: number, at: number, gain: number) {
    const { bell, scale } = mood;
    const index = Math.min(scale.length - 1, Math.max(0, degree));
    playBell(
      mixer,
      {
        at,
        frequency: midi(scale[index]),
        ratio: bell.ratio,
        index: bell.index,
        gain: bell.gain * gain,
        attack: 0.008,
        decay: bell.decay,
        pan: Math.random() * 1.2 - 0.6,
        echo: 0.4,
      },
      mixer.music,
    );
  }

  /** Cümleyi planlar, bittiği anı döndürür. */
  function playPhrase(at: number): number {
    const top = mood.scale.length - 1;
    if (!opening && !calm && Math.random() < mood.ripple) {
      // Işıltı: diziyi hızla tırmanan (ya da inen) hafif arpej.
      const up = Math.random() < 0.65;
      const count = 6 + Math.floor(Math.random() * 3);
      for (let i = 0; i < count; i++) {
        strike(up ? i : top - i, at + i * 0.11, 0.3 + 0.35 * Math.sin((Math.PI * (i + 1)) / (count + 1)));
      }
      return at + count * 0.11;
    }

    if (opening) {
      opening = false;
    } else if (motif.length > 0 && Math.random() < 0.35) {
      const shift = Math.random() < 0.5 ? 1 : -1;
      motif = motif.map((degree, i) => (i === motif.length - 1 ? degree + shift : degree));
    } else {
      const count = Math.round(between(mood.phrase));
      let degree = Math.floor(Math.random() * mood.scale.length);
      motif = Array.from({ length: count }, () => {
        const played = degree;
        const leap = Math.random() < 0.25 ? 3 : 1 + Math.floor(Math.random() * 2);
        degree += Math.random() < 0.5 ? leap : -leap;
        if (degree < 0 || degree > top) degree = Math.min(top, Math.max(0, played - (degree - played)));
        return played;
      });
    }
    let time = at;
    for (const degree of motif) {
      strike(degree, time + Math.random() * 0.03, 0.6 + Math.random() * 0.4);
      time += mood.step * (Math.random() < 0.3 ? 2 : 1);
    }
    return time;
  }

  /* ---------------------------------- nabız --------------------------------- */
  let nextPulse = ctx.currentTime + 1;
  let sectionStart = nextPulse;
  let sectionEnd = sectionStart + between(PULSE_ON);
  let pulseIndex = 0;

  function playPulse(at: number) {
    const { pulse } = mood;
    // Bölüm yavaşça belirir ve silinir; ikinci vuruşlar daha hafiftir.
    const swell = Math.min(1, 0.4 + (at - sectionStart) / 4, (sectionEnd - at) / 5);
    const accent = pulseIndex % 4 === 0 ? 1 : pulseIndex % 2 === 0 ? 0.75 : 0.55;
    // 0 1 2 3 2 1 … biçiminde iner çıkar, ara sıra bir oktav üste sıçrar.
    const turn = (chord.length - 1) * 2;
    const place = pulseIndex % turn;
    const note = chord[place < chord.length ? place : turn - place];
    playTone(
      mixer,
      {
        at,
        type: "triangle",
        from: midi(note + (Math.random() < 0.3 ? 24 : 12)),
        gain: pulse.gain * accent * Math.max(0, swell) * (calm ? 0.6 : 1),
        attack: 0.008,
        decay: pulse.decay,
        pan: pulseIndex % 2 === 0 ? -0.35 : 0.35,
        echo: 0.35,
      },
      mixer.music,
    );
    pulseIndex++;
  }

  function schedulePulse(until: number, now: number) {
    // Askıdan dönünce kaçan vuruşlar topluca çalınmaz.
    if (nextPulse < now) nextPulse = now + 0.03;
    while (nextPulse < until) {
      if (nextPulse >= sectionEnd) {
        nextPulse = sectionStart = sectionEnd + between(PULSE_OFF);
        sectionEnd = sectionStart + between(PULSE_ON);
        continue;
      }
      playPulse(nextPulse);
      nextPulse += mood.pulse.step * (calm ? 2 : 1);
    }
  }

  return {
    begin() {
      const now = ctx.currentTime;
      nextChord = now + 0.05;
      padAttack = OPENING_ATTACK;
      motif = OPENING_MOTIF.slice();
      opening = true;
      nextPhrase = now + 0.45;
      nextPulse = sectionStart = now + 1.6;
      sectionEnd = sectionStart + between(PULSE_ON);
    },

    setZone(next) {
      if (next === current) return;
      current = next;
      mood = MOODS[next];
      const now = ctx.currentTime;
      for (const pad of pads) {
        if (pad.end <= now) continue;
        glide(pad.fade.gain, 0, now, CROSSFADE);
        const stopAt = now + CROSSFADE * 7;
        if (stopAt < pad.end) for (const voice of pad.voices) voice.stop(stopAt);
      }
      pads = [];
      mood.drone.forEach(([note, level], i) => {
        glide(droneVoices[i].osc.frequency, midi(note), now, CROSSFADE);
        glide(droneVoices[i].gain.gain, level, now, CROSSFADE);
      });
      glide(breath.frequency, mood.breath, now, CROSSFADE);
      glide(airGain.gain, mood.air, now, CROSSFADE);
      chordIndex = -1;
      opening = false;
      padAttack = PAD_ATTACK * 0.6;
      motif = [];
      nextChord = now + 0.2;
      nextPhrase = now + 3;
    },

    tick(until) {
      const now = ctx.currentTime;
      if (until >= nextChord) {
        const at = Math.max(now + 0.02, nextChord);
        const seconds = between(mood.chordSeconds);
        pads = pads.filter((pad) => pad.end > now);
        playChord(at, seconds);
        // Yükseliş, öncekinin sönüşüyle örtüşür.
        nextChord = at + seconds - 1;
      }
      if (until >= nextPhrase) {
        const end = playPhrase(Math.max(now + 0.02, nextPhrase));
        nextPhrase = end + between(mood.rest) * (calm ? 1.5 : 1);
      }
      schedulePulse(until, now);
    },

    dispose() {
      for (const pad of pads) for (const voice of pad.voices) voice.stop();
      for (const { osc } of droneVoices) osc.stop();
      breath.stop();
      hiss.stop();
      airWind.stop();
    },
  };
}
