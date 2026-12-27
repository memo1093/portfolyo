import { Vector3 } from "three";
import { ORBIT } from "../constants";
import type { BodyDef, ZoneId } from "../types";
import type { CreateProximity } from "./contracts";

/** Örtüşen yörüngelerde diğer gövde, ancak bu oranda daha yakınsa yörüngeyi devralır. */
const TAKEOVER_RATIO = 0.8;

interface Entry {
  body: BodyDef;
  position: Vector3;
}

export const createProximity: CreateProximity = ({ world, store }) => {
  const byZone: Record<ZoneId, Entry[]> = { solar: [], constellations: [], wormholes: [] };
  for (const body of world.bodies) {
    byZone[body.zone].push({ body, position: new Vector3(...body.position) });
  }

  // Mesafe okuması hızlı uçuşta saniyede onlarca kez basamak atlar; HUD'u her seferinde
  // uyandırmamak için yalnızca ≈10 Hz yazılır. Yörünge/en yakın gövde değişimi anında yazılır.
  let lastDistanceWrite = -Infinity;

  return {
    update(frame) {
      const state = store.get();
      if (frame.mode !== "flight") {
        if (state.orbitBodyId !== null || state.nearestBodyId !== null) {
          store.set({ orbitBodyId: null, nearestBodyId: null });
        }
        return;
      }

      let nearest: string | null = null;
      let nearestDist = Infinity;
      let orbit: string | null = null;
      let orbitDist = Infinity;
      let currentDist = Infinity;

      for (const { body, position } of byZone[frame.zone]) {
        const centerDist = frame.shipPosition.distanceTo(position);
        const dist = Math.max(0, centerDist - body.radius);
        if (dist < nearestDist) {
          nearestDist = dist;
          nearest = body.id;
        }
        if (body.id === state.orbitBodyId) {
          if (centerDist <= body.orbitRadius * ORBIT.exitFactor) currentDist = dist;
        } else if (centerDist < body.orbitRadius && dist < orbitDist) {
          orbitDist = dist;
          orbit = body.id;
        }
      }

      if (currentDist < Infinity && orbitDist >= currentDist * TAKEOVER_RATIO) {
        orbit = state.orbitBodyId;
      }

      // Kilitliyken gemi bu gövdenin çevresinde dolanır; komşu yörünge onu devralamaz.
      if (state.orbitLock && state.orbitBodyId !== null) orbit = state.orbitBodyId;

      const grain = nearestDist < 2000 ? 10 : 50;
      const rounded = Math.round(nearestDist / grain) * grain;
      const idsChanged = state.orbitBodyId !== orbit || state.nearestBodyId !== nearest;
      const distanceDue =
        state.nearestDistance !== rounded && frame.time - lastDistanceWrite >= 0.1;
      if (idsChanged || distanceDue) {
        lastDistanceWrite = frame.time;
        store.set({ orbitBodyId: orbit, nearestBodyId: nearest, nearestDistance: rounded });
      }
    },
  };
};
