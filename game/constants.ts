/** 3D keşif modunun ayar sabitleri (three.js'e bağımlı değildir). */

/** Gemi: yerel ileri yön −Z, yukarı +Y. Birimler: dünya birimi ve saniye. */
export const FLIGHT = {
  /** Başlangıç / ışık hızından çıkış hızı. */
  cruiseSpeed: 150,
  maxSpeed: 1300,
  minSpeed: 0,
  /** Shift basılıyken ivme (birim/sn²). */
  accel: 430,
  /** Ctrl (veya X) basılıyken yavaşlama (birim/sn²). */
  brake: 620,
  /** Açısal hızlar (rad/sn). */
  pitchRate: 1.1,
  yawRate: 0.95,
  rollRate: 1.9,
  /** Açısal girdinin yumuşatılması (1/sn; büyük = daha keskin). */
  steerResponse: 5,
  /** Hız bu oranın üstündeyse "ışık hızı" istemi çıkar. */
  warpThresholdRatio: 0.7,
} as const;

export const CAMERA = {
  fov: 58,
  /** Azami hızda eklenen görüş açısı. */
  fovBoost: 10,
  /** Işık hızında eklenen görüş açısı. */
  fovWarp: 34,
  near: 3,
  far: 82000,
  /** Geminin arkasında / üstünde kovalamaca kamerası. */
  chaseDistance: 45,
  chaseHeight: 11.5,
} as const;

/** Işık hızı sekansı süreleri (sn). */
export const WARP = {
  spool: 0.9,
  cruise: 2.3,
  arrive: 0.9,
} as const;

/** Solucan deliği sekansı süreleri (sn). `transit = transitBase + transitPerYear * yıl`. */
export const WORMHOLE = {
  enter: 0.7,
  transitBase: 3.2,
  transitPerYear: 0.6,
  exit: 0.9,
  /** `pullRadius * captureFactor` içinde kaçış yoktur; gemi otopilotta yutulur. */
  captureFactor: 0.5,
  /** Çekim alanının kenarındaki / yakalanma sınırındaki çekim hızı (birim/sn). */
  pullSpeedMin: 30,
  pullSpeedMax: 520,
  /** Yutulma (capture) sarmalının süresi (sn). */
  capture: 1.6,
  /** Çıkıştan sonra ağzın yeniden tetiklenmemesi için uzaklaşılması gereken mesafe çarpanı. */
  rearmFactor: 1.6,
} as const;

export const BOUNDS = {
  /** `zone.radius * softFactor` dışına çıkan gemi bölge merkezine doğru döndürülür. */
  softFactor: 1.25,
} as const;

/** Yörüngeden çıkış için histerezis: `orbitRadius * exitFactor` dışına çıkınca yörünge biter. */
export const ORBIT = {
  exitFactor: 1.12,
  /** Yörünge kilidinde yüzeyden en az bu kadar yukarıda kalınır (`radius * minAltitudeFactor`). */
  minAltitudeFactor: 0.18,
  /** Kilitliyken irtifa `orbitRadius * maxRadiusFactor`'ü aşamaz (yörüngeden düşmemek için). */
  maxRadiusFactor: 0.92,
  /** Kilitliyken yörünge hızı sınırları (birim/sn); Shift/Ctrl bu aralıkta hızlandırır/yavaşlatır. */
  minSpeed: 60,
  maxSpeed: 650,
  /** W/S ile irtifa değişim hızı (birim/sn). */
  climbRate: 260,
} as const;

/**
 * Yerçekimi (güneş, gezegenler, arşiv). Alan `BodyDef.gravityRadius` içinde hissedilir; ivme
 * yüzeyde `surfaceGravity`, uzaklaştıkça 1/d² ile azalır ve alanın kenarında yumuşakça sıfırlanır.
 * Gövde başına değerler `game/world/layout.ts` içinde bu sabitlerden türetilir.
 */
export const GRAVITY = {
  /** Alanın yarıçapı = gövde yarıçapı × rangeFactor. */
  rangeFactor: 3.4,
  /** Gövde merkezinden `radius × referenceFactor` uzakta dairesel yörünge hızı `referenceSpeed` olur. */
  referenceFactor: 1.5,
  /** Gezegenler için (≈ seyir hızı: motora dokunmadan yörüngede kalınır). */
  referenceSpeed: 165,
  /** Güneş daha güçlü çeker. */
  sunReferenceSpeed: 300,
} as const;

/** Site temasıyla uyumlu renkler (0xRRGGBB). */
export const COLORS = {
  void: 0x04050d,
  deep: 0x0a0d1f,
  ink: 0xe8ebff,
  neon: 0x38bdf8,
  aurora: 0xa78bfa,
  plasma: 0xf472b6,
  ember: 0xfb923c,
  jade: 0x34d399,
  gold: 0xfbbf24,
  ice: 0xbae6fd,
  sun: 0xffc46b,
} as const;

/** Gezegen varyantlarının ana rengi (components/ui/Planet.tsx ile uyumlu). */
export const PLANET_COLORS = {
  ember: COLORS.ember,
  ocean: COLORS.neon,
  violet: COLORS.aurora,
  ice: COLORS.ice,
  jade: COLORS.jade,
  gold: COLORS.gold,
} as const;

/** Takımyıldızı grup renkleri (skillGroupIds sırasıyla döner). */
export const CONSTELLATION_COLORS = [
  COLORS.neon,
  COLORS.aurora,
  COLORS.jade,
  COLORS.plasma,
  COLORS.gold,
] as const;

/** Solucan deliği (şirket) renkleri; deneyim sırasıyla döner. */
export const WORMHOLE_COLORS = [COLORS.plasma, COLORS.ember, COLORS.neon] as const;
