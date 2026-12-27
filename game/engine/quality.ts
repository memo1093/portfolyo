import type { QualityTier } from "../types";
import type { QualityProfile } from "./contracts";

const PROFILES: Record<QualityTier, Omit<QualityProfile, "tier" | "touch">> = {
  low: {
    maxPixelRatio: 1.25,
    antialias: false,
    starCount: 1800,
    sphereSegments: 32,
    noiseOctaves: 2,
  },
  medium: {
    maxPixelRatio: 1.5,
    antialias: true,
    starCount: 3600,
    sphereSegments: 48,
    noiseOctaves: 3,
  },
  high: {
    maxPixelRatio: 2,
    antialias: true,
    starCount: 6000,
    sphereSegments: 64,
    noiseOctaves: 4,
  },
};

/** Tam ekranda boyanacak azami piksel; 4K/5K ekranlarda dolgu maliyeti patlamasın. */
const PIXEL_BUDGET: Record<QualityTier, number> = {
  low: 2_100_000,
  medium: 3_700_000,
  high: 6_500_000,
};
const MIN_BUDGET_RATIO = 0.6;

type GpuClass = "software" | "weak" | "strong" | "unknown";

/**
 * Ekran kartını tek kullanımlık bir bağlamla sorar. Asıl renderer beklenemez:
 * `antialias` bağlam oluşturulurken seçilir ve kalite seviyesine bağlıdır.
 */
function probeGpu(): GpuClass {
  const gl = document
    .createElement("canvas")
    .getContext("webgl2", { powerPreference: "high-performance" });
  if (!gl) return "unknown";
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension("WEBGL_lose_context")?.loseContext();

  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)) return "software";
  if (/intel.*\bhd graphics/i.test(name)) return "weak";
  // Adı ayrık karta benzeyen zayıf/tümleşik modeller.
  if (/geforce (mx|gt )|vega \d+ graphics/i.test(name)) return "unknown";
  if (/geforce|\b[rg]tx\b|quadro|radeon (\(tm\) )?(rx|pro|r9)|\barc\b.*\b[ab]\d{3}|apple (m\d|gpu)/i.test(name)) {
    return "strong";
  }
  return "unknown";
}

function pickTier(touch: boolean): QualityTier {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency || 4;
  const memory = nav.deviceMemory;
  const gpu = probeGpu();
  if (gpu === "software") return "low";

  if (touch) {
    // iOS `deviceMemory` bildirmez ve çekirdek sayısını kırpar; bilinmiyorsa orta
    // seviyeden başlanır, uyarlanabilir çözünürlük gerekirse düşürür.
    if (memory === undefined) return cores <= 2 ? "low" : "medium";
    return memory <= 4 || cores <= 4 ? "low" : "medium";
  }
  if (cores <= 2 || (memory !== undefined && memory <= 2)) return "low";
  if (gpu === "weak" && cores <= 4) return "low";
  // Çekirdek/bellek GPU hakkında bir şey söylemez; "high" için güçlü kart kanıtı aranır.
  return gpu === "strong" && cores >= 8 && (memory ?? 8) >= 8 ? "high" : "medium";
}

export function detectQuality(): QualityProfile {
  const touch = window.matchMedia("(pointer: coarse)").matches;
  const tier = pickTier(touch);
  const profile = PROFILES[tier];
  const screenPixels = Math.max(1, window.screen.width * window.screen.height);
  const budgetRatio = Math.max(MIN_BUDGET_RATIO, Math.sqrt(PIXEL_BUDGET[tier] / screenPixels));

  return {
    ...profile,
    tier,
    touch,
    maxPixelRatio: Math.min(profile.maxPixelRatio, budgetRatio),
  };
}
