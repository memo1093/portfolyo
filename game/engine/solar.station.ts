/** İletişim istasyonu: tek gövde ağı + tek ışıklı ağ (2 çizim çağrısı). */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
} from "three";
import { COLORS } from "../constants";
import { createRandom } from "./starfield.noise";

interface Part {
  geometry: BufferGeometry;
  matrix?: Matrix4;
  color: number;
}

/** Parçaları köşe renkli tek geometriye indirger (BufferGeometryUtils kullanılmadan). */
function mergeParts(parts: Part[]): BufferGeometry {
  const chunks = parts.map(({ geometry, matrix, color }) => {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (matrix) flat.applyMatrix4(matrix);
    return { flat, color: new Color(color) };
  });
  const count = chunks.reduce((n, c) => n + c.flat.getAttribute("position").count, 0);
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  let v = 0;
  for (const { flat, color } of chunks) {
    const size = flat.getAttribute("position").count;
    position.set(flat.getAttribute("position").array, v * 3);
    normal.set(flat.getAttribute("normal").array, v * 3);
    for (let i = 0; i < size; i++) color.toArray(colors, (v + i) * 3);
    v += size;
  }
  const merged = new BufferGeometry();
  merged.setAttribute("position", new BufferAttribute(position, 3));
  merged.setAttribute("normal", new BufferAttribute(normal, 3));
  merged.setAttribute("color", new BufferAttribute(colors, 3));
  return merged;
}

const at = (x: number, y: number, z: number) => new Matrix4().makeTranslation(x, y, z);

/** Direğin ucundaki sinyal lambasının yüksekliği (yarıçap oranı). */
export const SIGNAL_HEIGHT = 1.02;

export interface Station {
  object: Group;
  dispose(): void;
}

/** Ölçüler birim yarıçapa göredir; `radius` ile büyütülür. */
export function createStation(radius: number): Station {
  const hull = 0xc9d2ea;
  const plate = 0xa3aecb;
  const dark = 0x4a5478;
  const deep = 0x2b3350;
  const accent = 0xe08a3c;
  const cells = [0x1e3a8a, 0x23479f, 0x1a3278];
  const random = createRandom(311);

  const body: Part[] = [];
  const lights: Part[] = [];
  const add = (list: Part[], geometry: BufferGeometry, color: number, matrix?: Matrix4) =>
    list.push({ geometry, color, matrix });
  const spun = (angle: number, x: number, y: number, z = 0) =>
    new Matrix4().makeRotationY(angle).multiply(at(x, y, z));

  /* Gövde: üst üste modüller, aralarında kaburgalar */
  const stack: Array<[top: number, bottom: number, height: number, y: number, color: number]> = [
    [0.17, 0.17, 0.3, 0.16, hull],
    [0.15, 0.15, 0.06, -0.02, deep],
    [0.17, 0.17, 0.26, -0.18, plate],
    [0.12, 0.17, 0.1, 0.36, dark],
    [0.12, 0.12, 0.09, 0.455, hull],
    [0.05, 0.1, 0.06, 0.53, dark],
    [0.17, 0.11, 0.1, -0.36, dark],
    [0.11, 0.11, 0.12, -0.47, plate],
    [0.13, 0.13, 0.03, -0.545, accent],
  ];
  for (const [top, bottom, height, y, color] of stack) {
    add(body, new CylinderGeometry(top, bottom, height, 24), color, at(0, y, 0));
  }
  for (const y of [0.3, 0.2, 0.08, -0.08, -0.2, -0.3]) {
    add(body, new CylinderGeometry(0.18, 0.18, 0.014, 24), dark, at(0, y, 0));
  }
  // Kenetlenme ağzı: 24 birimlik gemi için ölçek referansı
  add(lights, new CylinderGeometry(0.075, 0.075, 0.006, 20), COLORS.gold, at(0, -0.563, 0));

  /* Yaşam halkası: tüp, dış kuşak, modüller ve pencere sıraları */
  const flat = new Matrix4().makeRotationX(Math.PI / 2);
  add(body, new TorusGeometry(0.62, 0.055, 12, 72), hull, flat);
  add(body, new CylinderGeometry(0.684, 0.684, 0.03, 72, 1, true), dark);
  const sectors = 12;
  for (let i = 0; i < sectors; i++) {
    const angle = (i / sectors) * Math.PI * 2;
    add(body, new BoxGeometry(0.135, 0.135, 0.075), i % 3 === 0 ? accent : plate, spun(angle, 0.62, 0));
    for (let w = 0; w < 9; w++) {
      // Pencerelerin bir kısmı karanlık: içeride yaşam varmış gibi düzensiz.
      const lit = random();
      if (lit < 0.22) continue;
      const a = angle + ((w + 1.7) / 11.4) * ((Math.PI * 2) / sectors);
      add(lights, new BoxGeometry(0.01, 0.01, 0.014), lit < 0.8 ? 0xffe2b0 : COLORS.ice, spun(a, 0.664, 0.033));
      add(lights, new BoxGeometry(0.01, 0.01, 0.014), lit < 0.6 ? 0xffe2b0 : COLORS.ice, spun(a, 0.664, -0.033));
    }
  }

  /* Halkayı gövdeye bağlayan kollar: tüp + iki kiriş */
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const lie = new Matrix4().makeRotationZ(Math.PI / 2);
    add(body, new CylinderGeometry(0.026, 0.026, 0.42, 10), plate, spun(angle, 0.38, 0).multiply(lie));
    for (const y of [-0.05, 0.05]) add(body, new BoxGeometry(0.42, 0.008, 0.008), dark, spun(angle, 0.38, y));
    for (let k = 0; k < 5; k++) add(body, new BoxGeometry(0.008, 0.1, 0.008), dark, spun(angle, 0.22 + k * 0.08, 0));
    add(lights, new BoxGeometry(0.012, 0.012, 0.012), COLORS.plasma, spun(angle, 0.7, 0.03));
  }

  /* Güneş kanatları: kafes kol, çerçeve ve göze göze hücreler */
  for (const side of [-1, 1]) {
    for (const [y, z] of [[0.235, -0.016], [0.235, 0.016], [0.262, 0]]) {
      add(body, new BoxGeometry(0.83, 0.007, 0.007), dark, at(side * 0.55, y, z));
    }
    add(body, new BoxGeometry(0.05, 0.05, 0.05), accent, at(side * 0.19, 0.245, 0));
    for (let i = 0; i < 3; i++) {
      const x = side * (0.39 + i * 0.235);
      for (const z of [-0.135, 0.135]) {
        add(body, new BoxGeometry(0.214, 0.008, 0.226), plate, at(x, 0.245, z));
        for (let a = 0; a < 3; a++) {
          for (let b = 0; b < 3; b++) {
            const cell = cells[Math.floor(random() * cells.length)];
            add(body, new BoxGeometry(0.064, 0.016, 0.068), cell, at(x + (a - 1) * 0.069, 0.245, z + (b - 1) * 0.073));
          }
        }
      }
    }
    add(lights, new BoxGeometry(0.014, 0.014, 0.014), side < 0 ? 0xff5a5a : COLORS.jade, at(side * 0.975, 0.25, 0));
  }

  /* Gövde üstü donanım: rastgele kutular ve tanklar yüzeyi kırar */
  for (let i = 0; i < 90; i++) {
    const y = (random() - 0.5) * 0.5;
    const w = 0.01 + random() * random() * 0.05;
    const h = 0.01 + random() * random() * 0.07;
    add(body, new BoxGeometry(0.03, h, w), [plate, dark, deep, hull][i % 4], spun(random() * Math.PI * 2, 0.175, y));
  }
  for (let i = 0; i < 6; i++) {
    add(body, new CylinderGeometry(0.026, 0.026, 0.1, 10), i % 2 ? hull : accent, spun((i / 6) * Math.PI * 2, 0.135, -0.47));
  }
  for (let i = 0; i < 10; i++) {
    add(lights, new BoxGeometry(0.008, 0.02, 0.016), 0xffe2b0, spun((i / 10) * Math.PI * 2, 0.122, 0.46));
  }

  /* Haberleşme: ana çanak (besleme ucuyla), iki yan çanak, direk */
  const dish = (x: number, y: number, tilt: number, size: number, angle: number) => {
    const base = new Matrix4().makeRotationY(angle).multiply(at(x, y, 0)).multiply(new Matrix4().makeRotationZ(tilt));
    add(body, new ConeGeometry(size, size * 0.42, 28, 1, true), hull, base);
    add(body, new CylinderGeometry(0.005, 0.005, size * 0.9, 5), dark, base.clone().multiply(at(0, -size * 0.35, 0)));
    add(lights, new SphereGeometry(size * 0.06, 6, 5), COLORS.neon, base.clone().multiply(at(0, -size * 0.8, 0)));
    add(body, new CylinderGeometry(0.012, 0.012, size * 0.6, 6), dark, base.clone().multiply(at(0, size * 0.45, 0)));
  };
  dish(0.24, -0.62, 0.8, 0.22, 0.5);
  dish(0.16, 0.5, 2.2, 0.09, 2.4);
  dish(0.16, 0.52, 2.0, 0.07, 4.6);
  add(body, new CylinderGeometry(0.008, 0.02, 0.46, 8), hull, at(0, 0.78, 0));
  for (const [y, w] of [[0.66, 0.16], [0.76, 0.12], [0.86, 0.08]]) {
    add(body, new BoxGeometry(w, 0.007, 0.007), plate, at(0, y, 0));
    add(body, new BoxGeometry(0.007, 0.007, w), plate, at(0, y, 0));
  }

  add(lights, new SphereGeometry(0.03, 12, 10), COLORS.neon, at(0, SIGNAL_HEIGHT, 0));
  add(lights, new CylinderGeometry(0.176, 0.176, 0.016, 24, 1, true), COLORS.neon, at(0, 0.14, 0));
  add(lights, new CylinderGeometry(0.176, 0.176, 0.016, 24, 1, true), COLORS.gold, at(0, -0.14, 0));

  const bodyGeometry = mergeParts(body);
  const lightGeometry = mergeParts(lights);
  // Ortam haritası olmadığından yüksek metalness simsiyah görünürdü.
  const bodyMaterial = new MeshStandardMaterial({ vertexColors: true, metalness: 0.25, roughness: 0.5, side: DoubleSide });
  const lightMaterial = new MeshBasicMaterial({ vertexColors: true });

  const object = new Group();
  object.add(new Mesh(bodyGeometry, bodyMaterial), new Mesh(lightGeometry, lightMaterial));
  object.scale.setScalar(radius);

  return {
    object,
    dispose() {
      bodyGeometry.dispose();
      lightGeometry.dispose();
      bodyMaterial.dispose();
      lightMaterial.dispose();
    },
  };
}
