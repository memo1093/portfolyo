import type { TouchInput } from "../types";

/** Klavye + dokunmatik girdinin birleşik hâli; eksenler −1..1. */
export interface ControlState {
  /** + burun yukarı */
  pitch: number;
  /** + sağa dön */
  yaw: number;
  /** + sağa yat (E) */
  roll: number;
  boost: boolean;
  brake: boolean;
}

export interface InputSystem {
  /** Yalnızca olay geldikçe güncellenir; kare başına maliyeti yoktur. */
  readonly state: Readonly<ControlState>;
  setTouchInput(input: Partial<TouchInput>): void;
  /** Takılı tuş kalmasın diye tüm girdiyi sıfırlar. */
  clear(): void;
  dispose(): void;
}

interface InputDeps {
  isActive(): boolean;
  onWarp(): void;
  onCycleTarget(): void;
  onToggleOrbit(): void;
}

const HELD_KEYS = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyQ",
  "KeyE",
  "KeyX",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ShiftLeft",
  "ShiftRight",
  "ControlLeft",
  "ControlRight",
]);

const clampAxis = (v: number) => Math.min(1, Math.max(-1, v));

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  );
}

export function createInput({
  isActive,
  onWarp,
  onCycleTarget,
  onToggleOrbit,
}: InputDeps): InputSystem {
  const held = new Set<string>();
  const touch: TouchInput = { steerX: 0, steerY: 0, roll: 0, boost: false, brake: false };
  const state: ControlState = { pitch: 0, yaw: 0, roll: 0, boost: false, brake: false };

  const axis = (positive: string, negative: string) =>
    (held.has(positive) ? 1 : 0) - (held.has(negative) ? 1 : 0);

  function refresh() {
    state.pitch = clampAxis(axis("KeyW", "KeyS") + axis("ArrowUp", "ArrowDown") + touch.steerY);
    state.yaw = clampAxis(axis("KeyD", "KeyA") + axis("ArrowRight", "ArrowLeft") + touch.steerX);
    state.roll = clampAxis(axis("KeyE", "KeyQ") + touch.roll);
    state.boost = touch.boost || held.has("ShiftLeft") || held.has("ShiftRight");
    state.brake =
      touch.brake || held.has("ControlLeft") || held.has("ControlRight") || held.has("KeyX");
  }

  function clear() {
    held.clear();
    touch.steerX = touch.steerY = touch.roll = 0;
    touch.boost = touch.brake = false;
    refresh();
  }

  /** macOS'ta Cmd basılıyken bırakılan tuşların keyup'ı gelmez; tuş takılı kalırdı. */
  function releaseOnMeta(event: KeyboardEvent) {
    if (event.key !== "Meta" || held.size === 0) return;
    held.clear();
    refresh();
  }

  function onKeyDown(event: KeyboardEvent) {
    releaseOnMeta(event);
    if (!isActive() || isEditable(event.target) || event.metaKey) return;

    const { code } = event;
    if (code === "Space") {
      event.preventDefault();
      if (!event.repeat) onWarp();
    } else if (code === "Tab") {
      // Ctrl+Tab / Alt+Tab tarayıcının ve işletim sisteminindir.
      if (event.ctrlKey || event.altKey) return;
      event.preventDefault();
      if (!event.repeat) onCycleTarget();
    } else if (code === "KeyO") {
      event.preventDefault();
      if (!event.repeat) onToggleOrbit();
    } else if (HELD_KEYS.has(code)) {
      event.preventDefault();
      // `event.repeat`e bakılmaz: duraklatma/odak kaybı `held`i boşaltır, hâlâ basılı
      // tutulan tuş kendini tekrar ederek yeniden tanınmalıdır.
      if (held.has(code)) return;
      held.add(code);
      refresh();
    }
  }

  function onKeyUp(event: KeyboardEvent) {
    releaseOnMeta(event);
    const { code } = event;
    if (held.delete(code)) refresh();
    if (!isActive() || isEditable(event.target)) return;
    // Space'in keyup'ı engellenmezse odaktaki HUD düğmesi "tıklanır".
    if (code === "Space" || code === "Tab" || code === "KeyO" || HELD_KEYS.has(code)) {
      event.preventDefault();
    }
  }

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", clear);
  document.addEventListener("visibilitychange", clear);

  return {
    state,
    setTouchInput(input) {
      if (!isActive()) return;
      Object.assign(touch, input);
      refresh();
    },
    clear,
    dispose() {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", clear);
      clear();
    },
  };
}
