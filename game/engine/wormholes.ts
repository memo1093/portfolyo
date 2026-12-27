/**
 * Solucan delikleri: ağızlar (halka + huni/birikim diski), çekim akıntıları, giriş-çıkış
 * tüpleri ile yıl durakları ve gemiyi saran geçiş tüneli. Bölge 4 çizim çağrısı + tünel.
 */
import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  NormalBlending,
  Quaternion,
  ShaderMaterial,
  Sphere,
  TorusGeometry,
  Vector2,
  Vector3,
} from "three";
import type { WebGLRenderer } from "three";
import { CAMERA, COLORS, WORMHOLE } from "../constants";
import type { WorldDef, WormholeBody } from "../types";
import type { CreateWormholes, FrameState } from "./contracts";
import { RibbonBuilder } from "./wormholes.ribbon";
import {
  pathFragment,
  pathVertex,
  rimFragment,
  rimVertex,
  streamFragment,
  streamVertex,
  tunnelFragment,
  tunnelVertex,
  vortexFragment,
  vortexVertex,
} from "./wormholes.shaders";

/** Birikim diskinin dış yarıçapı ve halka borusunun kalınlığı (ağız yarıçapının katı). */
const DISC_OUTER = 2.3;
const RIM_TUBE = 0.045;

/**
 * Kamera gemiden en çok ≈95 birim uzaktadır (kovalama + azami hız payı) ve yönelim
 * yumuşatmasıyla yana savrulabilir; yarıçap bunun iki katından büyük tutulur.
 */
const TUNNEL_RADIUS = 210;
const TUNNEL_AHEAD = 3600;
const TUNNEL_BEHIND = 480;
/** Bu yoğunluğun üstünde tünel tamamen opaktır ve derinlik yazar. */
const TUNNEL_OPAQUE = 0.95;
/** Tünelin uzak ucunun yanal salınımı (birim). */
const TUNNEL_BEND = 620;

const TICK_SEGMENTS = 96;
/** Tüp kaburgaları arasındaki mesafe (birim). */
const RIB_SPACING = 1200;

const bufferSize = new Vector2();

/** GLSL'de tam sayı görünümlü define float yerine geçmez. */
const glslFloat = (n: number) => n.toFixed(4);

/** 0..1 arası deterministik sözde-rastgele. */
const rand = (seed: number) => {
  const v = Math.sin(seed * 63.727 + 19.19) * 43758.5453;
  return v - Math.floor(v);
};

/** Eksen, durak halkaları ve ağız çiftlerini bağlayan tüpler — hepsi tek şerit geometrisinde. */
function buildPathGeometry(world: WorldDef, mouths: WormholeBody[], low: boolean): BufferGeometry {
  const origin = new Vector3(...world.zones.wormholes.center);
  const builder = new RibbonBuilder();

  const axis = new Vector3(1, 0, 0);
  if (mouths.length > 0) axis.set(...mouths[0].axis).normalize();
  const u = new Vector3(0, 1, 0);
  if (Math.abs(axis.y) > 0.9) u.set(1, 0, 0);
  u.addScaledVector(axis, -u.dot(axis)).normalize();
  const v = new Vector3().crossVectors(axis, u);

  const ring = (center: Vector3, radius: number, segments: number) =>
    Array.from({ length: segments + 1 }, (_, i) => {
      const angle = (i / segments) * Math.PI * 2;
      return center
        .clone()
        .addScaledVector(u, Math.cos(angle) * radius)
        .addScaledVector(v, Math.sin(angle) * radius);
    });

  const stations = world.stations.map((s) => new Vector3(...s.position).sub(origin));
  const mouthRadius = mouths[0]?.radius ?? 440;

  if (stations.length > 1) {
    const overshoot = mouthRadius * 4;
    builder.polyline(
      [
        stations[0].clone().addScaledVector(axis, -overshoot),
        stations[stations.length - 1].clone().addScaledVector(axis, overshoot),
      ],
      { color: new Color(COLORS.aurora), halfWidth: 7, kind: 0 },
    );
  }

  // Durak halkaları: ağız şeritlerinin dışında (şerit yarıçapı veriden ölçülür), eksende küçük eşi.
  if (stations.length > 0) {
    let lane = 0;
    const offset = new Vector3();
    for (const mouth of mouths) {
      offset.set(...mouth.position).sub(origin).sub(stations[0]);
      offset.addScaledVector(axis, -offset.dot(axis));
      lane = Math.max(lane, offset.length() + mouth.radius * 1.7);
    }
    const neon = new Color(COLORS.neon);
    for (const center of stations) {
      builder.polyline(ring(center, lane, TICK_SEGMENTS), { color: neon, halfWidth: 9, kind: 0 }, true);
      builder.polyline(ring(center, lane * 0.09, 32), { color: neon, halfWidth: 7, kind: 0 }, true);
    }
  }

  // Giriş → çıkış tüpleri: uzun, burgulu, ortası daralan bir boru. Teller ve kaburgalar
  // içinden geçen enerji paketlerini taşır; içinden geçilecek yolu sezdirir.
  const strands = low ? 6 : 10;
  const strandSegments = low ? 28 : 56;
  const ribSegments = low ? 20 : 36;
  for (const entry of mouths) {
    const exit = entry.role === "entry" ? world.bodyById[entry.pairId] : undefined;
    if (!exit) continue;
    const from = new Vector3(...entry.position).sub(origin);
    const to = new Vector3(...exit.position).sub(origin);
    const length = from.distanceTo(to);
    if (length < entry.radius) continue; // aynı yıl içinde başlayıp biten iş
    const color = new Color(entry.color);
    const tubeRadius = (t: number) => {
      // Daralma ağızdan sabit mesafede biter; uzun yolda orta bölüm düz bir boru olur.
      const edge = Math.min(t, 1 - t) * length;
      return entry.radius * (0.42 + 0.58 * Math.exp(-edge / (entry.radius * 2.2)));
    };
    const twist = (length / 7200) * Math.PI * 1.5;
    for (let s = 0; s < strands; s++) {
      const points = Array.from({ length: strandSegments + 1 }, (_, i) => {
        // Uçlarda sıklaşan örnekleme: huni kıvrımı orada.
        const x = i / strandSegments;
        const t = 0.5 - 0.5 * Math.cos(Math.PI * x);
        const angle = (s / strands) * Math.PI * 2 + t * twist;
        const r = tubeRadius(t);
        return new Vector3()
          .lerpVectors(from, to, t)
          .addScaledVector(u, Math.cos(angle) * r)
          .addScaledVector(v, Math.sin(angle) * r);
      });
      builder.polyline(points, { color, halfWidth: 7, kind: 1 });
    }
    const ribs = Math.max(1, Math.floor(length / (low ? RIB_SPACING * 2 : RIB_SPACING)) - 1);
    for (let i = 1; i <= ribs; i++) {
      const t = i / (ribs + 1);
      builder.polyline(
        ring(new Vector3().lerpVectors(from, to, t), tubeRadius(t), ribSegments),
        { color, halfWidth: 10, kind: 2, alongStart: t * length, alongScale: 0 },
        true,
      );
    }
  }

  return builder.build();
}

/** Akıntı şeridinin ortak ızgarası: x = kuyruktan başa 0..1, y = kenar. */
function buildStreamGeometry(segments: number): BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    positions.push(i / segments, -1, 0, i / segments, 1, 0);
    if (i < segments) {
      const b = i * 2;
      indices.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

export const createWormholes: CreateWormholes = ({ world, quality, reducedMotion }) => {
  const mouths = world.bodies.filter((b): b is WormholeBody => b.kind === "wormhole");
  const zone = world.zones.wormholes;
  const zoneCenter = new Vector3(...zone.center);
  const low = quality.tier === "low";

  const root = new Group();
  root.name = "wormholes";

  /* ---------------------------------- ağızlar --------------------------------- */

  const place = new Group();
  // Köşeler bölge merkezine göredir; büyük dünya koordinatları GPU'da titremeye yol açmaz.
  place.position.copy(zoneCenter);

  const slots = Math.max(1, mouths.length);
  const defines = { MOUTH_COUNT: slots };
  /** Ağız sırasıyla [çekim, dönüş fazı]; `sortedState` girdapların çizim sırasındaki kopyasıdır. */
  const mouthState = new Float32Array(slots * 2);
  const sortedState = new Float32Array(slots * 2);
  const shared = {
    uTime: { value: 0 },
    uFade: { value: 1 },
    uBufferHeight: { value: 1 },
    uMouth: { value: mouthState },
  };
  // Engine piksel oranını çalışırken düşürebilir; en küçük kalınlık gerçek tampon pikseli ister.
  const readBufferHeight = (renderer: WebGLRenderer) => {
    shared.uBufferHeight.value = renderer.getDrawingBufferSize(bufferSize).y;
  };

  const rimGeometry = new TorusGeometry(1, RIM_TUBE, low ? 6 : 10, low ? 80 : 128);
  const rimMaterial = new ShaderMaterial({
    vertexShader: rimVertex,
    fragmentShader: rimFragment,
    defines: { ...defines, RIM_TUBE: glslFloat(RIM_TUBE) },
    uniforms: shared,
    transparent: true, // bölge uzaklaşırken sönebilmesi için
  });
  const vortexGeometry = new CircleGeometry(DISC_OUTER * 1.01, 48);
  const vortexMaterial = new ShaderMaterial({
    vertexShader: vortexVertex,
    fragmentShader: vortexFragment,
    defines: {
      ...defines,
      OUTER: glslFloat(DISC_OUTER),
      MARCH_STEPS: low ? 7 : 12,
      FIRST_STEP: glslFloat(low ? 0.16 : 0.1),
      STEP_GROWTH: glslFloat(low ? 1.42 : 1.25),
    },
    uniforms: {
      uFade: shared.uFade,
      uMouth: { value: sortedState },
      uAccent: { value: new Color(COLORS.aurora) },
      uFlash: { value: reducedMotion ? 0.2 : 1 },
    },
    side: DoubleSide,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
  const rims = new InstancedMesh(rimGeometry, rimMaterial, mouths.length);
  const vortices = new InstancedMesh(vortexGeometry, vortexMaterial, mouths.length);
  const matrices = mouths.map(() => new Matrix4());
  const colors = mouths.map((mouth) => new Color(mouth.color));

  const streamsPerMouth = low ? 14 : 30;
  const streamGeometry = buildStreamGeometry(low ? 8 : 14);
  const streamData = new Float32Array(mouths.length * streamsPerMouth * 4);
  const pullExtent = mouths.reduce((max, m) => Math.max(max, m.pullRadius / m.radius), 1);
  const streamMaterial = new ShaderMaterial({
    vertexShader: streamVertex,
    fragmentShader: streamFragment,
    defines: { ...defines, PULL_EXTENT: glslFloat(pullExtent) },
    uniforms: shared,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const streams = new InstancedMesh(streamGeometry, streamMaterial, mouths.length * streamsPerMouth);

  {
    const quaternion = new Quaternion();
    const position = new Vector3();
    const scale = new Vector3();
    const axis = new Vector3();
    const forward = new Vector3(0, 0, 1);
    mouths.forEach((mouth, i) => {
      quaternion.setFromUnitVectors(forward, axis.set(...mouth.axis).normalize());
      position.set(...mouth.position).sub(zoneCenter);
      matrices[i].compose(position, quaternion, scale.setScalar(mouth.radius));
      rims.setMatrixAt(i, matrices[i]);
      rims.setColorAt(i, colors[i]);
      vortices.setMatrixAt(i, matrices[i]);
      vortices.setColorAt(i, colors[i]);
      mouthState[i * 2 + 1] = i * 2.4;
      for (let s = 0; s < streamsPerMouth; s++) {
        const index = i * streamsPerMouth + s;
        streams.setMatrixAt(index, matrices[i]);
        streams.setColorAt(index, colors[i]);
        streamData.set(
          [rand(index * 3), (s + rand(index * 3 + 1) * 0.7) / streamsPerMouth, rand(index * 3 + 2) * 2 - 1, i],
          index * 4,
        );
      }
    });
  }
  streamGeometry.setAttribute("aStream", new InstancedBufferAttribute(streamData, 4));
  // Köşe konumları shader'da üretilir; CPU sınır küresi geçerli değildir.
  streams.frustumCulled = false;
  streams.onBeforeRender = readBufferHeight;

  // Girdaplar derinlik yazmaz; uzaktaki ağız yakındakinin üstüne çizilmesin diye örnekler
  // uzaktan yakına dizilir. Tamponlar yalnızca sıra değiştiğinde yeniden yazılır.
  const mouthPositions = mouths.map((mouth) => new Vector3(...mouth.position));
  const order = mouths.map((_, i) => i);
  const depths = new Float32Array(mouths.length);

  function sortVortices(cameraPosition: Vector3) {
    for (let i = 0; i < mouths.length; i++) {
      depths[i] = mouthPositions[i].distanceToSquared(cameraPosition);
    }
    let changed = false;
    for (let i = 1; i < order.length; i++) {
      const item = order[i];
      let j = i - 1;
      for (; j >= 0 && depths[order[j]] < depths[item]; j--) {
        order[j + 1] = order[j];
        changed = true;
      }
      order[j + 1] = item;
    }
    if (!changed) return;
    for (let i = 0; i < order.length; i++) {
      vortices.setMatrixAt(i, matrices[order[i]]);
      vortices.setColorAt(i, colors[order[i]]);
    }
    vortices.instanceMatrix.needsUpdate = true;
    if (vortices.instanceColor) vortices.instanceColor.needsUpdate = true;
  }

  const pathGeometry = buildPathGeometry(world, mouths, low);
  const pathMaterial = new ShaderMaterial({
    vertexShader: pathVertex,
    fragmentShader: pathFragment,
    uniforms: shared,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const paths = new Mesh(pathGeometry, pathMaterial);
  paths.onBeforeRender = readBufferHeight;

  // Negatif sıra: hepsi gemi alevinden ve tünelden önce çizilir; girdap yolları ve
  // arkadaki ağızların akıntılarını örter (çekirdeği opaktır).
  paths.renderOrder = -4;
  rims.renderOrder = -3;
  streams.renderOrder = -2;
  vortices.renderOrder = -1;
  place.add(paths);
  if (mouths.length > 0) place.add(rims, vortices, streams);

  /* ----------------------------------- tünel ---------------------------------- */

  const tunnelGeometry = new CylinderGeometry(
    TUNNEL_RADIUS,
    TUNNEL_RADIUS,
    TUNNEL_AHEAD + TUNNEL_BEHIND,
    low ? 32 : 48,
    low ? 20 : 36, // kıvrım köşe shader'ında yapılır
  );
  // Silindir ekseni Y'dir; gemi yerel uzayında −Z ileri olacak şekilde yatırılıp kaydırılır.
  tunnelGeometry.rotateX(-Math.PI / 2).translate(0, 0, (TUNNEL_BEHIND - TUNNEL_AHEAD) / 2);
  // Saydam sıralama bu merkezin derinliğine bakar (kırpma zaten kapalı): uzak uca koyunca
  // tünel, dış dünyadan sonra ama geminin saydam alevinden önce çizilir.
  tunnelGeometry.boundingSphere = new Sphere(new Vector3(0, 0, -TUNNEL_AHEAD), TUNNEL_AHEAD * 1.5);

  const tunnelUniforms = {
    uFlow: { value: 0 },
    uAlpha: { value: 0 },
    uProgress: { value: 0 },
    uFlash: { value: 0 },
    uBend: { value: new Vector2() },
    uCurl: { value: new Vector2() },
    uColor: { value: new Color(COLORS.aurora) },
    uExitColor: { value: new Color(COLORS.neon) },
    uDeep: { value: new Color(COLORS.void) },
    uStreak: { value: reducedMotion ? 0.35 : 1.1 },
  };
  const tunnelMaterial = new ShaderMaterial({
    vertexShader: tunnelVertex,
    fragmentShader: tunnelFragment,
    defines: {
      STREAK_LAYERS: low ? 1 : 2,
      TUNNEL_AHEAD: glslFloat(TUNNEL_AHEAD),
      TUNNEL_BEHIND: glslFloat(TUNNEL_BEHIND),
    },
    uniforms: tunnelUniforms,
    side: BackSide,
    transparent: true,
    blending: NormalBlending,
    depthWrite: false,
  });
  const tunnel = new Mesh(tunnelGeometry, tunnelMaterial);
  tunnel.name = "wormhole-tunnel";
  tunnel.frustumCulled = false;
  tunnel.visible = false;

  root.add(place, tunnel);

  /* -------------------------------- güncelleme -------------------------------- */

  const fadeEnd = CAMERA.far * 0.95;
  const fadeStart = Math.min(zone.radius * 1.4, fadeEnd - 1);
  const motion = reducedMotion ? 0.22 : 1;
  const flashStrength = reducedMotion ? 0.08 : 0.55;
  const bendStrength = TUNNEL_BEND * (reducedMotion ? 0.25 : 1);
  let tunnelColor = -1;
  /** Opak geçişte geçen süre ve beklenen toplam süre (sn). */
  let transitTime = 0;
  let transitDuration: number = WORMHOLE.transitBase;

  /** FrameState geçiş ilerlemesini taşımaz; süre, girilen ağzın yılından travel ile aynı hesaplanır. */
  function beginTunnel(shipPosition: Vector3) {
    let best = Infinity;
    let years = 0;
    for (let i = 0; i < mouths.length; i++) {
      const d = mouthPositions[i].distanceToSquared(shipPosition);
      if (d < best) {
        best = d;
        years = mouths[i].years;
      }
    }
    transitTime = 0;
    transitDuration = WORMHOLE.transitBase + WORMHOLE.transitPerYear * years;
  }

  function updateTunnel(frame: FrameState) {
    const intensity = frame.tunnel;
    const visible = intensity >= 0.001;
    if (visible && !tunnel.visible) beginTunnel(frame.shipPosition);
    tunnel.visible = visible;
    if (!visible) {
      tunnelUniforms.uFlow.value = 0;
      return;
    }

    if (intensity > 0.999) transitTime += frame.dt;
    const progress = Math.min(1, transitTime / transitDuration);
    const alpha = MathUtils.smoothstep(intensity, 0, TUNNEL_OPAQUE);

    tunnel.position.copy(frame.shipPosition);
    tunnel.quaternion.copy(frame.shipQuaternion);
    tunnelUniforms.uAlpha.value = alpha;
    // Tam opakken derinlik yazar: sonradan çizilen dış saydamlar da gizlenir.
    tunnelMaterial.depthWrite = intensity >= TUNNEL_OPAQUE;
    tunnelUniforms.uProgress.value = progress;
    // Girişte ve çıkışta tek, yumuşak bir parlama (yanıp sönme değil).
    tunnelUniforms.uFlash.value = 4 * alpha * (1 - alpha) * flashStrength;
    tunnelUniforms.uFlow.value += frame.dt * motion * (1 + 0.6 * progress);

    // Kıvrım iki uçta sıfırdır: tünel ağız ekseniyle hizalı açılır ve kapanır.
    const bend = bendStrength * Math.sin(Math.PI * progress);
    const t = transitTime * (reducedMotion ? 0.5 : 1);
    tunnelUniforms.uBend.value.set(Math.sin(t * 0.95) * bend, Math.sin(t * 0.7 + 1.1) * bend * 0.7);
    tunnelUniforms.uCurl.value.set(Math.cos(t * 0.8) * bend * 0.22, Math.sin(t * 1.05) * bend * 0.22);

    if (frame.tunnelColor !== tunnelColor) {
      tunnelColor = frame.tunnelColor;
      tunnelUniforms.uColor.value.setHex(tunnelColor);
      // Çıkışa doğru renk kayması; mavi tünelde de fark edilsin.
      tunnelUniforms.uExitColor.value.setHex(tunnelColor === COLORS.neon ? COLORS.aurora : COLORS.neon);
    }
  }

  function update(frame: FrameState) {
    updateTunnel(frame);

    // Uzaklıkla sönme, uzak kırpma düzleminde aniden kaybolmayı önler. Tünel yoğunlaştıkça
    // ağız da söner; yoksa gemi geçerken disk tünelin içinde görünürdü.
    const fade =
      (1 - MathUtils.smoothstep(frame.shipPosition.distanceTo(zoneCenter), fadeStart, fadeEnd)) *
      (1 - MathUtils.smoothstep(frame.tunnel, 0.3, TUNNEL_OPAQUE));
    place.visible = fade > 0.001;

    for (let i = 0; i < mouths.length; i++) {
      const target = mouths[i].id === frame.pullBodyId ? frame.pull : 0;
      const pull = MathUtils.damp(mouthState[i * 2], target, 7, frame.dt);
      mouthState[i * 2] = pull;
      mouthState[i * 2 + 1] += frame.dt * (reducedMotion ? 0.35 : 1 + 2.6 * pull);
    }
    if (!place.visible) return;

    sortVortices(frame.camera.position);
    for (let i = 0; i < order.length; i++) {
      sortedState[i * 2] = mouthState[order[i] * 2];
      sortedState[i * 2 + 1] = mouthState[order[i] * 2 + 1];
    }
    // Yarı saydam halka derinlik yazarsa arkasındaki tüneli keser.
    rimMaterial.depthWrite = fade > 0.99;
    shared.uFade.value = fade;
    shared.uTime.value = reducedMotion ? frame.time * 0.35 : frame.time;
  }

  return {
    object: root,
    update,
    dispose() {
      rims.dispose();
      vortices.dispose();
      streams.dispose();
      rimGeometry.dispose();
      rimMaterial.dispose();
      vortexGeometry.dispose();
      vortexMaterial.dispose();
      streamGeometry.dispose();
      streamMaterial.dispose();
      pathGeometry.dispose();
      pathMaterial.dispose();
      tunnelGeometry.dispose();
      tunnelMaterial.dispose();
    },
  };
};
