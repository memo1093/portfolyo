/** Gemi: model + uçuş fiziği + çarpışma + bölge sınırı + yörünge kilidi. */
import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import type { Object3D } from "three";
import { BOUNDS, FLIGHT, ORBIT } from "../constants";
import type { BodyDef, WorldDef, ZoneId } from "../types";
import type { ShipController } from "./contracts";
import type { ControlState } from "./input";
import type { DistortionState } from "./ship.distortion";
import { createGravity } from "./ship.gravity";
import { createShipModel } from "./ship.model";

export interface Ship extends ShipController {
  readonly object: Object3D;
  /** Sınır dışından geri döndürülüyor mu. */
  readonly outOfBounds: boolean;
  /** Kilitli gövde (yoksa `null`). */
  readonly orbitBody: BodyDef | null;
  /** Kilitliyken gövde merkezinden uzaklık; kamera ufuk çizgisini buradan hesaplar. */
  readonly orbitDistance: number;
  /** Gövdenin çevresinde dolanmaya başlar; katı olmayan gövdede ya da otopilotta yok sayılır. */
  lockOrbit(body: BodyDef): void;
  /** Kilidi bırakır; gemi o anki yönünde ve hızında uçmayı sürdürür. */
  releaseOrbit(): void;
  /** Alanında olunan en güçlü gövde (otopilotta `null`). */
  readonly gravityBody: BodyDef | null;
  /** 0..1: çekimin o gövdenin yüzey ivmesine oranı. */
  readonly gravityLevel: number;
  /** Kalkış: seyir hızına ivmelenir ve tel kafes → katı geçişini başlatır. */
  launch(): void;
  /** Uçuş fiziği; otopilotta yalnızca yumuşatmaları söndürür. */
  step(dt: number, zone: ZoneId): void;
  /** Görsel güncelleme (yatış, alev, bükülme). `drive` 0..1: ışık hızı / tünel yoğunluğu. */
  animate(dt: number, time: number, drive: number, wormhole: DistortionState): void;
  dispose(): void;
}

interface Obstacle {
  body: BodyDef;
  center: Vector3;
  limit: number;
}

const FORWARD = new Vector3(0, 0, -1);
/** Sınır dışındayken merkeze dönüş hızı (rad/sn) ve oyuncunun kalan etkisi. */
const RETURN_RATE = 0.95;
const RETURN_STEER = 0.25;
/** Dışarıda durulursa dönüş hiç bitmez, yavaş gidilirse çok uzar; bu asgari hız uygulanır. */
const RETURN_SPEED = 1000;
/** Yüzeye çarpınca burnun teğete çevrilme hızı (1/sn). */
const DEFLECT_RESPONSE = 3.2;

/** Çarpışmada burnun en yüksek dönüşü (rad/sn): dik düşüşte bile savrulmaz. */
const DEFLECT_MAX_RATE = 2.2;
/** Geminin yarı boyu + pay: gövde yüzeyiyle merkez arasında en az bu kadar açıklık kalır. */
const HULL_CLEARANCE = 18;
/** Çarpışma küresine bu kadar yakınken gemi yüzeye yaslanmış sayılır; çekimi yüzey taşır. */
const CONTACT_MARGIN = 3;
/** Yüzeye yaslanmış, motoru kesik geminin sürtünmeyle yavaşlaması (1/sn). */
const SURFACE_FRICTION = 0.3;
/** Kalkışta seyir hızına çıkış süresi ve başlangıç hızı. */
const LAUNCH_SECONDS = 1.8;
const LAUNCH_SPEED = 40;
/** Yörüngeye girişte hız geçişi (1/sn) ve yönelimin oturma süresi (sn). */
const ORBIT_SETTLE = 1.9;
const ORBIT_BLEND_SECONDS = 1.5;
/** A/D ile yörünge düzleminin dönme hızı (rad/sn). */
const ORBIT_TILT_RATE = 0.6;
/** Yörünge hız aralığı dar olduğundan uçuş ivmesinin bir kısmı kullanılır. */
const ORBIT_THROTTLE = 0.4;

const forward = new Vector3();
const normal = new Vector3();
const desired = new Vector3();
const axis = new Vector3();
const delta = new Quaternion();
const radial = new Vector3();
const tangent = new Vector3();
const lookMatrix = new Matrix4();
const orbitQuaternion = new Quaternion();
const ORIGIN = new Vector3();

/** `forward`'ı `target` yönüne en çok `maxAngle` kadar çeviren dünya-uzayı dönüşünü uygular. */
function turnToward(quaternion: Quaternion, from: Vector3, target: Vector3, maxAngle: number) {
  const angle = from.angleTo(target);
  if (angle < 1e-4) return;
  axis.crossVectors(from, target);
  // Tam ters yönde eksen tanımsızdır; geminin yukarı ekseni kullanılır.
  if (axis.lengthSq() < 1e-8) axis.set(0, 1, 0).applyQuaternion(quaternion);
  else axis.normalize();
  delta.setFromAxisAngle(axis, Math.min(angle, maxAngle));
  quaternion.premultiply(delta).normalize();
}

export function createShip(
  world: WorldDef,
  controls: Readonly<ControlState>,
  reducedMotion: boolean,
): Ship {
  const model = createShipModel(world, reducedMotion);
  // Konum/yönelim doğrudan sahne nesnesinindir; ayrıca eşitleme gerekmez.
  const { position, quaternion } = model.object;

  position.fromArray(world.start.position);
  quaternion.setFromRotationMatrix(
    // lookAt(göz, hedef) −Z'yi hedefe çevirir (kamera kuralı) — geminin ileri yönü.
    new Matrix4().lookAt(position, new Vector3().fromArray(world.start.lookAt), model.object.up),
  );

  const obstacles: Record<ZoneId, Obstacle[]> = { solar: [], constellations: [], wormholes: [] };
  for (const body of world.bodies) {
    if (!body.solid) continue;
    obstacles[body.zone].push({
      body,
      center: new Vector3().fromArray(body.position),
      limit: body.radius * 1.06 + HULL_CLEARANCE,
    });
  }
  const centers: Record<ZoneId, Vector3> = {
    solar: new Vector3().fromArray(world.zones.solar.center),
    constellations: new Vector3().fromArray(world.zones.constellations.center),
    wormholes: new Vector3().fromArray(world.zones.wormholes.center),
  };

  let pitch = 0;
  let yaw = 0;
  let roll = 0;
  let outOfBounds = false;
  /** Geri dönüş 0'dan başlayıp yavaşça güçlenir; direksiyon aniden alınmaz. */
  let returnStrength = 0;

  let orbitBody: BodyDef | null = null;
  const orbitCenter = new Vector3();
  /** Yörünge düzleminin normali; teğet = normal × radyal. */
  const orbitNormal = new Vector3();
  let orbitDistance = 0;
  let orbitMin = 0;
  let orbitMax = 0;
  /** Oyuncunun istediği yörünge hızı; `tangentSpeed` buna yumuşakça ulaşır. */
  let orbitSpeed = 0;
  let tangentSpeed = 0;
  let radialSpeed = 0;
  let orbitTime = 0;

  /** Kalan kalkış itkisi süresi (sn). */
  let launching = 0;
  /** Yüzeyine yaslanılan, çekimi olan gövde. */
  let resting: BodyDef | null = null;
  const gravity = createGravity(world, (target, turnAxis, angle) => {
    target.premultiply(delta.setFromAxisAngle(turnAxis, angle)).normalize();
  });

  const getForward = (target: Vector3) => target.copy(FORWARD).applyQuaternion(quaternion);

  function collide(dt: number, zone: ZoneId) {
    resting = null;
    for (const { body, center, limit } of obstacles[zone]) {
      normal.subVectors(position, center);
      const distanceSq = normal.lengthSq();
      if (body.gravityRadius > 0 && distanceSq < (limit + CONTACT_MARGIN) ** 2) resting = body;
      if (distanceSq >= limit * limit) continue;
      if (distanceSq < 1e-6) normal.set(0, 1, 0);
      else normal.multiplyScalar(1 / Math.sqrt(distanceSq));

      // Yalnızca yüzeye dik bileşen silinir; teğet hareket sürer, gemi kayar.
      position.copy(center).addScaledVector(normal, limit);

      getForward(forward);
      const impact = -forward.dot(normal);
      if (impact <= 0) continue;
      desired.copy(forward).addScaledVector(normal, impact);
      // Tam dik çarpışmada teğet yoktur; burun yukarı kaçırılır.
      if (desired.lengthSq() < 1e-4) desired.set(0, 1, 0).applyQuaternion(quaternion);
      desired.normalize();
      const eased = forward.angleTo(desired) * (1 - Math.exp(-DEFLECT_RESPONSE * dt));
      turnToward(quaternion, forward, desired, Math.min(eased, DEFLECT_MAX_RATE * dt));
      if (ship.speed > FLIGHT.cruiseSpeed) {
        ship.speed = Math.max(FLIGHT.cruiseSpeed, ship.speed * Math.exp(-1.5 * impact * dt));
      }
    }
  }

  function lockOrbit(body: BodyDef) {
    if (!body.solid || ship.autopilot || orbitBody) return;
    orbitCenter.fromArray(body.position);
    radial.subVectors(position, orbitCenter);
    orbitDistance = radial.length();
    if (orbitDistance < 1) return;
    radial.divideScalar(orbitDistance);

    orbitMin = body.radius * (1 + ORBIT.minAltitudeFactor) + HULL_CLEARANCE;
    orbitMax = Math.max(orbitMin, body.orbitRadius * ORBIT.maxRadiusFactor);

    // Mevcut hız radyal ve teğet bileşenlerine ayrılır; kilit bunlardan devam eder,
    // böylece konum da hız da sıçramaz.
    getForward(forward);
    const climb = forward.dot(radial);
    radialSpeed = climb * ship.speed;
    tangent.copy(forward).addScaledVector(radial, -climb);
    tangentSpeed = tangent.length() * ship.speed;
    if (tangent.lengthSq() < 0.03) {
      // Burun gövdeye (ya da tam tersine) bakıyor: en kısa toparlanma, geminin yukarı
      // (ya da aşağı) ekseni yönündeki ufka dönmektir.
      tangent.set(0, climb < 0 ? 1 : -1, 0).applyQuaternion(quaternion);
      tangent.addScaledVector(radial, -tangent.dot(radial));
    }
    orbitNormal.crossVectors(radial, tangent.normalize()).normalize();
    orbitSpeed = MathUtils.clamp(tangentSpeed, ORBIT.minSpeed, ORBIT.maxSpeed);
    orbitTime = 0;
    launching = 0;
    outOfBounds = false;
    returnStrength = 0;
    orbitBody = body;
  }

  function stepOrbit(body: BodyDef, dt: number, zone: ZoneId) {
    orbitTime += dt;
    // Konumdan yeniden türetilir: başka bir gövdeye çarpma vb. düzeltmeler birikmez.
    radial.subVectors(position, orbitCenter);
    orbitDistance = Math.max(1, radial.length());
    radial.divideScalar(orbitDistance);
    orbitNormal.addScaledVector(radial, -orbitNormal.dot(radial)).normalize();
    orbitNormal.applyQuaternion(delta.setFromAxisAngle(radial, -yaw * ORBIT_TILT_RATE * dt));

    const settle = 1 - Math.exp(-ORBIT_SETTLE * dt);
    if (controls.boost) orbitSpeed += FLIGHT.accel * ORBIT_THROTTLE * dt;
    if (controls.brake) orbitSpeed -= FLIGHT.brake * ORBIT_THROTTLE * dt;
    orbitSpeed = MathUtils.clamp(orbitSpeed, ORBIT.minSpeed, ORBIT.maxSpeed);
    tangentSpeed += (orbitSpeed - tangentSpeed) * settle;

    // Tırmanma isteği irtifa sınırlarına yaklaşırken söner; sınır dışındaysa geri getirir.
    const wanted = MathUtils.clamp(
      pitch * ORBIT.climbRate,
      (orbitMin - orbitDistance) * 1.2,
      (orbitMax - orbitDistance) * 1.2,
    );
    radialSpeed += (wanted - radialSpeed) * settle;
    // Hızlı dalışta kilitlenildiyse iniş, çarpışma sınırına varmadan mutlaka durur.
    const floor = body.radius * 1.06 + HULL_CLEARANCE;
    radialSpeed = Math.max(radialSpeed, (floor - orbitDistance) * 3);

    delta.setFromAxisAngle(orbitNormal, (tangentSpeed * dt) / orbitDistance);
    radial.applyQuaternion(delta);
    orbitDistance += radialSpeed * dt;
    position.copy(orbitCenter).addScaledVector(radial, orbitDistance);
    ship.speed = Math.hypot(tangentSpeed, radialSpeed);

    // Yönelim önce yörüngeyle birlikte döner (kalıcı gecikme olmasın), sonra hedefe
    // giderek artan bir hızla oturur.
    quaternion.premultiply(delta);
    tangent.crossVectors(orbitNormal, radial);
    orbitQuaternion.setFromRotationMatrix(lookMatrix.lookAt(ORIGIN, tangent, radial));
    const blend = Math.min(1, orbitTime / ORBIT_BLEND_SECONDS);
    quaternion.slerp(orbitQuaternion, 1 - Math.exp(-12 * blend * blend * dt)).normalize();

    collide(dt, zone);
  }

  const ship: Ship = {
    object: model.object,
    position,
    quaternion,
    speed: 0,
    autopilot: false,
    get outOfBounds() {
      return outOfBounds;
    },
    get orbitLock() {
      return orbitBody !== null;
    },
    get orbitBody() {
      return orbitBody;
    },
    get orbitDistance() {
      return orbitDistance;
    },
    get gravityBody() {
      return gravity.body;
    },
    get gravityLevel() {
      return gravity.level;
    },
    getForward,
    lockOrbit,
    releaseOrbit() {
      orbitBody = null;
    },

    launch() {
      ship.speed = reducedMotion ? FLIGHT.cruiseSpeed : LAUNCH_SPEED;
      launching = reducedMotion ? 0 : LAUNCH_SECONDS;
      model.reveal();
    },

    step(dt, zone) {
      const smoothing = 1 - Math.exp(-FLIGHT.steerResponse * dt);
      if (ship.autopilot) {
        pitch -= pitch * smoothing;
        yaw -= yaw * smoothing;
        roll -= roll * smoothing;
        outOfBounds = false;
        returnStrength = 0;
        orbitBody = null;
        launching = 0;
        resting = null;
        gravity.clear();
        return;
      }
      gravity.sample(position, zone, resting);
      if (orbitBody) {
        launching = 0;
        pitch += (controls.pitch - pitch) * smoothing;
        yaw += (controls.yaw - yaw) * smoothing;
        roll -= roll * smoothing;
        stepOrbit(orbitBody, dt, zone);
        return;
      }

      const centerDistance = position.distanceTo(centers[zone]);
      const zoneRadius = world.zones[zone].radius;
      if (centerDistance > zoneRadius * BOUNDS.softFactor) outOfBounds = true;
      else if (centerDistance < zoneRadius) outOfBounds = false;
      returnStrength = MathUtils.clamp(returnStrength + (outOfBounds ? dt : -dt * 2), 0, 1);

      const authority = MathUtils.lerp(1, RETURN_STEER, returnStrength);
      pitch += (controls.pitch * authority - pitch) * smoothing;
      yaw += (controls.yaw * authority - yaw) * smoothing;
      roll += (controls.roll - roll) * smoothing;

      // Yerel eksenler: +X burun yukarı, +Y sola, +Z sola yatış.
      delta.setFromAxisAngle(axis.set(1, 0, 0), pitch * FLIGHT.pitchRate * dt);
      quaternion.multiply(delta);
      delta.setFromAxisAngle(axis.set(0, 1, 0), -yaw * FLIGHT.yawRate * dt);
      quaternion.multiply(delta);
      delta.setFromAxisAngle(axis.set(0, 0, 1), -roll * FLIGHT.rollRate * dt);
      quaternion.multiply(delta).normalize();

      if (controls.boost) ship.speed += FLIGHT.accel * dt;
      if (controls.brake) ship.speed -= FLIGHT.brake * dt;
      let gravityScale = 1;
      if (launching > 0) {
        // Yavaş gemi aynı çekimde gezegene düşerdi. Çekim hızın karesiyle ölçeklenince yolun
        // eğriliği değişmez: kalkış, seyir hızındaki yörüngenin aynısını izler.
        const share = launching / LAUNCH_SECONDS;
        gravityScale = MathUtils.lerp(1, LAUNCH_SPEED / FLIGHT.cruiseSpeed, share) ** 2;
        launching = Math.max(0, launching - dt);
        if (controls.boost || controls.brake) {
          launching = 0;
          gravityScale = 1;
        } else ship.speed += ((FLIGHT.cruiseSpeed - LAUNCH_SPEED) / LAUNCH_SECONDS) * dt;
      }
      if (!outOfBounds) {
        ship.speed = gravity.apply(quaternion, getForward(forward), ship.speed, dt, gravityScale);
        if (resting && !controls.boost) ship.speed *= Math.exp(-SURFACE_FRICTION * dt);
      }
      ship.speed = MathUtils.clamp(ship.speed, FLIGHT.minSpeed, FLIGHT.maxSpeed);

      if (outOfBounds) {
        if (ship.speed < RETURN_SPEED) {
          // Fren de basılı olabilir; ivme onu yenecek kadar güçlüdür.
          ship.speed = Math.min(RETURN_SPEED, ship.speed + (FLIGHT.accel + FLIGHT.brake) * dt);
        }
        desired.subVectors(centers[zone], position).normalize();
        turnToward(quaternion, getForward(forward), desired, RETURN_RATE * returnStrength * dt);
      }

      position.addScaledVector(getForward(forward), ship.speed * dt);
      collide(dt, zone);
    },

    animate(dt, time, drive, wormhole) {
      model.setLean(-yaw * 0.5 - roll * 0.12, pitch * (orbitBody ? 0.22 : 0.12));
      const ratio = Math.min(1, ship.speed / FLIGHT.maxSpeed);
      let thrust = 0.08 + 0.5 * ratio;
      if (!ship.autopilot) {
        if (controls.brake) thrust = 0.03;
        else if (controls.boost || launching > 0) thrust = 0.75 + 0.25 * ratio;
      }
      model.update(dt, time, Math.max(thrust, drive));
      model.distort(dt, time, wormhole);
    },

    dispose() {
      model.dispose();
    },
  };

  return ship;
}
