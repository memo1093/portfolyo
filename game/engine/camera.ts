import { MathUtils, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { CAMERA } from "../constants";
import type { BodyDef } from "../types";

/** Engine'in her kare doldurduğu tek nesne. */
export interface CameraMood {
  /** Aşağıdakilerin hepsi 0..1. */
  speedRatio: number;
  warp: number;
  tunnel: number;
  /** Solucan deliği çekimi. */
  pull: number;
  pullBodyId: string | null;
  /** Yutulma sarmalı sürüyor. */
  captured: boolean;
  /** Yutulma anı: sarmal + ağızdan geçiş (capture ve enter aşamaları). */
  swallowed: boolean;
  /** Yörünge kilidindeki gövdenin yarıçapı / geminin merkeze uzaklığı; kilit yoksa 0. */
  orbitRatio: number;
  /** Yerçekimi düzeyi (0..1); güçlü çekimde görüş hafifçe açılır. */
  gravity: number;
  gravityBody: BodyDef | null;
  /** Oyuncu gemiyi yönetiyor (yön, itki, yörünge kilidi, ışık hızı). */
  engaged: boolean;
}

export interface ChaseCamera {
  readonly camera: PerspectiveCamera;
  setAspect(aspect: number): void;
  /** Açılış hareketini başlatır: uzak ve yandan bir kadrajdan kovalamaca konumuna iner. */
  playIntro(): void;
  /** Konum ve matris güncel olarak bırakılır (etiketler izdüşümde kullanır). */
  update(dt: number, time: number, mood: CameraMood): void;
}

/** Bir karede bundan büyük sıçrama ışınlanmadır (solucan deliği); kamera yumuşatmadan geçer. */
const TELEPORT_DISTANCE = 4000;
const TURN_RESPONSE = 5.5;
const ZOOM_RESPONSE = 3;
/** Kameranın baktığı nokta, geminin bu kadar önünde (ileriye bakış payı). */
const LOOK_AHEAD = 90;
const LOOK_HEIGHT = 3;

/** Yörünge kadrajı: ufuk, ekran ortasının bu kadar altına (rad) yerleştirilir. */
const ORBIT_HORIZON = 0.16;
const ORBIT_TILT_MIN = 0.16;
const ORBIT_TILT_MAX = 0.72;
/** Gemi, ekran ortasının bu kadar altında durur (rad). */
const ORBIT_SHIP_DROP = 0.12;
const ORBIT_PULL_BACK = 1.3;

const GRAVITY_FOV = 5;

/** Açılış kadrajı: süre (sn), uzaklık katı ve gemi çevresindeki ek açılar (rad). */
const INTRO_SECONDS = 1.9;
const INTRO_DISTANCE = 3.4;
const INTRO_AZIMUTH = 0.85;
const INTRO_ELEVATION = 0.2;
/**
 * Açılıştan sonra, oyuncu ilk komutu verene dek görüş yörüngesinde dolanılan gövdeye dönük
 * kalır: gövdenin kenarı ekran ortasından bu kadar (rad) yana yerleşir.
 */
const IDLE_LIMB = 0.42;
const IDLE_AZIMUTH_MAX = 1.05;

/** Çekim altında eklenen görüş açısı: alan içinde / yutulurken. */
const PULL_FOV = 16;
const CAPTURE_FOV = 14;
/**
 * Yutulma anında kamera rokete sokulur ve yana kayar: ağza doğru uzayıp bükülen gövde
 * arkadan değil profilden görünür. Mesafe katı, yana açı (rad) ve görüş açısı genişlemesinin
 * ne kadarının korunduğu (geniş açı roketi küçültür).
 */
const SWALLOW_CLOSE = 0.68;
const SWALLOW_AZIMUTH = 0.6;
const SWALLOW_FOV_KEEP = 0.45;
/** Kamera, ağızla arasındaki açının en çok bu oranı kadar ağza döner. */
const PULL_GAZE = 0.3;

/** Kamera gövde yüzeyine bundan fazla yaklaşmaz (geminin çarpışma sınırından küçük olmalı). */
const surfaceLimit = (radius: number) => radius * 1.02 + 8;
/** Yüzeyden itilen kamera gemiye bundan fazla sokulmaz; geminin üstüne doğru kayar. */
const MIN_SHIP_DISTANCE = 34;

const offset = new Vector3();
const nominalView = new Vector3();
const actualView = new Vector3();
const correction = new Quaternion();
const localRotation = new Quaternion();
const view = new Quaternion();
const followTarget = new Quaternion();
const followForward = new Vector3();
const followUp = new Vector3();
const followMatrix = new Matrix4();
const ORIGIN = new Vector3();
const X_AXIS = new Vector3(1, 0, 0);
const Y_AXIS = new Vector3(0, 1, 0);
const Z_AXIS = new Vector3(0, 0, 1);

export function createChaseCamera(
  ship: { readonly position: Vector3; readonly quaternion: Quaternion },
  bodies: readonly BodyDef[],
  reducedMotion: boolean,
): ChaseCamera {
  const camera = new PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
  const heading = new Quaternion().copy(ship.quaternion);
  const lastShipPosition = new Vector3().copy(ship.position);
  const solids = bodies
    .filter((body) => body.solid)
    .map((body) => ({
      center: new Vector3().fromArray(body.position),
      limit: surfaceLimit(body.radius),
    }));

  /** Kamerayı gövdelerin dışına taşır; yer değiştirdiyse `true`. */
  function avoidSolids(position: Vector3): boolean {
    let moved = false;
    for (const { center, limit } of solids) {
      if (position.distanceToSquared(center) >= limit * limit) continue;
      moved = true;
      // Yüzeye it ↔ gemiden uzaklaştır: birkaç tekrar, ikisini de sağlayan noktaya
      // sıçramasız yakınsar. Son sözü yüzey söyler.
      for (let i = 0; i < 5; i++) {
        offset.subVectors(position, ship.position);
        const distance = offset.length();
        if (i > 0 && distance > 1e-3 && distance < MIN_SHIP_DISTANCE) {
          position.addScaledVector(offset, MIN_SHIP_DISTANCE / distance - 1);
        }
        offset.subVectors(position, center);
        const height = offset.length();
        if (height < limit && height > 1e-3) {
          position.copy(center).addScaledVector(offset, limit / height);
        }
      }
    }
    return moved;
  }

  let baseFov: number = CAMERA.fov;
  let fov: number = CAMERA.fov;
  let zoomFactor = 1;
  let orbitWeight = 0;
  let orbitTilt = ORBIT_TILT_MIN;
  let pullWeight = 0;
  let captureWeight = 0;
  let swallowWeight = 0;
  let gravityWeight = 0;
  /** 1: açılış kadrajı · 0: normal kovalamaca. Başlatılana dek açılış kadrajında bekler. */
  let intro = reducedMotion ? 0 : 1;
  let introPlaying = false;
  /** Oyuncunun ilk komutuna dek `true`; sonra `idleAzimuth` sıfıra söner. */
  let idle = false;
  let idleAzimuth = 0;
  const chaseLength = Math.hypot(CAMERA.chaseDistance, CAMERA.chaseHeight);
  const chaseElevation = Math.atan2(CAMERA.chaseHeight, CAMERA.chaseDistance);

  const mouths = new Map<string, Vector3>();
  for (const body of bodies) {
    if (body.kind === "wormhole") mouths.set(body.id, new Vector3().fromArray(body.position));
  }
  let mouth: Vector3 | undefined;

  /** Yutulurken gemi fıçı tonosu atar; ufuk da dönerse mide bulandırır, yalnızca yön izlenir. */
  function headingTarget(ignoreRoll: boolean): Quaternion {
    if (!ignoreRoll) return ship.quaternion;
    followForward.set(0, 0, -1).applyQuaternion(ship.quaternion);
    followUp.set(0, 1, 0).applyQuaternion(heading);
    return followTarget.setFromRotationMatrix(
      followMatrix.lookAt(ORIGIN, followForward, followUp),
    );
  }

  /** Gövdenin kenarını kadraja almak için gemi çevresinde gereken yatay açı. */
  function azimuthToward(body: BodyDef): number {
    offset.fromArray(body.position).sub(ship.position);
    const apparent = Math.asin(Math.min(1, body.radius / Math.max(offset.length(), 1)));
    offset.applyQuaternion(localRotation.copy(heading).invert());
    const bearing = Math.atan2(-offset.x, -offset.z);
    const excess = Math.abs(bearing) - apparent - IDLE_LIMB;
    return Math.sign(bearing) * MathUtils.clamp(excess, 0, IDLE_AZIMUTH_MAX);
  }

  return {
    camera,

    setAspect(aspect) {
      camera.aspect = aspect;
      // Dikey telefonda yatay görüş çok daralır; dikey FOV biraz açılır.
      baseFov = CAMERA.fov + 14 * MathUtils.clamp((1 - aspect) / 0.5, 0, 1);
      camera.updateProjectionMatrix();
    },

    playIntro() {
      introPlaying = true;
      idle = !reducedMotion;
    },

    update(dt, time, mood) {
      const { speedRatio, warp, tunnel } = mood;
      // Işık hızında düşük fps'te kare başına binlerce birim gidilir; o ışınlanma değildir.
      const snap =
        warp < 0.5 &&
        lastShipPosition.distanceToSquared(ship.position) > TELEPORT_DISTANCE * TELEPORT_DISTANCE;
      lastShipPosition.copy(ship.position);

      // Dünya uzayında konum yumuşatmak azami hızda geminin onlarca birim gerisinde
      // kalırdı. Bunun yerine yönelim ve mesafe yaylanır, konum gemiye bağlı kalır.
      if (snap) heading.copy(ship.quaternion);
      else heading.slerp(headingTarget(mood.captured), 1 - Math.exp(-TURN_RESPONSE * dt));

      const zoom = 1 - Math.exp(-ZOOM_RESPONSE * dt);
      const settle = 1 - Math.exp(-1.8 * dt);
      orbitWeight += ((mood.orbitRatio > 0 ? 1 : 0) - orbitWeight) * settle;
      if (mood.orbitRatio > 0) {
        // Ufkun yatayın ne kadar altında kaldığı: yükseldikçe artar, kamera da eğilir.
        const dip = Math.acos(Math.min(1, mood.orbitRatio));
        const wanted = MathUtils.clamp(dip - ORBIT_HORIZON, ORBIT_TILT_MIN, ORBIT_TILT_MAX);
        orbitTilt += (wanted - orbitTilt) * settle;
      }
      const pullResponse = snap ? 1 : 1 - Math.exp(-3.5 * dt);
      pullWeight += (mood.pull - pullWeight) * pullResponse;
      captureWeight += ((mood.captured ? 1 : 0) - captureWeight) * pullResponse;
      swallowWeight += ((mood.swallowed ? 1 : 0) - swallowWeight) * pullResponse;

      gravityWeight += (mood.gravity - gravityWeight) * settle;
      if (introPlaying) {
        intro = Math.max(0, intro - dt / INTRO_SECONDS);
        if (intro === 0) introPlaying = false;
      }
      // smootherstep: iki uçta da hız ve ivme sıfır; kovalamacaya dikişsiz bağlanır.
      const opening = intro * intro * intro * (intro * (intro * 6 - 15) + 10);

      if (mood.engaged) idle = false;
      const wantedAzimuth = idle && mood.gravityBody ? azimuthToward(mood.gravityBody) : 0;
      idleAzimuth += (wantedAzimuth - idleAzimuth) * (1 - Math.exp(-(idle ? 1.5 : 3.5) * dt));
      const azimuth =
        MathUtils.lerp(idleAzimuth, INTRO_AZIMUTH, opening) +
        (reducedMotion ? 0 : SWALLOW_AZIMUTH * swallowWeight);

      // Çekim alanında kamera geri açılır; yutulurken bu geri çekilme bırakılır.
      const targetZoom =
        1 + 0.35 * warp + (0.22 * speedRatio + 0.25 * pullWeight) * (1 - swallowWeight);
      zoomFactor += (targetZoom - zoomFactor) * zoom;
      const length =
        chaseLength *
        zoomFactor *
        MathUtils.lerp(1, ORBIT_PULL_BACK, orbitWeight) *
        MathUtils.lerp(1, SWALLOW_CLOSE, swallowWeight) *
        MathUtils.lerp(1, INTRO_DISTANCE, opening);
      const chaseTilt = Math.atan2(
        CAMERA.chaseHeight - LOOK_HEIGHT,
        CAMERA.chaseDistance * zoomFactor + LOOK_AHEAD,
      );
      // Eğim ve yükseliş birlikte artar; gemi ekranda aynı yerde kalır.
      const lift = INTRO_ELEVATION * opening;
      const tilt = MathUtils.lerp(chaseTilt, orbitTilt, orbitWeight) + lift;
      const elevation =
        MathUtils.lerp(chaseElevation, orbitTilt + ORBIT_SHIP_DROP, orbitWeight) + lift;
      view.copy(heading);
      if (Math.abs(azimuth) > 1e-4) {
        view.multiply(localRotation.setFromAxisAngle(Y_AXIS, azimuth));
      }

      offset
        .set(0, Math.sin(elevation) * length, Math.cos(elevation) * length)
        .applyQuaternion(view);
      camera.position.copy(ship.position).add(offset);
      nominalView.copy(offset).negate().normalize();
      const displaced = avoidSolids(camera.position);

      let pitch = -tilt;
      let roll = 0;
      if (!reducedMotion) {
        const shake =
          0.0055 * Math.max(warp, tunnel * 0.6, pullWeight * 0.45, captureWeight * 1.2);
        pitch += shake * (Math.sin(time * 47) + 0.6 * Math.sin(time * 71.3));
        roll = shake * 1.4 * Math.sin(time * 39.7 + 1.3);
      }
      camera.quaternion.copy(view);
      camera.quaternion.multiply(localRotation.setFromAxisAngle(X_AXIS, pitch));
      if (roll !== 0) camera.quaternion.multiply(localRotation.setFromAxisAngle(Z_AXIS, roll));

      if (displaced) {
        // Konum değişse de gemi ekranda aynı yerde kalsın.
        actualView.subVectors(ship.position, camera.position).normalize();
        camera.quaternion.premultiply(correction.setFromUnitVectors(nominalView, actualView));
      }

      if (mood.pullBodyId !== null) mouth = mouths.get(mood.pullBodyId);
      if (mouth && pullWeight > 0.01 && tunnel < 0.5) {
        // Bakış ağza doğru hafifçe kayar; ağız arkada kaldıkça etki söner.
        nominalView.set(0, 0, -1).applyQuaternion(camera.quaternion);
        actualView.subVectors(mouth, camera.position).normalize();
        const facing = MathUtils.clamp(nominalView.dot(actualView) + 0.2, 0, 1);
        correction.setFromUnitVectors(nominalView, actualView);
        localRotation.identity().slerp(correction, PULL_GAZE * pullWeight * facing);
        camera.quaternion.premultiply(localRotation);
      }

      const pullFov =
        (PULL_FOV * pullWeight + CAPTURE_FOV * captureWeight) *
        MathUtils.lerp(1, SWALLOW_FOV_KEEP, swallowWeight) *
        (reducedMotion ? 0.35 : 1);
      const gravityFov = reducedMotion ? 0 : GRAVITY_FOV * gravityWeight;
      const warpFov = CAMERA.fovWarp * (reducedMotion ? 0.35 : 1);
      const targetFov = baseFov + CAMERA.fovBoost * speedRatio + warpFov * warp + pullFov + gravityFov;
      fov += (targetFov - fov) * (1 - Math.exp(-ZOOM_RESPONSE * 1.6 * dt));
      if (Math.abs(fov - camera.fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }

      camera.updateMatrixWorld();
    },
  };
}
