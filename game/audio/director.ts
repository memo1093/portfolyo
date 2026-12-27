/**
 * Yönetmen: HUD deposundaki değişimleri sese çevirir. Sürekli sesler her zaman izlenir
 * (sessizdeyken de); tek atımlık efektler yalnızca `audible` iken çalınır, böylece
 * askıdaki AudioContext'te birikip sonradan topluca patlamaz.
 */
import { WARP } from "../constants";
import type { HudState, WormholeHud, ZoneId } from "../types";
import { createEngineBed, createGravityHum } from "./beds";
import { createCues } from "./cues";
import { startWarpRush, startWormholeBed, type Journey, type WormholeBed } from "./journeys";
import type { Mixer } from "./mixer";
import { createMusic } from "./music";
import { clamp01 } from "./voices";

/** Eşikte gidip gelen hızın "hazır" sesini tekrarlatmaması için en kısa ara (sn). */
const READY_INTERVAL = 5;
const TARGET_INTERVAL = 0.5;
const BOUNDARY_INTERVAL = 1.9;
/** Çekim bittikten bu kadar sonra solucan deliği yatağı sökülür (sn). */
const WORMHOLE_IDLE = 5;
/** Işık hızında hız oranı bunun altına inince yavaşlama (WARP.arrive) başlamış demektir. */
const ARRIVE_RATIO = 0.96;

export interface Director {
  /** Ses ilk kez gerçekten duyulur olduğunda bir kez çağrılır: ateşleme + açılış müziği. */
  begin(): void;
  sync(next: HudState, audible: boolean): void;
  /** `until` anına kadarki müziği ve yinelenen uyarıları planlar. */
  tick(until: number): void;
  dispose(): void;
}

export function createDirector(mixer: Mixer, initial: HudState, calm: boolean): Director {
  const { ctx } = mixer;
  const cues = createCues(mixer, calm);
  const music = createMusic(mixer, initial.zone, calm);
  const engine = createEngineBed(mixer);
  const hum = createGravityHum(mixer);

  let prev = initial;
  let warp: Journey | null = null;
  let warpStart = 0;
  /** Bu ışık hızı yolculuğunun varış patlaması çalındı mı. */
  let warpLanded = false;
  let wormhole: WormholeBed | null = null;
  let readyAt = -Infinity;
  let targetAt = -Infinity;
  let nextWarning = 0;
  let lastHud: WormholeHud | null = null;
  let lastPull = 0;
  let idleSince = 0;
  let mixKey = "";

  function beginWarp(cruising: boolean) {
    warp?.release();
    warp = startWarpRush(mixer, calm, cruising);
    warpStart = ctx.currentTime - (cruising ? WARP.spool : 0);
    warpLanded = false;
  }

  function landWarp(zone: ZoneId, audible: boolean) {
    warpLanded = true;
    warp?.release();
    warp = null;
    music.setZone(zone);
    if (audible) cues.warpArrive();
  }

  function updateWarp(next: HudState, audible: boolean) {
    if (next.mode === "warp") {
      if (prev.mode !== "warp") {
        beginWarp(false);
        if (audible) cues.warpJump();
      } else if (
        !warpLanded &&
        next.speedRatio < ARRIVE_RATIO &&
        ctx.currentTime - warpStart > WARP.spool + WARP.cruise * 0.5
      ) {
        // Süre yerine hızdaki düşüş izlenir: düşük kare hızında motorun saati geri kalabilir.
        landWarp(next.warpTarget ?? next.zone, audible);
      }
    } else if (prev.mode === "warp" && !warpLanded) {
      landWarp(next.zone, audible);
    }
    if (audible && next.arrival && next.arrival !== prev.arrival) cues.arrived(next.arrival.zone);
  }

  function updateWormhole(next: HudState, audible: boolean) {
    // `exit` bilgisi HUD'da bir süre asılı kalır; ses için yolculuk orada bitmiştir.
    const stage = next.wormhole?.stage ?? null;
    const before = prev.wormhole?.stage ?? null;
    const swallowing = next.mode === "wormhole" && next.wormhole !== null && stage !== "exit";

    if (swallowing && next.wormhole) {
      wormhole ??= startWormholeBed(mixer, calm);
      if (next.wormhole !== lastHud) wormhole.update(next.wormhole.stage, next.wormhole.progress);
      lastHud = next.wormhole;
    } else if (next.mode === "flight" && next.pull > 0) {
      wormhole ??= startWormholeBed(mixer, calm);
      if (next.pull !== lastPull) wormhole.approach(next.pull);
      lastPull = next.pull;
    } else if (wormhole) {
      if (next.mode === "flight" && lastPull > 0) {
        // Çekimden kurtuldu: sınırda gidip gelinebilir, yatak bir süre sessizce bekletilir.
        wormhole.approach(0);
        idleSince = ctx.currentTime;
      } else if (next.mode !== "flight" || stage === "exit") {
        dropWormhole();
      }
      lastPull = 0;
    }
    if (swallowing) lastPull = 0;

    if (!audible || stage === before) return;
    if (stage === "enter" || (stage === "transit" && before !== "enter")) cues.swallow();
    else if (stage === "exit" && before !== null) cues.wormholeExit();
  }

  function dropWormhole() {
    wormhole?.release();
    wormhole = null;
    lastHud = null;
    lastPull = 0;
  }

  function updateOrbit(next: HudState, audible: boolean) {
    const flying = next.mode === "flight";
    if (audible && flying) {
      if (next.orbitLock !== prev.orbitLock) {
        // Yörünge de aynı anda değiştiyse kilidin sesi yeterlidir.
        cues.orbitLock(next.orbitLock);
      } else if (next.orbitBodyId !== prev.orbitBodyId) {
        if (next.orbitBodyId) cues.orbitEnter(next.orbitBodyId, next.zone);
        else cues.orbitLeave();
      }
    }
    hum.update(flying ? clamp01(next.gravity) : 0, next.gravityBodyId);
  }

  /** Müziğin ve motorun geri çekilmesi; yalnızca durum değişince yazılır. */
  function updateMix(next: HudState) {
    const stage = next.wormhole?.stage;
    const warping = next.mode === "warp" && !warpLanded;
    const travelling = next.mode === "wormhole";
    const inTunnel = travelling && (stage === "enter" || stage === "transit");
    const captured = travelling && stage === "capture";
    // Hızlandıkça müzik hafifçe açılır; adımlı olduğundan her örnekte yeniden yazılmaz.
    const speedStep = Math.round(next.speedRatio * 5);
    const pull = next.mode === "flight" ? clamp01(next.pull) : 0;
    const key = warping ? "warp" : inTunnel ? "tunnel" : captured ? "capture" : `${speedStep}/${pull}`;
    if (key !== mixKey) {
      if (warping) mixer.setMusic(0.4, 2400, 0.4);
      else if (inTunnel) mixer.setMusic(0.22, 1400, 0.35);
      else if (captured) mixer.setMusic(0.4, 1800, 0.5);
      else mixer.setMusic(1 - 0.7 * pull, (7000 + speedStep * 1200) * (1 - 1.2 * pull), pull > 0 ? 0.4 : 1.4);
      mixKey = key;
    }
    const engineLevel = warping ? 0.25 : inTunnel ? 0.08 : captured ? 0.35 : 1 - 0.6 * pull;
    engine.update(next.speedRatio, engineLevel);
  }

  function updateCues(next: HudState, audible: boolean) {
    if (!audible) return;
    const now = ctx.currentTime;
    if (next.mode !== "flight") return;
    if (next.warpReady && !prev.warpReady && now - readyAt > READY_INTERVAL) {
      readyAt = now;
      cues.warpReady();
    } else if (
      next.warpReady &&
      prev.warpReady &&
      next.warpTarget !== prev.warpTarget &&
      now - targetAt > TARGET_INTERVAL
    ) {
      targetAt = now;
      cues.target();
    }
  }

  // Ses oyunun ortasında açılmış olabilir: süren yolculuk efektsiz devralınır.
  if (initial.mode === "warp") beginWarp(true);
  updateWormhole(initial, false);
  updateOrbit(initial, false);
  updateMix(initial);

  return {
    begin() {
      music.begin();
      if (prev.mode === "flight") cues.ignition();
    },

    sync(next, audible) {
      if (next === prev) return;
      updateCues(next, audible);
      updateWarp(next, audible);
      updateWormhole(next, audible);
      updateOrbit(next, audible);
      updateMix(next);
      // Işık hızında yol üstündeki bölgeler sayılmaz; müzik varışta değişir.
      if (next.mode !== "warp") music.setZone(next.zone);
      if (next.outOfBounds && !prev.outOfBounds) nextWarning = 0;
      prev = next;
    },

    tick(until) {
      music.tick(until);
      if (wormhole && prev.mode === "flight" && lastPull === 0) {
        if (ctx.currentTime - idleSince > WORMHOLE_IDLE) dropWormhole();
      }
      if (prev.outOfBounds && prev.mode === "flight" && until >= nextWarning) {
        const at = Math.max(ctx.currentTime + 0.02, nextWarning);
        cues.boundary(at);
        nextWarning = at + BOUNDARY_INTERVAL;
      }
    },

    dispose() {
      warp?.release();
      wormhole?.release();
      music.dispose();
      engine.dispose();
      hum.dispose();
    },
  };
}
