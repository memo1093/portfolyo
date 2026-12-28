import { Matrix4, Vector3 } from "three";
import type { Vec3, ZoneId } from "../types";
import { zoneIds } from "../types";
import type { CreateLabels, FrameState } from "./contracts";

/** Menzilin son bu oranında etiket yavaşça belirir. */
const FADE_BAND = 0.15;
/** Etiket ile gövdenin üst kenarı arasındaki boşluk (px). */
const GAP = 10;
/** Tüm katmanın ışık hızı / solucan deliğinde solma süresi (sn). */
const LAYER_FADE = 0.25;
/** Gizlenmiş etiket, ancak bu kadar fazladan boşluk açılınca geri gelir (px). */
const OVERLAP_HYSTERESIS = 8;
const SM = 640;
/** Üst HUD şeridi (px); etiketler bunun altında kalır. */
const TOP_INSET = 64;
/** Gövdenin tepesi ekrana sığmadığında isim, gövdenin üstüne binmesin diye bu payda söner (px). */
const LIMB_FADE = 48;
/** Gövdenin çevresindeki ışıma/halka payı; etiket görünen kenarın üstünde kalır. */
const HALO = { sun: 1.25, wormhole: 1.3, planet: 1.05, archive: 1.05, beacon: 1.2, constellation: 1 };

/** Çakışmada öncelik: küçük önce yerleşir. Aynı sınıfta yakın olan kazanır. */
const PRIORITY = { target: -1, body: 0, marker: 1e5, star: 2e5, waypoint: 3e5 } as const;

const TEXT_SHADOW = "0 0 6px rgba(4,5,13,0.95), 0 1px 2px rgba(4,5,13,0.9)";

interface Label {
  kind: "body" | "marker" | "star" | "waypoint";
  id: string;
  zone: ZoneId;
  element: HTMLElement;
  position: Vector3;
  /** Etiketin üstüne oturacağı görsel yarıçap. */
  radius: number;
  range: number;
  /** Opak gövde: isim üstüne binmez, arkasındaki isimler görünmez. */
  opaque: boolean;
  /** Menzil bu noktaya göre ölçülür (yıldızlarda takımyıldızı merkezi). */
  rangeCenter: Vector3;
  /** Tahminî kutu; döngüde yerleşim okunmasın diye metin uzunluğundan hesaplanır. */
  width: number;
  height: number;
  /* Kare durumu */
  x: number;
  y: number;
  priority: number;
  goal: number;
  opacity: number;
  covered: boolean;
  /* DOM'a son yazılanlar */
  shown: boolean;
  drawnX: number;
  drawnY: number;
  drawnOpacity: number;
}

interface Waypoint {
  label: Label;
  arrow: HTMLElement;
  diamond: HTMLElement;
  distance: HTMLElement;
  clamped: boolean | null;
  angle: number;
  shownDistance: number;
  highlighted: boolean | null;
}

const viewProjection = new Matrix4();
const toLabel = new Vector3();
const toOccluder = new Vector3();

const toVector = (v: Vec3) => new Vector3(v[0], v[1], v[2]);

function el(tag: "div" | "span", className: string, text?: string) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export const createLabels: CreateLabels = ({ container, world, content, store }) => {
  const layer = el("div", "pointer-events-none absolute inset-0 overflow-hidden select-none");
  layer.setAttribute("aria-hidden", "true");
  layer.style.contain = "strict";
  layer.style.textShadow = TEXT_SHADOW;

  const numberFormat = new Intl.NumberFormat(content.lang);
  const labels: Label[] = [];

  function addLabel(
    base: Pick<Label, "kind" | "id" | "zone" | "element" | "position" | "radius" | "range"> & {
      rangeCenter?: Vector3;
      opaque?: boolean;
      width: number;
      height: number;
    },
  ): Label {
    const label: Label = {
      ...base,
      rangeCenter: base.rangeCenter ?? base.position,
      opaque: base.opaque ?? false,
      x: 0,
      y: 0,
      priority: 0,
      goal: 0,
      opacity: 0,
      covered: false,
      shown: false,
      drawnX: NaN,
      drawnY: NaN,
      drawnOpacity: NaN,
    };
    label.element.style.display = "none";
    layer.appendChild(label.element);
    labels.push(label);
    return label;
  }

  const anchorTop =
    "absolute top-0 left-0 flex w-max -translate-x-1/2 -translate-y-full flex-col items-center text-center whitespace-nowrap will-change-transform";

  for (const body of world.bodies) {
    const element = el("div", anchorTop);
    element.append(
      el(
        "span",
        "max-w-36 truncate font-display text-[13px] leading-tight font-semibold text-ink gsm:max-w-64 gsm:text-sm",
        body.name,
      ),
    );
    if (body.subtitle) {
      element.append(
        el(
          "span",
          "mt-0.5 max-w-36 truncate font-mono text-[10px] leading-tight tracking-[0.14em] text-muted uppercase gsm:max-w-64",
          body.subtitle,
        ),
      );
    }
    const position = toVector(body.position);
    addLabel({
      kind: "body",
      id: body.id,
      zone: body.zone,
      element,
      position,
      radius: body.radius * HALO[body.kind],
      opaque: body.kind !== "constellation",
      range: body.labelRange,
      width: Math.max(body.name.length * 7.8, (body.subtitle?.length ?? 0) * 7.5),
      height: body.subtitle ? 32 : 18,
    });

    if (body.kind !== "constellation") continue;
    for (const star of body.stars) {
      addLabel({
        kind: "star",
        id: star.id,
        zone: body.zone,
        element: el(
          "div",
          `${anchorTop} max-w-32 font-mono text-[11px] leading-tight text-ink/85`,
          star.name,
        ),
        position: toVector(star.position),
        radius: star.size,
        range: body.starLabelRange,
        rangeCenter: position,
        width: star.name.length * 6.8,
        height: 14,
      });
    }
  }

  for (const marker of world.markers) {
    addLabel({
      kind: "marker",
      id: marker.id,
      zone: marker.zone,
      element: el(
        "div",
        `${anchorTop} font-mono text-xs leading-tight tracking-[0.2em] text-aurora uppercase`,
        marker.name,
      ),
      position: toVector(marker.position),
      radius: 0,
      range: marker.labelRange,
      width: marker.name.length * 9.8,
      height: 15,
    });
  }

  const waypoints: Waypoint[] = zoneIds.map((id) => {
    const zone = world.zones[id];
    const element = el(
      "div",
      "group absolute top-0 left-0 flex w-max -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 text-center whitespace-nowrap text-muted will-change-transform data-[target=true]:text-neon",
    );
    const diamond = el("span", "my-0.5 size-2 rotate-45 border border-current");
    // Yukarı bakan üçgen; ekran dışındaki hedefin yönüne döndürülür.
    const arrow = el("span", "h-2.5 w-3 bg-current [clip-path:polygon(50%_0,100%_100%,0_100%)]");
    arrow.style.display = "none";
    const distance = el("span", "font-mono text-[10px] leading-none tabular-nums opacity-80");
    element.append(
      diamond,
      arrow,
      el(
        "span",
        "max-w-32 truncate font-mono text-[10px] leading-tight tracking-[0.18em] uppercase group-data-[target=true]:font-semibold gsm:max-w-56",
        zone.name,
      ),
      distance,
    );
    const position = toVector(zone.center);
    const label = addLabel({
      kind: "waypoint",
      id,
      zone: id,
      element,
      position,
      radius: 0,
      range: Infinity,
      width: Math.max(56, zone.name.length * 8),
      height: 44,
    });
    return {
      label,
      arrow,
      diamond,
      distance,
      clamped: null,
      angle: NaN,
      shownDistance: NaN,
      highlighted: null,
    };
  });

  /** Arkasını kapatan gövdeler. */
  const occluders = world.bodies
    .filter((body) => body.solid)
    .map((body) => ({
      id: body.id,
      zone: body.zone,
      center: toVector(body.position),
      radiusSq: (body.radius * 0.96) ** 2,
    }));

  container.appendChild(layer);

  /** Bu karede görünebilecek etiketler; önceliğe göre sıralı, dizi yeniden kullanılır. */
  const active: Label[] = labels.slice();
  let activeCount = 0;
  let layerOpacity = 0;
  let drawnLayerOpacity = NaN;

  function hide(label: Label) {
    label.opacity = 0;
    label.covered = false;
    if (!label.shown) return;
    label.shown = false;
    label.element.style.display = "none";
  }

  /** Öncelik sırasını koruyarak ekler (n küçük; bellek ayırmayan ekleme sıralaması). */
  function activate(label: Label) {
    let i = activeCount++;
    while (i > 0 && active[i - 1].priority > label.priority) {
      active[i] = active[i - 1];
      i--;
    }
    active[i] = label;
  }

  /** Gövdeler artık ekranı doldurabiliyor: arkada kalan gezegenin adı öndekinin üstüne yazılmaz. */
  function isOccluded(label: Label, eye: Vector3) {
    toLabel.subVectors(label.position, eye);
    const lengthSq = toLabel.lengthSq();
    for (const occluder of occluders) {
      if (occluder.zone !== label.zone || occluder.id === label.id) continue;
      toOccluder.subVectors(occluder.center, eye);
      const along = toOccluder.dot(toLabel) / lengthSq;
      if (along <= 0 || along >= 1) continue;
      if (toOccluder.addScaledVector(toLabel, -along).lengthSq() < occluder.radiusSq) return true;
    }
    return false;
  }

  function placeAnchored(label: Label, frame: FrameState, focal: number, orbitId: string | null) {
    const rangeDist = frame.shipPosition.distanceTo(label.rangeCenter);
    if (label.zone !== frame.zone || rangeDist >= label.range) return hide(label);

    const { x, y, z } = label.position;
    const e = viewProjection.elements;
    const w = e[3] * x + e[7] * y + e[11] * z + e[15];
    if (w <= 1) return hide(label);

    const halfW = frame.viewportWidth / 2;
    const halfH = frame.viewportHeight / 2;
    const sx = halfW + ((e[0] * x + e[4] * y + e[8] * z + e[12]) / w) * halfW;
    const sy = halfH - ((e[1] * x + e[5] * y + e[9] * z + e[13]) / w) * halfH;
    if (
      sx < -80 ||
      sx > frame.viewportWidth + 80 ||
      sy < -40 ||
      sy > frame.viewportHeight + halfH
    ) {
      return hide(label);
    }

    // Yakındaki kürenin görünen kenarı r/w'den geniştir (teğet koni): w yerine √(w² − r²).
    const r = label.radius;
    const limb = sy - (r * focal) / Math.sqrt(Math.max(w * w - r * r, r * r * 0.1, 1)) - GAP;
    // Etiket ekrandan taşmasın: üst kenara yaslanır.
    const top = Math.min(sy, TOP_INSET + label.height);
    label.x = sx;
    label.y = Math.max(limb, top);
    let goal = Math.min(1, (label.range - rangeDist) / (label.range * FADE_BAND));
    if (label.opaque) goal *= Math.max(0, 1 - Math.max(0, top - limb) / LIMB_FADE);
    if (label.id === orbitId || isOccluded(label, frame.camera.position)) goal = 0;
    label.goal = goal;
    label.priority = PRIORITY[label.kind] + frame.shipPosition.distanceTo(label.position);
    activate(label);
  }

  function placeWaypoint(waypoint: Waypoint, frame: FrameState, targetId: ZoneId | null) {
    const { label } = waypoint;
    if (label.zone === frame.zone) return hide(label);

    const { x, y, z } = label.position;
    const e = viewProjection.elements;
    const w = e[3] * x + e[7] * y + e[11] * z + e[15];
    const halfW = frame.viewportWidth / 2;
    const halfH = frame.viewportHeight / 2;
    let dx = (e[0] * x + e[4] * y + e[8] * z + e[12]) * halfW;
    let dy = -(e[1] * x + e[5] * y + e[9] * z + e[13]) * halfH;

    const boxWidth = Math.min(label.width, frame.viewportWidth < SM ? 128 : 224);
    const limitX = Math.max(10, halfW - boxWidth / 2 - 12);
    const limitTop = Math.max(10, halfH - 92);
    // Alt bölümde HUD / dokunmatik kontroller var. Dokunmatikte düğme sütunu daha yüksektir:
    // etiket, roketin hemen altı ile düğmelerin üstü arasındaki boş şeride oturur.
    const reserved = store.get().touch
      ? Math.min(272, Math.max(96, halfH * 0.645))
      : Math.min(200, Math.max(96, halfH * 0.48));
    const limitBottom = Math.max(10, halfH - reserved);

    let clamped = true;
    if (w > 1) {
      dx /= w;
      dy /= w;
      clamped = Math.abs(dx) > limitX || dy < -limitTop || dy > limitBottom;
    }
    if (clamped) {
      // Kameranın arkasında w < 0'dır; bölünmemiş kırpma koordinatları doğru dönüş yönünü verir.
      if (Math.abs(dx) + Math.abs(dy) < 1e-3) dy = 1;
      const scale = Math.min(
        limitX / Math.max(Math.abs(dx), 1e-6),
        (dy < 0 ? limitTop : limitBottom) / Math.max(Math.abs(dy), 1e-6),
      );
      dx *= scale;
      dy *= scale;
      const angle = Math.round((Math.atan2(dy, dx) * 180) / Math.PI + 90);
      if (angle !== waypoint.angle) {
        waypoint.angle = angle;
        waypoint.arrow.style.transform = `rotate(${angle}deg)`;
      }
    }
    if (clamped !== waypoint.clamped) {
      waypoint.clamped = clamped;
      waypoint.arrow.style.display = clamped ? "" : "none";
      waypoint.diamond.style.display = clamped ? "none" : "";
    }

    const highlighted = label.zone === targetId;
    if (highlighted !== waypoint.highlighted) {
      waypoint.highlighted = highlighted;
      waypoint.label.element.dataset.target = String(highlighted);
    }

    // Bölgeler arası ≈70.000–117.000 birim; ince basamak yalnızca titreyen rakam olurdu.
    const distance = Math.round(frame.shipPosition.distanceTo(label.position) / 500) * 500;
    if (distance !== waypoint.shownDistance) {
      waypoint.shownDistance = distance;
      waypoint.distance.textContent = numberFormat.format(distance);
    }

    label.x = halfW + dx;
    label.y = halfH + dy;
    label.goal = highlighted ? 1 : 0.7;
    label.priority = highlighted ? PRIORITY.target : PRIORITY.waypoint;
    activate(label);
  }

  /** Öncelikli bir etiketin üstüne binenleri gizler; dar ekranda isimler okunur kalır. */
  function resolveOverlaps(maxWidth: number) {
    for (let i = 0; i < activeCount; i++) {
      const a = active[i];
      const margin = a.covered ? OVERLAP_HYSTERESIS : 0;
      const aw = Math.min(a.width, maxWidth);
      const ay = a.kind === "waypoint" ? a.y : a.y - a.height / 2;
      a.covered = false;
      for (let j = 0; j < i; j++) {
        const b = active[j];
        if (b.covered || b.goal === 0) continue;
        const by = b.kind === "waypoint" ? b.y : b.y - b.height / 2;
        if (
          Math.abs(a.x - b.x) < (aw + Math.min(b.width, maxWidth)) / 2 + 4 + margin &&
          Math.abs(ay - by) < (a.height + b.height) / 2 + 2 + margin
        ) {
          a.covered = true;
          break;
        }
      }
    }
  }

  function draw(label: Label, blend: number) {
    const goal = label.covered ? 0 : label.goal;
    label.opacity += (goal - label.opacity) * blend;
    if (Math.abs(goal - label.opacity) < 0.02) label.opacity = goal;

    const { element } = label;
    if (label.opacity < 0.02) {
      if (label.shown) {
        label.shown = false;
        element.style.display = "none";
      }
      return;
    }
    if (!label.shown) {
      label.shown = true;
      element.style.display = "";
    }
    // NaN karşılaştırması ilk karede yazmayı garanti etmek için ters kurulur.
    if (!(Math.abs(label.x - label.drawnX) <= 0.5 && Math.abs(label.y - label.drawnY) <= 0.5)) {
      label.drawnX = label.x;
      label.drawnY = label.y;
      element.style.transform = `translate3d(${label.x.toFixed(1)}px,${label.y.toFixed(1)}px,0)`;
    }
    if (
      !(Math.abs(label.opacity - label.drawnOpacity) <= 0.02) ||
      (label.opacity === goal && label.drawnOpacity !== goal)
    ) {
      label.drawnOpacity = label.opacity;
      element.style.opacity = label.opacity.toFixed(2);
    }
  }

  return {
    update(frame) {
      const layerStep = frame.dt / LAYER_FADE;
      layerOpacity =
        frame.mode === "flight"
          ? Math.min(1, layerOpacity + layerStep)
          : Math.max(0, layerOpacity - layerStep);
      if (layerOpacity !== drawnLayerOpacity) {
        drawnLayerOpacity = layerOpacity;
        layer.style.opacity = layerOpacity.toFixed(2);
        layer.style.display = layerOpacity === 0 ? "none" : "";
      }
      if (layerOpacity === 0) return;

      // Etiketler render'dan önce güncellenir; kameranın görünüm matrisi bu kareye ait olmalı.
      const { camera } = frame;
      camera.updateMatrixWorld();
      viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      const focal = camera.projectionMatrix.elements[5] * (frame.viewportHeight / 2);
      const { orbitBodyId, warpTarget } = store.get();

      activeCount = 0;
      for (const label of labels) {
        if (label.kind !== "waypoint") placeAnchored(label, frame, focal, orbitBodyId);
      }
      for (const waypoint of waypoints) placeWaypoint(waypoint, frame, warpTarget);

      resolveOverlaps(frame.viewportWidth < SM ? 144 : 256);
      const blend = 1 - Math.exp(-frame.dt * 10);
      for (let i = 0; i < activeCount; i++) draw(active[i], blend);
    },

    dispose() {
      layer.remove();
    },
  };
};
