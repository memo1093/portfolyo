"use client";

import { useEffect, useRef } from "react";
import { ROCKET, rocketSkeleton } from "@/game/rocketShape";
import type { SkeletonPoint } from "@/game/rocketShape";
import type { GameStore } from "@/game/types";

type Point = readonly [number, number, number];
interface Segment {
  a: Point;
  b: Point;
  /** 0 (kuyruk) … 1 (burun): yükleme ilerledikçe hangi parçanın yanacağı. */
  at: number;
}

const TAIL = ROCKET.engines[0].profile[0][1];
const SPAN = ROCKET.length - TAIL;
const MID = TAIL + SPAN / 2;

/** 3D modelle ortak iskelet; eksen burada yukarı (+Y) bakar. */
function buildSegments(): Segment[] {
  const place = ([x, y, axis]: SkeletonPoint): Point => [x, axis - MID, y];
  return rocketSkeleton().map(([a, b]) => ({
    a: place(a),
    b: place(b),
    at: ((a[2] + b[2]) / 2 - TAIL) / SPAN,
  }));
}

interface RocketWireframeProps {
  /** İlerleme her karede doğrudan depodan okunur; React render'ı tetiklenmez. */
  store: GameStore;
  className?: string;
}

/** Yükleme ekranının dönen tel kafes roketi (2D canvas; three.js gerektirmez). */
export function RocketWireframe({ store, className = "" }: RocketWireframeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const segments = buildSegments();
    const tilt = 0.42;
    const lean = 0.3;
    const cameraDistance = SPAN * 2.6;
    let width = 0;
    let height = 0;
    let raf = 0;
    let previous = performance.now();
    let spin = 0.6;
    let lit = 0;

    const project = ([x, y, z]: Point, sin: number, cos: number) => {
      // Kendi ekseninde dönüş → öne eğim → yana yatış → perspektif
      const x1 = x * cos + z * sin;
      const z1 = z * cos - x * sin;
      const y2 = y * Math.cos(tilt) - z1 * Math.sin(tilt);
      const z2 = y * Math.sin(tilt) + z1 * Math.cos(tilt);
      const x3 = x1 * Math.cos(lean) + y2 * Math.sin(lean);
      const y3 = y2 * Math.cos(lean) - x1 * Math.sin(lean);
      const k = (((height * 0.86) / SPAN) * cameraDistance) / (cameraDistance - z2);
      return [width / 2 + x3 * k, height / 2 - y3 * k, z2] as const;
    };

    const draw = (now: number) => {
      const dt = Math.min((now - previous) / 1000, 0.1);
      previous = now;
      spin += dt * (calm ? 0.12 : 0.7);
      lit += (store.get().loadProgress - lit) * Math.min(1, dt * 4);

      const sin = Math.sin(spin);
      const cos = Math.cos(spin);
      // Tek tek çizmek yerine üç yolda topla: sönük / arka / ön.
      const pending = new Path2D();
      const back = new Path2D();
      const front = new Path2D();
      for (const { a, b, at } of segments) {
        const pa = project(a, sin, cos);
        const pb = project(b, sin, cos);
        const path = at > lit + 0.01 ? pending : pa[2] + pb[2] < 0 ? back : front;
        path.moveTo(pa[0], pa[1]);
        path.lineTo(pb[0], pb[1]);
      }

      ctx.clearRect(0, 0, width, height);
      const stroke = (path: Path2D, color: string, lineWidth: number) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = lineWidth;
        ctx.stroke(path);
      };
      stroke(pending, "rgba(167,139,250,0.2)", 0.8);
      stroke(back, "rgba(56,189,248,0.28)", 0.9);
      // Parıltı: shadowBlur yerine geniş saydam çizgi (çok daha ucuz).
      stroke(front, "rgba(56,189,248,0.1)", 6);
      stroke(front, "rgba(56,189,248,0.22)", 3);
      stroke(front, "rgba(186,230,253,0.95)", 1.1);

      raf = requestAnimationFrame(draw);
    };

    const observer = new ResizeObserver(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
    });
    observer.observe(canvas);
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [store]);

  return <canvas ref={canvasRef} aria-hidden className={className} />;
}
