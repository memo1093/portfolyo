/**
 * Solucan deliğinde roketin bükülmesi: ışığı yutuluyormuş gibi ağza doğru uzar, incelir,
 * girdapla burulur ve ağza yakın ucundan başlayarak kızarıp söner. Yalnızca shader
 * uniform'larını sürer; geometri değişmez.
 */
import { MathUtils, Quaternion, Vector3 } from "three";
import type { Object3D } from "three";
import type { TravelMode, WorldDef, WormholeHud } from "../types";

export interface DistortionState {
  mode: TravelMode;
  stage: WormholeHud["stage"] | null;
  pull: number;
  pullBodyId: string | null;
  tunnel: number;
}

export interface Distortion {
  /** Tüm gemi malzemelerinin paylaştığı uniform'lar. */
  readonly uniforms: {
    /** 0 iken shader hiçbir köşeye dokunmaz. */
    uWarpOn: { value: number };
    uWarpDir: { value: Vector3 };
    /** x: uzama · y: ek incelme · z: burulma (rad) */
    uWarpShape: { value: Vector3 };
    /** x: sarmal kıvrım genliği · y: dalga genliği · z: dalga fazı */
    uWarpWave: { value: Vector3 };
    /** 0..1: sönmenin ağız tarafındaki uçtan ne kadar ilerlediği. */
    uWarpSwallow: { value: number };
    /** Geminin `uWarpDir` boyunca yarı uzanımı. */
    uWarpExtent: { value: number };
  };
  update(dt: number, time: number, state: DistortionState): void;
}

/** travel.ts dış kuşakta `pull`'u bu değere kadar yükseltir; gerisi yutulma aşamasıdır. */
const PULL_BAND = 0.55;
/** Uzamanın yayı: çıkışta ~0,5 sn'de bir kez taşarak oturur. */
const SPRING_FREQUENCY = 15;
const SPRING_DAMPING = 0.42;
const HALF_LENGTH = 14.5;
const HALF_SPAN = 6.5;

const FORWARD = new Vector3(0, 0, -1);
const toMouth = new Vector3();
const inverse = new Quaternion();

export function createDistortion(
  world: WorldDef,
  root: Object3D,
  lean: Object3D,
  reducedMotion: boolean,
): Distortion {
  const mouths = new Map<string, Vector3>();
  for (const body of world.bodies) {
    if (body.kind === "wormhole") mouths.set(body.id, new Vector3().fromArray(body.position));
  }

  const uniforms = {
    uWarpOn: { value: 0 },
    uWarpDir: { value: new Vector3().copy(FORWARD) },
    uWarpShape: { value: new Vector3() },
    uWarpWave: { value: new Vector3() },
    uWarpSwallow: { value: 0 },
    uWarpExtent: { value: HALF_LENGTH },
  };
  const direction = uniforms.uWarpDir.value;
  const shape = uniforms.uWarpShape.value;
  const wave = uniforms.uWarpWave.value;

  let stretch = 0;
  let stretchSpeed = 0;
  /** 0: ağız yönü · 1: gemi ekseni (ağızdan geçerken yön tanımsızlaşır). */
  let axial = 0;

  function reset() {
    stretch = stretchSpeed = axial = 0;
    shape.set(0, 0, 0);
    wave.set(0, 0, 0);
    uniforms.uWarpSwallow.value = 0;
    uniforms.uWarpOn.value = 0;
  }

  return {
    uniforms,
    update(dt, time, { mode, stage, pull, pullBodyId, tunnel }) {
      let targetStretch = 0;
      let thin = 0;
      let twist = 0;
      let curl = 0;
      let ripple = 0;
      let swallow = 0;
      let alongShip = false;

      const inside = mode === "wormhole";
      if (inside && stage === "capture") {
        const t = MathUtils.clamp((pull - PULL_BAND) / (1 - PULL_BAND), 0, 1);
        targetStretch = 0.8 + 1.8 * t * t;
        thin = 0.12 + 0.33 * t;
        twist = 0.6 + 1.6 * t;
        curl = 4 + 5 * t;
        swallow = 0.2 + 0.34 * t;
      } else if (inside && stage === "enter") {
        targetStretch = 2.6 + 6.4 * tunnel * tunnel;
        thin = 0.45 + 0.45 * tunnel;
        twist = 2.2 + 2.4 * tunnel;
        curl = 9 * (1 - 0.5 * tunnel);
        swallow = 0.54 + 0.46 * Math.min(1, tunnel * 1.8);
        alongShip = true;
      } else if (inside && stage === "transit") {
        targetStretch = 0.3 + (reducedMotion ? 0 : 0.12 * Math.sin(time * 2.3));
        thin = 0.08;
        twist = 0.35 * Math.sin(time * 1.1);
        ripple = 0.55;
        alongShip = true;
      } else if (!inside && pull > 0) {
        const depth = Math.min(1, pull / PULL_BAND);
        targetStretch = 0.8 * depth ** 1.3;
        thin = 0.12 * depth;
        twist = 0.6 * depth;
        curl = 4 * depth;
        swallow = 0.2 * depth;
      } else {
        alongShip = inside;
      }
      if (reducedMotion) {
        targetStretch = Math.min(targetStretch * 0.4, 0.7);
        twist = curl = ripple = 0;
      }

      if (targetStretch === 0 && uniforms.uWarpOn.value === 0) return;
      uniforms.uWarpOn.value = 1;

      // Yay küçük adımlarla ilerletilir; 50 ms'lik karede de kararlı kalır.
      const damping = reducedMotion ? 1 : SPRING_DAMPING;
      const steps = Math.max(1, Math.ceil(dt / 0.012));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        const force =
          SPRING_FREQUENCY * SPRING_FREQUENCY * (targetStretch - stretch) -
          2 * damping * SPRING_FREQUENCY * stretchSpeed;
        stretchSpeed += force * h;
        stretch += stretchSpeed * h;
      }
      // Daha fazla ezilme, uzamanın yerini değiştirip yüzeyleri iç içe geçirirdi.
      stretch = Math.max(stretch, -0.3);

      const follow = 1 - Math.exp(-(stage === "enter" ? 16 : 9) * dt);
      shape.set(stretch, shape.y + (thin - shape.y) * follow, shape.z + (twist - shape.z) * follow);
      wave.set(wave.x + (curl - wave.x) * follow, wave.y + (ripple - wave.y) * follow, time);
      uniforms.uWarpSwallow.value += (swallow - uniforms.uWarpSwallow.value) * follow;

      axial = MathUtils.clamp(axial + (alongShip ? dt : -dt) * 6, 0, 1);
      const mouth = pullBodyId === null ? undefined : mouths.get(pullBodyId);
      if (mouth && axial < 1) {
        toMouth
          .subVectors(mouth, root.position)
          .normalize()
          .applyQuaternion(inverse.copy(root.quaternion).invert())
          .applyQuaternion(inverse.copy(lean.quaternion).invert());
        direction.copy(toMouth).lerp(FORWARD, axial);
        if (direction.lengthSq() < 1e-4) direction.copy(FORWARD);
        direction.normalize();
      } else if (alongShip) {
        direction.copy(FORWARD);
      }
      uniforms.uWarpExtent.value =
        HALF_LENGTH * Math.abs(direction.z) + HALF_SPAN * Math.hypot(direction.x, direction.y);

      const settled =
        targetStretch === 0 &&
        Math.abs(stretch) < 0.004 &&
        Math.abs(stretchSpeed) < 0.05 &&
        uniforms.uWarpSwallow.value < 0.004 &&
        shape.y < 0.004 &&
        Math.abs(shape.z) < 0.004 &&
        Math.max(wave.x, wave.y) < 0.004;
      if (settled) reset();
    },
  };
}
