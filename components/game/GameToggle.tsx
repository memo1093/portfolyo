"use client";

import { useState } from "react";
import { Rocket } from "@/components/ui/Rocket";
import { useGameMode } from "./GameProvider";

interface GameToggleProps {
  /** hero: ana sayfadaki büyük, dikkat çeken "fırlatma" düğmesi. */
  variant: "nav" | "menu" | "hero";
  /** Mod gerçekten açıldığında çağrılır (örn. mobil menüyü kapatmak için). */
  onEnter?: () => void;
}

/** three.js güncel sürümü yalnızca WebGL 2 ile çalışır. */
function supportsWebGL2(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return false;
    // Deneme bağlamını hemen bırak: tarayıcıların eş zamanlı bağlam sınırı var.
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

const styles = {
  nav: "glass gap-2 rounded-full py-1.5 pr-2 pl-3 text-xs font-semibold text-muted hover:text-ink",
  menu: "w-full justify-between rounded-2xl px-4 py-3 text-base text-muted hover:text-ink",
} as const;

/** Klasik site ↔ 3D keşif modu anahtarı. */
export function GameToggle({ variant, onEnter }: GameToggleProps) {
  const { active, enter, exit, content } = useGameMode();
  const { toggle } = content.strings;
  const [unsupported, setUnsupported] = useState(false);

  // Destek denetimi render'da değil tıklamada: sunucu/istemci çıktısı aynı kalır.
  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (active) {
      exit();
      return;
    }
    if (!supportsWebGL2()) {
      setUnsupported(true);
      return;
    }
    setUnsupported(false);
    enter(e.currentTarget);
    onEnter?.();
  };

  const status = (
    <span
      role="status"
      className={
        !unsupported
          ? "sr-only"
          : variant === "menu"
            ? "block px-4 pb-2 text-sm text-ember"
            : `absolute top-full z-10 mt-2 w-64 rounded-2xl border border-ember/40 bg-deep p-3 text-left text-xs leading-relaxed text-ink ${
                variant === "nav" ? "right-0" : "left-1/2 -translate-x-1/2"
              }`
      }
    >
      {unsupported ? toggle.unsupported : ""}
    </span>
  );

  if (variant === "hero") {
    return (
      <div className="relative inline-block max-w-full">
        {/* Nefes alan dış ışıma */}
        <span
          aria-hidden
          className="pointer-events-none absolute -inset-3 animate-pulse-glow rounded-[2rem] bg-gradient-to-r from-neon/35 via-aurora/40 to-plasma/35 blur-2xl"
        />
        <button
          type="button"
          role="switch"
          aria-checked={active}
          aria-label={toggle.enter}
          title={toggle.hint}
          onClick={handleClick}
          className="focus-ring group relative isolate inline-flex max-w-full cursor-pointer overflow-hidden rounded-3xl bg-white/15 p-[1.5px] text-left transition-transform duration-300 hover:scale-[1.03] active:scale-[0.98]"
        >
          {/* Kenarda dolanan ışık: yörüngedeki bir uydu gibi çerçeveyi turlar */}
          <span
            aria-hidden
            className="absolute top-1/2 left-1/2 -z-10 aspect-square w-[170%] -translate-x-1/2 -translate-y-1/2 animate-[wormhole-spin_4.5s_linear_infinite] bg-[conic-gradient(from_0deg,transparent_0deg,transparent_210deg,var(--color-neon)_280deg,var(--color-plasma)_335deg,transparent_360deg)]"
          />
          <span className="relative flex items-center gap-4 rounded-[calc(1.5rem-1.5px)] bg-deep/95 py-3 pr-4 pl-3 transition-colors group-hover:bg-deep/85">
            <span className="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-gradient-to-br from-neon/25 via-aurora/20 to-plasma/25 ring-1 ring-white/15">
              <Rocket className="h-11 w-7 rotate-45 transition-transform duration-300 ease-out group-hover:translate-x-1.5 group-hover:-translate-y-1.5" />
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-2 font-mono text-[10px] tracking-[0.2em] text-neon uppercase">
                <span className="relative flex h-1.5 w-1.5" aria-hidden>
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-neon opacity-75" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-neon" />
                </span>
                {toggle.kicker}
              </span>
              <span className="mt-0.5 block font-display text-lg leading-tight font-bold text-ink sm:text-xl">
                {toggle.enter}
              </span>
              <span className="mt-0.5 block text-xs leading-snug text-muted sm:text-sm">
                {toggle.tagline}
              </span>
            </span>
            <span
              aria-hidden
              className="ml-1 grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-r from-neon to-aurora text-lg font-bold text-void shadow-[0_0_24px_-4px_rgba(56,189,248,0.8)] transition-transform duration-300 group-hover:translate-x-1"
            >
              →
            </span>
          </span>
        </button>
        {status}
      </div>
    );
  }

  return (
    <div className={`relative ${variant === "menu" ? "w-full" : ""}`}>
      <button
        type="button"
        role="switch"
        aria-checked={active}
        aria-label={toggle.enter}
        title={toggle.hint}
        onClick={handleClick}
        className={`focus-ring inline-flex cursor-pointer items-center transition-colors ${styles[variant]}`}
      >
        <span>{variant === "nav" ? toggle.short : toggle.enter}</span>
        <span
          aria-hidden
          className={`flex h-5 w-9 items-center rounded-full border p-0.5 transition-colors ${
            active ? "border-neon/60 bg-neon/30" : "border-white/20 bg-white/5"
          }`}
        >
          <span
            className={`h-3.5 w-3.5 rounded-full transition-transform ${
              active ? "translate-x-4 bg-neon" : "bg-muted"
            }`}
          />
        </span>
      </button>

      {status}
    </div>
  );
}
