"use client";

import { GameOverlay } from "./GameOverlay";
import { useGameMode } from "./GameProvider";

/** Layout'ta bir kez bulunur; mod kapalıyken hiçbir şey çizmez. */
export function GameRoot() {
  const { active, content } = useGameMode();
  // Dil değişirse motor yeni metinlerle baştan kurulur.
  return active ? <GameOverlay key={content.lang} /> : null;
}
