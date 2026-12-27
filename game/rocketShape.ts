/**
 * Roketin ortak şekil verisi: yeniden kullanılabilir, kanatlı bir yörünge aracı.
 *
 * Hem yükleme ekranındaki tel kafes (three.js yüklenmeden, 2D canvas ile çizilir)
 * hem de 3D model aynı veriden üretilir; `rocketSkeleton()` iki tarafın da çizdiği
 * çizgileri verir, böylece yükleme ekranındaki iskelet oyundakiyle birebir aynıdır.
 *
 * Koordinatlar: profil ve köşeler `[yarıçap, eksen]`; eksen kuyruktan (0) buruna
 * (`length`) uzanır, motorlar eksi tarafa taşar. Kesit düzleminde açı 0 = sağ (+X),
 * π/2 = üst (+Y). 3D modelde eksen, geminin yerel ileri yönüne (−Z) hizalanır.
 */

export type ShapePoint = readonly [radius: number, axis: number];

/** Kendi ekseni çevresinde dönel, gövdeye paralel parça (motor çanı, manevra podu). */
export interface RevolvedPart {
  /** Kesit düzlemindeki merkez. */
  center: readonly [x: number, y: number];
  profile: readonly ShapePoint[];
}

/** Gövdeden ışınsal çıkan ince yüzey (kanat, kuyruk, kanard). */
export interface Surface {
  angles: readonly number[];
  thickness: number;
  /** Kök-ön köşeden başlayıp uçtan dolaşarak kök-arka köşede biter. */
  points: readonly ShapePoint[];
  /** Baştan kaç kenar hücum kenarıdır (ısıya dayanıklı kaplama). */
  leadingEdges: number;
  /** Alt yüzü ısı kalkanı karolarıyla kaplı mı. */
  heatShield: boolean;
}

const LENGTH = 24;
const BODY_RADIUS = 1.9;
/** Burun konisinin (teğet ogiv) başladığı eksen. */
const NOSE_START = 15;

function ogive(steps: readonly number[]): ShapePoint[] {
  const span = LENGTH - NOSE_START;
  const rho = (BODY_RADIUS ** 2 + span ** 2) / (2 * BODY_RADIUS);
  return steps.map((t) => {
    const d = span * t;
    return [Math.sqrt(rho * rho - d * d) + BODY_RADIUS - rho, NOSE_START + d];
  });
}

const polarXY = (angle: number, distance: number): readonly [number, number] => [
  Math.cos(angle) * distance,
  Math.sin(angle) * distance,
];
const deg = (value: number) => (value * Math.PI) / 180;

const ENGINE_BELL: readonly ShapePoint[] = [
  [0.5, -1.7],
  [0.46, -1.25],
  [0.36, -0.7],
  [0.2, -0.25],
  [0.2, 0],
];

const POD: readonly ShapePoint[] = [
  [0.44, -0.3],
  [0.66, 0.3],
  [0.72, 1.4],
  [0.66, 3],
  [0.4, 4.5],
  [0, 5.5],
];

export const ROCKET = {
  /** Kuyruktan burna uzunluk (dünya birimi). */
  length: LENGTH,
  bodyRadius: BODY_RADIUS,
  noseStart: NOSE_START,
  /** Gövde profili: kuyruk → burun ucu. */
  profile: [
    [1.7, 0],
    [1.86, 0.5],
    [BODY_RADIUS, 1.4],
    [BODY_RADIUS, 6],
    [BODY_RADIUS, 11],
    ...ogive([0, 0.16, 0.32, 0.48, 0.64, 0.78, 0.89, 0.96]),
    [0, LENGTH],
  ] as readonly ShapePoint[],
  /** Yedili motor kümesi: bir merkez + altı çevre çanı. */
  engines: [
    { center: [0, 0], profile: ENGINE_BELL },
    ...Array.from({ length: 6 }, (_, i) => ({
      center: polarXY(deg(30 + i * 60), 1.08),
      profile: ENGINE_BELL,
    })),
  ] as readonly RevolvedPart[],
  /** Kuyruktaki manevra motoru podları. */
  pods: [
    { center: polarXY(deg(27), 1.85), profile: POD },
    { center: polarXY(deg(153), 1.85), profile: POD },
  ] as readonly RevolvedPart[],
  surfaces: [
    // Çift delta ana kanat
    {
      angles: [deg(-7), deg(187)],
      thickness: 0.34,
      points: [
        [1.8, 10.8],
        [3, 6.8],
        [5.7, 2.6],
        [5.9, 1],
        [5.7, 0.3],
        [1.7, 0.7],
      ],
      leadingEdges: 2,
      heatShield: true,
    },
    // V kuyruk
    {
      angles: [deg(58), deg(122)],
      thickness: 0.24,
      points: [
        [1.75, 6.6],
        [4.7, 1.5],
        [4.8, 0.2],
        [4.5, -0.2],
        [1.7, 0.8],
      ],
      leadingEdges: 1,
      heatShield: false,
    },
    // Kanardlar
    {
      angles: [deg(6), deg(174)],
      thickness: 0.16,
      points: [
        [1.45, 19.4],
        [3.1, 17.5],
        [3.15, 16.8],
        [1.7, 16.9],
      ],
      leadingEdges: 1,
      heatShield: false,
    },
  ] as readonly Surface[],
  /** Kokpit camları: burnun üst yüzünde yan yana `count` cam. */
  windows: { axis: [19.2, 20.3], count: 4, spread: deg(112), gap: deg(5) },
  /** Tel kafeste gövdenin dilim sayısı. */
  radialSegments: 24,
} as const;

/** Gövde yarıçapı (profil üzerinde doğrusal ara değer). */
export function bodyRadiusAt(axis: number): number {
  const { profile } = ROCKET;
  for (let i = 1; i < profile.length; i++) {
    const [r0, a0] = profile[i - 1];
    const [r1, a1] = profile[i];
    if (axis <= a1) return r0 + ((r1 - r0) * (axis - a0)) / (a1 - a0);
  }
  return 0;
}

/** `[başlangıç, bitiş]` açılarıyla kokpit camları. */
export function windowPanes(): Array<readonly [number, number]> {
  const { count, spread, gap } = ROCKET.windows;
  const pane = (spread - gap * (count - 1)) / count;
  return Array.from({ length: count }, (_, i) => {
    const from = Math.PI / 2 - spread / 2 + i * (pane + gap);
    return [from, from + pane] as const;
  });
}

/** `[x, y, eksen]` */
export type SkeletonPoint = readonly [number, number, number];

/** Tel kafesin çizgi parçaları. */
export function rocketSkeleton(): Array<readonly [SkeletonPoint, SkeletonPoint]> {
  const TAU = Math.PI * 2;
  const lines: Array<readonly [SkeletonPoint, SkeletonPoint]> = [];
  const push = (points: readonly SkeletonPoint[], closed: boolean) => {
    for (let i = 0; i + 1 < points.length; i++) lines.push([points[i], points[i + 1]]);
    if (closed) lines.push([points[points.length - 1], points[0]]);
  };
  const at = (r: number, axis: number, angle: number, cx = 0, cy = 0): SkeletonPoint => [
    cx + Math.cos(angle) * r,
    cy + Math.sin(angle) * r,
    axis,
  ];

  const revolve = (part: RevolvedPart, segments: number, meridians: number) => {
    const [cx, cy] = part.center;
    for (const [r, axis] of part.profile) {
      if (r === 0) continue;
      push(
        Array.from({ length: segments }, (_, i) => at(r, axis, (i / segments) * TAU, cx, cy)),
        true,
      );
    }
    for (let i = 0; i < meridians; i++) {
      push(
        part.profile.map(([r, axis]) => at(r, axis, (i / meridians) * TAU, cx, cy)),
        false,
      );
    }
  };

  const { radialSegments, profile, engines, pods, surfaces, windows } = ROCKET;
  revolve({ center: [0, 0], profile }, radialSegments, radialSegments / 2);
  for (const engine of engines) revolve(engine, 10, 5);
  for (const pod of pods) revolve(pod, 10, 5);

  for (const { angles, thickness, points } of surfaces) {
    for (const angle of angles) {
      push(points.map(([r, axis]) => at(r, axis, angle)), true);
      for (const sign of [-1, 1]) {
        push(
          insetSurface(points).map(([r, axis]) =>
            at(r, axis, angle, -Math.sin(angle) * sign * thickness * 0.5, Math.cos(angle) * sign * thickness * 0.5),
          ),
          true,
        );
      }
    }
  }

  const [from, to] = windows.axis;
  for (const [a0, a1] of windowPanes()) {
    const r0 = bodyRadiusAt(from) + 0.02;
    const r1 = bodyRadiusAt(to) + 0.02;
    push([at(r0, from, a0), at(r0, from, a1), at(r1, to, a1), at(r1, to, a0)], true);
  }
  return lines;
}

/** Yüzeyin kalın orta bölümü: kenarlara doğru incelen pahın iç sınırı. */
export function insetSurface(points: readonly ShapePoint[]): ShapePoint[] {
  const n = points.length;
  const r = points.reduce((sum, p) => sum + p[0], 0) / n;
  const a = points.reduce((sum, p) => sum + p[1], 0) / n;
  return points.map(([pr, pa]) => [r + (pr - r) * 0.86, a + (pa - a) * 0.86]);
}
