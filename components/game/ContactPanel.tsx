"use client";

import { AnimatePresence, motion } from "framer-motion";
import type { GameContent } from "@/game/types";
import { Key } from "./ControlsTable";
import { DetailLinkButton, DetailPanel } from "./DetailPanel";
import { Icon } from "./icons";
import { isFreeFlight, NARROW, useHud, useMedia, useSession, useTap } from "./session";

export function ContactLinks({ contact }: { contact: GameContent["contact"] }) {
  const links = [
    { label: contact.emailCta, href: `mailto:${contact.email}` },
    ...contact.links,
    { label: contact.cv.label, href: contact.cv.href, download: contact.cv.fileName },
  ];
  return (
    <div className="flex flex-wrap gap-2">
      {links.map((link) => (
        <DetailLinkButton key={link.href} link={link} />
      ))}
    </div>
  );
}

interface ContactPanelProps {
  touch: boolean;
  /** İletişim istasyonunun yanındayken panel, istasyonun ayrıntı kartının yerini tutar. */
  atBeacon: boolean;
}

function ContactPanel({ touch, atBeacon }: ContactPanelProps) {
  const { content, contact: panel } = useSession();
  const { hud, bodies } = content.strings;
  const { contact } = content;
  const closeTap = useTap(panel.toggle);

  return (
    <motion.section
      aria-label={hud.contact}
      initial={{ opacity: 0, x: 48 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 48, transition: { duration: 0.2 } }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      className={`glass pointer-events-auto flex min-h-24 w-full flex-col overflow-hidden rounded-3xl bg-deep/88! ${
        // Masaüstünde sağ kenara yapışık çekmece.
        touch ? "" : "md:mt-auto md:w-76 md:rounded-r-none md:border-r-0!"
      } ${atBeacon ? "border-neon/70! shadow-[0_0_40px_-8px_rgba(56,189,248,0.7)]!" : ""}`}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 py-2 pr-2 pl-5">
        <h2 className="flex items-center gap-2 font-mono text-[11px] tracking-[0.18em] text-neon uppercase">
          {atBeacon ? bodies.beaconName : hud.contact}
          {!touch && <Key>C</Key>}
        </h2>
        <button
          type="button"
          aria-label={hud.contactClose}
          {...closeTap}
          className="focus-ring grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-muted transition-colors hover:text-ink"
        >
          <Icon name="close" className="h-4 w-4" />
        </button>
      </header>
      <div className="min-h-0 touch-pan-y overflow-y-auto overscroll-contain px-5 pb-5 select-text">
        <p className="font-display text-lg leading-tight font-bold short:hidden">
          {contact.title}
        </p>
        <p className="mt-1.5 text-xs leading-relaxed text-muted short:hidden">{contact.subtitle}</p>
        <p className="mt-2 mb-3 short:mt-0 font-mono text-xs break-all text-ink">{contact.email}</p>
        <ContactLinks contact={contact} />
      </div>
    </motion.section>
  );
}

/**
 * Sağ kenar: üstte yörüngedeki gövdenin kartı, altta iletişim paneli. İkisi aynı
 * sütunu paylaştığından hiçbir yükseklikte üst üste binmez; dar ve dokunmatik
 * ekranda tek kart sığar, açık iletişim paneli ayrıntı kartının yerine geçer.
 */
export function SideDock({ hideDetail }: { hideDetail: boolean }) {
  const { content, world, contact } = useSession();
  const { hud } = content.strings;
  const touch = useHud((s) => s.touch);
  const narrow = useMedia(NARROW);
  const warpReady = useHud((s) => s.warpReady);
  const free = useHud(isFreeFlight);
  const atBeacon = useHud(
    (s) => s.orbitBodyId !== null && world.bodyById[s.orbitBodyId]?.kind === "beacon",
  );
  const open = free && contact.open;

  // Işık hızı hazırken kart kısalır: yatay telefonda ışık hızı düğmelerine, dar
  // pencerede istemlere (GameHud → BottomNotices) yer açar. Dokunmatikte alt köşeler
  // kumandalara ait olduğundan kart üstte durur.
  const place = touch
    ? `inset-x-3 top-[calc(env(safe-area-inset-top)+7.75rem)] max-h-[34svh] landscape:left-auto landscape:w-80 short:top-15 short:right-[max(0.75rem,env(safe-area-inset-right))] ${
        warpReady ? "short:max-h-[calc(100svh-16.5rem)]" : "short:max-h-[calc(100svh-13rem)]"
      }`
    : `inset-x-3 bottom-3 md:inset-x-auto md:top-24 md:right-0 md:bottom-64 md:max-h-none md:w-102 md:items-end lg:bottom-44 ${
        open ? "xl:bottom-8" : ""
      } ${warpReady ? "max-h-[26svh]" : "max-h-[30svh]"}`;

  return (
    <div className={`absolute flex flex-col gap-4 ${place}`}>
      <p role="status" className="sr-only">
        {open ? `${hud.contact}: ${content.contact.email}` : ""}
      </p>
      <DetailPanel hidden={hideDetail || (open && (touch || narrow))} />
      <AnimatePresence>
        {open && <ContactPanel key="contact" touch={touch} atBeacon={atBeacon} />}
      </AnimatePresence>
    </div>
  );
}
