/** Motor: yükleme aşamaları, tek render döngüsü ve modüllerin birleştirilmesi. */
import { DirectionalLight, HemisphereLight, Scene, Vector3, WebGLRenderer } from "three";
import type { Object3D } from "three";
import { COLORS, FLIGHT } from "../constants";
import type { CreateGameOptions, GameHandle, LoadStage, ZoneId } from "../types";
import { loadStages } from "../types";
import { buildWorld, nearestZone } from "../world/layout";
import { createChaseCamera } from "./camera";
import type { CameraMood } from "./camera";
import { createConstellations } from "./constellations";
import type { BuildContext, EngineModule, FrameState } from "./contracts";
import { createAdaptiveResolution } from "./core.resolution";
import { createInput } from "./input";
import { createLabels } from "./labels";
import { createProximity } from "./proximity";
import type { DistortionState } from "./ship.distortion";
import { detectQuality } from "./quality";
import { createShip } from "./ship";
import { createSolarSystem } from "./solarSystem";
import { createStarfield } from "./starfield";
import { createTravel } from "./travel";
import { createWormholes } from "./wormholes";

const MAX_DT = 0.05;
const HUD_INTERVAL = 0.1;
/** Sürücü derlemeyi hiç "bitti" diye bildirmezse yükleme ekranı takılı kalmasın. */
const COMPILE_TIMEOUT_MS = 10_000;
/** Kaybolan WebGL bağlamı görünür sekmede bu sürede geri gelmezse hata gösterilir. */
const CONTEXT_RESTORE_TIMEOUT_MS = 5_000;

const DEV_KEY = "__portfolyoGame";
const isDev = process.env.NODE_ENV !== "production";

/** Aynı kapta sonradan başlatılan yükleme öncekini geçersiz kılar (StrictMode çift bağlama). */
const activeBoot = new WeakMap<HTMLElement, symbol>();

const inertHandle: GameHandle = {
  start() {},
  setPaused() {},
  requestWarp() {},
  cycleWarpTarget() {},
  toggleOrbitLock() {},
  setTouchInput() {},
  dispose() {},
};

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Tarayıcıya çizim fırsatı verir; gizli sekmede rAF durduğu için zaman aşımı yedeklidir. */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    const fallback = setTimeout(resolve, 150);
    requestAnimationFrame(() => {
      clearTimeout(fallback);
      setTimeout(resolve, 0);
    });
  });
}

export async function bootEngine(options: CreateGameOptions): Promise<GameHandle> {
  const { container, content, store, reducedMotion, signal } = options;
  const token = Symbol("boot");
  activeBoot.set(container, token);
  const superseded = () => activeBoot.get(container) !== token;
  /** Yükleme artık istenmiyor: iptal edildi, kap sayfadan kalktı ya da yenisi başladı. */
  const cancelled = () => superseded() || signal?.aborted === true || !container.isConnected;

  /** Oluşturulan her kaynak buraya temizleyicisini ekler; sondan başa çalıştırılır. */
  const cleanups: Array<() => void> = [];
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    if (!superseded()) activeBoot.delete(container);
    for (let i = cleanups.length - 1; i >= 0; i--) {
      // Bir modülün hatası WebGL bağlamının sızmasına yol açmasın.
      try {
        cleanups[i]();
      } catch (error) {
        console.error("3D modu temizlenirken hata:", error);
      }
    }
    cleanups.length = 0;
  }

  /** Aşamayı bildirir ve ekranın güncellenmesini bekler; yükleme iptal edildiyse `false`. */
  async function enterStage(stage: LoadStage): Promise<boolean> {
    if (cancelled()) return false;
    store.set({
      loadStage: stage,
      loadProgress: loadStages.indexOf(stage) / loadStages.length,
    });
    await nextPaint();
    return !cancelled();
  }

  function abandon(): GameHandle {
    dispose();
    return inertHandle;
  }

  try {
    /* ------------------------------- engine ------------------------------- */
    if (cancelled()) return abandon();
    store.set({ phase: "loading", error: null });
    if (!(await enterStage("engine"))) return abandon();

    const quality = detectQuality();
    store.set({ quality: quality.tier, touch: quality.touch });

    const renderer = new WebGLRenderer({
      antialias: quality.antialias,
      alpha: false,
      powerPreference: "high-performance",
    });
    const canvas = renderer.domElement;
    cleanups.push(() => {
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    });
    canvas.style.cssText =
      "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none";
    canvas.setAttribute("aria-hidden", "true");
    renderer.setClearColor(COLORS.void, 1);
    container.appendChild(canvas);

    const resolution = createAdaptiveResolution(quality.maxPixelRatio, quality.touch);
    const world = buildWorld(content);
    const scene = new Scene();
    const context: BuildContext = { world, content, quality, reducedMotion };

    /* -------------------------------- ship -------------------------------- */
    if (!(await enterStage("ship"))) return abandon();

    let running = false;
    const input = createInput({
      isActive: () => running,
      onWarp: () => travel.requestWarp(),
      onCycleTarget: () => travel.cycleTarget(),
      onToggleOrbit: () => toggleOrbitLock(),
    });
    cleanups.push(() => input.dispose());

    const ship = createShip(world, input.state, reducedMotion);
    cleanups.push(() => ship.dispose());
    scene.add(ship.object);

    const chase = createChaseCamera(ship, world.bodies, reducedMotion);
    const { camera } = chase;
    scene.add(camera);

    const ambient = new HemisphereLight(COLORS.ice, 0x2a1f4d, 0.7);
    // Dolgu ışığı kameranın çocuğudur: güneşe arkası dönükken de roket okunur kalır.
    const fill = new DirectionalLight(0xdfe6ff, 1.5);
    fill.position.set(-14, 20, 12);
    fill.target.position.set(0, 0, -30);
    camera.add(fill, fill.target);
    // Güneş sisteminde gerçek güneşin yönünden, diğer bölgelerde uzak bir yıldızdan gelir.
    const sunLight = new DirectionalLight(0xffe2b8, 2.8);
    const sunPosition = new Vector3().fromArray(world.zones.solar.center);
    const farStar = new Vector3(0.55, 0.75, 0.35);
    scene.add(ambient, sunLight);
    cleanups.push(() => {
      ambient.dispose();
      fill.dispose();
      sunLight.dispose();
    });

    const travel = createTravel({ world, content, store, ship, reducedMotion });
    cleanups.push(() => travel.dispose());

    /* --------------------------- dünya modülleri --------------------------- */
    const modules: EngineModule[] = [];
    const stages = [
      ["stars", createStarfield],
      ["solar", createSolarSystem],
      ["constellations", createConstellations],
      ["wormholes", createWormholes],
    ] as const;
    for (const [stage, create] of stages) {
      if (!(await enterStage(stage))) return abandon();
      const engineModule = create(context);
      cleanups.push(() => engineModule.dispose());
      modules.push(engineModule);
      scene.add(engineModule.object);
    }

    const proximity = createProximity({ world, store });
    const labels = createLabels({ container, world, content, store });
    cleanups.push(() => labels.dispose());

    /* ----------------------------- kare durumu ----------------------------- */
    const frame: FrameState = {
      dt: 0,
      time: 0,
      camera,
      shipPosition: ship.position,
      shipQuaternion: ship.quaternion,
      shipSpeed: 0,
      speedRatio: 0,
      zone: world.start.zone,
      mode: "flight",
      warp: 0,
      tunnel: 0,
      tunnelColor: COLORS.plasma,
      pull: 0,
      pullBodyId: null,
      viewportWidth: Math.max(1, container.clientWidth),
      viewportHeight: Math.max(1, container.clientHeight),
    };

    const mood: CameraMood = {
      speedRatio: 0,
      warp: 0,
      tunnel: 0,
      pull: 0,
      pullBodyId: null,
      captured: false,
      swallowed: false,
      orbitRatio: 0,
      gravity: 0,
      gravityBody: null,
      engaged: false,
    };
    const wormholeState: DistortionState = {
      mode: "flight",
      stage: null,
      pull: 0,
      pullBodyId: null,
      tunnel: 0,
    };

    const zoneQuery: [number, number, number] = [0, 0, 0];
    function updateZone() {
      ship.position.toArray(zoneQuery);
      const zone: ZoneId = nearestZone(world, zoneQuery);
      if (zone !== frame.zone) {
        frame.zone = zone;
        store.set({ zone });
      }
    }

    function syncOrbitLock() {
      const { orbitLock, orbitBodyId } = store.get();
      if (ship.orbitBody && orbitBodyId !== ship.orbitBody.id) ship.releaseOrbit();
      if (orbitLock !== ship.orbitLock) store.set({ orbitLock: ship.orbitLock });
    }

    function toggleOrbitLock() {
      if (!running) return;
      const { orbitBodyId } = store.get();
      if (ship.orbitLock) ship.releaseOrbit();
      else if (orbitBodyId !== null && travel.mode === "flight") {
        ship.lockOrbit(world.bodyById[orbitBodyId]);
      }
      syncOrbitLock();
    }

    function applySize() {
      renderer.setDrawingBufferSize(frame.viewportWidth, frame.viewportHeight, resolution.ratio);
      chase.setAspect(frame.viewportWidth / frame.viewportHeight);
    }

    /** Gemi konumu belli olduktan sonraki ortak bölüm: görseller, kamera, modüller. */
    function updateView(dt: number) {
      const { warp, tunnel } = travel;
      const speedRatio = Math.min(1, Math.max(0, ship.speed / FLIGHT.maxSpeed));
      const stage = store.get().wormhole?.stage ?? null;
      wormholeState.mode = travel.mode;
      wormholeState.stage = stage;
      wormholeState.pull = travel.pull;
      wormholeState.pullBodyId = travel.pullBodyId;
      wormholeState.tunnel = tunnel;
      ship.animate(dt, frame.time, Math.max(warp, tunnel), wormholeState);
      mood.speedRatio = speedRatio;
      mood.warp = warp;
      mood.tunnel = tunnel;
      mood.pull = travel.pull;
      mood.pullBodyId = travel.pullBodyId;
      mood.captured = stage === "capture";
      mood.swallowed = stage === "capture" || stage === "enter";
      mood.gravity = ship.gravityLevel;
      mood.gravityBody = ship.gravityBody;
      const { pitch, yaw, roll, boost, brake } = input.state;
      mood.engaged =
        travel.mode !== "flight" ||
        ship.orbitLock ||
        boost ||
        brake ||
        pitch !== 0 ||
        yaw !== 0 ||
        roll !== 0;
      mood.orbitRatio = ship.orbitBody ? ship.orbitBody.radius / ship.orbitDistance : 0;
      chase.update(dt, frame.time, mood);

      if (frame.zone === "solar") {
        sunLight.position.subVectors(sunPosition, ship.position).normalize();
      } else {
        sunLight.position.copy(farStar);
      }

      frame.dt = dt;
      frame.shipSpeed = ship.speed;
      frame.speedRatio = speedRatio;
      frame.mode = travel.mode;
      frame.warp = warp;
      frame.tunnel = tunnel;
      frame.tunnelColor = travel.tunnelColor;
      frame.pull = travel.pull;
      frame.pullBodyId = travel.pullBodyId;
      for (let i = 0; i < modules.length; i++) modules[i].update(frame);
    }

    /** Döngü dururken (hazır/duraklatılmış) tek kare çizer. */
    function renderStatic() {
      updateView(0);
      labels.update(frame);
      renderer.render(scene, camera);
    }

    /** Döngü duruyorsa hemen yeniden çizer (boyut değişimi / bağlam kaybı tuvali siler). */
    function redrawIfIdle() {
      if (rafId !== 0 || disposed || store.get().phase === "error") return;
      try {
        applySize();
        renderStatic();
      } catch (error) {
        fail(error);
      }
    }

    /* -------------------------------- döngü -------------------------------- */
    let rafId = 0;
    let lastTimestamp = -1;
    let hudTimer = 0;
    let sizeDirty = false;

    function tick(timestamp: number) {
      rafId = requestAnimationFrame(tick);
      try {
        runFrame(timestamp);
      } catch (error) {
        fail(error);
      }
    }

    function runFrame(timestamp: number) {
      if (lastTimestamp < 0) {
        // Devam edildiğinde ilk kare yalnızca saati kurar; duraklama süresi sayılmaz.
        lastTimestamp = timestamp;
        return;
      }
      const elapsedMs = timestamp - lastTimestamp;
      lastTimestamp = timestamp;
      const dt = Math.min(MAX_DT, Math.max(0, elapsedMs / 1000));
      if (dt === 0) return;

      if (resolution.sample(elapsedMs)) sizeDirty = true;
      if (sizeDirty) {
        sizeDirty = false;
        applySize();
      }

      frame.time += dt;
      travel.update(dt, frame.time);
      updateZone();
      ship.step(dt, frame.zone);
      // Otopilot kilidi az önce bıraktıysa proximity bunu aynı karede görmelidir.
      syncOrbitLock();
      updateView(dt);
      proximity.update(frame);
      labels.update(frame);
      renderer.render(scene, camera);

      const hud = store.get();
      if (hud.mode !== frame.mode) store.set({ mode: frame.mode });
      if (hud.outOfBounds !== ship.outOfBounds) store.set({ outOfBounds: ship.outOfBounds });
      hudTimer += dt;
      if (hudTimer >= HUD_INTERVAL) {
        hudTimer = 0;
        store.set({
          speed: Math.round(ship.speed),
          speedRatio: Math.round(frame.speedRatio * 100) / 100,
          gravityBodyId: ship.gravityBody?.id ?? null,
          gravity: Math.round(ship.gravityLevel * 20) / 20,
          pull: Math.round(frame.pull * 20) / 20,
        });
      }
    }

    function syncLoop() {
      const shouldRun = running && !document.hidden && !disposed;
      if (shouldRun && rafId === 0) {
        lastTimestamp = -1;
        resolution.reset();
        rafId = requestAnimationFrame(tick);
      } else if (!shouldRun && rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }
    cleanups.push(() => {
      running = false;
      syncLoop();
    });

    /** Kurtarılamaz çalışma hatası: aynı hata her karede yinelenmesin, kabuk bildirsin. */
    function fail(error: unknown) {
      if (disposed) return;
      console.error("3D modu durdu:", error);
      running = false;
      syncLoop();
      input.clear();
      store.set({ phase: "error", error: errorMessage(error) });
    }

    let contextLost = false;

    function setPaused(paused: boolean) {
      if (disposed || (!paused && contextLost)) return;
      const { phase } = store.get();
      if (paused ? phase !== "running" : phase !== "paused") return;
      running = !paused;
      input.clear();
      store.set({ phase: paused ? "paused" : "running" });
      syncLoop();
    }

    // Bağlam kaybında (GPU sıfırlanması, mobilde arka plan) three geri yüklemeyi
    // kendisi yapar; oyuncu devam edene kadar duraklatılır.
    let restoreTimer: ReturnType<typeof setTimeout> | undefined;
    function watchRestore() {
      clearTimeout(restoreTimer);
      // Gizli sekmede tarayıcı geri yüklemeyi erteleyebilir; süre yalnızca görünürken işler.
      if (!contextLost || document.hidden) return;
      restoreTimer = setTimeout(
        () => fail(new Error("WebGL context lost")),
        CONTEXT_RESTORE_TIMEOUT_MS,
      );
    }
    const onContextLost = () => {
      contextLost = true;
      setPaused(true);
      watchRestore();
    };
    const onContextRestored = () => {
      contextLost = false;
      watchRestore();
      redrawIfIdle();
    };
    cleanups.push(() => clearTimeout(restoreTimer));

    const onVisibilityChange = () => {
      // Dönünce hareket hâlindeki gemi yerine duraklatma menüsü karşılasın.
      if (document.hidden) setPaused(true);
      syncLoop();
      watchRestore();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    cleanups.push(() => document.removeEventListener("visibilitychange", onVisibilityChange));

    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);
    cleanups.push(() => {
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
    });

    /* ------------------------------- shaders ------------------------------- */
    if (!(await enterStage("shaders"))) return abandon();
    applySize();
    updateView(0);
    // Kabın sayfadan kalkmasının olayı yoktur; iptal bu yüzden yoklanır.
    const compileDeadline = performance.now() + COMPILE_TIMEOUT_MS;
    let compilePoll: ReturnType<typeof setInterval> | undefined;
    await Promise.race([
      renderer.compileAsync(scene, camera),
      new Promise<void>((resolve) => {
        compilePoll = setInterval(() => {
          if (cancelled() || performance.now() > compileDeadline) resolve();
        }, 50);
      }),
    ]).finally(() => clearInterval(compilePoll));
    if (cancelled()) return abandon();
    warmUp(renderer, scene, () => renderer.render(scene, camera));
    renderer.setViewport(0, 0, frame.viewportWidth, frame.viewportHeight);
    renderStatic();
    if (contextLost) throw new Error("WebGL context lost");

    function onDisplayChange() {
      resolution.refresh();
      // Boyut değişimi tuvali siler: döngüde bir sonraki karenin başına bırakılır.
      if (rafId !== 0) sizeDirty = true;
      else redrawIfIdle();
    }

    const observer = new ResizeObserver((entries) => {
      const { width, height } = entries[entries.length - 1].contentRect;
      if (width < 1 || height < 1) return;
      frame.viewportWidth = width;
      frame.viewportHeight = height;
      onDisplayChange();
    });
    observer.observe(container);
    cleanups.push(() => observer.disconnect());

    // Pencere farklı ölçekli ekrana taşınınca CSS boyutu değişmeyebilir. Sorgu yalnızca
    // o anki orana ait olduğundan her değişimde yeniden kurulur.
    let ratioQuery: MediaQueryList | undefined;
    function watchPixelRatio() {
      ratioQuery?.removeEventListener("change", onPixelRatioChange);
      ratioQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      ratioQuery.addEventListener("change", onPixelRatioChange);
    }
    function onPixelRatioChange() {
      watchPixelRatio();
      onDisplayChange();
    }
    watchPixelRatio();
    cleanups.push(() => ratioQuery?.removeEventListener("change", onPixelRatioChange));

    if (isDev) {
      const globals = window as unknown as Record<string, unknown>;
      const hook = { ship, travel, store, world, renderer, camera };
      globals[DEV_KEY] = hook;
      cleanups.push(() => {
        if (globals[DEV_KEY] === hook) delete globals[DEV_KEY];
      });
    }

    store.set({ phase: "ready", loadProgress: 1, zone: frame.zone });

    return {
      start() {
        if (disposed || contextLost || store.get().phase !== "ready") return;
        running = true;
        ship.launch();
        chase.playIntro();
        store.set({ phase: "running" });
        syncLoop();
      },
      setPaused,
      requestWarp() {
        if (running) travel.requestWarp();
      },
      cycleWarpTarget() {
        if (running) travel.cycleTarget();
      },
      toggleOrbitLock,
      setTouchInput: (touchInput) => input.setTouchInput(touchInput),
      dispose,
    };
  } catch (error) {
    const obsolete = cancelled();
    dispose();
    if (obsolete) return inertHandle;
    store.set({ phase: "error", error: errorMessage(error) });
    throw error;
  }
}

/**
 * Tüm nesneleri bir kez 2×2 piksele çizer: uzak bölgelerin geometrileri GPU'ya önceden
 * yüklenir, böylece ilk ışık hızı çıkışında takılma olmaz.
 */
function warmUp(renderer: WebGLRenderer, scene: Scene, render: () => void) {
  const changed: Array<{ object: Object3D; visible: boolean; culled: boolean }> = [];
  scene.traverse((object) => {
    changed.push({ object, visible: object.visible, culled: object.frustumCulled });
    object.visible = true;
    object.frustumCulled = false;
  });
  renderer.setViewport(0, 0, 2, 2);
  try {
    render();
  } finally {
    for (const { object, visible, culled } of changed) {
      object.visible = visible;
      object.frustumCulled = culled;
    }
  }
}
