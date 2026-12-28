"use client";

import { useSyncExternalStore, type RefObject } from "react";

/** Klavye kilidi yalnızca Chromium'da var ve TS'in DOM tiplerinde yok. */
interface KeyboardLock {
  lock?: (codes?: string[]) => Promise<void>;
  unlock?: () => void;
}
const keyboard = () => (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;

/**
 * Tam ekranda Ctrl+W sekmeyi kapatmak yerine sayfaya ulaşsın. Yalnızca oyun
 * tuşları kilitlenir; Alt+Tab gibi sistem kısayolları kullanıcıda kalır.
 */
const LOCKED_KEYS = ["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "Space", "Escape"];

const subscribe = (onChange: () => void) => {
  document.addEventListener("fullscreenchange", onChange);
  return () => document.removeEventListener("fullscreenchange", onChange);
};

/** Katman kapanırken çağrılır. */
export function leaveFullscreen() {
  keyboard()?.unlock?.();
  try {
    window.screen.orientation?.unlock?.();
  } catch {
    // Kilit yoksa bazı tarayıcılar hata fırlatır.
  }
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

export function useFullscreen(target: RefObject<HTMLElement | null>) {
  const active = useSyncExternalStore(
    subscribe,
    () => document.fullscreenElement !== null,
    () => false,
  );
  // iPhone Safari öğe tam ekranını desteklemez; düğme orada gizlenir.
  const supported = useSyncExternalStore(
    subscribe,
    () => document.fullscreenEnabled === true,
    () => false,
  );

  const toggle = async () => {
    if (document.fullscreenElement) {
      leaveFullscreen();
      return;
    }
    try {
      await target.current?.requestFullscreen();
      await keyboard()?.lock?.(LOCKED_KEYS);
    } catch {
      // Tarayıcı izin vermediyse oyun pencerede devam eder.
    }
  };

  return { active, supported, toggle: () => void toggle() };
}
