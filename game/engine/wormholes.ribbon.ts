/**
 * Kameraya dönük şeritler. WebGL çizgileri 1 piksel kalınlıkta kalır; bu ölçekte hem yakında
 * hem yüksek DPI ekranda kaybolur. Şerit dünya biriminde kalınlık alır, uzakta en az ≈1 piksel kalır.
 */
import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import type { Color } from "three";

/** `aRibbon`: x = şerit boyunca konum · y = kenar (−1/1) · z = yarı kalınlık · w = tür/grup */
export const ribbonVertexChunk = /* glsl */ `
uniform float uBufferHeight;

/** Görüş uzayındaki noktayı şeridin kenarına iter. */
vec4 expandRibbon(vec4 mv, vec3 tangent, float side, float halfWidth) {
  vec3 n = cross(tangent, mv.xyz);
  float len = length(n);
  n = len > 0.0001 ? n / len : vec3(0.0);
  float minWidth = -mv.z * 1.7 / (projectionMatrix[1][1] * uBufferHeight);
  mv.xyz += n * side * max(halfWidth, minWidth);
  return mv;
}
`;

export interface RibbonOptions {
  color: Color;
  halfWidth: number;
  /** Shader'a olduğu gibi geçer (tür ya da grup dizini). */
  kind: number;
  /** Şerit boyunca konumun başlangıcı ve birim uzunluk başına artışı. */
  alongStart?: number;
  alongScale?: number;
}

export class RibbonBuilder {
  private readonly positions: number[] = [];
  private readonly tangents: number[] = [];
  private readonly colors: number[] = [];
  private readonly ribbons: number[] = [];
  private readonly indices: number[] = [];
  private readonly tangent = new Vector3();

  /** Kapalı halkada ilk nokta sonda yinelenmelidir (`closed` yalnızca teğeti etkiler). */
  polyline(points: readonly Vector3[], options: RibbonOptions, closed = false) {
    const { color, halfWidth, kind, alongStart = 0, alongScale = 1 } = options;
    const last = points.length - 1;
    let along = alongStart;
    for (let i = 0; i <= last; i++) {
      const p = points[i];
      if (i > 0) along += p.distanceTo(points[i - 1]) * alongScale;
      const before = i > 0 ? points[i - 1] : closed ? points[last - 1] : p;
      const after = i < last ? points[i + 1] : closed ? points[1] : p;
      this.tangent.subVectors(after, before).normalize();
      const base = this.positions.length / 3;
      for (let side = -1; side <= 1; side += 2) {
        this.positions.push(p.x, p.y, p.z);
        this.tangents.push(this.tangent.x, this.tangent.y, this.tangent.z);
        this.colors.push(color.r, color.g, color.b);
        this.ribbons.push(along, side, halfWidth, kind);
      }
      if (i < last) this.indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    }
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("aTangent", new Float32BufferAttribute(this.tangents, 3));
    geometry.setAttribute("aColor", new Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute("aRibbon", new Float32BufferAttribute(this.ribbons, 4));
    geometry.setIndex(this.indices);
    return geometry;
  }
}
