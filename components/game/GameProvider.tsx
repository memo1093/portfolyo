"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { GameContent } from "@/game/types";
import { closeAudioContext, lockLandscape, openAudioContext, toStage } from "./entry";
import { readMuted } from "./preferences";

interface GameContextValue {
  /** 3D mod açık mı. Kalıcı değildir: her yüklemede klasik site gelir. */
  active: boolean;
  /** `opener` verilirse çıkışta klavye odağı ona geri döner. */
  enter: (opener?: HTMLElement) => void;
  exit: () => void;
  /** Klasik sayfa yeniden etkinleşince GameRoot tarafından çağrılır. */
  restoreFocus: () => void;
  /** Basılan anahtarın ekran merkezine uzaklığı (px); giriş animasyonu oradan başlar. */
  origin: { x: number; y: number };
  /** Tıklamada açılan ses bağlamını devralana verir; sonra kapatmak onun işidir. */
  claimAudioContext: () => AudioContext | null;
  content: GameContent;
}

const GameContext = createContext<GameContextValue | null>(null);

export function useGameMode(): GameContextValue {
  const value = useContext(GameContext);
  if (!value) throw new Error("useGameMode yalnızca <GameProvider> içinde kullanılabilir.");
  return value;
}

interface GameProviderProps {
  content: GameContent;
  children: React.ReactNode;
}

export function GameProvider({ content, children }: GameProviderProps) {
  const [active, setActive] = useState(false);
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const audioContextRef = useRef<AudioContext | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  /** Geçmişte bu mod için açılmış, henüz tüketilmemiş bir kayıt var mı. */
  const hasEntry = useRef(false);
  /** Kaydı `exit` geri aldıysa gelecek `popstate` kullanıcıdan değildir. */
  const ownBack = useRef(false);

  // Tarayıcının Geri düğmesi / Android geri hareketi klasik görünüme döndürür.
  useEffect(() => {
    const onPopState = () => {
      if (ownBack.current) {
        ownBack.current = false;
      } else if (hasEntry.current) {
        hasEntry.current = false;
        closeAudioContext(audioContextRef.current);
        audioContextRef.current = null;
        setActive(false);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const enter = (opener?: HTMLElement) => {
    openerRef.current = opener ?? null;
    if (!audioContextRef.current && !readMuted()) audioContextRef.current = openAudioContext();
    lockLandscape();
    const rect = opener?.getBoundingClientRect();
    // Yükleme ekranı sahnenin içindedir; sahne döndürülmüşse fark da onun eksenlerine çevrilir.
    const [x, y] = toStage(
      rect ? rect.left + rect.width / 2 - window.innerWidth / 2 : 0,
      rect ? rect.top + rect.height / 2 - window.innerHeight / 2 : 0,
    );
    setOrigin({ x, y });
    if (!hasEntry.current) {
      // Next'in sarmaladığı pushState atlanır: `#skills` gibi bir kayıttan girilirse
      // yönlendirici tanımadığı durumu görüp "İleri"de sayfayı yeniler; `null` durumu yok sayar.
      History.prototype.pushState.call(window.history, null, "");
      hasEntry.current = true;
    }
    setActive(true);
  };
  const claimAudioContext = () => {
    const context = audioContextRef.current;
    audioContextRef.current = null;
    return context;
  };
  const exit = () => {
    // Ses modülü henüz devralmadıysa bağlam sahipsiz kalmasın.
    closeAudioContext(claimAudioContext());
    setActive(false);
    if (!hasEntry.current) return;
    hasEntry.current = false;
    ownBack.current = true;
    window.history.back();
  };
  // Ref burada sıfırlanmaz: strict mode'un deneme sökümü de bu yoldan geçer.
  const restoreFocus = () => {
    // Mobil menüdeki düğme menüyle birlikte sökülür; sırayla menü düğmesi ve ana içerik denenir.
    const targets = [
      openerRef.current,
      document.querySelector<HTMLElement>('[aria-controls="mobile-menu"]'),
      document.getElementById("main"),
    ];
    for (const target of targets) {
      target?.focus({ preventScroll: true });
      if (target && document.activeElement === target) return;
    }
  };

  return (
    <GameContext
      value={{ active, enter, exit, restoreFocus, origin, claimAudioContext, content }}
    >
      {children}
    </GameContext>
  );
}
