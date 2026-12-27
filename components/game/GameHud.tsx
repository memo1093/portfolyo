"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FLIGHT } from "@/game/constants";
import { fmt } from "@/game/format";
import type { HudState } from "@/game/types";
import { SideDock } from "./ContactPanel";
import { Key } from "./ControlsTable";
import { Icon, type IconName } from "./icons";
import {
  blurAfterPointer,
  isFreeFlight,
  useHud,
  useOrbitLock,
  useSession,
  useTap,
  useTransient,
} from "./session";
import { TouchControls } from "./TouchControls";

const eyebrow = "font-mono text-[10px] tracking-[0.18em] uppercase";
/** Etiketler parlak gezegenlerin üzerinde de okunabilsin. */
const legible = "[text-shadow:0_1px_8px_rgba(4,5,13,0.95)]";

const pop = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, transition: { duration: 0.25 } },
  transition: { duration: 0.35 },
} as const;

/* -------------------------------- üst şerit -------------------------------- */

function ZoneTitle() {
  const { world, content } = useSession();
  const zone = useHud((s) => world.zones[s.zone]);
  return (
    <div className={`min-w-0 ${legible}`}>
      <p className={`${eyebrow} text-neon short:hidden`}>{content.strings.hud.zone}</p>
      <p className="mt-1 truncate font-display text-base font-bold sm:text-xl short:mt-0 short:text-base">
        {zone.name}
      </p>
      <p className="mt-0.5 hidden text-xs text-muted sm:block short:hidden">{zone.caption}</p>
    </div>
  );
}

interface BarButtonProps {
  icon: IconName;
  label: string;
  onPress: () => void;
  /** Geniş ekranda metin de görünür. */
  wide?: boolean;
  /** `aria-keyshortcuts` değeri. */
  shortcuts?: string;
  /**
   * Kol tutulurken ikinci parmakla da çalışsın. Tam ekran (kullanıcı hareketi ister)
   * ve çıkış (geç gelen click alttaki siteye düşer) için kullanılmaz.
   */
  instant?: boolean;
  /** Aç/kapa düğmelerinde `aria-pressed`; etiket durumdan bağımsız kalmalıdır. */
  pressed?: boolean;
  /** Etiketten farklı ipucu metni. */
  hint?: string;
  className?: string;
}

function BarButton({
  icon,
  label,
  onPress,
  wide = false,
  shortcuts,
  instant = false,
  pressed,
  hint = label,
  className = "",
}: BarButtonProps) {
  const tap = useTap(onPress);
  const click = {
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      blurAfterPointer(e);
      onPress();
    },
  };
  return (
    <button
      type="button"
      aria-label={label}
      aria-keyshortcuts={shortcuts}
      aria-pressed={pressed}
      title={hint}
      {...(instant ? tap : click)}
      className={`focus-ring glass bg-deep/70! pointer-events-auto flex h-10 min-w-10 cursor-pointer touch-manipulation items-center justify-center gap-2 rounded-full px-2.5 text-xs font-semibold transition-colors hover:bg-deep/95! ${className}`}
    >
      <Icon name={icon} className="h-4.5 w-4.5" />
      {wide && <span className="hidden pr-1 md:inline">{label}</span>}
    </button>
  );
}

function TopButtons() {
  const { content, handle, openHelp, exit, fullscreen, sound, contact } = useSession();
  const touch = useHud((s) => s.touch);
  const { hud, controls } = content.strings;
  return (
    <div className="flex shrink-0 gap-1.5 sm:gap-2">
      <BarButton
        icon="pause"
        label={controls.pause}
        shortcuts="P Escape"
        instant
        onPress={() => handle?.setPaused(true)}
      />
      <BarButton icon="help" label={hud.help} shortcuts="H"
        instant
        // Dar telefonda bölge adına yer kalsın; bu düğme duraklatma menüsünde de var.
        className={touch ? "max-sm:hidden" : ""}
        onPress={openHelp}
      />
      <BarButton
        icon="contact"
        label={hud.contact}
        hint={contact.open ? hud.contactClose : hud.contactOpen}
        pressed={contact.open}
        shortcuts="C"
        instant
        className={contact.open ? "text-neon" : ""}
        onPress={contact.toggle}
      />
      <BarButton
        icon={sound.on ? "soundOn" : "soundOff"}
        label={hud.sound}
        hint={sound.on ? hud.soundMute : hud.soundUnmute}
        pressed={sound.on}
        shortcuts="M"
        instant
        className={sound.on ? "text-neon" : "border-ember/60! text-ember"}
        onPress={sound.toggle}
      />
      {fullscreen.supported && (
        <BarButton
          icon={fullscreen.active ? "shrink" : "expand"}
          label={fullscreen.active ? hud.exitFullscreen : hud.fullscreen}
          onPress={fullscreen.toggle}
          className={touch ? "max-sm:hidden" : ""}
        />
      )}
      <BarButton icon="exit" label={hud.exit} onPress={exit} wide />
    </div>
  );
}

/* --------------------------------- göstergeler -------------------------------- */

function SpeedGauge() {
  const { content } = useSession();
  const { hud } = content.strings;
  // Yüzde birlik adımlara yuvarla: her küçük hız değişiminde yeniden çizilmesin.
  const percent = useHud((s) =>
    // Roket ışık hızına ancak sıçramayla ulaşır; normal uçuşta gösterge 0,99'da durur.
    s.mode === "flight" || s.wormhole?.stage === "capture"
      ? Math.min(99, Math.round(s.speedRatio * 100))
      : 100,
  );
  const threshold = FLIGHT.warpThresholdRatio * 100;
  const hot = percent >= threshold;
  const readout = (percent / 100).toLocaleString(content.lang, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return (
    <div className={`w-32 sm:w-56 short:w-32 ${legible}`}>
      <p className="flex items-baseline justify-between">
        <span className={`${eyebrow} text-muted`}>{hud.speed}</span>
        <span className={`font-mono text-sm tabular-nums ${hot ? "text-plasma" : "text-ink"}`}>
          {readout} {hud.speedUnit}
        </span>
      </p>
      <div className="relative mt-1.5 h-1.5 rounded-full bg-white/15">
        <div className="h-full overflow-hidden rounded-full">
          <div
            style={{ transform: `scaleX(${percent / 100})` }}
            className={`h-full origin-left rounded-full bg-gradient-to-r transition-transform duration-150 ${
              hot ? "from-aurora to-plasma" : "from-neon to-aurora"
            }`}
          />
        </div>
        <span
          aria-hidden
          style={{ left: `${threshold}%` }}
          className="absolute -inset-y-1 w-0.5 rounded bg-ink"
        />
      </div>
    </div>
  );
}

/** En güçlü çekim alanı; yakınlık satırının yerine geçer (ikisi aynı gövdeyi gösterir). */
function GravityReadout() {
  const { world, content } = useSession();
  const name = useHud((s) => (s.gravityBodyId ? world.bodyById[s.gravityBodyId]?.name : undefined));
  const gravity = useHud((s) => s.gravity);
  return (
    <p className={`flex w-full gap-1.5 text-xs text-muted ${legible}`}>
      <span className="shrink-0">{content.strings.hud.gravity}:</span>
      <span className="truncate text-ink">{name}</span>
      <span className="ml-auto shrink-0 font-mono text-aurora tabular-nums">
        {gravity.toLocaleString(content.lang, { style: "percent" })}
      </span>
    </p>
  );
}

const inGravity = (s: HudState) => isFreeFlight(s) && s.gravity > 0 && s.gravityBodyId !== null;

/** Dar düzenlerde göstergenin altındaki çekim satırı. */
function CompactGauge() {
  const pulled = useHud(inGravity);
  return (
    <div className="w-32 sm:w-56 short:w-32">
      <SpeedGauge />
      {pulled && (
        <div className="mt-1.5">
          <GravityReadout />
        </div>
      )}
    </div>
  );
}

function NearestReadout() {
  const { world, content } = useSession();
  const name = useHud((s) =>
    isFreeFlight(s) && !s.orbitBodyId && s.nearestBodyId
      ? (world.bodyById[s.nearestBodyId]?.name ?? null)
      : null,
  );
  const distance = useHud((s) => {
    if (!Number.isFinite(s.nearestDistance)) return 0;
    // Uzakta son basamaklar okunmayacak kadar hızlı akar; adımı büyüt.
    const step = s.nearestDistance >= 10_000 ? 100 : 10;
    return Math.round(s.nearestDistance / step) * step;
  });
  if (!name) return null;
  return (
    // Gösterge genişliğinde tutulur; uzun isim ortadaki ışık hızı istemine taşmasın.
    <p className={`mb-3 flex w-56 xl:w-72 gap-1.5 text-xs text-muted ${legible}`}>
      <span className="shrink-0">{content.strings.hud.nearest}:</span>
      <span className="truncate text-ink">{name}</span>
      <span className="ml-auto shrink-0 font-mono tabular-nums">{distance.toLocaleString(content.lang)}</span>
    </p>
  );
}

function DesktopGauge() {
  const pulled = useHud(inGravity);
  return (
    <>
      {pulled ? (
        <div className="mb-3 w-56 xl:w-72">
          <GravityReadout />
        </div>
      ) : (
        <NearestReadout />
      )}
      <SpeedGauge />
    </>
  );
}

/* ---------------------------------- ipuçları ---------------------------------- */

const HINT_MS = 10_000;
/** İlk kumandadan sonra okumayı bitirecek kadar daha durur. */
const HINT_AFTER_INPUT_MS = 4000;

/** Uçuşun başındaki kısa kumanda şeridi; girdiyi engellemez, kendiliğinden çekilir. */
function useFlightHint(): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const hide = () => setVisible(false);
    let timer = window.setTimeout(hide, HINT_MS);
    const shorten = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(hide, HINT_AFTER_INPUT_MS);
    };
    const options = { once: true } as const;
    window.addEventListener("keydown", shorten, options);
    window.addEventListener("pointerdown", shorten, options);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", shorten);
      window.removeEventListener("pointerdown", shorten);
    };
  }, []);
  return visible;
}

/** Çekim bu oranı ilk kez aşınca kurtulma ipucu bir kez görünür. */
const GRAVITY_HINT_LEVEL = 0.15;

/** Kalkış bir gezegenin çekiminde olabilir: ipucu, kumanda şeridi çekilene (`armed`) dek bekler. */
function useGravityHint(armed: boolean): boolean {
  const { store } = useSession();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!armed) return;
    let timer = 0;
    const unsubscribe = store.subscribe(() => {
      const s = store.get();
      if (!isFreeFlight(s) || s.orbitLock || s.gravity < GRAVITY_HINT_LEVEL) return;
      unsubscribe();
      setVisible(true);
      timer = window.setTimeout(() => setVisible(false), 7000);
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, [store, armed]);
  return visible;
}

/** Aynı anda en çok bir ipucu görünür; yörünge kilidi ve ışık hızı istemleri önceliklidir. */
function HintNotice({ busy }: { busy: boolean }) {
  const { hud, hints } = useSession().content.strings;
  const touch = useHud((s) => s.touch);
  const locked = useHud((s) => s.orbitLock);
  const free = useHud(isFreeFlight);
  const flight = useFlightHint();
  const gravity = useGravityHint(!flight);
  const pulled = useHud(inGravity);
  const kind =
    busy || locked || !free ? null : flight ? "flight" : gravity && pulled ? "gravity" : null;
  const keys = [
    [["W", "A", "S", "D"], hints.steer],
    [["Shift"], hints.boost],
    [["Ctrl"], hints.brake],
    [["Q", "E"], hints.roll],
    [["C"], hints.contact],
    [["H"], hints.help],
  ] as const;

  return (
    <div role="status">
      <AnimatePresence mode="wait">
        {kind && (
          <motion.div
            key={kind}
            {...pop}
            className="glass rounded-2xl bg-deep/88! px-4 py-2 text-xs text-ink lg:max-w-120 xl:max-w-160"
          >
            {kind === "gravity" ? (
              touch ? hud.gravityHintTouch : hud.gravityHint
            ) : touch ? (
              hints.touch
            ) : (
              <ul className="flex flex-wrap justify-center gap-x-3 gap-y-1.5">
                {keys.map(([codes, label]) => (
                  <li key={label} className="flex items-center gap-1 whitespace-nowrap">
                    {codes.map((code) => (
                      <Key key={code}>{code}</Key>
                    ))}
                    <span className="ml-1">{label}</span>
                  </li>
                ))}
              </ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* --------------------------- yörünge ve ışık hızı --------------------------- */

const selectLockOn = (s: HudState) => (s.orbitLock ? true : null);

/** Yörünge kilidi: girme istemi ya da devredeyken kumanda özeti. */
function OrbitNotice() {
  const { orbit } = useSession().content.strings;
  const touch = useHud((s) => s.touch);
  const lock = useOrbitLock();
  // Dokunmatikte kumanda ipucu roketin üstüne düşer; kilitlenince birkaç saniye görünüp çekilir.
  const justLocked = useTransient(selectLockOn, 5000);
  // Dokunmatikte istemin yerini kolun üstündeki "Yörüngeye gir" düğmesi tutar.
  const visible =
    lock === "locked" ? !touch || justLocked !== null : lock === "available" && !touch;
  const steering = [
    ["Shift/Ctrl", orbit.speed],
    ["W/S", orbit.altitude],
    ["A/D", orbit.tilt],
    ["O", orbit.exit],
  ];

  return (
    <>
      <p role="status" className="sr-only">
        {lock === "locked" ? orbit.engaged : visible ? orbit.prompt : ""}
      </p>
      <AnimatePresence mode="wait">
        {visible && (
          <motion.div
            key={lock}
            {...pop}
            className="glass rounded-2xl border-emerald-300/40! bg-deep/88! px-4 py-2"
          >
            {!touch && (
              <p
                aria-hidden
                className={`text-sm font-semibold ${
                  lock === "locked" ? "text-emerald-300" : "text-ink"
                }`}
              >
                {lock === "locked" ? orbit.engaged : orbit.prompt}
              </p>
            )}
            {lock === "locked" &&
              (touch ? (
                <p className="text-xs text-ink">{orbit.touchHint}</p>
              ) : (
                <p className="mt-0.5 flex justify-center gap-3 text-xs whitespace-nowrap text-muted">
                  {steering.map(([keys, label]) => (
                    <span key={keys}>
                      <span className="font-mono text-ink">{keys}</span> {label}
                    </span>
                  ))}
                </p>
              ))}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

/** Alt ortadaki istemler tek sütunda durur; böylece birbirlerini örtemezler. */
function BottomNotices() {
  const { world, content, contact } = useSession();
  const { warp } = content.strings;
  const mode = useHud((s) => s.mode);
  const ready = useHud((s) => s.warpReady && isFreeFlight(s));
  const touch = useHud((s) => s.touch);
  const target = useHud((s) => (s.warpTarget ? world.zones[s.warpTarget].name : null));
  // Dar pencerede alttan açılan sayfa (ayrıntı ya da iletişim) görünüyor mu.
  const sheet = useHud((s) => isFreeFlight(s) && (contact.open || s.orbitBodyId !== null));
  const prompt = touch ? warp.promptTouch : warp.prompt;

  // Dokunmatik değilse: geniş ekranda altta, orta genişlikte sol alttaki göstergenin
  // üstünde, dar pencerede alttan açılan sayfanın üstünde durur.
  const place = touch
    ? "bottom-[calc(env(safe-area-inset-bottom)+15.5rem)] short:bottom-4 short:px-52"
    : `md:bottom-28 lg:bottom-8 ${
        !sheet
          ? "bottom-8"
          : ready
            ? "bottom-[calc(26svh+1.5rem)]"
            : "bottom-[calc(30svh+1.5rem)]"
      }`;

  return (
    <div className={`absolute inset-x-0 z-10 flex flex-col items-center gap-2 px-4 text-center ${place}`}>
      <HintNotice busy={ready} />
      <OrbitNotice />
      {/* Hedef satırı burada yok: gemi döndükçe değişir ve her seferinde yeniden okunurdu. */}
      <p role="status" className="sr-only">
        {ready ? prompt : mode === "warp" ? warp.engaged : ""}
      </p>
      <AnimatePresence mode="wait">
        {ready && (
          <motion.div
            key="prompt"
            {...pop}
            // Dokunmatikte asıl çağrı düğmenin kendisi; kart roketi örtmesin diye küçük tutulur.
            className={`glass rounded-3xl bg-deep/88! shadow-[0_0_40px_-8px_rgba(56,189,248,0.6)]! short:px-4 short:py-2 ${
              touch ? "px-4 py-2" : "px-6 py-3"
            }`}
          >
            <p
              aria-hidden
              className={`font-display font-semibold short:text-sm ${
                touch ? "text-sm" : "text-base sm:text-lg"
              }`}
            >
              {prompt}
            </p>
            {target && (
              <p className="mt-1 text-xs text-muted">
                {warp.target}: <span className="font-semibold text-neon">{target}</span>
                {!touch && ` · ${warp.cycle}`}
              </p>
            )}
          </motion.div>
        )}
        {mode === "warp" && (
          <motion.p
            key="engaged"
            aria-hidden
            {...pop}
            className={`font-display text-xl font-bold text-ink ${legible}`}
          >
            {warp.engaged}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

/* -------------------------------- orta bildirimler ------------------------------- */

const selectArrival = (s: HudState) => s.arrival;
const selectExit = (s: HudState) => (s.wormhole?.stage === "exit" ? s.wormhole : null);

type WormholeState = NonNullable<HudState["wormhole"]>;

/** Uçuş sırasında değişen sayaç; yalnızca bu parça sık çizilir. */
function WormholeProgress() {
  const { content } = useSession();
  const { wormhole: text } = content.strings;
  const wormhole = useHud((s) => s.wormhole);
  if (!wormhole || wormhole.stage === "exit") return null;

  if (wormhole.stage === "capture") {
    return (
      <motion.p
        initial={{ opacity: 0, scale: 1.25 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="rounded-3xl border border-plasma/50 bg-void/80 px-6 py-3 font-display text-xl font-bold text-ink shadow-[0_0_60px_-8px_rgba(244,114,182,0.7)] sm:text-3xl short:text-lg"
      >
        {fmt(text.capture, { company: wormhole.company })}
      </motion.p>
    );
  }
  if (wormhole.stage === "enter") {
    return (
      <p className={`font-display text-xl font-semibold sm:text-2xl ${legible}`}>
        {fmt(text.entering, { company: wormhole.company })}
      </p>
    );
  }
  const travelled = (wormhole.years * wormhole.progress).toLocaleString(content.lang, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return (
    <div className={legible}>
      <p className="font-display text-6xl font-bold tabular-nums sm:text-8xl short:text-5xl">
        {travelled}
      </p>
      <p className="mt-1 text-base text-ink sm:text-lg">{text.unit}</p>
      <p className="mt-3 font-mono text-sm tracking-[0.12em] text-neon">
        {wormhole.fromYear} → {wormhole.toYear}
      </p>
    </div>
  );
}

function WormholeFinale({ wormhole }: { wormhole: WormholeState }) {
  const { wormhole: text } = useSession().content.strings;
  return (
    <motion.div {...pop} className={legible}>
      <p className="font-display text-2xl font-bold sm:text-4xl">
        {fmt(text.traveled, { n: wormhole.years })}
      </p>
      <p className="mt-2 font-mono text-sm tracking-[0.12em] text-neon">
        {wormhole.company} · {fmt(text.exiting, { year: wormhole.toYear })}
      </p>
    </motion.div>
  );
}

function Notices({ finale }: { finale: WormholeState | null }) {
  const { world, content } = useSession();
  const { hud, warp, wormhole: text } = content.strings;
  const captor = useHud((s) => (s.wormhole?.stage === "capture" ? s.wormhole.company : null));
  const arrival = useTransient(selectArrival, 3000);
  const outOfBounds = useHud((s) => s.outOfBounds && s.mode === "flight");
  // Finalin süresi dolmadan yeni bir deliğe girilirse canlı sayaç önceliklidir.
  const traveling = useHud((s) => s.wormhole !== null && s.wormhole.stage !== "exit");

  return (
    <div className="absolute inset-x-0 top-[20%] flex flex-col items-center gap-4 px-5 text-center md:top-[13%] short:top-[18%]">
      <div role="status">
        <AnimatePresence>
          {outOfBounds && (
            <motion.p
              {...pop}
              className="rounded-full border border-ember/50 bg-void/80 px-5 py-2 text-sm font-semibold text-ember"
            >
              {hud.boundary}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
      <div role="status">
        <AnimatePresence>
          {arrival && !traveling && (
            <motion.p
              key={arrival.at}
              {...pop}
              // Sahnedeki gövde adlarının üzerine düşebilir; koyu zemin ikisini ayırır.
              className="rounded-full border border-white/10 bg-void/80 px-5 py-2 font-display text-base font-bold sm:text-xl"
            >
              {fmt(warp.arrived, { zone: world.zones[arrival.zone].name })}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
      <p role="status" className="sr-only">
        {captor ? fmt(text.capture, { company: captor }) : ""}
      </p>
      <WormholeProgress />
      {/* Kap kalıcıdır: içeriğiyle birlikte eklenen canlı bölgeler çoğu zaman okunmaz. */}
      <div role="status">
        <AnimatePresence>
          {finale && !traveling && <WormholeFinale key="finale" wormhole={finale} />}
        </AnimatePresence>
      </div>
    </div>
  );
}

/* ------------------------------------ HUD ------------------------------------ */

interface GameHudProps {
  /** Menü açıkken HUD odaklanamaz. */
  inert: boolean;
}

export function GameHud({ inert }: GameHudProps) {
  const touch = useHud((s) => s.touch);
  const running = useHud((s) => s.phase === "running");
  // Çıkış aşaması bir saniyeden kısa; cümle okunabilsin diye elde tutulur.
  const finale = useTransient(selectExit, 3400);

  return (
    <div inert={inert} className="pointer-events-none absolute inset-0 z-10">
      <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-3 pt-[max(0.75rem,env(safe-area-inset-top))] pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] sm:pt-[max(1.25rem,env(safe-area-inset-top))] sm:pr-6 sm:pl-6 short:pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="min-w-0">
          <ZoneTitle />
          {touch && (
            <div className="mt-2 short:mt-1">
              <CompactGauge />
            </div>
          )}
        </div>
        <TopButtons />
      </div>

      {!touch && (
        <div className="absolute bottom-7 left-6 max-md:hidden">
          <DesktopGauge />
        </div>
      )}
      {!touch && (
        <div className="absolute top-20 left-4 sm:top-24 sm:left-6 md:hidden">
          <CompactGauge />
        </div>
      )}

      <Notices finale={finale} />
      <BottomNotices />
      {/* Finale yazısı ile çıkış ağzının ayrıntı kartı üst üste binmesin. */}
      <SideDock hideDetail={finale !== null} />
      {touch && running && <TouchControls />}
    </div>
  );
}
