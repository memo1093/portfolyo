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
