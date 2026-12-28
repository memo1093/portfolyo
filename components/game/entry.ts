/** Klasik site → 3D sahne geçişinin süreleri. */

/** 3D katmanın klasik sitenin üzerine belirmesi. */
export const ENTER_SECONDS = 0.6;
/** Yükleme ekranının canlı sahneye karışması. */
export const LEAVE_LOADER_SECONDS = 0.8;
/** Çıkışta klasik sitenin geri gelmesi. */
export const RETURN_MS = 400;
/** `prefers-reduced-motion`: yalnızca kısa bir belirme. */
export const ENTER_REDUCED_SECONDS = 0.2;

export const prefersReducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Ses bağlamını anahtarın tıklamasında açar: ses modülü sonradan yüklenir ve Safari
 * yalnızca kullanıcı hareketinin içinde başlatılan sese izin verir.
 */
export function openAudioContext(): AudioContext | null {
  const legacy = window as Window & { webkitAudioContext?: typeof AudioContext };
  const ContextClass = window.AudioContext ?? legacy.webkitAudioContext;
  if (!ContextClass) return null;
  try {
    const context = new ContextClass({ latencyHint: "balanced" });
    void context.resume()?.catch(() => {});
    return context;
  } catch {
    return null;
  }
}

export function closeAudioContext(context: AudioContext | null) {
  if (context && context.state !== "closed") void context.close().catch(() => {});
}

/**
 * Dikey tutulan telefonda sahne çeyrek tur döndürülüp yatay çizilir.
 * globals.css içindeki `.game-stage` sorgusuyla aynı olmalı.
 */
export const ROTATED = "(orientation: portrait) and (pointer: coarse) and (max-width: 600px)";

/** Sahne döndürülmüşse ekran eksenlerindeki farkı sahne eksenlerine çevirir. */
export function toStage(dx: number, dy: number): [number, number] {
  return window.matchMedia(ROTATED).matches ? [dy, -dx] : [dx, dy];
}

/** `lock` Safari'de yok ve TS'in DOM tiplerinden çıkarıldı. */
type LockableOrientation = ScreenOrientation & {
  lock?: (orientation: "landscape") => Promise<void>;
};

/**
 * Telefonda 3D mod yatay oynanır. Tarayıcı izin veriyorsa (Android) tam ekrana
 * geçilip ekran yataya kilitlenir; vermiyorsa (iPhone) sahne CSS ile döndürülür
 * (globals.css `.game-stage`). Kullanıcı hareketinin içinde çağrılmalıdır.
 */
export function lockLandscape() {
  const phone =
    window.matchMedia("(pointer: coarse)").matches &&
    Math.min(window.screen.width, window.screen.height) <= 600;
  const html = document.documentElement;
  if (!phone || document.fullscreenElement || typeof html.requestFullscreen !== "function") return;
  html
    .requestFullscreen({ navigationUI: "hide" })
    .then(() => (window.screen.orientation as LockableOrientation | undefined)?.lock?.("landscape"))
    .catch(() => {
      // İzin yoksa oyun pencerede, CSS ile döndürülmüş sahnede devam eder.
    });
}
