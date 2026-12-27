/**
 * Uyarlanabilir çözünürlük: kare süresi uzun süre yüksek kalırsa piksel oranını düşürür.
 *
 * Her düşürme bir denemedir: etkisi ~1 sn sonra ölçülür, işe yaramadıysa geri alınır ve
 * bir süre beklenir (darboğaz GPU dolgusu değildir; ör. CPU ya da 30 fps güç tasarrufu).
 */

const SLOW_MS = 22;
const FAST_MS = 17.6;
/** Bu süre boyunca yavaş kalınca düşürülür / hızlı kalınca bir kez yükseltilir (sn). */
const SLOW_HOLD = 2;
const FAST_HOLD = 12;
/** Her adımda oran bu katsayıyla çarpılır (piksel sayısı ≈ −%36). */
const STEP = 0.8;
/** Deneme: ilk kareler sayılmaz, sonraki ~1 sn'nin ortalaması alınır (sn). */
const TRIAL_SETTLE = 0.3;
const TRIAL_END = 1.3;
/** Kare süresi en az bu orana inmediyse adım işe yaramamıştır. */
const HELPED_RATIO = 0.93;
/** İşe yaramayan denemeden sonraki bekleme; üst üste başarısızlıkta ikiye katlanır (sn). */
const COOLDOWN = 20;
const MAX_COOLDOWN = 320;
/** Tek tük uzun kareler (sekme değişimi, çöp toplama) sayılmaz; art arda gelirse sayılır. */
const LONG_FRAME_MS = 250;
const LONG_FRAME_STREAK = 3;

const smooth = (from: number, to: number, seconds: number, tau: number) =>
  from === 0 ? to : from + (to - from) * (1 - Math.exp(-seconds / tau));

export interface AdaptiveResolution {
  /** Geçerli piksel oranı. */
  readonly ratio: number;
  /** Pencere/ekran değişince cihaz oranını yeniden okur. */
  refresh(): void;
  /** Kare süresini işler; oran değiştiyse `true` döner. */
  sample(frameMs: number): boolean;
  /** Döngü yeniden başlarken ölçümü sıfırlar. */
  reset(): void;
}

export function createAdaptiveResolution(maxRatio: number, touch: boolean): AdaptiveResolution {
  const floor = touch ? 0.75 : 0.6;
  const readDeviceRatio = () => Math.min(window.devicePixelRatio || 1, maxRatio);

  let deviceRatio = readDeviceRatio();
  let scale = 1;
  /** Kısa ve uzun pencereli ortalamalar; kısa olan belirgin düşükse durum iyileşiyordur. */
  let recent = 0;
  let average = 0;
  let slowFor = 0;
  let fastFor = 0;
  let longStreak = 0;
  let raisesLeft = 1;
  let cooldown = 0;
  let nextCooldown = COOLDOWN;

  let trial = false;
  let trialTime = 0;
  let trialSum = 0;
  let trialFrames = 0;
  let trialBaseline = 0;
  let scaleBefore = 1;
  let lastTrialFailed = false;

  const ratioFor = (s: number) => Math.max(Math.min(floor, deviceRatio), deviceRatio * s);

  function restartMeasurement() {
    recent = average = slowFor = fastFor = 0;
    longStreak = 0;
    trialTime = trialSum = trialFrames = 0;
  }

  function judgeTrial(): boolean {
    const result = trialSum / trialFrames;
    trial = false;
    restartMeasurement();
    if (result < SLOW_MS || result < trialBaseline * HELPED_RATIO) {
      nextCooldown = COOLDOWN;
      lastTrialFailed = false;
      return false;
    }
    lastTrialFailed = true;
    scale = scaleBefore;
    cooldown = nextCooldown;
    nextCooldown = Math.min(MAX_COOLDOWN, nextCooldown * 2);
    return true;
  }

  return {
    get ratio() {
      return ratioFor(scale);
    },

    refresh() {
      deviceRatio = readDeviceRatio();
      // Piksel sayısı değişti; süren denemenin karşılaştırma tabanı artık geçersiz.
      trial = false;
      restartMeasurement();
    },

    reset: restartMeasurement,

    sample(frameMs) {
      longStreak = frameMs > LONG_FRAME_MS ? longStreak + 1 : 0;
      if (longStreak > 0 && longStreak < LONG_FRAME_STREAK) return false;

      const seconds = frameMs / 1000;
      if (trial) {
        trialTime += seconds;
        if (trialTime > TRIAL_SETTLE) {
          trialSum += frameMs;
          trialFrames++;
        }
        return trialTime >= TRIAL_END && trialFrames > 0 && judgeTrial();
      }

      recent = smooth(recent, frameMs, seconds, 0.25);
      average = smooth(average, frameMs, seconds, 1);
      cooldown = Math.max(0, cooldown - seconds);
      const falling = recent < average * 0.95;
      slowFor = recent > SLOW_MS && !falling ? slowFor + seconds : 0;
      fastFor = recent < FAST_MS ? fastFor + seconds : 0;
      if (fastFor > 1) {
        // Gerçekten akıcı hâle geldi: önceki başarısız denemenin hükmü kalmaz.
        cooldown = 0;
        nextCooldown = COOLDOWN;
        lastTrialFailed = false;
      }

      if (slowFor > SLOW_HOLD && cooldown === 0) {
        // vsync tek adımın kazancını gizleyebilir (33 ms → 33 ms); başarısız denemeden
        // sonraki hak doğrudan tabanla kullanılır.
        const lowest = floor / deviceRatio;
        const lowered = lastTrialFailed ? lowest : Math.max(scale * STEP, lowest);
        if (ratioFor(lowered) >= ratioFor(scale)) return false;
        trial = true;
        trialBaseline = average;
        scaleBefore = scale;
        scale = lowered;
        restartMeasurement();
        return true;
      }

      // Salınımı önlemek için geri yükseltme yalnızca bir kez denenir.
      if (fastFor > FAST_HOLD && scale < 1 && raisesLeft > 0) {
        raisesLeft--;
        scale = Math.min(1, scale / STEP);
        restartMeasurement();
        return true;
      }
      return false;
    },
  };
}
