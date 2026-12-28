"use client";

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { GameContent, GameHandle, GameStore, HudState, WorldDef } from "@/game/types";
import { ROTATED } from "./entry";

export interface GameSession {
  store: GameStore;
  content: GameContent;
  world: WorldDef;
  /** Motor kurulana kadar `null`. */
  handle: GameHandle | null;
  openHelp: () => void;
  exit: () => void;
  fullscreen: { supported: boolean; active: boolean; toggle: () => void };
  sound: { on: boolean; toggle: () => void };
  contact: { open: boolean; toggle: () => void };
}

const SessionContext = createContext<GameSession | null>(null);
export const GameSessionProvider = SessionContext.Provider;

export function useSession(): GameSession {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession yalnızca <GameOverlay> içinde kullanılabilir.");
  return session;
}

/**
 * Deponun yalnızca seçilen parçasına abone olur. `select` ilkel değer ya da
 * depodaki nesnenin kendisini döndürmeli; yeni nesne üretirse sonsuz döngü oluşur.
 */
export function useHud<T>(select: (state: HudState) => T): T {
  const { store } = useSession();
  return useSyncExternalStore(store.subscribe, () => select(store.get()));
}

/** Serbest uçuş: ne ışık hızında ne de solucan deliğinde (yutulma aşaması dahil). */
export const isFreeFlight = (s: HudState) => s.mode === "flight" && s.wormhole === null;

/** Yörünge kilidi: `available` = O ile girilebilir, `locked` = devrede. */
export function useOrbitLock(): "available" | "locked" | null {
  const { world } = useSession();
  return useHud((s) => {
    if (!isFreeFlight(s)) return null;
    if (s.orbitLock) return "locked";
    // Takımyıldızları ve solucan delikleri katı değildir; yörüngelerine girilmez.
    return s.orbitBodyId && world.bodyById[s.orbitBodyId]?.solid ? "available" : null;
  });
}

/**
 * Seçilen değer değiştikten sonra `ms` boyunca elde tutar (depodan silinse bile).
 * `select` modül kapsamında tanımlı, sabit bir fonksiyon olmalıdır.
 */
export function useTransient<T>(select: (state: HudState) => T | null, ms: number): T | null {
  const { store } = useSession();
  const [value, setValue] = useState<T | null>(null);

  useEffect(() => {
    let last = select(store.get());
    let timer = 0;
    const unsubscribe = store.subscribe(() => {
      const next = select(store.get());
      if (next === last) return;
      last = next;
      if (next === null) return;
      window.clearTimeout(timer);
      setValue(next);
      timer = window.setTimeout(() => setValue(null), ms);
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, [store, select, ms]);

  return value;
}

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Sahne `gmd` altında mı: ayrıntı kartı alttan açılan sayfaya döner. */
export function useNarrow(): boolean {
  const rotated = useMedia(ROTATED);
  const narrowWidth = useMedia("(max-width: 767px)");
  const narrowHeight = useMedia("(max-height: 767px)");
  // Döndürülmüş sahnenin genişliği pencerenin yüksekliğidir.
  return rotated ? narrowHeight : narrowWidth;
}

/** Motor `touch` bilgisini yazana kadar kabuk kendi tahminini kullanır. */
export function useTouchHint(): boolean {
  const touch = useHud((s) => s.touch);
  const coarse = useMedia("(pointer: coarse)");
  return touch || coarse;
}

/**
 * Fareyle/dokunarak basılan düğme odağı bırakır; aksi hâlde uçuşta Space/Enter
 * düğmeyi yeniden tetikler. Klavyeyle basışta (`detail === 0`) odak korunur.
 */
export function blurAfterPointer(e: React.MouseEvent<HTMLElement>) {
  if (e.detail > 0) e.currentTarget.blur();
}

/**
 * Başka bir parmak kumanda kolundayken de çalışan dokunuş: tarayıcılar ikinci
 * parmak için `click` üretmez, bu yüzden dokunma/kalem `pointerdown`da tetiklenir.
 * Fare, klavye ve yardımcı teknolojiler `click` yolunu kullanır.
 */
export function useTap(action: () => void) {
  const handled = useRef(false);
  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      handled.current = e.pointerType !== "mouse";
      if (handled.current) action();
    },
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      blurAfterPointer(e);
      // Dokunuşun ardından gelen click ikinci kez tetiklemesin; klavyede detail = 0'dır.
      if (e.detail === 0 || !handled.current) action();
      handled.current = false;
    },
  };
}
