/**
 * 3D keşif modunun ortak sözleşmesi.
 *
 * Bu dosya three.js'e bağımlı DEĞİLDİR: hem sunucu tarafı (içerik üretimi),
 * hem React kabuğu (HUD) hem de motor (game/engine) buradaki tipleri paylaşır.
 * three.js'e bağlı motor içi arayüzler `game/engine/contracts.ts` içindedir.
 */
import type { PlanetVariant, SkillGroupId } from "@/data/profile";
import type { Locale } from "@/lib/i18n";

/* -------------------------------- Bölgeler -------------------------------- */

export const zoneIds = ["solar", "constellations", "wormholes"] as const;
/** solar = projeler (gezegenler) · constellations = yetenekler · wormholes = deneyim */
export type ZoneId = (typeof zoneIds)[number];

export const loadStages = [
  "engine",
  "ship",
  "stars",
  "solar",
  "constellations",
  "wormholes",
  "shaders",
] as const;
export type LoadStage = (typeof loadStages)[number];

/* --------------------------------- Metinler -------------------------------- */

/**
 * Çevrilen tüm oyun metinleri (`dictionaries/*.ts` → `game`).
 * Şablonlar `{n}`, `{company}`, `{zone}`, `{year}` yer tutucularını kullanır;
 * `game/format.ts` içindeki `fmt()` ile doldurulur.
 */
export interface GameStrings {
  toggle: {
    /** Klasik sitede: 3D modu açan düğme. */
    enter: string;
    /** 3D modda: klasik görünüme dönen düğme. */
    exit: string;
    /** Dar alanlar için kısa etiket (örn. "3D"). */
    short: string;
    /** Düğmenin açıklaması (title / aria-description). */
    hint: string;
    /** Ana sayfadaki büyük düğmenin üst satırı (örn. "Etkileşimli deneyim"). */
    kicker: string;
    /** Ana sayfadaki büyük düğmenin alt satırı: ne yapılacağını bir cümlede söyler. */
    tagline: string;
    /** WebGL desteklenmiyorsa gösterilen mesaj. */
    unsupported: string;
  };
  loading: {
    title: string;
    stages: Record<LoadStage, string>;
    cancel: string;
    error: string;
  };
  zones: Record<ZoneId, { name: string; caption: string }>;
  bodies: {
    sunEyebrow: string;
    projectEyebrow: string;
    archiveName: string;
    archiveEyebrow: string;
    beaconName: string;
    beaconEyebrow: string;
    constellationEyebrow: string;
    wormholeEyebrow: string;
    /** Solucan deliği giriş ağzı etiketi. */
    entry: string;
    /** Solucan deliği çıkış ağzı etiketi. */
    exit: string;
    /** "Bugün" / "Present". */
    present: string;
  };
  hud: {
    speed: string;
    /** Hız birimi (örn. "c"). */
    speedUnit: string;
    zone: string;
    /** Yörünge kilidi devredeyken: "Yörüngede" */
    orbit: string;
    /** Gövdenin yakınında ama yörüngeye girilmemişken: "Menzilde" */
    inRange: string;
    /** "En yakın" */
    nearest: string;
    /** Sınır dışına çıkış uyarısı. */
    boundary: string;
    paused: string;
    resume: string;
    exit: string;
    fullscreen: string;
    exitFullscreen: string;
    help: string;
    /** Ses anahtarının durumdan bağımsız adı. */
    sound: string;
    /** Ses açıkken / kapalıyken yapılacak eylem. */
    soundMute: string;
    soundUnmute: string;
    /** İletişim panelinin adı ve anahtarının yapacağı eylem. */
    contact: string;
    contactOpen: string;
    contactClose: string;
    /** Çekim göstergesi. */
    gravity: string;
    /** İlk çekim alanında bir kez görünen kurtulma ipucu. */
    gravityHint: string;
    gravityHintTouch: string;
    /** Sekmeyi kapatma onayı (beforeunload destekleyen tarayıcılar yok sayabilir). */
    leaveConfirm: string;
  };
  warp: {
    /** "Işık hızına geçmek için 'Space' tuşuna basın" */
    prompt: string;
    /** Dokunmatik karşılığı. */
    promptTouch: string;
    /** "Hedef" */
    target: string;
    /** Hedef değiştirme ipucu. */
    cycle: string;
    /** Dokunmatik ışık hızı düğmesi. */
    button: string;
    /** Işık hızındayken. */
    engaged: string;
    /** "{zone} bölgesine varıldı" */
    arrived: string;
  };
  /** Yörünge kilidi (O tuşu / dokunmatik düğme). */
  orbit: {
    prompt: string;
    /** Dokunmatik düğme: kilit kapalı / açık. */
    enter: string;
    leave: string;
    engaged: string;
    /** Kilitliyken tuşların kısa karşılıkları. */
    speed: string;
    altitude: string;
    tilt: string;
    exit: string;
    /** Dokunmatik kumandaların kilitliyken yaptığı iş. */
    touchHint: string;
  };
  wormhole: {
    /** Dönüşü olmayan nokta: "{company} solucan deliği sizi içine çekiyor" */
    capture: string;
    /** "{company} solucan deliğine giriliyor" */
    entering: string;
    /** "{n} ışık yılı mesafe katedildi" */
    traveled: string;
    /** Sayaç birimi: "ışık yılı" */
    unit: string;
    /** "{year} çıkışı" */
    exiting: string;
  };
  /** Uçuşun ilk saniyelerinde görünen kısa kumanda şeridi. */
  hints: {
    steer: string;
    boost: string;
    brake: string;
    roll: string;
    contact: string;
    help: string;
    touch: string;
  };
  controls: {
    title: string;
    steer: string;
    roll: string;
    boost: string;
    brake: string;
    warp: string;
    cycle: string;
    orbit: string;
    sound: string;
    contact: string;
    pause: string;
    help: string;
    close: string;
    /** Ctrl+W uyarısı ve alternatif fren tuşu notu. */
    ctrlNote: string;
    touchSteer: string;
    touchBoost: string;
    touchBrake: string;
    touchRoll: string;
    /** Yatma düğmelerinin erişilebilir adları. */
    touchRollLeft: string;
    touchRollRight: string;
    touchOrbit: string;
  };
}

/* --------------------------------- İçerik ---------------------------------- */

/** Sunucuda sözlükten üretilip istemciye aktarılan, serileştirilebilir içerik. */
export interface GameContent {
  lang: Locale;
  strings: GameStrings;
  profile: {
    name: string;
    role: string;
    years: string;
    tagline: string;
  };
  projects: Array<{
    id: string;
    title: string;
    description: string;
    company: string;
    tech: string[];
    planet: PlanetVariant;
    ring: boolean;
  }>;
  skills: Array<{
    id: SkillGroupId;
    title: string;
    caption: string;
    cols: number;
    items: string[];
  }>;
  experience: Array<{
    id: string;
    company: string;
    period: string;
    focus: string;
    summary: string;
    bullets: string[];
    badge?: string;
    tech: string[];
    /** "YYYY-MM" */
    start: string;
    /** "YYYY-MM" ya da hâlâ sürüyorsa `null`. */
    end: string | null;
  }>;
  education: {
    school: string;
    years: string;
    degree: string;
    field: string;
    certsTitle: string;
    certs: Array<{ title: string; meta?: string }>;
  };
  contact: {
    title: string;
    subtitle: string;
    email: string;
    emailCta: string;
    links: Array<{ label: string; href: string }>;
    cv: { label: string; href: string; fileName: string };
  };
}

/* ---------------------------------- Dünya ---------------------------------- */

export type Vec3 = readonly [number, number, number];

/** Yörüngeye girildiğinde HUD'da açılan ayrıntı paneli. */
export interface DetailContent {
  eyebrow: string;
  title: string;
  subtitle?: string;
  badge?: string;
  body?: string;
  listTitle?: string;
  bullets?: string[];
  tags?: string[];
  links?: Array<{ label: string; href: string; download?: string }>;
}

interface BodyBase {
  /** Benzersiz kimlik. */
  id: string;
  zone: ZoneId;
  /** Dünya koordinatı (sabit; gövdeler yer değiştirmez, yalnızca kendi ekseninde döner). */
  position: Vec3;
  /** Görsel yarıçap. */
  radius: number;
  /** Gemi bu mesafenin içindeyse "yörüngede" sayılır ve ayrıntı açılır. */
  orbitRadius: number;
  /** İsim etiketinin göründüğü en uzak mesafe. */
  labelRange: number;
  /** Uzaktan görünen isim. */
  name: string;
  /** İsmin altındaki küçük ikincil satır. */
  subtitle?: string;
  detail: DetailContent;
  /** Çarpışma küresi var mı (gemi içinden geçemez). */
  solid: boolean;
  /**
   * Yerçekimi alanının yarıçapı (merkezden); 0 = çekim yok. İvme yüzeyde `surfaceGravity`
   * (birim/sn²), uzaklaştıkça (radius/d)² ile azalır ve bu yarıçapta yumuşakça sıfırlanır.
   * Solucan deliklerinin çekimi ayrıdır (`pullRadius`).
   */
  gravityRadius: number;
  surfaceGravity: number;
  /** Ana renk (0xRRGGBB). */
  color: number;
}

export interface SunBody extends BodyBase {
  kind: "sun";
}

export interface PlanetBody extends BodyBase {
  kind: "planet";
  variant: PlanetVariant;
  ring: boolean;
  /** Prosedürel doku için 0..1 tohum. */
  seed: number;
  /** Güneş etrafındaki yörünge halkasının yarıçapı (görsel halka için). */
  orbitDistance: number;
}

/** Eğitim: "eski dünya kayıtları". */
export interface ArchiveBody extends BodyBase {
  kind: "archive";
  seed: number;
  orbitDistance: number;
}

/** İletişim istasyonu. */
export interface BeaconBody extends BodyBase {
  kind: "beacon";
}

export interface StarDef {
  id: string;
  name: string;
  position: Vec3;
  /** Görsel boyut (dünya birimi). */
  size: number;
}

export interface ConstellationBody extends BodyBase {
  kind: "constellation";
  groupId: SkillGroupId;
  stars: StarDef[];
  /** `stars` dizin çiftleri; yıldızları birleştiren çizgiler. */
  links: Array<[number, number]>;
  /** Yıldız isim etiketlerinin göründüğü en uzak mesafe (takımyıldızı merkezine). */
  starLabelRange: number;
}

export interface WormholeBody extends BodyBase {
  kind: "wormhole";
  companyId: string;
  company: string;
  /** entry = işe başlangıç yılındaki ağız · exit = bitiş yılındaki ağız. */
  role: "entry" | "exit";
  /** Eşleşen diğer ağzın `id`'si. */
  pairId: string;
  /**
   * Zaman çizgisinin ileri yönü (birim vektör). Halka düzlemi bu eksene diktir.
   * entry'den girilince eş ağızdan +axis yönünde, exit'ten girilince −axis yönünde çıkılır.
   */
  axis: Vec3;
  /** Şirkette geçen süre (yıl) = katedilen ışık yılı. */
  years: number;
  /** Bu ağzın bulunduğu yıl. */
  year: number;
  /** Eş ağzın bulunduğu yıl. */
  pairYear: number;
  /** Bu mesafenin içine girince solucan deliği tetiklenir. */
  triggerRadius: number;
  /**
   * Çekim alanı: bu mesafenin içinde gemi ağza doğru çekilmeye başlar (çekim merkeze
   * yaklaştıkça artar). `WORMHOLE.captureFactor` katının içinde kaçış yoktur.
   */
  pullRadius: number;
}

export type BodyDef =
  | SunBody
  | PlanetBody
  | ArchiveBody
  | BeaconBody
  | ConstellationBody
  | WormholeBody;

export type BodyKind = BodyDef["kind"];

export interface ZoneDef {
  id: ZoneId;
  name: string;
  caption: string;
  center: Vec3;
  /** Keşif alanının yarıçapı; `BOUNDS.softFactor` katının dışına çıkan gemi geri döndürülür. */
  radius: number;
  /** Işık hızından çıkışta geminin bırakıldığı nokta ve baktığı yer. */
  arrival: Vec3;
  arrivalLookAt: Vec3;
  color: number;
}

/** Yalnızca etiket (ör. zaman çizgisindeki yıl işaretleri). */
export interface MarkerDef {
  id: string;
  zone: ZoneId;
  position: Vec3;
  name: string;
  labelRange: number;
}

/** Solucan deliği zaman çizgisindeki durak. */
export interface StationDef {
  year: number;
  label: string;
  position: Vec3;
}

export interface WorldDef {
  zones: Record<ZoneId, ZoneDef>;
  bodies: BodyDef[];
  bodyById: Record<string, BodyDef>;
  markers: MarkerDef[];
  stations: StationDef[];
  /** İlk girişte geminin konumu (gezegenlerin yanı). */
  start: { zone: ZoneId; position: Vec3; lookAt: Vec3 };
}

/* ----------------------------------- HUD ----------------------------------- */

export type TravelMode = "flight" | "warp" | "wormhole";
export type GamePhase = "loading" | "ready" | "running" | "paused" | "error";
export type QualityTier = "low" | "medium" | "high";

export interface WormholeHud {
  companyId: string;
  company: string;
  /** Toplam ışık yılı (= yıl). */
  years: number;
  fromYear: number;
  toYear: number;
  /**
   * 0..1 — `transit` aşamasında sayaç `years * progress` olarak gösterilir;
   * `capture` aşamasında yutulmanın ilerleyişidir (0 = yakalandı, 1 = ağızdan geçti).
   */
  progress: number;
  /**
   * capture = çekim alanında, dönüşü olmayan noktanın içinde (gemi yutuluyor) ·
   * enter = ağızdan geçiş · transit = tünel · exit = eş ağızdan çıkış.
   */
  stage: "capture" | "enter" | "transit" | "exit";
}

/** Motorun yazdığı, HUD'un okuduğu durum. Motor bunu kare başına DEĞİL, değiştikçe/≈10 Hz günceller. */
export interface HudState {
  phase: GamePhase;
  loadStage: LoadStage;
  /** 0..1 */
  loadProgress: number;
  error: string | null;
  mode: TravelMode;
  zone: ZoneId;
  /** Dünya birimi / sn. */
  speed: number;
  /** 0..1 (azami hıza oran). */
  speedRatio: number;
  warpReady: boolean;
  warpTarget: ZoneId | null;
  /** Yörüngesinde olunan gövde (`WorldDef.bodyById` anahtarı). */
  orbitBodyId: string | null;
  /**
   * Yörünge kilidi: gemi `orbitBodyId` gövdesinin çevresinde kendiliğinden dolanıyor.
   * Yalnızca katı gövdelerde (güneş, gezegen, arşiv, istasyon) ve uçuş modunda açılabilir.
   */
  orbitLock: boolean;
  nearestBodyId: string | null;
  nearestDistance: number;
  /**
   * Gemiye etkiyen yerçekimi: en güçlü çeken gövdenin `id`'si ve çekimin o gövdenin yüzey
   * ivmesine oranı (0..1; 0,05'lik adımlarla yazılır). Alan dışında `null` / 0.
   */
  gravityBodyId: string | null;
  gravity: number;
  /** Solucan deliği çekimi (FrameState.pull ile aynı, 0..1; 0,05'lik adımlarla yazılır). */
  pull: number;
  outOfBounds: boolean;
  wormhole: WormholeHud | null;
  /** Son varış bildirimi; `at` = performance.now(). */
  arrival: { zone: ZoneId; at: number } | null;
  /** Dokunmatik kontroller gösterilsin mi. */
  touch: boolean;
  quality: QualityTier;
}

export interface GameStore {
  get(): HudState;
  /** Sığ birleştirme; hiçbir alan değişmediyse abonelere haber vermez. */
  set(patch: Partial<HudState>): void;
  subscribe(listener: () => void): () => void;
}

/* --------------------------- Motor ↔ kabuk arayüzü -------------------------- */

/** Dokunmatik kontrollerden gelen girdi (klavyeyle toplanır). */
export interface TouchInput {
  /** −1 (sol) … 1 (sağ) */
  steerX: number;
  /** −1 (burun aşağı) … 1 (burun yukarı) */
  steerY: number;
  /** −1 (sola yat, Q) … 1 (sağa yat, E) */
  roll: number;
  boost: boolean;
  brake: boolean;
}

export interface GameHandle {
  /**
   * Yükleme bitince uçuşu başlatır (phase: ready → running). Kabuk bunu `ready` olur olmaz
   * kendisi çağırır (başlat düğmesi yoktur); motor kısa bir açılış kamera hareketiyle girer.
   */
  start(): void;
  setPaused(paused: boolean): void;
  /** Space ile aynı: hazırsa ışık hızına geçer. */
  requestWarp(): void;
  /** Işık hızı hedefini sıradaki bölgeye çevirir. */
  cycleWarpTarget(): void;
  /** `O` tuşuyla aynı: yörüngedeyken yörünge kilidini açar/kapatır; değilse hiçbir şey yapmaz. */
  toggleOrbitLock(): void;
  setTouchInput(input: Partial<TouchInput>): void;
  /** Döngüyü durdurur, tüm GPU/DOM kaynaklarını ve dinleyicileri temizler. */
  dispose(): void;
}

export interface CreateGameOptions {
  /** Motor buraya <canvas> ve etiket katmanını ekler (position: fixed/absolute, tam ekran). */
  container: HTMLElement;
  content: GameContent;
  store: GameStore;
  /** prefers-reduced-motion: sarsıntı/yanıp sönme efektleri yumuşatılır. */
  reducedMotion: boolean;
  /**
   * Yükleme sırasında vazgeçilirse kabuk bunu iptal eder; motor kalan aşamaları
   * kurmadan kaynaklarını temizler ve hiçbir şey yapmayan bir tutamaçla döner.
   */
  signal?: AbortSignal;
}

/** `game/engine/index.ts` bu imzayla `createGame` dışa aktarır. */
export type CreateGame = (options: CreateGameOptions) => Promise<GameHandle>;

/* ----------------------------------- ses ----------------------------------- */

/**
 * Ses efektleri + müzik. Tamamı Web Audio ile üretilir (ses dosyası yoktur) ve yalnızca
 * depoyu dinler: motor modüllerine bağımlı değildir, three.js içe aktarmaz.
 */
export interface GameAudio {
  /**
   * AudioContext'i açar/sürdürür. Tarayıcı kısıtı nedeniyle bir kullanıcı hareketinin
   * (tıklama/tuş) içinden çağrılmalıdır; birden çok kez çağrılabilir.
   */
  unlock(): void;
  setMuted(muted: boolean): void;
  readonly muted: boolean;
  /** Tüm düğümleri durdurur, aboneliği bırakır, AudioContext'i kapatır. */
  dispose(): void;
}

export interface CreateGameAudioOptions {
  store: GameStore;
  /** Başlangıçta sessiz mi (kabuk tercihi localStorage'dan okur). */
  muted: boolean;
  reducedMotion: boolean;
  /**
   * Kabuğun 3D düğmesine tıklama hareketinin İÇİNDE oluşturup `resume()` ettiği bağlam
   * (Safari yalnızca hareket sırasında açılan sesi çalar; ses modülü ise sonradan, tembel
   * yüklenir). Verilirse modül yenisini oluşturmaz, bunu kullanır ve `dispose`'ta kapatır.
   */
  context?: AudioContext | null;
}

/** `game/audio/index.ts` bu imzayla `createGameAudio` dışa aktarır. Web Audio yoksa sessiz bir nesne döner. */
export type CreateGameAudio = (options: CreateGameAudioOptions) => GameAudio;
