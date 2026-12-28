"use client";

import { useLayoutEffect, useRef } from "react";
import { Icon, type IconName } from "./icons";
import { toStage } from "./entry";
import { isFreeFlight, useHud, useOrbitLock, useSession, useTap } from "./session";

const STICK_RANGE = 44;
const DEAD_ZONE = 0.08;

/** Sol sanal kol. Topuz konumu React'e uğramadan doğrudan stile yazılır. */
function Joystick() {
  const { handle, content } = useSession();
  const knobRef = useRef<HTMLSpanElement>(null);
  const pointerRef = useRef<number | null>(null);

  const steer = (x: number, y: number) => {
    if (knobRef.current) {
      knobRef.current.style.transform = `translate(${x * STICK_RANGE}px, ${y * STICK_RANGE}px)`;
    }
    // Ekranda y aşağı doğru artar; steerY'de +1 = burun yukarı.
    handle?.setTouchInput({ steerX: x, steerY: y === 0 ? 0 : -y });
  };

  const track = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    // Olay konumu ekran eksenlerindedir; sahne dikey telefonda döndürülmüş olabilir.
    const [dx, dy] = toStage(
      (e.clientX - rect.left - rect.width / 2) / STICK_RANGE,
      (e.clientY - rect.top - rect.height / 2) / STICK_RANGE,
    );
    const length = Math.hypot(dx, dy);
    if (length < DEAD_ZONE) steer(0, 0);
    else steer(dx / Math.max(1, length), dy / Math.max(1, length));
  };

  const release = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== pointerRef.current) return;
    pointerRef.current = null;
    steer(0, 0);
  };

  return (
    <div
      role="img"
      aria-label={content.strings.controls.touchSteer}
      onPointerDown={(e) => {
        if (pointerRef.current !== null) return;
        pointerRef.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        track(e);
      }}
      onPointerMove={(e) => {
        if (e.pointerId === pointerRef.current) track(e);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      className="pointer-events-auto relative grid h-34 w-34 touch-none place-items-center rounded-full border border-neon/30 bg-deep/70 gshort:h-30 gshort:w-30"
    >
      <span aria-hidden className="absolute inset-5 rounded-full border border-dashed border-white/15" />
      <span
        ref={knobRef}
        aria-hidden
        className="h-14 w-14 rounded-full border border-neon/60 bg-neon/25 shadow-[0_0_24px_-4px_rgba(56,189,248,0.8)]"
      />
    </div>
  );
}

interface HoldButtonProps {
  icon: IconName;
  label: string;
  onHold: (held: boolean) => void;
  className?: string;
}

/** Basılı tutulduğu sürece etkin düğme. */
function HoldButton({ icon, label, onHold, className = "" }: HoldButtonProps) {
  const pointerRef = useRef<number | null>(null);
  const release = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerId !== pointerRef.current) return;
    pointerRef.current = null;
    onHold(false);
  };

  return (
    <button
      type="button"
      // Klavye karşılıkları var; odaklanınca Space/Enter burada bir şey yapmaz.
      tabIndex={-1}
      aria-label={label}
      onPointerDown={(e) => {
        if (pointerRef.current !== null) return;
        pointerRef.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        onHold(true);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      className={`pointer-events-auto grid h-15 w-15 touch-none place-items-center rounded-full border bg-deep/70 active:scale-95 gshort:h-14 gshort:w-14 ${className}`}
    >
      <Icon name={icon} className="h-6 w-6" />
    </button>
  );
}

function WarpButtons() {
  const { handle, content } = useSession();
  const { warp, controls } = content.strings;
  const visible = useHud((s) => s.warpReady && isFreeFlight(s));
  const cycleTap = useTap(() => handle?.cycleWarpTarget());
  const warpTap = useTap(() => handle?.requestWarp());
  if (!visible) return null;

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        aria-label={controls.cycle}
        {...cycleTap}
        className="focus-ring pointer-events-auto grid h-12 w-12 touch-manipulation place-items-center rounded-full border border-white/25 bg-deep/75 text-ink"
      >
        <Icon name="swap" />
      </button>
      <button
        type="button"
        {...warpTap}
        className="focus-ring pointer-events-auto flex h-12 touch-manipulation items-center gap-1.5 rounded-full bg-gradient-to-r from-neon to-aurora px-5 text-sm font-semibold text-void shadow-[0_0_30px_-4px_rgba(56,189,248,0.8)]"
      >
        <Icon name="bolt" />
        {warp.button}
      </button>
    </div>
  );
}

/** Kolun üstünde durur; sağdaki ışık hızı düğmeleriyle çakışmasın diye dar ekranda iki satıra iner. */
function OrbitButton() {
  const { handle, content } = useSession();
  const { orbit } = content.strings;
  const lock = useOrbitLock();
  const tap = useTap(() => handle?.toggleOrbitLock());
  if (!lock) return null;

  return (
    <button
      type="button"
      {...tap}
      className={`focus-ring pointer-events-auto flex h-12 touch-manipulation items-center gap-2 rounded-full border px-3.5 text-left text-sm leading-tight font-semibold ${
        lock === "locked"
          ? "border-white/30 bg-deep/85 text-ink"
          : "border-emerald-300/70 bg-emerald-300 text-void"
      }`}
    >
      <Icon name="orbit" className="h-5 w-5 shrink-0" />
      {lock === "locked" ? orbit.leave : orbit.enter}
    </button>
  );
}

export function TouchControls() {
  const { handle, content } = useSession();
  const { controls } = content.strings;
  const rollRef = useRef({ left: false, right: false });

  // Layout effect: temizliği, motoru kapatan effect'ten önce çalışır.
  useLayoutEffect(() => {
    return () =>
      handle?.setTouchInput({ steerX: 0, steerY: 0, roll: 0, boost: false, brake: false });
  }, [handle]);

  const roll = (side: "left" | "right", held: boolean) => {
    rollRef.current[side] = held;
    const { left, right } = rollRef.current;
    handle?.setTouchInput({ roll: Number(right) - Number(left) });
  };

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 pr-[max(1rem,var(--safe-right))] pb-[max(1.25rem,var(--safe-bottom))] pl-[max(1rem,var(--safe-left))] [-webkit-touch-callout:none] gshort:pb-[max(0.75rem,var(--safe-bottom))]"
    >
      <div className="flex min-w-34 flex-col items-start gap-3 gshort:min-w-30 gshort:gap-2">
        <OrbitButton />
        <Joystick />
      </div>
      <div className="flex shrink-0 flex-col items-end gap-3 gshort:gap-2">
        <WarpButtons />
        <div className="grid grid-cols-2 gap-3 gshort:gap-2">
          <HoldButton
            icon="rollLeft"
            label={controls.touchRollLeft}
            onHold={(held) => roll("left", held)}
            className="border-white/25 text-ink"
          />
          <HoldButton
            icon="rollRight"
            label={controls.touchRollRight}
            onHold={(held) => roll("right", held)}
            className="border-white/25 text-ink"
          />
          <HoldButton
            icon="down"
            label={controls.touchBrake}
            onHold={(brake) => handle?.setTouchInput({ brake })}
            className="border-ember/50 text-ember"
          />
          <HoldButton
            icon="up"
            label={controls.touchBoost}
            onHold={(boost) => handle?.setTouchInput({ boost })}
            className="border-neon/60 text-neon"
          />
        </div>
      </div>
    </div>
  );
}
