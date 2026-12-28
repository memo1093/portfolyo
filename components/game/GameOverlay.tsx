"use client";

import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import { createGameStore, initialHudState } from "@/game/store";
import type { GameAudio, GameHandle, GameStore } from "@/game/types";
import { buildWorld } from "@/game/world/layout";
import {
  closeAudioContext,
  ENTER_REDUCED_SECONDS,
  ENTER_SECONDS,
  prefersReducedMotion,
  RETURN_MS,
  ROTATED,
  toStage,
} from "./entry";
import { GameHud } from "./GameHud";
import { GameLoader } from "./GameLoader";
import { HelpDialog, PauseMenu } from "./GameMenus";
import { useGameMode } from "./GameProvider";
import { GameSessionProvider, type GameSession } from "./session";
import { readContactOpen, readMuted, saveContactOpen, saveMuted } from "./preferences";
import { leaveFullscreen, useFullscreen } from "./useFullscreen";

/** mailto ve indirme bağlantıları bazı tarayıcılarda `beforeunload` tetikler. */
const LEAVE_GUARD_PAUSE_MS = 1500;

/** Tam ekran 3D katman: klasik sayfayı dondurur, motoru yükler, HUD'u çizer. */
export function GameOverlay() {
  const { content, exit, restoreFocus, origin, claimAudioContext } = useGameMode();
  const { strings } = content;
  const [store] = useState(() => createGameStore());
  const [world] = useState(() => buildWorld(content));
  const [handle, setHandle] = useState<GameHandle | null>(null);
  /** Yardım nereden açıldıysa kapanınca oraya dönülür: uçuş ya da duraklatma menüsü. */
  const [help, setHelp] = useState<{ resume: boolean } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const guardPausedUntil = useRef(0);
  const fullscreen = useFullscreen(rootRef);
  // Katman yalnızca istemcide, tıklamayla açılır; tercih ilk render'da okunabilir.
  const [muted, setMuted] = useState(readMuted);
  const [reducedMotion] = useState(prefersReducedMotion);
  /** Belirme bitti; klasik site artık görünmüyor ve uçuş başlayabilir. */
  const [entered, setEntered] = useState(false);
  const [contactPref, setContactPref] = useState(readContactOpen);
  /** İletişim istasyonunun yanında panel, tercih kapalı olsa da kendiliğinden açılır. */
  const [contactByBeacon, setContactByBeacon] = useState(false);
  const audioRef = useRef<GameAudio | null>(null);
  const phase = useSyncExternalStore(store.subscribe, () => store.get().phase);

  /* ------------------------------ klasik sayfa ------------------------------ */

  const onLeave = useEffectEvent(restoreFocus);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root?.parentElement) return;
    const html = document.documentElement;
    const scrollY = window.scrollY;
    // Katmanın kardeşleri klasik sitedir. Adında tire olanlar (örn. Next.js
    // geliştirici araçları) özel öğedir, onlara dokunulmaz.
    const frozen = [...root.parentElement.children].filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement && el !== root && !el.inert && !el.tagName.includes("-"),
    );
    for (const el of frozen) el.inert = true;
    // Kaydırma kilidi hemen; sitenin gizlenmesi ve animasyonlarının durması ("on")
    // belirme bitince, aşağıdaki `onAnimationComplete` içinde (globals.css, StarField).
    html.dataset.game = "entering";
    root.focus({ preventScroll: true });

    return () => {
      // Site, katmanın bıraktığı parlaklıktan yumuşakça geri gelir.
      const covered = html.dataset.game === "on" ? 1 : Number(getComputedStyle(root).opacity || 1);
      for (const el of frozen) {
        el.inert = false;
        el.animate({ opacity: [1 - covered, 1] }, { duration: RETURN_MS, easing: "ease-out" });
      }
      delete html.dataset.game;
      leaveFullscreen();
      window.scrollTo({ top: scrollY, behavior: "instant" });
      onLeave();
    };
  }, []);

  // Döndürülmüş sahnede (dikey telefon) tarayıcının kendi kaydırması çalışmaz:
  // hareketi ekran eksenlerinde arar, panel ise sahne ekseninde kayar. Parmak burada izlenir.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let drag: { id: number; scroller: HTMLElement; x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      if (drag || e.pointerType === "mouse" || !window.matchMedia(ROTATED).matches) return;
      const scroller = e.target instanceof Element ? e.target.closest(".touch-pan-y") : null;
      if (scroller instanceof HTMLElement) {
        drag = { id: e.pointerId, scroller, x: e.clientX, y: e.clientY };
      }
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== drag?.id) return;
      const [, dy] = toStage(e.clientX - drag.x, e.clientY - drag.y);
      drag.scroller.scrollTop -= dy;
      drag.x = e.clientX;
      drag.y = e.clientY;
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId === drag?.id) drag = null;
    };
    stage.addEventListener("pointerdown", down);
    stage.addEventListener("pointermove", move);
    stage.addEventListener("pointerup", up);
    stage.addEventListener("pointercancel", up);
    return () => {
      stage.removeEventListener("pointerdown", down);
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerup", up);
      stage.removeEventListener("pointercancel", up);
    };
  }, []);

  /* --------------------------------- motor --------------------------------- */

  const isMuted = useEffectEvent(() => muted);
  const claimContext = useEffectEvent(claimAudioContext);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const boot = new AbortController();
    const { signal } = boot;
    let live: GameHandle | null = null;
    // Strict mode'daki ilk (iptal edilen) kurulum ikincinin durumunu ezmesin.
    const gated: GameStore = {
      get: store.get,
      subscribe: store.subscribe,
      set: (patch) => {
        if (!signal.aborted) store.set(patch);
      },
    };
    store.set(initialHudState);

    const disposeAudio = () => {
      audioRef.current?.dispose();
      audioRef.current = null;
    };
    const loadAudio = async () => {
      let context: AudioContext | null = null;
      try {
        const { createGameAudio } = await import("@/game/audio");
        if (signal.aborted) return;
        // Bağlam ancak şimdi devralınır: strict mode'un iptal ettiği ilk kurulum onu harcamasın.
        context = claimContext();
        const audio = createGameAudio({ store: gated, muted: isMuted(), reducedMotion, context });
        audioRef.current = audio;
        // Bağlam tıklamada başlatıldı; yeni bir kullanıcı hareketi beklenmez.
        if (context) audio.unlock();
      } catch (error) {
        closeAudioContext(context);
        // Ses olmadan da uçulabilir.
        console.warn("Oyun sesi yüklenemedi:", error);
      }
    };

    const launch = async () => {
      try {
        const { createGame } = await import("@/game/engine");
        if (signal.aborted) return;
        const created = await createGame({
          container,
          content,
          store: gated,
          reducedMotion,
          signal,
        });
        if (signal.aborted) {
          created.dispose();
          return;
        }
        live = created;
        setHandle(created);
      } catch (error) {
        if (signal.aborted) return;
        console.error("3D mod başlatılamadı:", error);
        boot.abort(); // hâlâ yüklenen ses modülü de kurulmasın
        disposeAudio();
        closeAudioContext(claimContext());
        store.set({ phase: "error", error: String(error) });
      }
    };
    void launch();
    void loadAudio();

    return () => {
      boot.abort();
      live?.dispose();
      // Motor yeniden kurulursa uçuşu eskisi değil yenisi başlatsın.
      setHandle(null);
      disposeAudio();
    };
  }, [content, store, reducedMotion]);

  /* ---------------------------------- akış --------------------------------- */

  const focusFlight = () => rootRef.current?.focus({ preventScroll: true });
  const toggleSound = () => {
    const next = !muted;
    setMuted(next);
    saveMuted(next);
    audioRef.current?.setMuted(next);
  };
  const start = useEffectEvent(() => {
    audioRef.current?.unlock();
    handle?.start();
    focusFlight();
  });
  // Ara menü yok: motor hazır ve belirme bitmişse uçuş kendiliğinden başlar.
  const launchable = phase === "ready" && handle !== null && entered;
  useEffect(() => {
    if (launchable) start();
  }, [launchable]);

  const contactOpen = contactPref || contactByBeacon;
  const toggleContact = () => {
    const next = !contactOpen;
    setContactPref(next);
    setContactByBeacon(false);
    saveContactOpen(next);
  };
  useEffect(() => {
    let near = false;
    return store.subscribe(() => {
      const { orbitBodyId } = store.get();
      const now = orbitBodyId !== null && world.bodyById[orbitBodyId]?.kind === "beacon";
      if (now === near) return;
      near = now;
      setContactByBeacon(now);
    });
  }, [store, world]);

  const resume = () => {
    audioRef.current?.unlock();
    handle?.setPaused(false);
    focusFlight();
  };
  const openHelp = () => {
    const running = store.get().phase === "running";
    if (running) handle?.setPaused(true);
    setHelp({ resume: running });
  };
  const closeHelp = () => {
    setHelp(null);
    if (help?.resume) resume();
  };

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.repeat || e.altKey || e.metaKey) return;
    const key = e.key.toLowerCase();

    if (key === "m" && phase !== "error") {
      e.preventDefault();
      toggleSound();
      return;
    }

    if (phase === "loading" || phase === "ready" || phase === "error") {
      if (key === "escape") exit();
      return;
    }
    // Ctrl+C kopyalama olarak kalır (paneldeki e-posta seçilebilir).
    if (key === "c" && !e.ctrlKey && phase === "running") {
      toggleContact();
      return;
    }
    if (key !== "escape" && key !== "p" && key !== "h") return;
    // Ctrl frendir: basılıyken P/H tarayıcının yazdırma/geçmiş kısayolunu açmasın.
    e.preventDefault();
    if (help) {
      if (key !== "p") closeHelp();
    } else if (key === "h") {
      openHelp();
    } else if (phase === "paused") {
      resume();
    } else {
      handle?.setPaused(true);
    }
  });

  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKeyDown(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  // Yedek: tarayıcı sesi askıda tuttuysa (sekme gizliyken yükleme, iOS kilit ekranı)
  // uçuştaki ilk harekette ya da sekmeye dönünce açılır. Dokunmada izin veren
  // olay pointerup'tır, farede pointerdown.
  const running = phase === "running";
  useEffect(() => {
    if (!running) return;
    const unlock = (e: Event) => {
      if (e instanceof KeyboardEvent && e.repeat) return;
      audioRef.current?.unlock();
    };
    const events = ["pointerdown", "pointerup", "keydown"] as const;
    for (const name of events) window.addEventListener(name, unlock, true);
    const onVisible = () => {
      if (!document.hidden) audioRef.current?.unlock();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      for (const name of events) window.removeEventListener(name, unlock, true);
    };
  }, [running]);

  // Ctrl (fren) + W sekmeyi kapatır; uçuş sırasında son bir onay iste.
  const flying = phase === "running" || phase === "paused";
  const leaveConfirm = strings.hud.leaveConfirm;
  useEffect(() => {
    if (!flying) return;
    const guard = (e: BeforeUnloadEvent) => {
      if (performance.now() < guardPausedUntil.current) return;
      e.preventDefault();
      e.returnValue = leaveConfirm;
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [flying, leaveConfirm]);

  const session: GameSession = {
    store,
    content,
    world,
    handle,
    openHelp,
    exit,
    fullscreen,
    sound: { on: !muted, toggle: toggleSound },
    contact: { open: contactOpen, toggle: toggleContact },
  };

  return (
    <GameSessionProvider value={session}>
      <motion.div
        ref={rootRef}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{
          duration: reducedMotion ? ENTER_REDUCED_SECONDS : ENTER_SECONDS,
          ease: "easeInOut",
        }}
        onAnimationComplete={() => {
          document.documentElement.dataset.game = "on";
          setEntered(true);
        }}
        data-game-root
        role="region"
        aria-label={strings.loading.title}
        tabIndex={-1}
        onClickCapture={(e) => {
          if (
            e.target instanceof Element &&
            e.target.closest('a[href^="mailto:"], a[download]')
          ) {
            guardPausedUntil.current = performance.now() + LEAVE_GUARD_PAUSE_MS;
          }
        }}
        className="fixed inset-0 z-[200] touch-none overflow-hidden overscroll-none bg-void text-ink outline-none select-none"
      >
        {/* Sahne: dikey telefonda çeyrek tur döner (globals.css `.game-stage`). */}
        <div ref={stageRef} className="game-stage">
          <div ref={containerRef} className="absolute inset-0 isolate" />

          {flying && <GameHud inert={phase === "paused"} />}
          {phase === "paused" && !help && <PauseMenu onResume={resume} />}
          {flying && help && <HelpDialog onClose={closeHelp} />}

          <AnimatePresence>
            {(phase === "loading" || phase === "ready") && (
              <GameLoader key="loader" origin={origin} />
            )}
          </AnimatePresence>

          {phase === "error" && (
            <div
              role="alert"
              className="absolute inset-0 z-40 grid place-content-center justify-items-center gap-6 bg-void p-6 text-center"
            >
              <p className="max-w-md font-display text-lg leading-relaxed">
                {strings.loading.error}
              </p>
              <button
                type="button"
                autoFocus
                onClick={exit}
                className="focus-ring cursor-pointer rounded-full bg-gradient-to-r from-neon to-aurora px-7 py-3.5 text-sm font-semibold text-void"
              >
                {strings.toggle.exit}
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </GameSessionProvider>
  );
}
