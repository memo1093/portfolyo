/** Roketin prosedürel modeli: tek birleşik gövde + egzoz + parıltı (açılışta + tel kafes). */
import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  LineBasicMaterial,
  LineSegments,
  MathUtils,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
} from "three";
import { COLORS } from "../constants";
import {
  ROCKET,
  bodyRadiusAt,
  insetSurface,
  rocketSkeleton,
  windowPanes,
} from "../rocketShape";
import type { ShapePoint, Surface } from "../rocketShape";
import type { WorldDef } from "../types";
import type { ShipModel } from "./contracts";
import { createDistortion } from "./ship.distortion";
import type { DistortionState } from "./ship.distortion";
import {
  SURFACE,
  glowFragment,
  glowVertex,
  hullFragmentEmissive,
  hullFragmentPars,
  hullFragmentReflection,
  hullFragmentSurface,
  hullVertexMain,
  hullVertexNormal,
  hullVertexPars,
  plumeFragment,
  plumeVertex,
} from "./ship.shaders";

export interface RocketModel extends ShipModel {
  /** Yalnızca görsel yatış (rad); fizik yönelimini etkilemez. */
  setLean(roll: number, pitch: number): void;
  /** Tel kafesten katı modele geçişi başlatır. */
  reveal(): void;
  /** Solucan deliği bükülmesini ilerletir; `update`'ten sonra, geminin konumu kesinken çağrılır. */
  distort(dt: number, time: number, state: DistortionState): void;
}

/** Dönme merkezi: gövdenin ortası yakınında, dönüşler doğal görünsün. */
const PIVOT_AXIS = 10;
/** Profil ekseni (kuyruk→burun) → yerel −Z. */
const axisToZ = (axis: number) => PIVOT_AXIS - axis;
const NOZZLE_EXIT_Z = axisToZ(ROCKET.engines[0].profile[0][1]);
const NOSE_Z = axisToZ(ROCKET.length);
const REVEAL_SECONDS = 1.3;

/* ------------------------------ geometri birleştirme ------------------------------ */

interface Style {
  color: Color;
  kind?: number;
  metal: number;
  rough: number;
  glow?: number;
}

/** Parçaları köşe başına renk + yüzey özniteliğiyle tek geometride toplar. */
class PartMerger {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly surfaces: number[] = [];

  private vertex(p: Vector3, n: Vector3, { color, kind = 0, metal, rough, glow = 0 }: Style) {
    this.positions.push(p.x, p.y, p.z);
    this.normals.push(n.x, n.y, n.z);
    this.colors.push(color.r, color.g, color.b);
    this.surfaces.push(kind, metal, rough, glow);
  }

  /** Geometriyi ekler ve bellekten atar. */
  add(source: BufferGeometry, matrix: Matrix4, style: Style) {
    const flat = source.index ? source.toNonIndexed() : source;
    flat.applyMatrix4(matrix);
    const position = flat.getAttribute("position");
    const normal = flat.getAttribute("normal");
    const p = new Vector3();
    const n = new Vector3();
    for (let i = 0; i < position.count; i++) {
      this.vertex(p.fromBufferAttribute(position, i), n.fromBufferAttribute(normal, i), style);
    }
    if (flat !== source) flat.dispose();
    source.dispose();
  }

  /** Düz çokgen (ilk köşeden yelpaze); sarım `inside`'dan dışarı bakacak şekilde seçilir. */
  face(corners: readonly Vector3[], inside: Vector3, style: Style) {
    const normal = new Vector3();
    const edge = new Vector3();
    for (let i = 1; i + 1 < corners.length; i++) {
      const [a, b, c] = [corners[0], corners[i], corners[i + 1]];
      normal.subVectors(b, a).cross(edge.subVectors(c, a)).normalize();
      const flip = normal.dot(edge.subVectors(a, inside)) < 0;
      if (flip) normal.negate();
      for (const p of flip ? [a, c, b] : [a, b, c]) this.vertex(p, normal, style);
    }
  }

  /**
   * Uzun kenarları ortadan böler: solucan deliğindeki burulma düz üçgenleri kırıp kanat
   * köklerini gövdeden ayırmasın. Bölme yalnızca kenar boyuna bağlı olduğundan komşu
   * üçgenler aynı noktadan bölünür, çatlak oluşmaz.
   */
  private subdivide(maxEdge: number): number[] {
    const streams = [
      { data: this.positions, size: 3 },
      { data: this.normals, size: 3 },
      { data: this.colors, size: 3 },
      { data: this.surfaces, size: 4 },
    ];
    const positions = this.positions;
    const lengthSq = (a: number, b: number) =>
      (positions[a * 3] - positions[b * 3]) ** 2 +
      (positions[a * 3 + 1] - positions[b * 3 + 1]) ** 2 +
      (positions[a * 3 + 2] - positions[b * 3 + 2]) ** 2;

    const pending: number[] = [];
    for (let i = 0; i < positions.length / 3; i++) pending.push(i);
    const done: number[] = [];
    while (pending.length > 0) {
      const triangle = pending.splice(-3);
      const edges = [0, 1, 2].map((k) => lengthSq(triangle[k], triangle[(k + 1) % 3]));
      const k = edges.indexOf(Math.max(...edges));
      if (edges[k] <= maxEdge * maxEdge) {
        done.push(...triangle);
        continue;
      }
      const [a, b, c] = [triangle[k], triangle[(k + 1) % 3], triangle[(k + 2) % 3]];
      const middle = positions.length / 3;
      for (const { data, size } of streams) {
        for (let n = 0; n < size; n++) data.push((data[a * size + n] + data[b * size + n]) / 2);
      }
      pending.push(a, middle, c, middle, b, c);
    }
    return done;
  }

  build(): BufferGeometry {
    const index = this.subdivide(2.4);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute("aSurface", new Float32BufferAttribute(this.surfaces, 4));
    geometry.setIndex(index);
    return geometry;
  }
}

const lathe = (points: readonly ShapePoint[], segments: number) =>
  new LatheGeometry(
    points.map(([r, axis]) => new Vector2(r, axis)),
    segments,
  );

/** Lathe ekseni (+Y, kuyruk→burun) → −Z; `x, y` kesit düzlemindeki kayma. */
const alongShip = (x = 0, y = 0) =>
  new Matrix4()
    .makeTranslation(x, y, PIVOT_AXIS)
    .multiply(new Matrix4().makeRotationX(-Math.PI / 2));

/** Gövde yüzeyinde, dışa bakan yerel +Y ile duran parça. */
const onHull = (angle: number, axis: number, lift = 0) => {
  const r = bodyRadiusAt(axis) + lift;
  return new Matrix4()
    .makeTranslation(Math.cos(angle) * r, Math.sin(angle) * r, axisToZ(axis))
    .multiply(new Matrix4().makeRotationZ(angle - Math.PI / 2));
};

function addSurface(parts: PartMerger, surface: Surface, angle: number, skin: Style, edge: Style) {
  const { points, thickness, leadingEdges } = surface;
  const radial = new Vector3(Math.cos(angle), Math.sin(angle), 0);
  const side = new Vector3(-radial.y, radial.x, 0).multiplyScalar(thickness / 2);
  const place = ([r, axis]: ShapePoint) =>
    radial.clone().multiplyScalar(r).setZ(axisToZ(axis));

  const rim = points.map(place);
  const middle = insetSurface(points).map(place);
  const inside = rim
    .reduce((sum, p) => sum.add(p), new Vector3())
    .multiplyScalar(1 / rim.length);

  for (const sign of [-1, 1]) {
    const plate = middle.map((p) => p.clone().addScaledVector(side, sign));
    // Son köşe (kök-arka) çift deltanın tüm köşelerini görür; yelpaze oradan açılır.
    parts.face([plate[plate.length - 1], ...plate.slice(0, -1)], inside, skin);
    for (let k = 0; k < rim.length; k++) {
      const n = (k + 1) % rim.length;
      parts.face([rim[k], rim[n], plate[n], plate[k]], inside, k < leadingEdges ? edge : skin);
    }
  }
}

function buildBody(): BufferGeometry {
  const parts = new PartMerger();
  const linear = (hex: number) => new Color(hex);

  const hull: Style = { color: linear(0xdfe3ec), kind: SURFACE.hull, metal: 0.18, rough: 0.34 };
  const panel: Style = { color: linear(0xd3d8e4), kind: SURFACE.panel, metal: 0.18, rough: 0.38 };
  const wing: Style = { ...panel, kind: SURFACE.wing };
  const ceramic: Style = { color: linear(0x23262f), metal: 0.1, rough: 0.6 };
  const gunmetal: Style = { color: linear(0x4a5064), metal: 0.85, rough: 0.36 };
  const bell: Style = { color: linear(0x8a7f78), metal: 0.95, rough: 0.28 };
  const hot: Style = {
    color: linear(COLORS.ember),
    kind: SURFACE.hot,
    metal: 0.4,
    rough: 0.6,
    glow: 1,
  };
  const glass: Style = {
    color: linear(0x0a1626),
    kind: SURFACE.glass,
    metal: 0.6,
    rough: 0.06,
    glow: 1.2,
  };
  const lamp = (hex: number): Style => ({ color: linear(hex), metal: 0, rough: 0.5, glow: 2.2 });

  parts.add(lathe(ROCKET.profile, 48), alongShip(), hull);

  // Kuyruk kapağı ve itki plakası
  const tail = new Matrix4().makeTranslation(0, 0, axisToZ(0));
  parts.add(new CircleGeometry(ROCKET.profile[0][0], 40), tail, ceramic);
  parts.add(
    new RingGeometry(1.55, 1.74, 40),
    new Matrix4().makeTranslation(0, 0, axisToZ(-0.03)),
    gunmetal,
  );

  for (const { center, profile } of ROCKET.engines) {
    const at = alongShip(center[0], center[1]);
    parts.add(lathe(profile, 24), at, bell);
    // Kamera arkadan bakar: çanın içi ters profille ayrıca örülür.
    parts.add(lathe([...profile].reverse(), 24), at, { ...hot, glow: 0.55 });
    parts.add(
      new CircleGeometry(0.21, 16),
      new Matrix4().makeTranslation(center[0], center[1], axisToZ(-0.2)),
      { ...hot, glow: 2 },
    );
    // Soğutma halkası
    const [r, axis] = profile[2];
    parts.add(lathe([[r + 0.015, axis - 0.05], [r + 0.045, axis], [r + 0.015, axis + 0.05]], 24), at, gunmetal);
  }

  for (const { center, profile } of ROCKET.pods) {
    const at = alongShip(center[0], center[1]);
    parts.add(lathe(profile, 24), at, panel);
    parts.add(
      new CircleGeometry(profile[0][0], 24),
      new Matrix4().makeTranslation(center[0], center[1], axisToZ(profile[0][1])),
      ceramic,
    );
    parts.add(lathe([[0.3, -1], [0.24, -0.7], [0.12, -0.3]], 16), at, bell);
    parts.add(lathe([[0.12, -0.3], [0.24, -0.7], [0.3, -1]], 16), at, { ...hot, glow: 0.3 });
  }

  for (const surface of ROCKET.surfaces) {
    for (const angle of surface.angles) {
      addSurface(parts, surface, angle, surface.heatShield ? wing : panel, ceramic);
    }
  }

  // Kokpit camları: gövde eğriliğine sarılan küçük dörtgenler, altında koyu çerçeve.
  const { axis: windowAxis } = ROCKET.windows;
  const wrapped = (a0: number, a1: number, x0: number, x1: number, lift: number, style: Style) => {
    const across = 4;
    const along = 2;
    const at = (angle: number, axis: number) => {
      const r = bodyRadiusAt(axis) + lift;
      return new Vector3(Math.cos(angle) * r, Math.sin(angle) * r, axisToZ(axis));
    };
    const inside = new Vector3(0, 0, axisToZ((x0 + x1) / 2));
    for (let i = 0; i < across; i++) {
      for (let j = 0; j < along; j++) {
        const [p, q] = [MathUtils.lerp(a0, a1, i / across), MathUtils.lerp(a0, a1, (i + 1) / across)];
        const [s, t] = [MathUtils.lerp(x0, x1, j / along), MathUtils.lerp(x0, x1, (j + 1) / along)];
        parts.face([at(p, s), at(q, s), at(q, t), at(p, t)], inside, style);
      }
    }
  };
  for (const [a0, a1] of windowPanes()) {
    wrapped(a0 - 0.06, a1 + 0.06, windowAxis[0] - 0.12, windowAxis[1] + 0.12, 0.025, ceramic);
    wrapped(a0, a1, windowAxis[0], windowAxis[1], 0.05, glass);
  }

  // Sırt kablo kanalı, bakım kapakları ve manevra iticileri.
  const top = Math.PI / 2;
  parts.add(new BoxGeometry(0.42, 0.2, 9.4), onHull(top, 6.3, 0.03), panel);
  parts.add(new BoxGeometry(0.3, 0.1, 3), onHull(top, 14.4, 0.03), gunmetal);
  for (const axis of [2.6, 5.4, 8.2]) {
    parts.add(new BoxGeometry(0.6, 0.12, 0.22), onHull(top, axis, 0.13), gunmetal);
  }
  for (const angle of [top - 0.72, top + 0.72]) {
    parts.add(new BoxGeometry(0.62, 0.14, 0.95), onHull(angle, 15.4, 0.02), ceramic);
    for (const offset of [-0.26, 0, 0.26]) {
      parts.add(new CylinderGeometry(0.1, 0.06, 0.12, 10), onHull(angle, 15.4 + offset, 0.13), bell);
    }
    parts.add(new BoxGeometry(0.5, 0.06, 1.3), onHull(angle, 9.2, 0.01), gunmetal);
  }

  // Kanat ucu seyir ışıkları (iskele kırmızı, sancak yeşil) ve burun sondası.
  const [tipRadius, tipAxis] = ROCKET.surfaces[0].points[3];
  ROCKET.surfaces[0].angles.forEach((angle, i) => {
    parts.add(
      new SphereGeometry(0.16, 10, 8),
      new Matrix4()
        .makeTranslation(Math.cos(angle) * tipRadius, Math.sin(angle) * tipRadius, axisToZ(tipAxis))
        .scale(new Vector3(1, 1, 2.4)),
      lamp(i === 0 ? COLORS.jade : COLORS.plasma),
    );
  });
  parts.add(
    new CylinderGeometry(0.02, 0.05, 1.1, 8),
    alongShip().multiply(new Matrix4().makeTranslation(0, ROCKET.length + 0.4, 0)),
    gunmetal,
  );

  return parts.build();
}

function buildWireframe(): BufferGeometry {
  const out: number[] = [];
  for (const line of rocketSkeleton()) {
    for (const [x, y, axis] of line) out.push(x, y, axisToZ(axis));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(out, 3));
  return geometry;
}

/** Birim uzunlukta (+Z) jetler ve onları saran zarf; boyu shader ölçekler. */
function buildPlume(): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const jets: number[] = [];
  const add = (points: ShapePoint[], segments: number, cx: number, cy: number, jet: number) => {
    const source = lathe(points, segments).rotateX(Math.PI / 2);
    const flat = source.toNonIndexed();
    positions.push(...flat.getAttribute("position").array);
    normals.push(...flat.getAttribute("normal").array);
    for (let i = 0; i < flat.getAttribute("position").count; i++) jets.push(cx, cy, jet);
    source.dispose();
    flat.dispose();
  };
  for (const { center } of ROCKET.engines) {
    add([[0.44, 0], [0.5, 0.12], [0.44, 0.4], [0.26, 0.75], [0, 1]], 12, center[0], center[1], 1);
  }
  add([[1.5, 0], [2.0, 0.1], [2.05, 0.3], [1.4, 0.65], [0, 1]], 28, 0, 0, 0);

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("aJet", new Float32BufferAttribute(jets, 3));
  return geometry;
}

/* ------------------------------------ model ------------------------------------ */

export function createShipModel(world: WorldDef, reducedMotion: boolean): RocketModel {
  const root = new Group();
  root.name = "ship";
  /** Yatış yalnızca bu alt gruba uygulanır; kök, fizik yönelimidir. */
  const lean = new Group();
  root.add(lean);

  const distortion = createDistortion(world, root, lean, reducedMotion);

  // Bu z değerinden kuyruğa doğru olan parçalar katı çizilir; başta hiçbiri.
  const hiddenLimit = NOZZLE_EXIT_Z + 2;
  const revealLimit = { value: hiddenLimit };
  const thrustUniform = { value: 0 };

  const bodyGeometry = buildBody();
  const bodyMaterial = new MeshStandardMaterial({ vertexColors: true });
  bodyMaterial.defines = {
    ...bodyMaterial.defines,
    PIVOT_AXIS: PIVOT_AXIS.toFixed(4),
    BODY_RADIUS: ROCKET.bodyRadius.toFixed(4),
  };
  // Tüm yüzey türleri, ışıyan parçalar ve açılış taraması tek malzemede çözülür:
  // gemi gövdesi tek çizim çağrısında kalır.
  bodyMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uReveal = revealLimit;
    shader.uniforms.uHeat = thrustUniform;
    Object.assign(shader.uniforms, distortion.uniforms);
    shader.uniforms.uEdge = { value: new Color(COLORS.neon) };
    shader.uniforms.uAccent = { value: new Color(COLORS.aurora).multiplyScalar(0.8) };
    const after = (source: string, chunk: string, code: string) =>
      source.replace(`#include <${chunk}>`, `#include <${chunk}>\n${code}`);
    shader.vertexShader = after(shader.vertexShader, "common", hullVertexPars);
    shader.vertexShader = after(shader.vertexShader, "beginnormal_vertex", hullVertexNormal);
    shader.vertexShader = after(shader.vertexShader, "begin_vertex", hullVertexMain);
    let fragment = after(shader.fragmentShader, "common", hullFragmentPars);
    fragment = after(fragment, "metalnessmap_fragment", hullFragmentSurface);
    fragment = after(fragment, "emissivemap_fragment", hullFragmentEmissive);
    shader.fragmentShader = fragment.replace(
      "#include <opaque_fragment>",
      `${hullFragmentReflection}\n#include <opaque_fragment>`,
    );
  };
  const body = new Mesh(bodyGeometry, bodyMaterial);

  const wireGeometry = buildWireframe();
  const wireMaterial = new LineBasicMaterial({
    color: COLORS.neon,
    transparent: true,
    opacity: 0.6,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const wire = new LineSegments(wireGeometry, wireMaterial);

  const intensity = { value: 0 };
  const core = { value: new Color(COLORS.ink) };
  const mid = { value: new Color(COLORS.neon) };
  const time = { value: 0 };
  const plumeGeometry = buildPlume();
  const plumeZ = NOZZLE_EXIT_Z - 0.35;
  const plumeMaterial = new ShaderMaterial({
    uniforms: {
      ...distortion.uniforms,
      uOriginZ: { value: plumeZ },
      uThrust: thrustUniform,
      uTime: time,
      uFlicker: { value: reducedMotion ? 0.25 : 1 },
      uIntensity: intensity,
      uCore: core,
      uMid: mid,
      uTail: { value: new Color(COLORS.aurora) },
    },
    vertexShader: plumeVertex,
    fragmentShader: plumeFragment,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    // three saydam çift yüzlü malzemeyi iki geçişte çizer; toplamalı karışımda sıra önemsizdir.
    forceSinglePass: true,
    blending: AdditiveBlending,
  });
  const plume = new Mesh(plumeGeometry, plumeMaterial);
  plume.position.z = plumeZ;

  const glowSize = { value: 1 };
  const glowGeometry = new PlaneGeometry(1, 1);
  const glowZ = NOZZLE_EXIT_Z + 0.6;
  const glowMaterial = new ShaderMaterial({
    uniforms: {
      ...distortion.uniforms,
      uOriginZ: { value: glowZ },
      uSize: glowSize,
      uIntensity: intensity,
      uCore: core,
      uMid: mid,
    },
    vertexShader: glowVertex,
    fragmentShader: glowFragment,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const glow = new Mesh(glowGeometry, glowMaterial);
  glow.position.z = glowZ;

  for (const part of [body, wire, plume, glow]) {
    // Gemi her zaman ekranda; ayrıca alev boyutu ve solucan deliği uzaması shader'da belirlenir.
    part.frustumCulled = false;
    lean.add(part);
  }

  let revealing = false;
  let revealProgress = 0;
  let smoothThrust = 0;

  return {
    object: root,

    setLean(roll, pitch) {
      lean.rotation.set(pitch, 0, roll);
    },

    reveal() {
      revealing = true;
    },

    update(dt, now, thrust) {
      if (revealing) {
        revealProgress = Math.min(1, revealProgress + dt / REVEAL_SECONDS);
        const eased = revealProgress * revealProgress * (3 - 2 * revealProgress);
        // Tarama çizgisinin parıltısı (≈1.3 birim) burnu da geçip kaybolsun.
        revealLimit.value = MathUtils.lerp(hiddenLimit, NOSE_Z - 3, eased);
        wireMaterial.opacity = 0.6 * (1 - eased);
        if (revealProgress === 1) {
          revealing = false;
          wire.visible = false;
        }
      }

      smoothThrust += (thrust - smoothThrust) * (1 - Math.exp(-6 * dt));
      const flicker = reducedMotion
        ? 1
        : 1 + 0.06 * Math.sin(now * 53) + 0.05 * Math.sin(now * 31.7 + 1);
      intensity.value = (0.45 + 0.65 * smoothThrust) * flicker * revealProgress;
      thrustUniform.value = smoothThrust * revealProgress;
      time.value = now;
      glowSize.value = 7 + 11 * smoothThrust;
    },

    distort(dt, now, state) {
      distortion.update(dt, now, state);
    },

    dispose() {
      for (const geometry of [bodyGeometry, wireGeometry, plumeGeometry, glowGeometry]) {
        geometry.dispose();
      }
      for (const material of [bodyMaterial, wireMaterial, plumeMaterial, glowMaterial]) {
        material.dispose();
      }
    },
  };
}
