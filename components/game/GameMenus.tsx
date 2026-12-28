"use client";

import { useEffect, useId, useRef } from "react";
import { motion } from "framer-motion";
import { ControlsTable } from "./ControlsTable";
import { ContactLinks } from "./ContactPanel";
import { useSession, useTouchHint } from "./session";

interface DialogProps {
  title: string;
  wide?: boolean;
  children: React.ReactNode;
}

/** HUD ve klasik sayfa `inert` olduğundan ayrıca odak tuzağı gerekmez. */
function Dialog({ title, wide = false, children }: DialogProps) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
      className="absolute inset-0 z-20 grid touch-pan-y place-items-center overflow-y-auto bg-void/70 p-4"
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal
        aria-labelledby={titleId}
        className={`glass w-full rounded-3xl bg-deep/90! p-6 gshort:p-4 ${wide ? "max-w-xl" : "max-w-xs gshort:max-w-xl"}`}
      >
        <h2 id={titleId} className="font-display text-xl font-bold">
          {title}
        </h2>
        {children}
      </div>
    </motion.div>
  );
}

interface MenuButtonProps {
  onClick: () => void;
  primary?: boolean;
  children: React.ReactNode;
}

function MenuButton({ onClick, primary = false, children }: MenuButtonProps) {
  return (
    <button
      type="button"
      data-autofocus={primary || undefined}
      onClick={onClick}
      className={`focus-ring min-h-11 cursor-pointer rounded-full px-5 text-sm font-semibold transition-colors ${
        primary
          ? "bg-gradient-to-r from-neon to-aurora text-void"
          : "border border-white/15 bg-white/5 text-ink hover:bg-white/10"
      }`}
    >
      {children}
    </button>
  );
}

export function PauseMenu({ onResume }: { onResume: () => void }) {
  const { content, openHelp, exit, fullscreen, sound } = useSession();
  const { hud } = content.strings;

  return (
    <Dialog title={hud.paused}>
      <div className="mt-5 grid gap-2.5 gshort:mt-3 gshort:grid-cols-2">
        <MenuButton primary onClick={onResume}>
          {hud.resume}
        </MenuButton>
        <MenuButton onClick={openHelp}>{hud.help}</MenuButton>
        <MenuButton onClick={sound.toggle}>
          {sound.on ? hud.soundMute : hud.soundUnmute}
        </MenuButton>
        {fullscreen.supported && (
          <MenuButton onClick={fullscreen.toggle}>
            {fullscreen.active ? hud.exitFullscreen : hud.fullscreen}
          </MenuButton>
        )}
        <MenuButton onClick={exit}>{hud.exit}</MenuButton>
      </div>
      {/* Uçuşta Tab motora ait; klavye kullanıcısı bağlantılara buradan ulaşır. */}
      <div className="mt-5 border-t border-white/10 pt-4 gshort:mt-3 gshort:pt-3">
        <p className="mb-3 text-xs text-muted">{hud.contact}</p>
        <ContactLinks contact={content.contact} />
      </div>
    </Dialog>
  );
}

export function HelpDialog({ onClose }: { onClose: () => void }) {
  const { controls } = useSession().content.strings;
  const touch = useTouchHint();
  return (
    <Dialog title={controls.title} wide>
      <div className="mt-5 grid gap-5 gshort:mt-3 gshort:gap-3">
        <ControlsTable touch={touch} />
        {!touch && (
          <p className="rounded-2xl border border-ember/40 bg-ember/10 p-3.5 text-xs leading-relaxed text-ink">
            {controls.ctrlNote}
          </p>
        )}
        <div className="flex justify-end">
          <MenuButton primary onClick={onClose}>
            {controls.close}
          </MenuButton>
        </div>
      </div>
    </Dialog>
  );
}
