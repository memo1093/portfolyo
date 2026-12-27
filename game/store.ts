import type { GameStore, HudState } from "./types";

export const initialHudState: HudState = {
  phase: "loading",
  loadStage: "engine",
  loadProgress: 0,
  error: null,
  mode: "flight",
  zone: "solar",
  speed: 0,
  speedRatio: 0,
  warpReady: false,
  warpTarget: null,
  orbitBodyId: null,
  orbitLock: false,
  nearestBodyId: null,
  nearestDistance: Infinity,
  gravityBodyId: null,
  gravity: 0,
  pull: 0,
  outOfBounds: false,
  wormhole: null,
  arrival: null,
  touch: false,
  quality: "high",
};

/**
 * Motor → HUD için küçük harici depo (`useSyncExternalStore` ile okunur).
 * `set` yalnızca gerçekten değişen alan varsa abonelere haber verir; böylece
 * motor aynı değeri tekrar tekrar yazsa bile React yeniden çizmez.
 */
export function createGameStore(initial: HudState = initialHudState): GameStore {
  let state = initial;
  const listeners = new Set<() => void>();

  return {
    get: () => state,
    set(patch) {
      let changed = false;
      for (const key in patch) {
        const k = key as keyof HudState;
        if (!Object.is(state[k], patch[k])) {
          changed = true;
          break;
        }
      }
      if (!changed) return;
      state = { ...state, ...patch };
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
