/** Yerçekimi: gövdelerin alanlarını toplar ve geminin hızına/burnuna uygular. */
import { MathUtils, Vector3 } from "three";
import type { Quaternion } from "three";
import type { BodyDef, WorldDef, ZoneId } from "../types";

/** Alanın dış bu kesrinden sonra çekim yumuşakça sıfıra iner; kenarda basamak olmaz. */
const FADE_START = 0.7;
/**
 * Etki küresi: küçük gövdenin alanının iç bölümünde (yarıçapın bu kesirleri arasında geçişle)
 * büyük gövdelerin çekimi kesilir. Yoksa ilk gezegen güneşin alanında kaldığından çevresindeki
 * yörünge bir turda bozulurdu; gezegenler sabit durduğu için gelgit dengesi de yoktur.
 */
const SHELTER_INNER = 0.7;
const SHELTER_OUTER = 0.95;
/**
 * Bu hızın (birim/sn) altında dönüş hızı `a/v` sınırsız büyürdü; payda burada tutulur.
 * Üstünde model birebir Newton'dur, yörüngeler enerji kaybetmez.
 */
const SOFT_SPEED = 45;
/** Çekimin burnu çevirebileceği en yüksek hız (rad/sn); oyuncunun direksiyonundan zayıftır. */
const MAX_TURN = 0.8;

interface Field {
  body: BodyDef;
  center: Vector3;
}

export interface GravityField {
  /** Son örneklemede en güçlü çeken gövde. */
  readonly body: BodyDef | null;
  /** 0..1: o gövdenin çekimi / yüzey ivmesi. */
  readonly level: number;
  /**
   * Konumdaki toplam ivmeyi hesaplar. `support` gövdesine yaslanılıyorsa onun çekimini
   * yüzey karşılar (toplama girmez, ama `level`'da görünür).
   */
  sample(position: Vector3, zone: ZoneId, support: BodyDef | null): void;
  /**
   * Son örneklenen ivmeyi `scale` katıyla uygular: burnu `forward`'dan çevirir, yeni hızı
   * döndürür.
   */
  apply(quaternion: Quaternion, forward: Vector3, speed: number, dt: number, scale: number): number;
  clear(): void;
}

const offset = new Vector3();
const across = new Vector3();
const right = new Vector3();

export function createGravity(
  world: WorldDef,
  turn: (quaternion: Quaternion, axis: Vector3, angle: number) => void,
): GravityField {
  const fields: Record<ZoneId, Field[]> = { solar: [], constellations: [], wormholes: [] };
  for (const body of world.bodies) {
    if (body.gravityRadius > 0) {
      fields[body.zone].push({ body, center: new Vector3().fromArray(body.position) });
    }
  }

  // Küçükten büyüğe: örnekleme sırasında iç gövde dıştakilerin çekimini perdeler.
  for (const list of Object.values(fields)) list.sort((a, b) => a.body.radius - b.body.radius);

  const acceleration = new Vector3();
  let strongest: BodyDef | null = null;
  let level = 0;

  return {
    get body() {
      return strongest;
    },
    get level() {
      return level;
    },

    sample(position, zone, support) {
      acceleration.set(0, 0, 0);
      strongest = null;
      level = 0;
      let best = 0;
      let exposure = 1;
      for (const { body, center } of fields[zone]) {
        offset.subVectors(center, position);
        const distance = Math.max(offset.length(), body.radius);
        if (distance >= body.gravityRadius) continue;
        const ratio = body.radius / distance;
        const pull =
          body.surfaceGravity *
          exposure *
          ratio *
          ratio *
          (1 - MathUtils.smoothstep(distance / body.gravityRadius, FADE_START, 1));
        if (pull > best) {
          best = pull;
          strongest = body;
          level = Math.min(1, pull / body.surfaceGravity);
        }
        if (body !== support) acceleration.addScaledVector(offset, pull / distance);
        exposure *= MathUtils.smoothstep(
          distance / body.gravityRadius,
          SHELTER_INNER,
          SHELTER_OUTER,
        );
      }
    },

    apply(quaternion, forward, speed, dt, scale) {
      acceleration.multiplyScalar(scale);
      const strength = acceleration.length();
      if (strength < 1e-4) return speed;
      const along = acceleration.dot(forward);
      across.crossVectors(forward, acceleration);
      const perpendicular = across.length();

      // Tepe noktasında durmuş gemi tam yukarı bakıyorsa çekimin yanal bileşeni yoktur ve
      // sonsuza dek asılı kalırdı: hız tükendikçe burun, tüm çekimle ve yunuslama
      // ekseninde aşağı düşürülür.
      const stall = along < 0 ? 1 - Math.min(1, speed / SOFT_SPEED) : 0;
      const turning = Math.max(perpendicular, strength * stall);
      if (perpendicular > strength * 1e-3) across.divideScalar(perpendicular);
      else across.copy(right.set(-1, 0, 0).applyQuaternion(quaternion));

      if (speed >= SOFT_SPEED && perpendicular / speed <= MAX_TURN) {
        const forwardSpeed = speed + along * dt;
        const sideSpeed = perpendicular * dt;
        turn(quaternion, across, Math.atan2(sideSpeed, forwardSpeed));
        return Math.hypot(forwardSpeed, sideSpeed);
      }
      const rate = Math.min(MAX_TURN, turning / Math.max(speed, SOFT_SPEED));
      const remaining = Math.atan2(perpendicular, along);
      turn(quaternion, across, Math.min(rate * dt, remaining));
      return Math.max(0, speed + along * dt);
    },

    clear() {
      acceleration.set(0, 0, 0);
      strongest = null;
      level = 0;
    },
  };
}
