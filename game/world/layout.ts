/**
 * Dünya yerleşimi: içerikten (GameContent) deterministik, saf veri üretir.
 * three.js'e bağımlı değildir; motor modülleri görselleri bu veriden kurar.
 *
 * Bölgeler:
 *  - solar          → güneş (profil) + proje gezegenleri + arşiv (eğitim) + iletişim istasyonu
 *  - constellations → yetenek grupları; oyuncu merkeze varır, takımyıldızları çevresini sarar
 *  - wormholes      → deneyim; zaman çizgisi boyunca yıl durakları ve şirket ağızları
 */
import { constellationLayout } from "@/lib/constellation";
import { COLORS, CONSTELLATION_COLORS, GRAVITY, PLANET_COLORS, WORMHOLE_COLORS } from "../constants";
import type {
  BodyDef,
  ConstellationBody,
  GameContent,
  MarkerDef,
  StarDef,
  StationDef,
  Vec3,
  WorldDef,
  WormholeBody,
  ZoneDef,
  ZoneId,
} from "../types";
import { zoneIds } from "../types";

/* ------------------------------ vektör yardımcıları ------------------------------ */

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: Vec3): Vec3 => scale(a, 1 / (len(a) || 1));
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, scale(sub(b, a), t));

/** 0..1 arası deterministik sözde-rastgele. */
const rand = (seed: number) => {
  const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

export const distance = (a: Vec3, b: Vec3) => len(sub(a, b));

/* --------------------------------- bölge merkezleri -------------------------------- */

const SOLAR_CENTER: Vec3 = [0, 0, 0];
// Bölgeler, en büyüğünün yumuşak sınırının (yarıçap × BOUNDS.softFactor) iki katından uzak
// olmalı: `nearestZone` orta noktada bölge değiştirir.
const CONSTELLATION_CENTER: Vec3 = [-90000, 14400, -54000];
const WORMHOLE_CENTER: Vec3 = [84000, -10800, -66000];

/* ---------------------------------- güneş sistemi ---------------------------------- */

const SUN_RADIUS = 1900;
const PLANET_ORBITS = [6000, 8600, 11200, 14000, 17000, 20000];
const PLANET_RADII = [660, 900, 750, 1050, 700, 840];
const ARCHIVE_ORBIT = 23000;
const ARCHIVE_RADIUS = 730;

/**
 * Yerçekimi alanı. Yüzey ivmesi, gövdenin `radius * GRAVITY.referenceFactor` uzağında
 * dairesel yörünge hızı `speed` olacak biçimde seçilir (v² = g·R²/d): böylece seyir hızında
 * motora dokunmadan yörüngede kalınır, Shift ile hızlanınca alandan kurtulunur.
 */
function gravityOf(radius: number, speed: number = GRAVITY.referenceSpeed) {
  return {
    gravityRadius: radius * GRAVITY.rangeFactor,
    surfaceGravity: (GRAVITY.referenceFactor * speed * speed) / radius,
  };
}
const NO_GRAVITY = { gravityRadius: 0, surfaceGravity: 0 };
const GOLDEN_ANGLE = 2.399963;

function orbitPosition(orbit: number, angle: number, y: number): Vec3 {
  return [Math.cos(angle) * orbit, y, Math.sin(angle) * orbit];
}

function buildSolar(content: GameContent): { bodies: BodyDef[]; start: WorldDef["start"] } {
  const s = content.strings;
  const bodies: BodyDef[] = [];

  bodies.push({
    kind: "sun",
    id: "sun",
    zone: "solar",
    position: SOLAR_CENTER,
    radius: SUN_RADIUS,
    orbitRadius: SUN_RADIUS * 2.3,
    ...gravityOf(SUN_RADIUS, GRAVITY.sunReferenceSpeed),
    labelRange: 70000,
    name: content.profile.name,
    subtitle: content.profile.role,
    solid: true,
    color: COLORS.sun,
    detail: {
      eyebrow: s.bodies.sunEyebrow,
      title: content.profile.name,
      subtitle: `${content.profile.role} · ${content.profile.years}`,
      body: content.profile.tagline,
      links: [
        {
          label: content.contact.cv.label,
          href: content.contact.cv.href,
          download: content.contact.cv.fileName,
        },
      ],
    },
  });

  content.projects.forEach((project, i) => {
    const orbit = PLANET_ORBITS[i % PLANET_ORBITS.length] + Math.floor(i / PLANET_ORBITS.length) * 19000;
    const radius = PLANET_RADII[i % PLANET_RADII.length];
    const angle = 0.6 + i * GOLDEN_ANGLE;
    bodies.push({
      kind: "planet",
      id: `planet-${project.id}`,
      zone: "solar",
      position: orbitPosition(orbit, angle, Math.sin(i * 1.7 + 0.4) * 660),
      radius,
      // Halkalı gezegenlerde halkanın dışına kadar "yörünge" sayılır.
      orbitRadius: radius * 2.7 + 260,
      ...gravityOf(radius),
      labelRange: 42000,
      name: project.title,
      subtitle: project.company,
      solid: true,
      color: PLANET_COLORS[project.planet],
      variant: project.planet,
      ring: project.ring,
      seed: rand(i + 1),
      orbitDistance: orbit,
      detail: {
        eyebrow: s.bodies.projectEyebrow,
        title: project.title,
        subtitle: project.company,
        body: project.description,
        tags: project.tech,
      },
    });
  });

  const edu = content.education;
  bodies.push({
    kind: "archive",
    id: "archive",
    zone: "solar",
    position: orbitPosition(ARCHIVE_ORBIT, 4.05, -980),
    radius: ARCHIVE_RADIUS,
    orbitRadius: ARCHIVE_RADIUS * 2.7 + 260,
    ...gravityOf(ARCHIVE_RADIUS),
    labelRange: 42000,
    name: s.bodies.archiveName,
    subtitle: edu.school,
    solid: true,
    color: 0xb9a48c,
    seed: 0.37,
    orbitDistance: ARCHIVE_ORBIT,
    detail: {
      eyebrow: s.bodies.archiveEyebrow,
      title: edu.school,
      subtitle: `${edu.degree} · ${edu.field} · ${edu.years}`,
      listTitle: edu.certsTitle,
      bullets: edu.certs.map((c) => (c.meta ? `${c.title} — ${c.meta}` : c.title)),
    },
  });

  const contact = content.contact;
  bodies.push({
    kind: "beacon",
    id: "beacon",
    zone: "solar",
    position: [-3700, 4000, 7200],
    radius: 200,
    orbitRadius: 1050,
    ...NO_GRAVITY,
    labelRange: 42000,
    name: s.bodies.beaconName,
    solid: true,
    color: COLORS.neon,
    detail: {
      eyebrow: s.bodies.beaconEyebrow,
      title: contact.title,
      body: contact.subtitle,
      links: [
        { label: `${contact.emailCta} · ${contact.email}`, href: `mailto:${contact.email}` },
        ...contact.links,
        { label: contact.cv.label, href: contact.cv.href, download: contact.cv.fileName },
      ],
    },
  });

  // İlk giriş: ilk proje gezegeninin çekim alanı içinde, güneşe bakan yanında. Yön teğetten
  // biraz gezegene dönüktür: hem gezegen (solda) hem güneş (sağda) kadraja girer, hem de
  // seyir hızında dokunulmayan gemi gezegenin çevresinde kapalı bir yörüngeye oturur.
  const first = bodies.find((b) => b.kind === "planet") ?? bodies[0];
  const outward = norm([first.position[0], 0, first.position[2]]);
  const tangent = cross([0, 1, 0], outward);
  const onOrbit = (angle: number): Vec3 =>
    add(scale(tangent, Math.cos(angle)), scale(outward, -Math.sin(angle)));
  const startAngle = 0.35;
  const startRadius = first.radius * 1.8;
  const startPos = add(first.position, scale(onOrbit(startAngle), startRadius));
  const ahead = add(startPos, scale(onOrbit(startAngle + Math.PI / 2), startRadius));
  const start: WorldDef["start"] = {
    zone: "solar",
    position: startPos,
    lookAt: lerp(ahead, first.position, 0.17),
  };

  return { bodies, start };
}

/* --------------------------------- takımyıldızları --------------------------------- */

const CONSTELLATION_RING = 6400;
const STAR_SPACING_X = 640;
const STAR_SPACING_Y = 820;

function buildConstellations(content: GameContent): ConstellationBody[] {
  const s = content.strings;
  const count = content.skills.length;

  return content.skills.map((group, gi) => {
    // Takımyıldızları merkezin çevresinde bir halkaya dizilir ve merkeze bakar.
    const angle = (gi / count) * Math.PI * 2 - Math.PI / 2;
    const center = add(CONSTELLATION_CENTER, [
      Math.cos(angle) * CONSTELLATION_RING,
      (gi % 2 === 0 ? 1 : -1) * 950,
      Math.sin(angle) * CONSTELLATION_RING,
    ]);
    const normal = norm(sub(CONSTELLATION_CENTER, center)); // merkeze bakan yüz
    const right = norm(cross([0, 1, 0], normal));
    const up = cross(normal, right);

    const rows = Math.ceil(group.items.length / group.cols);
    const width = group.cols * STAR_SPACING_X;
    const height = rows * STAR_SPACING_Y;
    const points = constellationLayout(group.items.length, group.cols, gi * 31);

    const stars: StarDef[] = group.items.map((name, i) => {
      const p = points[i];
      const lx = ((p.x - 50) / 100) * width;
      const ly = ((50 - p.y) / 100) * height;
      const lz = (rand(gi * 100 + i) - 0.5) * 460;
      return {
        id: `star-${group.id}-${i}`,
        name,
        position: add(center, add(scale(right, lx), add(scale(up, ly), scale(normal, lz)))),
        size: 64 + rand(gi * 50 + i * 7) * 44,
      };
    });

    const extent = Math.max(width, height) / 2;
    return {
      kind: "constellation",
      id: `constellation-${group.id}`,
      groupId: group.id,
      zone: "constellations",
      position: center,
      radius: extent,
      orbitRadius: extent + 1600,
      ...NO_GRAVITY,
      labelRange: 28000,
      starLabelRange: extent + 4200,
      name: group.title,
      subtitle: group.caption,
      solid: false,
      color: CONSTELLATION_COLORS[gi % CONSTELLATION_COLORS.length],
      stars,
      links: stars.slice(1).map((_, i): [number, number] => [i, i + 1]),
      detail: {
        eyebrow: s.bodies.constellationEyebrow,
        title: group.title,
        subtitle: group.caption,
        tags: group.items,
      },
    };
  });
}

/* --------------------------------- solucan delikleri -------------------------------- */

const STATION_SPACING = 7200;
const LANE_RADIUS = 1700;
const MOUTH_RADIUS = 440;
/** Aynı duraktaki komşu ağızların çekim alanları örtüşmemeli (aralarında ≈ LANE_RADIUS × √3). */
const PULL_RADIUS = MOUTH_RADIUS * 3.1;
const TIME_AXIS: Vec3 = [1, 0, 0];

const yearOf = (ym: string) => Number(ym.slice(0, 4));
const monthsOf = (ym: string) => yearOf(ym) * 12 + (Number(ym.slice(5, 7)) - 1);

function buildWormholes(
  content: GameContent,
  now: Date,
): { bodies: WormholeBody[]; stations: StationDef[]; markers: MarkerDef[] } {
  const s = content.strings;
  const nowYear = now.getFullYear();
  const nowMonths = nowYear * 12 + now.getMonth();

  const spans = content.experience.map((exp) => {
    const startYear = yearOf(exp.start);
    const endYear = exp.end ? yearOf(exp.end) : nowYear;
    const months = (exp.end ? monthsOf(exp.end) : nowMonths) - monthsOf(exp.start);
    return { exp, startYear, endYear, years: Math.max(1, Math.round(months / 12)) };
  });

  const hasOngoing = content.experience.some((exp) => exp.end === null);
  const allYears = [...new Set(spans.flatMap((x) => [x.startYear, x.endYear]))].sort(
    (a, b) => a - b,
  );

  // Son biten deneyim ile "bugün" arasında başka bir durak (yeni bir başlangıç) yoksa ikisi
  // tek durakta birleşir. Yoksa takvim yılı değiştiği gün süren işler tek başına yeni bir
  // durağa kayar ve en uzun deneyim artık zaman çizgisinin sonundan çıkmaz olurdu.
  const lastFinished = Math.max(
    -Infinity,
    ...content.experience.filter((exp) => exp.end !== null).map((exp) => yearOf(exp.end!)),
  );
  const mergeNow =
    hasOngoing &&
    lastFinished < nowYear &&
    spans.every((x) => x.startYear <= lastFinished);
  const years = mergeNow ? allYears.filter((y) => y !== nowYear) : allYears;
  /** Bir yılın bulunduğu durak (birleştirilen "bugün" son bitiş yılının durağındadır). */
  const stationYear = (year: number) => (mergeNow && year === nowYear ? lastFinished : year);

  const stationPos = (year: number): Vec3 => {
    const i = years.indexOf(stationYear(year));
    return add(WORMHOLE_CENTER, scale(TIME_AXIS, (i - (years.length - 1) / 2) * STATION_SPACING));
  };
  const presentYear = stationYear(nowYear);

  const stations: StationDef[] = years.map((year) => ({
    year,
    label:
      hasOngoing && year === presentYear
        ? `${year}${mergeNow ? " →" : " ·"} ${s.bodies.present}`
        : String(year),
    position: stationPos(year),
  }));

  const markers: MarkerDef[] = stations.map((st) => ({
    id: `station-${st.year}`,
    zone: "wormholes",
    position: add(st.position, [0, -LANE_RADIUS - 1100, 0]),
    name: st.label,
    labelRange: 30000,
  }));

  const bodies: WormholeBody[] = [];
  spans.forEach(({ exp, startYear, endYear, years: spanYears }, i) => {
    // Her şirketin giriş ve çıkış ağzı aynı "şeritte" durur (eksen çevresinde sabit açı).
    const laneAngle = Math.PI / 2 + (i / spans.length) * Math.PI * 2;
    const lane: Vec3 = [0, Math.sin(laneAngle) * LANE_RADIUS, Math.cos(laneAngle) * LANE_RADIUS];
    const color = WORMHOLE_COLORS[i % WORMHOLE_COLORS.length];
    const entryId = `wormhole-${exp.id}-entry`;
    const exitId = `wormhole-${exp.id}-exit`;
    const endLabel = exp.end === null ? s.bodies.present : String(endYear);

    const base = {
      kind: "wormhole" as const,
      zone: "wormholes" as const,
      companyId: exp.id,
      company: exp.company,
      radius: MOUTH_RADIUS,
      // Ayrıntı kartı çekim alanına girmeden hemen önce açılır (komşu ağızla örtüşmeden).
      orbitRadius: PULL_RADIUS + 80,
      triggerRadius: MOUTH_RADIUS * 0.5,
      pullRadius: PULL_RADIUS,
      ...NO_GRAVITY,
      labelRange: 30000,
      name: exp.company,
      solid: false,
      color,
      axis: TIME_AXIS,
      years: spanYears,
      detail: {
        eyebrow: s.bodies.wormholeEyebrow,
        title: exp.company,
        subtitle: `${exp.period} · ${exp.focus}`,
        badge: exp.badge,
        body: exp.summary,
        bullets: exp.bullets,
        tags: exp.tech,
      },
    };

    bodies.push(
      {
        ...base,
        id: entryId,
        role: "entry",
        pairId: exitId,
        position: add(stationPos(startYear), lane),
        subtitle: `${s.bodies.entry} · ${startYear}`,
        year: startYear,
        pairYear: endYear,
      },
      {
        ...base,
        id: exitId,
        role: "exit",
        pairId: entryId,
        position: add(stationPos(endYear), lane),
        subtitle: `${s.bodies.exit} · ${endLabel}`,
        year: endYear,
        pairYear: startYear,
      },
    );
  });

  return { bodies, stations, markers };
}

/* ------------------------------------ dünya ------------------------------------ */

/** `now` yalnızca hâlâ süren deneyimlerin süresini hesaplamak için kullanılır. */
export function buildWorld(content: GameContent, now: Date = new Date()): WorldDef {
  const s = content.strings;
  const solar = buildSolar(content);
  const constellations = buildConstellations(content);
  const wormholes = buildWormholes(content, now);

  const halfTimeline = ((wormholes.stations.length - 1) / 2) * STATION_SPACING;
  const firstConstellation = constellations[0]?.position ?? CONSTELLATION_CENTER;

  const zones: Record<ZoneId, ZoneDef> = {
    solar: {
      id: "solar",
      name: s.zones.solar.name,
      caption: s.zones.solar.caption,
      center: SOLAR_CENTER,
      radius: 29000,
      arrival: solar.start.position,
      arrivalLookAt: solar.start.lookAt,
      color: COLORS.sun,
    },
    constellations: {
      id: "constellations",
      name: s.zones.constellations.name,
      caption: s.zones.constellations.caption,
      center: CONSTELLATION_CENTER,
      radius: 11000,
      // Merkezin biraz gerisinde; ilk takımyıldızına bakarak varılır.
      arrival: add(CONSTELLATION_CENTER, scale(norm(sub(CONSTELLATION_CENTER, firstConstellation)), 1500)),
      arrivalLookAt: firstConstellation,
      color: COLORS.aurora,
    },
    wormholes: {
      id: "wormholes",
      name: s.zones.wormholes.name,
      caption: s.zones.wormholes.caption,
      center: WORMHOLE_CENTER,
      radius: halfTimeline + 7000,
      // Zaman çizgisinin başına, eksenin biraz yanına ve üstüne varılır: tam eksenden
      // bakınca aynı şeritteki giriş/çıkış ağızları üst üste biner, çaprazdan bakınca
      // yıllar soldan sağa açılır.
      arrival: add(WORMHOLE_CENTER, add(scale(TIME_AXIS, -(halfTimeline + 4600)), [0, 2600, 6200])),
      arrivalLookAt: WORMHOLE_CENTER,
      color: COLORS.plasma,
    },
  };

  const bodies: BodyDef[] = [...solar.bodies, ...constellations, ...wormholes.bodies];
  const bodyById: Record<string, BodyDef> = {};
  for (const body of bodies) bodyById[body.id] = body;

  return {
    zones,
    bodies,
    bodyById,
    markers: wormholes.markers,
    stations: wormholes.stations,
    start: solar.start,
  };
}

/** Verilen konuma en yakın bölge. */
export function nearestZone(world: WorldDef, position: Vec3): ZoneId {
  // Kare başına çağrılır: geçici dizi ayırmadan, kare mesafelerle karşılaştırılır.
  let best: ZoneId = "solar";
  let bestDist = Infinity;
  for (const id of zoneIds) {
    const c = world.zones[id].center;
    const dx = c[0] - position[0];
    const dy = c[1] - position[1];
    const dz = c[2] - position[2];
    const d = dx * dx + dy * dy + dz * dz;
    if (d < bestDist) {
      bestDist = d;
      best = id;
    }
  }
  return best;
}
