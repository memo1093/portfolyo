import { Matrix4, Quaternion, Vector3 } from "three";
import { FLIGHT, ORBIT, WARP, WORMHOLE } from "../constants";
import type { TravelMode, Vec3, WormholeBody, WormholeHud, ZoneId } from "../types";
import { zoneIds } from "../types";
import { nearestZone } from "../world/layout";
import type { CreateTravel } from "./contracts";

/** İstem eşik çevresinde titremesin: hazır olduktan sonra bu kadar altına inene dek hazır kalır. */
const READY_HYSTERESIS = 0.04;
/** Otomatik hedefin değişmesi için yeni bölgenin nişana (kosinüs) bu kadar daha yakın olması gerekir. */
const TARGET_HYSTERESIS = 0.03;
/** Işık hızından çıkarken yavaşlayarak alınan yol; varış noktasında tam biter. */
const ARRIVE_LEAD = ((FLIGHT.maxSpeed + FLIGHT.cruiseSpeed) / 2) * WARP.arrive;
/** Sayaç depoya ≈20 Hz yazılır. */
const PROGRESS_INTERVAL = 0.05;
/** Çıkıştan sonra "N ışık yılı" yazısının ekranda kaldığı süre (sn). */
const WORMHOLE_HOLD = 2.5;
/** Dış kuşağın iç kenarındaki `pull` değeri; kalanı yutulurken 1'e tamamlanır. */
const PULL_AT_CAPTURE = 0.55;
/** Girdap: teğetsel kaymanın merkeze doğru çekime oranı. */
const PULL_SWIRL = 0.4;
/** Yutulurken eksen çevresinde atılan açı (rad). */
const CAPTURE_SWEEP = Math.PI * 1.5;
/** Yakalanma mesafesinin bu kadarı ağzın önünde kalır; o yol tünel kapanırken (enter) alınır. */
const CAPTURE_STAGING = 0.58;
/** Halka düzlemi, ağız yarıçapının en az bu katı uzaktan dolanılır. */
const RIM_CLEARANCE = 1.25;
/** Çıkışta kontrol, çekim alanının bu kadar dışında oyuncuya verilir. */
const EXIT_CLEARANCE = 1.12;
/** Işınlanmadan sonra `pull`'un sönme süresi (sn); tünel bunu örter. */
const PULL_RELEASE = 0.6;

type Step = "idle" | "spool" | "cruise" | "arrive" | "capture" | "enter" | "transit" | "exit";

const WORLD_UP = new Vector3(0, 1, 0);
const forward = new Vector3();
const toZone = new Vector3();
const rel = new Vector3();
const nominal = new Vector3();
const side = new Vector3();
const radial = new Vector3();
const matrix = new Matrix4();
const roll = new Quaternion();
const rollAxis = new Vector3(0, 0, 1);
const tuple: [number, number, number] = [0, 0, 0];

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (v: number) => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};
const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

const setVec = (target: Vector3, v: Vec3) => target.set(v[0], v[1], v[2]);

/** Gemi −Z'ye baktığından kamera tipi lookAt kullanılır; ufuk dünya +Y'sine göre düzelir. */
function faceDirection(target: Quaternion, direction: Vector3) {
  matrix.lookAt(side.set(0, 0, 0), direction, WORLD_UP);
  target.setFromRotationMatrix(matrix);
}

export const createTravel: CreateTravel = ({ world, store, ship, reducedMotion }) => {
  const mouths = world.bodies.filter((b): b is WormholeBody => b.kind === "wormhole");
  const mouthPos = mouths.map((m) => setVec(new Vector3(), m.position));
  const pairs = mouths.map((m) => mouths.findIndex((other) => other.id === m.pairId));
  /** Ağza girince gidilen yön: entry → +axis, exit → −axis. */
  const throughDirs = mouths.map((m) =>
    setVec(new Vector3(), m.axis).multiplyScalar(m.role === "entry" ? 1 : -1),
  );
  const armed = mouths.map(() => true);
  const solids = world.bodies
    .filter((b) => b.solid)
    .map((b) => ({ center: setVec(new Vector3(), b.position), radius: b.radius }));
  const zoneCenters = zoneIds.map((id) => setVec(new Vector3(), world.zones[id].center));

  let mode: TravelMode = "flight";
  let step: Step = "idle";
  /** Geçerli adımda geçen süre ve adımın toplam süresi (sn). */
  let elapsed = 0;
  let duration = 1;
  let warp = 0;
  let tunnel = 0;
  let tunnelColor = mouths[0]?.color ?? 0xffffff;

  let zone: ZoneId = world.start.zone;
  let target: ZoneId | null = null;
  let manualTarget: ZoneId | null = null;
  let ready = false;

  const fromPos = new Vector3();
  const toPos = new Vector3();
  const fromQuat = new Quaternion();
  const pathQuat = new Quaternion();
  const endQuat = new Quaternion();
  /** Adım başındaki ileri yön / yolculuğun yönü. */
  const startDir = new Vector3();
  const pathDir = new Vector3();
  const endDir = new Vector3();
  let pathLength = 0;
  let startSpeed = 0;

  let destination: ZoneId = zone;
  let pull = 0;
  let pullIndex = -1;
  /** Adım başındaki `pull`; adım boyunca buradan yumuşakça ilerler. */
  let startPull = 0;
  /** Oyuncu kontroldeyken çekimin eklediği hız vektörü. */
  const drift = new Vector3();

  /** Yutulma sarmalı: ağız merkezli küresel koordinatlar (kutup = ağzın giriş tarafı). */
  const startVelocity = new Vector3();
  const spiralU = new Vector3();
  const spiralV = new Vector3();
  let captureRadius = 0;
  let captureAngle = 0;
  let captureTime = 1;

  let mouthIndex = -1;
  let pairIndex = -1;
  let hud: WormholeHud | null = null;
  let progressTimer = 0;
  let holdTimer = 0;

  function beginStep(next: Step, seconds: number) {
    step = next;
    elapsed = 0;
    duration = seconds;
    fromPos.copy(ship.position);
    fromQuat.copy(ship.quaternion);
    ship.getForward(startDir);
    startSpeed = ship.speed;
    startPull = pull;
  }

  function engage(next: TravelMode) {
    mode = next;
    ready = false;
    ship.autopilot = true;
    holdTimer = 0;
  }

  function release() {
    mode = "flight";
    step = "idle";
    warp = 0;
    tunnel = 0;
    pull = 0;
    pullIndex = -1;
    ship.speed = FLIGHT.cruiseSpeed;
    ship.autopilot = false;
  }

  /* ------------------------------- uçuş modu ------------------------------- */

  /** Burnun baktığı bölge (açısı en küçük olan). */
  function aimedZone(): ZoneId | null {
    ship.getForward(forward);
    let best: ZoneId | null = null;
    let bestDot = -Infinity;
    for (let i = 0; i < zoneIds.length; i++) {
      const id = zoneIds[i];
      if (id === zone) continue;
      let dot = toZone.subVectors(zoneCenters[i], ship.position).normalize().dot(forward);
      if (id === target) dot += TARGET_HYSTERESIS;
      if (dot > bestDot) {
        bestDot = dot;
        best = id;
      }
    }
    return best;
  }

  function updateFlight(dt: number) {
    tuple[0] = ship.position.x;
    tuple[1] = ship.position.y;
    tuple[2] = ship.position.z;
    const current = nearestZone(world, tuple);
    if (current !== zone) {
      zone = current;
      manualTarget = null;
    }

    target = manualTarget ?? aimedZone();
    // Yörünge kilidinde hız çok daha düşük bir tavanla sınırlıdır; "yeterince hızlandı"
    // orada kilidin kendi azami hızına göre ölçülür, yoksa kilitten hiç atlanamazdı.
    const ratio = ship.speed / (ship.orbitLock ? ORBIT.maxSpeed : FLIGHT.maxSpeed);
    ready = ratio >= FLIGHT.warpThresholdRatio - (ready ? READY_HYSTERESIS : 0);

    const state = store.get();
    if (state.warpReady !== ready || state.warpTarget !== target) {
      store.set({ warpReady: ready, warpTarget: target });
    }

    if (holdTimer > 0) {
      holdTimer -= dt;
      if (holdTimer <= 0) store.set({ wormhole: null });
    }

    updatePull(dt);
  }

  /** Dış kuşak: oyuncu kontroldeyken gemiyi ağza sürükler; içeride yutulmayı başlatır. */
  function updatePull(dt: number) {
    pull = 0;
    pullIndex = -1;
    if (zone !== "wormholes") return;
    for (let i = 0; i < mouths.length; i++) {
      const { pullRadius } = mouths[i];
      const dist = rel.subVectors(ship.position, mouthPos[i]).length();
      if (!armed[i]) {
        if (dist > pullRadius * WORMHOLE.rearmFactor) armed[i] = true;
        continue;
      }
      if (dist >= pullRadius || pairs[i] < 0) continue;

      const boundary = pullRadius * WORMHOLE.captureFactor;
      const depth = clamp01((pullRadius - dist) / (pullRadius - boundary));
      // Karesel: kenarda belli belirsiz, dönüşü olmayan sınıra yaklaşırken sertleşir.
      const speed = mix(WORMHOLE.pullSpeedMin, WORMHOLE.pullSpeedMax, depth * depth);
      const inward = speed / Math.max(dist, 1);
      drift.copy(rel).multiplyScalar(-inward);
      if (!reducedMotion) {
        drift.addScaledVector(side.crossVectors(throughDirs[i], rel), inward * PULL_SWIRL);
      }
      pull = PULL_AT_CAPTURE * depth;
      pullIndex = i;
      if (dist <= boundary) startCapture(i);
      else ship.position.addScaledVector(drift, dt);
      return;
    }
  }

  /* -------------------------------- ışık hızı ------------------------------- */

  function startWarp(to: ZoneId) {
    destination = to;
    engage("warp");
    beginStep("spool", WARP.spool);
    setVec(toPos, world.zones[to].arrival);
    faceDirection(pathQuat, pathDir.subVectors(toPos, ship.position));
    hud = null;
    store.set({ mode, warpReady: false, warpTarget: to, wormhole: null });
  }

  function startCruise() {
    beginStep("cruise", WARP.cruise);
    const def = world.zones[destination];
    setVec(endDir, def.arrivalLookAt).sub(setVec(toPos, def.arrival)).normalize();
    faceDirection(endQuat, endDir);
    toPos.addScaledVector(endDir, -ARRIVE_LEAD);
    pathDir.subVectors(toPos, fromPos);
    pathLength = pathDir.length();
    pathDir.divideScalar(pathLength || 1);
    faceDirection(pathQuat, pathDir);
  }

  /**
   * Düz rota güneşin ya da bir gezegenin içinden geçebilir. Çarpışma otopilotta kapalı
   * olduğundan rota, engelin yanından yumuşak bir tümsekle dolaştırılır.
   */
  function detour(position: Vector3) {
    const travelled = nominal.copy(position).sub(fromPos).dot(pathDir);
    nominal.copy(position);
    for (const solid of solids) {
      const clearance = solid.radius * 1.4 + 60;
      const along = rel.subVectors(nominal, solid.center).dot(pathDir);
      const reach = clearance * 3;
      if (along > reach || along < -reach) continue;
      rel.addScaledVector(pathDir, -along);
      const offAxis = rel.length();
      if (offAxis >= clearance) continue;
      // Engel başlangıçta zaten arkadaysa ona doğru gidilmiyor demektir.
      const ahead = travelled - along;
      if (ahead <= 0) continue;
      if (offAxis > 1) rel.divideScalar(offAxis);
      else rel.crossVectors(pathDir, WORLD_UP).normalize();

      const falloff = 1 - (along / reach) ** 2;
      // Rotanın iki ucunda sapma sıfırlanır; böylece konum sıçramaz.
      const rampIn = smooth(travelled / Math.max(ahead - clearance, clearance * 0.5));
      const rampOut = smooth((pathLength - travelled) / (clearance * 2));
      position.addScaledVector(rel, (clearance - offAxis) * falloff * falloff * rampIn * rampOut);
    }
  }

  /** Hızlanırken burnun önündeki gövdeye girmesin: yakındayken daha fazla yaklaştırılmaz. */
  function advanceAroundSolids(distance: number) {
    ship.getForward(forward);
    nominal.copy(ship.position);
    ship.position.addScaledVector(forward, distance);
    for (const solid of solids) {
      const limit = solid.radius * 1.18 + 30;
      const dist = rel.subVectors(ship.position, solid.center).length();
      if (dist >= limit || dist < 1e-3) continue;
      const allowed = Math.min(limit, nominal.distanceTo(solid.center));
      if (dist < allowed) ship.position.copy(solid.center).addScaledVector(rel, allowed / dist);
    }
  }

  function updateWarp(dt: number, t: number) {
    if (step === "spool") {
      const e = smooth(t);
      warp = e;
      // Çekim alanından kaçarken kamera gerilimi bir anda kopmasın.
      pull = startPull * (1 - e);
      if (t >= 1) pullIndex = -1;
      ship.quaternion.slerpQuaternions(fromQuat, pathQuat, e);
      ship.speed = mix(startSpeed, FLIGHT.maxSpeed, e);
      advanceAroundSolids(ship.speed * dt);
      if (t >= 1) startCruise();
      return;
    }

    if (step === "cruise") {
      warp = 1;
      ship.speed = FLIGHT.maxSpeed;
      ship.position.lerpVectors(fromPos, toPos, smoother(t));
      // smootherstep uçlarda durur; bu terimler giriş/çıkış hızını azami hıza eşitler.
      const boost = FLIGHT.maxSpeed * duration;
      const inv = 1 - t;
      ship.position.addScaledVector(pathDir, boost * t * inv * inv * inv);
      ship.position.addScaledVector(endDir, -boost * inv * t * t * t);
      detour(ship.position);
      if (t < 0.6) ship.quaternion.slerpQuaternions(fromQuat, pathQuat, smooth(t / 0.2));
      else ship.quaternion.slerpQuaternions(pathQuat, endQuat, smooth((t - 0.6) / 0.4));
      if (t >= 1) beginStep("arrive", WARP.arrive);
      return;
    }

    // arrive: sabit ivmeyle yavaşlayıp tam `arrival` noktasında biter.
    warp = 1 - smooth(t);
    ship.speed = mix(FLIGHT.maxSpeed, FLIGHT.cruiseSpeed, t);
    ship.quaternion.copy(endQuat);
    ship.position
      .copy(fromPos)
      .addScaledVector(endDir, ((FLIGHT.maxSpeed + ship.speed) / 2) * t * duration);
    if (t >= 1) {
      release();
      manualTarget = null;
      zone = destination;
      store.set({ mode, arrival: { zone: destination, at: performance.now() } });
    }
  }

  /* ------------------------------ solucan deliği ----------------------------- */

  /**
   * Yutulma: `updatePull` içinden çağrılır (`rel` ve `drift` güncel). Gemi, ağzın hangi
   * yanından gelirse gelsin sarmal çizerek giriş tarafına dolanır ve halkaya önden girer.
   */
  function startCapture(index: number) {
    const body = mouths[index];
    mouthIndex = index;
    pairIndex = pairs[index];
    pathDir.copy(throughDirs[index]);
    faceDirection(pathQuat, pathDir);

    captureRadius = Math.max(rel.length(), 1);
    const along = rel.dot(pathDir);
    captureAngle = Math.acos(Math.min(1, Math.max(-1, -along / captureRadius)));
    spiralU.copy(rel).addScaledVector(pathDir, -along);
    // Tam eksenden gelişte dolanma yönü tanımsızdır; halkanın üstünden dolanılır.
    if (spiralU.length() < 1) spiralU.copy(WORLD_UP).addScaledVector(pathDir, -pathDir.y);
    spiralU.normalize();
    spiralV.crossVectors(pathDir, spiralU);

    engage("wormhole");
    // Arkadan gelen daha uzun yol dolanır; biraz daha süre verilir.
    captureTime = WORMHOLE.capture * (1 + 0.5 * (captureAngle / Math.PI));
    beginStep("capture", captureTime);
    startVelocity.copy(startDir).multiplyScalar(startSpeed).add(drift);
    progressTimer = 0;
    tunnelColor = body.color;
    hud = {
      stage: "capture",
      progress: 0,
      years: body.years,
      fromYear: body.year,
      toYear: body.pairYear,
      company: body.company,
      companyId: body.companyId,
    };
    store.set({ mode, warpReady: false, wormhole: hud });
  }

  function writeWormhole(stage: WormholeHud["stage"], progress: number) {
    if (!hud) return;
    hud = { ...hud, stage, progress };
    store.set({ wormhole: hud });
  }

  /** Hızlı gelen gemi halka düzlemini geçerken çembere çarpmasın: `radial` dışa doğru bükülür. */
  function clearRim(t: number) {
    const reach = captureRadius * CAPTURE_STAGING;
    const along = radial.dot(pathDir);
    if (Math.abs(along) >= reach) return;
    const offAxis = side.copy(radial).addScaledVector(pathDir, -along).length();
    const missing = mouths[mouthIndex].radius * RIM_CLEARANCE - offAxis;
    if (missing <= 0 || offAxis < 1) return;
    const falloff = 1 - (along / reach) ** 2;
    radial.addScaledVector(side, (missing * falloff * falloff * smooth(t / 0.15)) / offAxis);
  }

  function startEnter() {
    beginStep("enter", WORMHOLE.enter);
    writeWormhole("enter", 0);
  }

  function startTransit() {
    const pair = mouths[pairIndex];
    // Opak tünel sıçramayı gizler.
    ship.position.copy(mouthPos[pairIndex]);
    ship.quaternion.copy(pathQuat);
    // Çıkılan ağız (ve aynı noktadakiler) gemi iyice uzaklaşana dek çekmez.
    for (let i = 0; i < mouths.length; i++) {
      const rearm = mouths[i].pullRadius * WORMHOLE.rearmFactor;
      if (mouthPos[i].distanceTo(ship.position) < rearm) armed[i] = false;
    }
    beginStep("transit", WORMHOLE.transitBase + WORMHOLE.transitPerYear * pair.years);
    progressTimer = 0;
    writeWormhole("transit", 0);
  }

  function updateWormhole(dt: number, t: number) {
    if (step === "capture") {
      const e = smoother(t);
      const radius = captureRadius * (1 - (1 - CAPTURE_STAGING) * t * t * t);
      const angle = captureAngle * (1 - e);
      const sweep = reducedMotion ? 0 : CAPTURE_SWEEP * e;
      const ring = radius * Math.sin(angle);
      radial
        .copy(spiralU)
        .multiplyScalar(ring * Math.cos(sweep))
        .addScaledVector(spiralV, ring * Math.sin(sweep))
        .addScaledVector(pathDir, -radius * Math.cos(angle));
      // Sarmal durgun başlar; geliş hızı üstüne eklenip söndürülür ki gemi aniden durmasın.
      const inv = 1 - t;
      radial.addScaledVector(startVelocity, duration * t * inv * inv * inv);
      clearRim(t);
      ship.position.copy(mouthPos[mouthIndex]).add(radial);
      ship.quaternion.slerpQuaternions(fromQuat, pathQuat, e);
      if (!reducedMotion) {
        ship.quaternion.multiply(roll.setFromAxisAngle(rollAxis, -Math.PI * 2 * e));
      }
      ship.speed = mix(startSpeed, FLIGHT.maxSpeed, t * t);
      pull = mix(startPull, 1, smooth(t));
      progressTimer += dt;
      if (t >= 1) startEnter();
      else if (progressTimer >= PROGRESS_INTERVAL) {
        progressTimer %= PROGRESS_INTERVAL;
        writeWormhole("capture", t);
      }
      return;
    }

    if (step === "enter") {
      // Sarmalın son hızıyla başlayıp sabit ivmeyle, tünel kapandıktan sonra merkeze varır.
      const { enter } = WORMHOLE;
      const staging = captureRadius * CAPTURE_STAGING;
      const v0 = Math.min(
        (3 * captureRadius * (1 - CAPTURE_STAGING)) / captureTime,
        (2 * staging) / enter,
      );
      const travelled = v0 * enter * t + (staging - v0 * enter) * t * t;
      ship.position.copy(fromPos).addScaledVector(pathDir, travelled);
      ship.quaternion.copy(pathQuat);
      ship.speed = FLIGHT.maxSpeed;
      pull = 1;
      // Işınlanmadan önceki son karelerde tünel kesin opak olsun.
      tunnel = smooth(t / 0.85);
      if (t >= 1) startTransit();
      return;
    }

    if (step === "transit") {
      tunnel = 1;
      pull = 1 - smooth(elapsed / PULL_RELEASE);
      if (pull === 0) pullIndex = -1;
      ship.speed = FLIGHT.maxSpeed;
      if (!reducedMotion) {
        const envelope = Math.sin(Math.PI * t);
        roll.setFromAxisAngle(rollAxis, Math.sin(elapsed * 1.3) * 0.45 * envelope);
        ship.quaternion.copy(pathQuat).multiply(roll);
        side.crossVectors(pathDir, WORLD_UP).normalize();
        ship.position
          .copy(mouthPos[pairIndex])
          .addScaledVector(side, Math.sin(elapsed * 1.7) * 8 * envelope)
          .addScaledVector(WORLD_UP, Math.sin(elapsed * 1.1) * 5 * envelope);
      }
      progressTimer += dt;
      if (t >= 1) {
        ship.position.copy(mouthPos[pairIndex]);
        ship.quaternion.copy(pathQuat);
        beginStep("exit", WORMHOLE.exit);
        writeWormhole("exit", 1);
      } else if (progressTimer >= PROGRESS_INTERVAL) {
        progressTimer %= PROGRESS_INTERVAL;
        writeWormhole("transit", smooth(t));
      }
      return;
    }

    // exit: çekim alanının dışına fırlatılır, sonunda hız tam seyir hızına iner.
    tunnel = 1 - smooth(t);
    const reach = mouths[pairIndex].pullRadius * EXIT_CLEARANCE;
    const v0 = (2 * reach) / duration - FLIGHT.cruiseSpeed;
    const travelled = v0 * t * duration + ((FLIGHT.cruiseSpeed - v0) * t * t * duration) / 2;
    ship.position.copy(fromPos).addScaledVector(pathDir, travelled);
    ship.quaternion.copy(pathQuat);
    ship.speed = mix(FLIGHT.maxSpeed, FLIGHT.cruiseSpeed, smooth(t));
    if (t >= 1) {
      release();
      holdTimer = WORMHOLE_HOLD;
      store.set({ mode });
    }
  }

  /* --------------------------------- arayüz --------------------------------- */

  return {
    get mode() {
      return mode;
    },
    get warp() {
      return warp;
    },
    get tunnel() {
      return tunnel;
    },
    get tunnelColor() {
      return tunnelColor;
    },
    get pull() {
      return pull;
    },
    get pullBodyId() {
      return pullIndex < 0 ? null : mouths[pullIndex].id;
    },

    requestWarp() {
      if (mode !== "flight" || !ready || !target || store.get().phase === "paused") return;
      startWarp(target);
    },

    cycleTarget() {
      if (mode !== "flight") return;
      const start = target ? zoneIds.indexOf(target) : -1;
      for (let i = 1; i <= zoneIds.length; i++) {
        const id = zoneIds[(start + i) % zoneIds.length];
        if (id === zone) continue;
        manualTarget = id;
        target = id;
        store.set({ warpTarget: id });
        return;
      }
    },

    update(dt) {
      if (mode === "flight") updateFlight(dt);
      // updateFlight solucan deliğini başlatmış olabilir; aynı karede ilerletilir ki gemi duraksamasın.
      // Adım kare ortasında biterse artan süre sonrakine devredilir; yoksa geçişte bir kare durulurdu.
      let remaining = dt;
      while (step !== "idle" && remaining > 0) {
        const current = step;
        elapsed += remaining;
        const overflow = Math.max(0, elapsed - duration);
        const used = remaining - overflow;
        const t = clamp01(elapsed / duration);
        if (current === "spool" || current === "cruise" || current === "arrive") updateWarp(used, t);
        else updateWormhole(used, t);
        if (step === current) break;
        remaining = overflow;
      }
    },

    dispose() {
      ship.autopilot = false;
      mode = "flight";
      step = "idle";
      warp = 0;
      tunnel = 0;
      pull = 0;
      pullIndex = -1;
    },
  };
};
