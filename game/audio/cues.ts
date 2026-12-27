/** Olaylara bağlı tek atımlık efektler. `calm` (reduced-motion) sert vuruşları yumuşatır. */
import { WARP } from "../constants";
import type { ZoneId } from "../types";
import type { Mixer } from "./mixer";
import { MOODS } from "./moods";
import { hash, midi, playBell, playBurst, playTone } from "./voices";

export type Cues = ReturnType<typeof createCues>;

export function createCues(mixer: Mixer, calm: boolean) {
  const { ctx } = mixer;
  const soon = () => ctx.currentTime + 0.015;
  const force = calm ? 0.35 : 1;

  /** Pesleşen alt vuruş + süzgeci kapanan gürültü. */
  function boom(at: number, gain: number) {
    playTone(mixer, {
      at,
      from: calm ? 80 : 150,
      to: 42,
      sweep: 0.55,
      gain: 0.3 * gain * force,
      attack: calm ? 0.09 : 0.012,
      hold: 0.12,
      decay: 0.32,
      wet: 0.2,
    });
    // Küçük hoparlörün verebildiği gövde.
    playTone(mixer, {
      at,
      type: "triangle",
      from: calm ? 240 : 520,
      to: 130,
      sweep: 0.45,
      gain: 0.2 * gain * force,
      attack: calm ? 0.09 : 0.012,
      hold: 0.05,
      decay: 0.24,
      wet: 0.4,
    });
    playBurst(mixer, {
      at,
      filter: "lowpass",
      from: calm ? 1400 : 6500,
      to: 380,
      sweep: 0.9,
      gain: 0.42 * gain * force,
      attack: calm ? 0.12 : 0.015,
      decay: 0.3,
      wet: 0.35,
    });
  }

  /** Bölgenin dizisinden tırmanan ışıltı. */
  function shimmer(zone: ZoneId, at: number, gain: number) {
    const { scale } = MOODS[zone];
    [0, 2, 4, 6, 8].forEach((degree, i) => {
      playBell(mixer, {
        at: at + i * 0.085,
        frequency: midi(scale[degree]),
        ratio: 2,
        index: 0.7,
        gain: gain * (1 - i * 0.12),
        attack: 0.012,
        decay: 0.5 + i * 0.08,
        pan: -0.5 + i * 0.25,
        wet: 0.5,
      });
    });
  }

  return {
    /** Uçuş başlarken motorun ateşlenmesi. */
    ignition() {
      const at = soon();
      playBurst(mixer, {
        at,
        filter: "lowpass",
        from: 350,
        to: calm ? 1200 : 4200,
        sweep: 0.7,
        gain: 0.3 * force,
        attack: 0.3,
        decay: 0.45,
        wet: 0.2,
      });
      playTone(mixer, {
        at,
        type: "triangle",
        from: 98,
        to: 294,
        sweep: 0.8,
        gain: 0.2 * force,
        attack: 0.25,
        decay: 0.4,
      });
    },

    /** "Işık hızı hazır": yükselen iki yumuşak nota. */
    warpReady() {
      const at = soon();
      [74, 81].forEach((note, i) => {
        playBell(mixer, {
          at: at + i * 0.14,
          frequency: midi(note),
          ratio: 1,
          index: 0.8,
          gain: 0.16,
          attack: 0.01,
          decay: 0.3 + i * 0.15,
          wet: 0.4,
        });
      });
    },

    /** Hedef bölge değişti: kısacık tık. */
    target() {
      playTone(mixer, { at: soon(), from: 1174, gain: 0.03, attack: 0.004, decay: 0.03, wet: 0.2 });
    },

    /** Şarj sonunda ışık hızına sıçrama. */
    warpJump() {
      boom(ctx.currentTime + WARP.spool, 0.75);
    },

    /** Yavaşlama başlarken varış patlaması. */
    warpArrive() {
      const at = soon();
      boom(at, 1);
      playBurst(mixer, {
        at,
        filter: "bandpass",
        q: 0.9,
        from: calm ? 900 : 3800,
        to: 260,
        sweep: 0.9,
        gain: 0.2 * force,
        attack: 0.05,
        decay: 0.28,
        wet: 0.4,
      });
    },

    /** Yeni bölgeye varıldı. */
    arrived(zone: ZoneId) {
      shimmer(zone, soon(), 0.075);
    },

    /** Solucan deliğinin ağzından geçiş: dibe çöken yutkunma. */
    swallow() {
      const at = soon();
      playTone(mixer, {
        at,
        type: "triangle",
        from: calm ? 260 : 620,
        to: 70,
        sweep: 0.6,
        gain: 0.4 * force,
        attack: 0.05,
        hold: 0.15,
        decay: 0.22,
        wet: 0.3,
      });
      playBurst(mixer, {
        at,
        filter: "bandpass",
        q: 1.4,
        from: calm ? 1100 : 4800,
        to: 260,
        sweep: 0.65,
        gain: 0.4 * force,
        attack: 0.12,
        decay: 0.2,
        wet: 0.4,
      });
    },

    /** Eş ağızdan fırlayış. */
    wormholeExit() {
      const at = soon();
      boom(at, 0.85);
      playBurst(mixer, {
        at,
        filter: "highpass",
        from: 900,
        to: 5200,
        sweep: 0.7,
        gain: 0.09 * force,
        attack: 0.03,
        decay: 0.24,
        wet: 0.5,
      });
      shimmer("wormholes", at + 0.25, 0.055);
    },

    /** Yörünge alanına giriş: üç kez yankılanan sonar. */
    orbitEnter(bodyId: string, zone: ZoneId) {
      const at = soon();
      const { scale } = MOODS[zone];
      const frequency = midi(scale[3 + (hash(bodyId) % 4)]);
      for (let i = 0; i < 3; i++) {
        playTone(mixer, {
          at: at + i * 0.34,
          from: frequency,
          to: frequency * 0.985,
          sweep: 0.4,
          gain: 0.17 * 0.4 ** i,
          attack: 0.008,
          decay: 0.17,
          pan: [0, -0.5, 0.5][i],
          wet: 0.5,
        });
      }
    },

    orbitLeave() {
      playTone(mixer, {
        at: soon(),
        from: 440,
        to: 294,
        sweep: 0.25,
        gain: 0.07,
        attack: 0.02,
        decay: 0.13,
        wet: 0.4,
      });
    },

    /** Yörünge kilidi: takılma sesi + yükselen (açılırken alçalan) beşli. */
    orbitLock(locked: boolean) {
      const at = soon();
      playTone(mixer, {
        at,
        type: "triangle",
        from: locked ? 150 : 120,
        to: 62,
        sweep: 0.09,
        gain: 0.2,
        attack: 0.005,
        decay: 0.05,
      });
      const notes = locked ? [74, 81, 86] : [81, 74];
      notes.forEach((note, i) => {
        playTone(mixer, {
          at: at + 0.06 + i * 0.1,
          type: "triangle",
          from: midi(note),
          gain: locked ? 0.13 : 0.1,
          attack: 0.012,
          hold: 0.05,
          decay: 0.12,
          wet: 0.35,
        });
      });
    },

    /** Sınır dışı uyarısının tek vuruşu; yinelemeyi yönetmen planlar. */
    boundary(at: number) {
      [76, 72].forEach((note, i) => {
        playTone(mixer, {
          at: at + i * 0.2,
          type: "triangle",
          from: midi(note),
          gain: 0.11,
          attack: 0.02,
          hold: 0.08,
          decay: 0.06,
          wet: 0.25,
        });
      });
    },
  };
}
