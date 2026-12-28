"use client";

import { motion } from "framer-motion";
import { LEAVE_LOADER_SECONDS } from "./entry";
import { RocketWireframe } from "./RocketWireframe";
import { blurAfterPointer, useHud, useSession } from "./session";

interface GameLoaderProps {
  /** Basılan anahtarın ekran merkezine uzaklığı (px): roket oradan havalanır. */
  origin: { x: number; y: number };
}

/**
 * Klasik siteden sahneye tek hareketlik köprü: tel kafes roket basılan anahtardan
 * havalanıp ortaya yerleşir, motor hazır olunca büyüyerek canlı sahneye karışır.
 */
export function GameLoader({ origin }: GameLoaderProps) {
  const { store, content, exit } = useSession();
  const { loading } = content.strings;
  const stage = useHud((s) => s.loadStage);
  const percent = useHud((s) => (s.phase === "loading" ? Math.round(s.loadProgress * 100) : 100));

  return (
    <motion.div
      exit={{ opacity: 0, transition: { duration: LEAVE_LOADER_SECONDS, ease: "easeInOut" } }}
      className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-6 bg-void bg-[radial-gradient(ellipse_at_50%_45%,rgba(56,189,248,0.12),transparent_60%)] gshort:gap-3"
    >
      <motion.div
        initial={{ x: origin.x, y: origin.y, scale: 0.12 }}
        animate={{ x: 0, y: 0, scale: 1 }}
        exit={{ scale: 1.5, transition: { duration: LEAVE_LOADER_SECONDS, ease: "easeIn" } }}
        transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
        className="w-full"
      >
        <RocketWireframe store={store} className="h-[46cqh] max-h-112 w-full gshort:h-[60cqh]" />
      </motion.div>

      <p role="status" className="sr-only">
        {loading.stages[stage]}
      </p>
      <div
        role="progressbar"
        aria-label={loading.title}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-0.5 w-44 overflow-hidden rounded-full bg-white/10"
      >
        <div
          style={{ transform: `scaleX(${percent / 100})` }}
          className="h-full origin-left bg-gradient-to-r from-neon to-aurora transition-transform duration-300"
        />
      </div>

      <button
        type="button"
        aria-keyshortcuts="Escape"
        onClick={(e) => {
          blurAfterPointer(e);
          exit();
        }}
        className="focus-ring min-h-11 cursor-pointer rounded-full px-5 text-xs text-muted transition-colors hover:text-ink"
      >
        {loading.cancel}
      </button>
    </motion.div>
  );
}
