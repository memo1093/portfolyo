/**
 * Miks masası: tüm sesler buradaki yollara bağlanır.
 *
 *   müzik ─ süzgeç ─ kısma ┐
 *   müzik yankısı ─────────┤ (müziğin içinde kalır, onunla birlikte kısılır)
 *   efektler ──────────────┼─ alçak kesen ─ sınırlayıcı ─ telafi ─ yumuşak kırpıcı ─ ana seviye ─ çıkış
 *   yankılanma (reverb) ───┘
 *
 * Kalıcı düğümlerin parametreleri yalnızca `glide` (setTargetAtTime) ile değiştirilir:
 * doğrusal rampalar yarıda iptal edilince değer sıçrar ve çıt sesi çıkar.
 */

/** Ana seviye (açıkken). */
const MASTER_LEVEL = 0.9;
/** Kırpıcının tavanı: ana seviyeyle birlikte tepeler −3 dBFS'in altında kalır. */
const CEILING = 0.74;
/** Sınırlayıcı sonrası seviye (DynamicsCompressor kendisi de telafi kazancı ekler). */
const MAKEUP_TRIM = 0.95;
const NOISE_SECONDS = 3;

export interface Mixer {
  readonly ctx: AudioContext;
  /** Müzik girişi (süzgeç + kısma öncesi). */
  readonly music: AudioNode;
  /** Müziğin çapraz yankı (delay) girişi. */
  readonly echo: AudioNode;
  readonly sfx: AudioNode;
  readonly reverb: AudioNode;
  /** Döngülenebilir beyaz gürültü. */
  readonly noise: AudioBuffer;
  /** Ana çıkışı açar/kapatır; `seconds` zaman sabitidir (≈4 katında tamamlanır). */
  setOpen(open: boolean, seconds: number): void;
  /** Müziği kısar (`level` 0..1) ve karartır (`cutoff` Hz). */
  setMusic(level: number, cutoff: number, seconds: number): void;
  dispose(): void;
}

/** Parametreyi bulunduğu değerden hedefe tıkırtısız kaydırır; bekleyen eski planı siler. */
export function glide(param: AudioParam, value: number, at: number, seconds: number): void {
  if (!Number.isFinite(value)) return;
  param.cancelScheduledValues(at);
  param.setTargetAtTime(value, at, seconds);
}

export function gainNode(ctx: AudioContext, value: number): GainNode {
  const node = ctx.createGain();
  node.gain.value = value;
  return node;
}

/**
 * Süzgecin katsayılarını örnek başına değil blok başına (≈3 ms) hesaplatır. Yavaş kayan
 * süzgeçlerde fark duyulmaz, işlemci yükü belirgin azalır.
 */
export function filterNode(
  ctx: AudioContext,
  type: BiquadFilterType,
  frequency: number,
  q = 0.7,
): BiquadFilterNode {
  const node = ctx.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  node.Q.value = q;
  // Eski tarayıcılarda özellik yoktur; atama orada etkisiz kalır.
  node.frequency.automationRate = "k-rate";
  return node;
}

/** Çok eski Safari'de StereoPanner yoktur; orada ses ortada kalır. */
export function panNode(ctx: AudioContext, pan: number): AudioNode {
  if (typeof ctx.createStereoPanner !== "function") return gainNode(ctx, 1);
  const node = ctx.createStereoPanner();
  node.pan.value = pan;
  return node;
}

function createNoise(ctx: AudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * NOISE_SECONDS), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** Üstel sönen, zamanla koyulaşan gürültü: yumuşak ve geniş bir boşluk hissi. */
function createImpulse(ctx: AudioContext, seconds: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let low = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      // Tek kutuplu süzgecin katsayısı kuyruğa doğru küçülür: tizler önce söner.
      low += (Math.random() * 2 - 1 - low) * (0.8 - 0.6 * t);
      const attack = Math.min(1, i / (ctx.sampleRate * 0.012));
      data[i] = low * attack * Math.exp(-5.5 * t) * (1 - t);
    }
  }
  return buffer;
}

/** Dize kadar doğrusal, sonrasında tavana yumuşakça yaslanan son emniyet. */
function createSoftClip(): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(2049);
  const knee = 0.58;
  const room = CEILING - knee;
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    const a = Math.abs(x);
    curve[i] = a <= knee ? x : Math.sign(x) * (knee + room * Math.tanh((a - knee) / room));
  }
  return curve;
}

/** `light`: zayıf cihazlarda daha kısa yankılanma. */
export function createMixer(ctx: AudioContext, light: boolean): Mixer {
  const out = gainNode(ctx, 0);
  const clip = ctx.createWaveShaper();
  clip.curve = createSoftClip();
  const trim = gainNode(ctx, MAKEUP_TRIM);
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -14;
  limiter.knee.value = 8;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.22;
  // Duyulmayan çok pes enerji sınırlayıcıyı boşuna çalıştırmasın.
  const input = filterNode(ctx, "highpass", 28);
  input.connect(limiter).connect(trim).connect(clip).connect(out).connect(ctx.destination);

  const reverb = ctx.createConvolver();
  reverb.buffer = createImpulse(ctx, light ? 0.9 : 1.7);
  const reverbReturn = gainNode(ctx, 0.7);
  reverb.connect(reverbReturn).connect(input);

  const sfx = gainNode(ctx, 1);
  sfx.connect(input);

  const music = gainNode(ctx, 1);
  const tone = filterNode(ctx, "lowpass", 7000, 0.4);
  const duck = gainNode(ctx, 1);
  const musicWet = gainNode(ctx, 0.45);
  music.connect(tone).connect(duck).connect(input);
  duck.connect(musicWet).connect(reverb);

  // Sol → sağ çapraz yankı; geri besleme 1'in çok altında olduğundan daima söner.
  const echo = gainNode(ctx, 1);
  const left = ctx.createDelay(1.5);
  const right = ctx.createDelay(1.5);
  left.delayTime.value = 0.46;
  right.delayTime.value = 0.61;
  const cross = gainNode(ctx, 0.6);
  const feedback = gainNode(ctx, 0.55);
  const damp = filterNode(ctx, "lowpass", 4500, 0.3);
  echo.connect(left).connect(cross).connect(right);
  right.connect(damp).connect(feedback).connect(left);
  left.connect(panNode(ctx, -0.7)).connect(music);
  right.connect(panNode(ctx, 0.7)).connect(music);

  return {
    ctx,
    music,
    echo,
    sfx,
    reverb,
    noise: createNoise(ctx),
    setOpen(open, seconds) {
      glide(out.gain, open ? MASTER_LEVEL : 0, ctx.currentTime, seconds);
    },
    setMusic(level, cutoff, seconds) {
      glide(duck.gain, level, ctx.currentTime, seconds);
      glide(tone.frequency, cutoff, ctx.currentTime, seconds);
    },
    dispose() {
      // Geri besleme halkası çözülür ki düğümler toplanabilsin.
      feedback.disconnect();
      out.disconnect();
    },
  };
}
