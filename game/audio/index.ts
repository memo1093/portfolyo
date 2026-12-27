/**
 * Uçuş modunun sesi: Web Audio ile çalışma anında üretilir, tek girdisi HUD deposudur.
 *
 * Yaşam döngüsü: bağlamı kabuk tıklama anında açıp verir; verilmezse `unlock()` kurar.
 * Ses düğümleri ancak ses açıkken kurulur (sessiz ziyaretçi bedel ödemez). Duraklatınca ses
 * söner, ardından bağlam askıya alınır.
 * Buradaki hiçbir hata oyuna sızmaz: ses arızalanırsa kendini kapatır, oyun sürer.
 */
import type { CreateGameAudio } from "../types";
import { createDirector, type Director } from "./director";
import { createMixer, type Mixer } from "./mixer";

/** Müzik planlayıcısının aralığı ve ileriye baktığı süre. */
const TICK_MS = 400;
const LOOKAHEAD = 1.2;
/** Sönüş bittikten sonra bağlam askıya alınır. */
const PAUSE_SUSPEND_MS = 450;
/** Sessize alınca yankı kuyrukları bitene dek beklenir ki açınca eski ses duyulmasın. */
const MUTE_SUSPEND_MS = 6000;
const DISPOSE_MS = 160;
/** `resume()` eşzamansızdır; bu süre boyunca bağlam çalışıyor sayılır. */
const RESUME_GRACE_MS = 1000;

interface Rig {
  ctx: AudioContext;
  mixer: Mixer;
  director: Director;
}

function findContextClass(): typeof AudioContext | undefined {
  if (typeof window === "undefined") return undefined;
  const legacy = window as Window & { webkitAudioContext?: typeof AudioContext };
  return window.AudioContext ?? legacy.webkitAudioContext;
}

function createContext(): AudioContext | null {
  const ContextClass = findContextClass();
  return ContextClass ? new ContextClass({ latencyHint: "balanced" }) : null;
}

/** Eski Safari söz (Promise) döndürmeyebilir; reddedilen söz konsola düşmesin. */
function settle(run: () => Promise<void> | undefined): void {
  try {
    run()?.catch(() => {});
  } catch {
    // Kapanmış bağlam: yapılacak bir şey yok.
  }
}

export const createGameAudio: CreateGameAudio = ({
  store,
  muted: startMuted,
  reducedMotion,
  context,
}) => {
  /** Kabuğun verdiği, henüz düğüm kurulmamış bağlam; sahipliği bu modüldedir. */
  let provided = context && context.state !== "closed" ? context : null;
  let muted = startMuted;
  let unlocked = provided !== null;
  /** Açılış (ateşleme + ilk akor) çalındı mı. */
  let begun = false;
  let dead = false;
  let active = false;
  let rig: Rig | null = null;
  let resumeAskedAt = -Infinity;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let suspendTimer: ReturnType<typeof setTimeout> | undefined;
  let unsubscribe: (() => void) | undefined;

  /** Hata hâlinde sesi kalıcı kapatır; çağırana asla fırlatmaz. */
  function guard(run: () => void) {
    if (dead) return;
    try {
      run();
    } catch (error) {
      console.warn("Ses kapatıldı:", error);
      shutdown();
    }
  }

  function shutdown() {
    if (dead) return;
    dead = true;
    active = false;
    unsubscribe?.();
    clearInterval(ticker);
    clearTimeout(suspendTimer);
    const closing = rig;
    rig = null;
    const unused = provided;
    provided = null;
    if (unused) settle(() => unused.close());
    if (!closing) return;
    const { ctx, mixer, director } = closing;
    ctx.onstatechange = null;
    const close = () => {
      try {
        director.dispose();
        mixer.dispose();
      } catch {
        // Zaten durmuş kaynak.
      }
      if (ctx.state !== "closed") settle(() => ctx.close());
    };
    if (ctx.state !== "running") {
      close();
      return;
    }
    // Çıt çıkmasın diye kısa bir sönüşten sonra kapatılır.
    try {
      mixer.setOpen(false, DISPOSE_MS / 6000);
    } catch {
      // Sönüş yapılamadıysa doğrudan kapanır.
    }
    setTimeout(close, DISPOSE_MS);
  }

  function resume(ctx: AudioContext) {
    if (ctx.state === "running") return;
    resumeAskedAt = performance.now();
    settle(() => ctx.resume());
  }

  function isAudible(): boolean {
    if (!rig || !active) return false;
    return rig.ctx.state === "running" || performance.now() - resumeAskedAt < RESUME_GRACE_MS;
  }

  function tick() {
    if (!rig || !isAudible()) return;
    // Evre, modülün yüklenmesi ve resume() herhangi bir sırada tamamlanabilir; açılış,
    // üçü de hazır olduğunda (saat gerçekten işlerken) bir kez çalınır.
    if (!begun && rig.ctx.state === "running") {
      begun = true;
      rig.director.begin();
    }
    rig.director.tick(rig.ctx.currentTime + LOOKAHEAD);
  }

  /** Çıkışı oyunun evresine ve sessiz tercihine uydurur. */
  function refresh() {
    if (!rig) return;
    const { ctx, mixer } = rig;
    const next = !muted && store.get().phase === "running";
    if (next === active) return;
    active = next;
    clearInterval(ticker);
    clearTimeout(suspendTimer);
    if (active) {
      resume(ctx);
      mixer.setOpen(true, begun ? 0.2 : 0.06);
      ticker = setInterval(() => guard(tick), TICK_MS);
      tick();
      return;
    }
    mixer.setOpen(false, muted ? 0.04 : 0.09);
    scheduleSuspend(ctx, muted && store.get().phase === "running" ? MUTE_SUSPEND_MS : PAUSE_SUSPEND_MS);
  }

  function scheduleSuspend(ctx: AudioContext, delay: number) {
    clearTimeout(suspendTimer);
    suspendTimer = setTimeout(() => settle(() => ctx.suspend()), delay);
  }

  function open() {
    if (!unlocked || muted) return;
    if (!rig) {
      const ctx = provided ?? createContext();
      provided = null;
      if (!ctx) {
        shutdown();
        return;
      }
      try {
        const state = store.get();
        const mixer = createMixer(ctx, state.quality === "low" || state.touch);
        rig = { ctx, mixer, director: createDirector(mixer, state, reducedMotion) };
        // resume() geç tamamlanırsa (ya da iOS araya girip bırakırsa) müzik beklemeden başlasın.
        ctx.onstatechange = () => guard(tick);
      } catch (error) {
        settle(() => ctx.close());
        throw error;
      }
    }
    // iOS: resume() kullanıcı hareketinin içinde çağrılmalı, oyun birazdan başlayacak olsa bile.
    resume(rig.ctx);
    refresh();
    // Yüklenirken açık bırakılır: Safari'de hareket dışında yeniden açılamayabilir.
    const { phase } = store.get();
    if (!active && (phase === "paused" || phase === "error")) scheduleSuspend(rig.ctx, 2000);
  }

  guard(() => {
    if (!provided && !findContextClass()) {
      dead = true;
      return;
    }
    unsubscribe = store.subscribe(() =>
      guard(() => {
        if (!rig) return;
        // Önce çıkış açılır ki başlangıç efektleri "duyulur" sayılsın.
        refresh();
        rig.director.sync(store.get(), isAudible());
      }),
    );
    if (muted && provided) {
      // Sessiz başlangıç: bağlam boşuna çalışmasın; ses düğmesi (bir hareket) sürdürür.
      const idle = provided;
      settle(() => idle.suspend());
    }
    open();
  });

  return {
    unlock() {
      guard(() => {
        unlocked = true;
        open();
      });
    },
    setMuted(next) {
      muted = next;
      guard(() => {
        refresh();
        // Ses düğmesi de bir kullanıcı hareketidir; bağlam gerekirse burada kurulur.
        if (!next) open();
      });
    },
    get muted() {
      return muted;
    },
    dispose: shutdown,
  };
};
