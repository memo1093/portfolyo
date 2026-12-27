/**
 * Motor içi (three.js'e bağlı) arayüzler. Her modül kendi dosyasında, burada
 * tanımlı imzayla bir fabrika fonksiyonu dışa aktarır; `Engine` bunları birleştirir.
 *
 * Kare sırası (Engine):
 *   girdi → travel.update → (otopilot değilse) gemi fiziği + çarpışma/sınır →
 *   kamera → FrameState → dünya modülleri.update → proximity.update →
 *   labels.update → render → HUD deposu (≈10 Hz)
 *
 * Kurallar:
 *  - Modüller sahneye kendileri eklenmez; `object`'i Engine ekler.
 *  - `update` içinde bellek ayırma (new Vector3 vb.) yapılmaz; geçiciler modül kapsamında tutulur.
 *  - `dispose` modülün oluşturduğu tüm geometry/material/texture/DOM/dinleyicileri temizler.
 *  - Gemi yerel ekseni: ileri −Z, yukarı +Y.
 */
import type { Object3D, PerspectiveCamera, Quaternion, Vector3 } from "three";
import type {
  GameContent,
  GameStore,
  QualityTier,
  TravelMode,
  WorldDef,
  ZoneId,
} from "../types";

export interface QualityProfile {
  tier: QualityTier;
  /** Dokunmatik / kaba işaretçili cihaz. */
  touch: boolean;
  /** Başlangıç piksel oranı üst sınırı (Engine çalışırken düşürebilir). */
  maxPixelRatio: number;
  antialias: boolean;
  /** Arka plan yıldız sayısı. */
  starCount: number;
  /** Gezegen/güneş kürelerinin yatay dilim sayısı. */
  sphereSegments: number;
  /** Prosedürel gürültü oktav sayısı (shader'larda). */
  noiseOctaves: number;
}

export interface BuildContext {
  world: WorldDef;
  content: GameContent;
  quality: QualityProfile;
  reducedMotion: boolean;
}

/** Her karede tüm modüllere verilen salt-okunur durum. Vektörler DEĞİŞTİRİLMEZ. */
export interface FrameState {
  /** Saniye; 0.05 ile sınırlandırılmıştır. */
  dt: number;
  /** Oyun başından beri geçen süre (sn). */
  time: number;
  camera: PerspectiveCamera;
  shipPosition: Vector3;
  shipQuaternion: Quaternion;
  /** Dünya birimi / sn. */
  shipSpeed: number;
  /** 0..1 (FLIGHT.maxSpeed'e oran). */
  speedRatio: number;
  /** Gemiye en yakın bölge. */
  zone: ZoneId;
  mode: TravelMode;
  /** 0..1 ışık hızı görsel yoğunluğu (yıldız çizgileri vb.). */
  warp: number;
  /** 0..1 solucan deliği tüneli yoğunluğu. */
  tunnel: number;
  /** Tünel rengi (0xRRGGBB). */
  tunnelColor: number;
  /**
   * 0..1 solucan deliği çekim yoğunluğu: çekim alanının kenarında 0, yutulurken 1.
   * Ağız girdabı hızlanır, kamera gerilir.
   */
  pull: number;
  /** Çeken ağzın `id`'si (`pull > 0` iken). */
  pullBodyId: string | null;
  /** CSS pikseli. */
  viewportWidth: number;
  viewportHeight: number;
}

export interface EngineModule {
  /** Sahneye eklenecek kök nesne. */
  readonly object: Object3D;
  update(frame: FrameState): void;
  dispose(): void;
}

/** Arka plan yıldızları + nebula; kamerayı takip eder, `frame.warp` ile çizgiye dönüşür. */
export type CreateStarfield = (ctx: BuildContext) => EngineModule;
/** Güneş, gezegenler, yörünge halkaları, arşiv gezegeni, iletişim istasyonu, ışıklar. */
export type CreateSolarSystem = (ctx: BuildContext) => EngineModule;
/** Yetenek yıldızları ve aralarındaki çizgiler. */
export type CreateConstellations = (ctx: BuildContext) => EngineModule;
/** Solucan deliği ağızları, zaman çizgisi ve gemiyi saran tünel efekti (`frame.tunnel`). */
export type CreateWormholes = (ctx: BuildContext) => EngineModule;

/* ---------------------------------- gemi ---------------------------------- */

/** Roketin görsel modeli (game/rocketShape.ts profilinden). Yerel ileri −Z. */
export interface ShipModel {
  readonly object: Object3D;
  /** `thrust` 0..1: egzoz alevinin uzunluğu/parlaklığı. */
  update(dt: number, time: number, thrust: number): void;
  dispose(): void;
}

/** Yolculuk sistemi (ışık hızı / solucan deliği) otopilotta gemiyi bu arayüzle sürer. */
export interface ShipController {
  /** Doğrudan değiştirilebilir. */
  readonly position: Vector3;
  readonly quaternion: Quaternion;
  /** İleri hız (birim/sn). */
  speed: number;
  /**
   * `true` iken gemi fiziği girdiyi yok sayar ve konumu ilerletmez; konum/yönelim/hız
   * tamamen yolculuk sistemi tarafından yazılır. `false` olunca fizik mevcut `speed` ile devam eder.
   */
  autopilot: boolean;
  /** Dünya uzayında ileri birim vektörü `target`'a yazar ve onu döndürür. */
  getForward(target: Vector3): Vector3;
  /**
   * Yörünge kilidi (HudState.orbitLock ile aynı). Gemi fiziği yönetir; otopilot açılınca
   * (ışık hızı / solucan deliği) kendiliğinden bırakılır.
   */
  readonly orbitLock: boolean;
}

/* -------------------------------- yolculuk --------------------------------- */

export interface TravelDeps {
  world: WorldDef;
  content: GameContent;
  store: GameStore;
  ship: ShipController;
  reducedMotion: boolean;
}

export interface TravelSystem {
  readonly mode: TravelMode;
  /** 0..1 — Engine bunu FrameState.warp'a ve kamera FOV'una aktarır. */
  readonly warp: number;
  /** 0..1 — FrameState.tunnel. */
  readonly tunnel: number;
  readonly tunnelColor: number;
  /** 0..1 — FrameState.pull. */
  readonly pull: number;
  readonly pullBodyId: string | null;
  /** Space / dokunmatik düğme. Hazır değilse hiçbir şey yapmaz. */
  requestWarp(): void;
  /** Hedef bölgeyi elle sıradakine çevirir (nişan almaya göre otomatik seçimi geçersiz kılar). */
  cycleTarget(): void;
  /**
   * Gemi fiziğinden ÖNCE çağrılır. Uçuş modunda: ışık hızı hazırlığını/hedefini ve solucan
   * deliği tetikleyicilerini denetler, depoya (warpReady, warpTarget) yazar. Işık hızı /
   * solucan deliği modunda: `ship.autopilot = true` yapıp gemiyi kendisi hareket ettirir.
   *
   * Çekim alanı (`WormholeBody.pullRadius`): dış kuşakta mod "flight" kalır, oyuncu
   * kontroldedir; travel yalnızca `ship.position`'a ağza doğru bir kayma ekler (kaçılabilir).
   * `pullRadius * WORMHOLE.captureFactor` içinde dönüş yoktur: mod "wormhole" olur,
   * `store.wormhole.stage = "capture"` yazılır ve gemi otopilotta sarmal çizerek yutulur.
   */
  update(dt: number, time: number): void;
  dispose(): void;
}

export type CreateTravel = (deps: TravelDeps) => TravelSystem;

/* --------------------------- yakınlık ve etiketler -------------------------- */

export interface ProximitySystem {
  /** En yakın gövdeyi ve yörünge durumunu hesaplayıp depoya yazar (orbitBodyId, nearest*). */
  update(frame: FrameState): void;
}
export type CreateProximity = (deps: { world: WorldDef; store: GameStore }) => ProximitySystem;

export interface LabelSystem {
  /** 3D konumları ekrana izdüşürüp DOM etiketlerini (yalnızca transform/opacity ile) günceller. */
  update(frame: FrameState): void;
  dispose(): void;
}
export type CreateLabels = (deps: {
  /** Etiket katmanının ekleneceği kap (canvas ile aynı boyutta, position: relative/fixed). */
  container: HTMLElement;
  world: WorldDef;
  content: GameContent;
  store: GameStore;
}) => LabelSystem;
