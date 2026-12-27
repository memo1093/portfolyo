/**
 * Yetenek takımyıldızları: her grup, yakından bakılınca gerçek yıldız gibi görünen yetenek
 * yıldızları, onları bağlayan şeritler, çevrelerindeki küme yıldızları ve bulutsudan oluşur.
 * Tüm gruplar ortak çizilir: en çok 4 çizim çağrısı.
 */
import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  Vector2,
  Vector3,
} from "three";
import type { WebGLRenderer } from "three";
import { CAMERA } from "../constants";
import type { ConstellationBody } from "../types";
import {
  haloFragment,
  haloVertex,
  linkFragment,
  linkVertex,
  starFragment,
  starVertex,
  swarmFragment,
  swarmVertex,
} from "./constellations.shaders";
import type { CreateConstellations, FrameState } from "./contracts";
import { RibbonBuilder } from "./wormholes.ribbon";

/** Çekirdek yarıçapı = `star.size` × bu çarpan. */
const STAR_CORE = 0.75;
/** Korona ve kırınım çizgilerini taşıyan karenin yarı kenarı (çekirdek yarıçapı katı). */
const STAR_EXTENT = 6.5;
const LINK_HALF_WIDTH = 11;
/** Grup başına küme yıldızı. */
const SWARM_COUNT = { low: 150, medium: 300, high: 480 } as const;
/** Küme ve bulutsu yarıçapı (grup yarıçapının katı). */
const SWARM_RADIUS = 1.7;
const HALO_RADIUS = 2.1;

/** Renk sıcaklığı uçları; yıldızlar grup renginden bunlara doğru hafifçe kayar. */
const WARM = new Color(0xffb27a);
const COOL = new Color(0xbfd8ff);

const bufferSize = new Vector2();

/** 0..1 arası deterministik sözde-rastgele. */
const rand = (seed: number) => {
  const v = Math.sin(seed * 91.345 + 47.853) * 43758.5453;
  return v - Math.floor(v);
};

export const createConstellations: CreateConstellations = ({ world, quality, reducedMotion }) => {
  const groups = world.bodies.filter((b): b is ConstellationBody => b.kind === "constellation");
  const zone = world.zones.constellations;
  const zoneCenter = new Vector3(...zone.center);
  const centers = groups.map((g) => new Vector3(...g.position));

  const root = new Group();
  root.name = "constellations";
  // Köşeler bölge merkezine göredir; büyük dünya koordinatları GPU'da titremeye yol açmaz.
  root.position.copy(zoneCenter);

  const boost = new Float32Array(Math.max(1, groups.length));
  // Malzemeler aynı uniform nesnelerini paylaşır; kare başına tek yazma yeter.
  const shared = {
    uTime: { value: 0 },
    uFade: { value: 1 },
    uBoost: { value: boost },
    uBufferHeight: { value: 1 },
    uTwinkle: { value: reducedMotion ? 0.03 : 0.12 },
  };
  const defines = { GROUP_COUNT: boost.length };
  // Engine piksel oranını çalışırken düşürebilir; en küçük boyutlar gerçek tampon pikseli ister.
  const readBufferHeight = (renderer: WebGLRenderer) => {
    shared.uBufferHeight.value = renderer.getDrawingBufferSize(bufferSize).y;
  };

  const color = new Color();
  const matrix = new Matrix4();
  const point = new Vector3();

  /* ---------------------------- yetenek yıldızları --------------------------- */

  const starCount = groups.reduce((sum, g) => sum + g.stars.length, 0);
  const starGeometry = new PlaneGeometry(2, 2);
  const starData = new Float32Array(starCount * 2);
  const starMaterial = new ShaderMaterial({
    vertexShader: starVertex,
    fragmentShader: starFragment,
    defines: {
      ...defines,
      STAR_EXTENT: STAR_EXTENT.toFixed(2),
      NOISE_OCTAVES: quality.tier === "low" ? 1 : 2,
    },
    uniforms: shared,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
  const stars = new InstancedMesh(starGeometry, starMaterial, starCount);

  const ribbons = new RibbonBuilder();
  const swarmPerGroup = SWARM_COUNT[quality.tier];
  const swarmPos: number[] = [];
  const swarmColor: number[] = [];
  const swarmData: number[] = [];

  let starIndex = 0;
  groups.forEach((group, gi) => {
    const groupColor = new Color(group.color);
    const local = group.stars.map((star) => new Vector3(...star.position).sub(zoneCenter));

    group.stars.forEach((star, i) => {
      const phase = (i * 0.618034 + gi * 0.37) % 1;
      const radius = star.size * STAR_CORE;
      stars.setMatrixAt(starIndex, matrix.makeScale(radius, radius, radius).setPosition(local[i]));
      const temperature = rand(gi * 40 + i) * 2 - 1;
      color.copy(groupColor).lerp(temperature > 0 ? WARM : COOL, Math.abs(temperature) * 0.38);
      stars.setColorAt(starIndex, color);
      starData[starIndex * 2] = gi;
      starData[starIndex * 2 + 1] = phase;
      starIndex++;
    });

    group.links.forEach(([from, to], li) => {
      const length = Math.max(1, local[from].distanceTo(local[to]));
      ribbons.polyline([local[from], local[to]], {
        color: groupColor,
        halfWidth: LINK_HALF_WIDTH,
        kind: gi,
        alongStart: li / group.links.length,
        alongScale: 1 / (length * group.links.length),
      });
    });

    // Küme: merkeze doğru sıklaşan, bakış yönünde biraz basık bir yıldız bulutu.
    const center = new Vector3().subVectors(centers[gi], zoneCenter);
    const depthAxis = center.clone().normalize();
    for (let i = 0; i < swarmPerGroup; i++) {
      const seed = gi * 5000 + i * 4;
      const cos = rand(seed) * 2 - 1;
      const sin = Math.sqrt(1 - cos * cos);
      const angle = rand(seed + 1) * Math.PI * 2;
      const distance = Math.pow(rand(seed + 2), 0.75) * group.radius * SWARM_RADIUS;
      point.set(Math.cos(angle) * sin, cos, Math.sin(angle) * sin).multiplyScalar(distance);
      point.addScaledVector(depthAxis, -point.dot(depthAxis) * 0.45).add(center);
      swarmPos.push(point.x, point.y, point.z);
      const pick = rand(seed + 3);
      color.copy(groupColor).lerp(pick > 0.8 ? WARM : COOL, pick > 0.8 ? 0.45 : pick * 0.6);
      swarmColor.push(color.r, color.g, color.b);
      // Çoğu küçük, birkaçı belirgin.
      swarmData.push(gi, 7 + Math.pow(rand(seed + 1.5), 4) * 34, rand(seed + 2.5));
    }
  });
  starGeometry.setAttribute("aStar", new InstancedBufferAttribute(starData, 2));
  // Köşeler shader'da büyütülüp kameraya döndürülür; CPU sınır küresi geçerli değildir.
  stars.frustumCulled = false;
  stars.onBeforeRender = readBufferHeight;

  const linkGeometry = ribbons.build();
  const linkMaterial = new ShaderMaterial({
    vertexShader: linkVertex,
    fragmentShader: linkFragment,
    defines,
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
  });
  const links = new Mesh(linkGeometry, linkMaterial);
  links.onBeforeRender = readBufferHeight;

  const swarmGeometry = new BufferGeometry();
  swarmGeometry.setAttribute("position", new Float32BufferAttribute(swarmPos, 3));
  swarmGeometry.setAttribute("aColor", new Float32BufferAttribute(swarmColor, 3));
  swarmGeometry.setAttribute("aSwarm", new Float32BufferAttribute(swarmData, 3));
  const swarmMaterial = new ShaderMaterial({
    vertexShader: swarmVertex,
    fragmentShader: swarmFragment,
    defines,
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const swarm = new Points(swarmGeometry, swarmMaterial);
  swarm.onBeforeRender = readBufferHeight;

  // Negatif sıra: gemi alevi ve tünel gibi yakın saydamlardan önce çizilir. Yetenek yıldızları
  // sonda: opak çekirdekleri şerit uçlarını ve arkadaki küme yıldızlarını örter.
  swarm.renderOrder = -3;
  links.renderOrder = -2;
  stars.renderOrder = -1;
  root.add(swarm, links, stars);

  /* --------------------------------- bulutsu --------------------------------- */

  let disposeHalo: (() => void) | null = null;
  if (quality.tier !== "low" && groups.length > 0) {
    const geometry = new PlaneGeometry(2, 2);
    const material = new ShaderMaterial({
      vertexShader: haloVertex,
      fragmentShader: haloFragment,
      defines: { ...defines, NOISE_OCTAVES: MathUtils.clamp(Math.round(quality.noiseOctaves), 1, 3) },
      uniforms: shared,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    const halo = new InstancedMesh(geometry, material, groups.length);
    groups.forEach((group, i) => {
      // Merkezden dışa doğru: bulutsu yıldızların arkasında kalır.
      point.subVectors(centers[i], zoneCenter);
      point.multiplyScalar(1 + (group.radius * 0.5) / Math.max(1, point.length()));
      const radius = group.radius * HALO_RADIUS;
      halo.setMatrixAt(i, matrix.makeScale(radius, radius, radius).setPosition(point));
      halo.setColorAt(i, color.setHex(group.color));
    });
    halo.frustumCulled = false;
    halo.renderOrder = -4;
    root.add(halo);
    disposeHalo = () => {
      halo.dispose();
      geometry.dispose();
      material.dispose();
    };
  }

  /* ------------------------------- güncelleme -------------------------------- */

  const fadeEnd = CAMERA.far * 0.95;
  const fadeStart = Math.min(zone.radius * 1.6, fadeEnd - 1);

  function update(frame: FrameState) {
    // Uzaklıkla sönme, uzak kırpma düzleminde aniden kaybolmayı önler.
    const zoneDistance = frame.shipPosition.distanceTo(zoneCenter);
    const fade = 1 - MathUtils.smoothstep(zoneDistance, fadeStart, fadeEnd);
    root.visible = groups.length > 0 && fade > 0.001 && frame.tunnel < 0.98;
    if (!root.visible) return;

    let nearest = -1;
    let nearestDistance = Infinity;
    for (let i = 0; i < centers.length; i++) {
      const d = frame.shipPosition.distanceTo(centers[i]);
      if (d < nearestDistance) {
        nearestDistance = d;
        nearest = i;
      }
    }
    for (let i = 0; i < centers.length; i++) {
      const target =
        i !== nearest || frame.zone !== "constellations"
          ? 0
          : nearestDistance < groups[i].orbitRadius
            ? 1
            : 0.4;
      boost[i] = MathUtils.damp(boost[i], target, 3, frame.dt);
    }

    shared.uTime.value = reducedMotion ? frame.time * 0.4 : frame.time;
    shared.uFade.value = fade;
  }

  return {
    object: root,
    update,
    dispose() {
      stars.dispose();
      starGeometry.dispose();
      starMaterial.dispose();
      linkGeometry.dispose();
      linkMaterial.dispose();
      swarmGeometry.dispose();
      swarmMaterial.dispose();
      disposeHalo?.();
    },
  };
};
