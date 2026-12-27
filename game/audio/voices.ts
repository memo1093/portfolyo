/** Tek atımlık sesler ve sürekli yatakların ortak yapı taşları. */
import { filterNode, gainNode, panNode, type Mixer } from "./mixer";

/** Zarf bu kadar zaman sabiti sonra duyulmaz (e^-8 ≈ −70 dB); kaynak orada durdurulur. */
const TAIL = 8;

export function midi(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}

/** Aynı cisim her seferinde aynı perdeden çınlasın diye kimlikten sabit sayı. */
export function hash(text: string): number {
  let value = 7;
  for (let i = 0; i < text.length; i++) value = (value * 31 + text.charCodeAt(i)) >>> 0;
  return value;
}

export function clamp01(value: number): number {
  return value > 0 ? Math.min(1, value) : 0;
}

/** Son kaynak bitince düğümleri grafikten söker. */
export function releaseWhenEnded(source: AudioScheduledSourceNode, nodes: AudioNode[]): void {
  source.onended = () => {
    for (const node of nodes) node.disconnect();
  };
}

/** Uzun ömürlü osilatör; seviyesini çağıranın kazanç düğümü belirler. */
export function drone(
  ctx: AudioContext,
  type: OscillatorType,
  frequency: number,
  target: AudioNode | AudioParam,
): OscillatorNode {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = frequency;
  if (target instanceof AudioNode) osc.connect(target);
  else osc.connect(target);
  osc.start();
  return osc;
}

/** Döngüdeki gürültü; her seferinde başka yerden başlar ki yataklar birbirine benzemesin. */
export function noiseLoop(mixer: Mixer): AudioBufferSourceNode {
  const source = mixer.ctx.createBufferSource();
  source.buffer = mixer.noise;
  source.loop = true;
  source.start(0, Math.random() * mixer.noise.duration);
  return source;
}

interface Envelope {
  at: number;
  gain: number;
  /** Doğrusal yükseliş (sn). */
  attack: number;
  /** Tepe seviyede bekleme (sn). */
  hold?: number;
  /** Sönümün zaman sabiti (sn). */
  decay: number;
  pan?: number;
  /** Yankılanmaya gönderim (0..1). */
  wet?: number;
  /** Müziğin çapraz yankısına gönderim (0..1). */
  echo?: number;
}

/** Zarf + konum + gönderim zinciri; kaynağın bağlanacağı düğümü ve bitiş anını verir. */
function envelope(mixer: Mixer, out: AudioNode, e: Envelope) {
  const { ctx } = mixer;
  const amp = gainNode(ctx, 0);
  const peakAt = e.at + e.attack;
  const fallAt = peakAt + (e.hold ?? 0);
  amp.gain.setValueAtTime(0, e.at);
  amp.gain.linearRampToValueAtTime(e.gain, peakAt);
  amp.gain.setTargetAtTime(0, fallAt, e.decay);
  const pan = panNode(ctx, e.pan ?? 0);
  amp.connect(pan).connect(out);
  const nodes: AudioNode[] = [amp, pan];
  if (e.wet) {
    const send = gainNode(ctx, e.wet);
    pan.connect(send).connect(mixer.reverb);
    nodes.push(send);
  }
  if (e.echo) {
    const send = gainNode(ctx, e.echo);
    amp.connect(send).connect(mixer.echo);
    nodes.push(send);
  }
  return { amp, nodes, end: fallAt + e.decay * TAIL };
}

export interface ToneOptions extends Envelope {
  type?: OscillatorType;
  from: number;
  /** Verilirse perde `sweep` saniyede buraya kayar. */
  to?: number;
  sweep?: number;
}

export function playTone(mixer: Mixer, options: ToneOptions, out: AudioNode = mixer.sfx): void {
  const { amp, nodes, end } = envelope(mixer, out, options);
  const osc = mixer.ctx.createOscillator();
  osc.type = options.type ?? "sine";
  osc.frequency.setValueAtTime(options.from, options.at);
  if (options.to) {
    osc.frequency.exponentialRampToValueAtTime(options.to, options.at + (options.sweep ?? 0.3));
  }
  osc.connect(amp);
  releaseWhenEnded(osc, [osc, ...nodes]);
  osc.start(options.at);
  osc.stop(end);
}

export interface BurstOptions extends Envelope {
  filter: BiquadFilterType;
  q?: number;
  from: number;
  to: number;
  sweep: number;
}

/** Süzgeci kayan gürültü patlaması (rüzgâr, patlama, itki). */
export function playBurst(mixer: Mixer, options: BurstOptions): void {
  const { amp, nodes, end } = envelope(mixer, mixer.sfx, options);
  const filter = filterNode(mixer.ctx, options.filter, options.from, options.q);
  filter.frequency.setValueAtTime(options.from, options.at);
  filter.frequency.exponentialRampToValueAtTime(options.to, options.at + options.sweep);
  const source = mixer.ctx.createBufferSource();
  source.buffer = mixer.noise;
  source.loop = true;
  source.connect(filter).connect(amp);
  releaseWhenEnded(source, [source, filter, ...nodes]);
  source.start(options.at, Math.random() * mixer.noise.duration);
  source.stop(end);
}

export interface BellOptions extends Envelope {
  frequency: number;
  /** Modülatörün taşıyıcıya oranı: tam sayı = yumuşak tokmak, kesirli = metalik çan. */
  ratio: number;
  /** Modülasyon derinliği (parlaklık). */
  index: number;
}

/** İki osilatörlü FM çan: parlak vuruş hızla saf tona döner. */
export function playBell(mixer: Mixer, options: BellOptions, out: AudioNode = mixer.sfx): void {
  const { ctx } = mixer;
  const { at, frequency } = options;
  const { amp, nodes, end } = envelope(mixer, out, options);
  const carrier = ctx.createOscillator();
  carrier.frequency.value = frequency;
  const modulator = ctx.createOscillator();
  modulator.frequency.value = frequency * options.ratio;
  const depth = gainNode(ctx, 0);
  depth.gain.setValueAtTime(frequency * options.index, at);
  depth.gain.setTargetAtTime(0, at, options.decay * 0.35);
  modulator.connect(depth).connect(carrier.frequency);
  carrier.connect(amp);
  releaseWhenEnded(carrier, [carrier, modulator, depth, ...nodes]);
  carrier.start(at);
  modulator.start(at);
  carrier.stop(end);
  modulator.stop(end);
}
