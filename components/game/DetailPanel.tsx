"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { BodyDef, DetailContent } from "@/game/types";
import { Icon } from "./icons";
import { blurAfterPointer, isFreeFlight, useHud, useSession, useTap } from "./session";

type DetailLink = NonNullable<DetailContent["links"]>[number];

/** Harici bağlantı yeni sekmede, CV indirme olarak, e-posta doğrudan açılır. */
export function DetailLinkButton({ link }: { link: DetailLink }) {
  const external = /^https?:/.test(link.href);
  return (
    <a
      href={link.href}
      download={link.download}
      onClick={blurAfterPointer}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className="focus-ring inline-flex items-center gap-1.5 rounded-full border border-neon/40 bg-neon/10 px-4 py-2 text-xs font-semibold break-all text-neon gshort:px-3 gshort:py-1.5 gshort:text-[11px] transition-colors hover:bg-neon/20"
    >
      {link.label}
      {external && <span aria-hidden>↗</span>}
    </a>
  );
}

function DetailCard({ body, touch }: { body: BodyDef; touch: boolean }) {
  const { hud, controls } = useSession().content.strings;
  // Kart yörüngeden çıkınca sökülür; kapatma tercihi yalnızca bu yörünge için geçerlidir.
  const [open, setOpen] = useState(true);
  const toggleTap = useTap(() => setOpen((v) => !v));
  const locked = useHud((s) => s.orbitLock);
  const { detail } = body;

  const orbitMark = (
    <span className="flex items-center gap-2 font-mono text-[10px] tracking-[0.18em] text-emerald-300 uppercase">
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
      {locked ? hud.orbit : hud.inRange}
    </span>
  );

  return (
    <motion.article
      initial={{ opacity: 0, y: touch ? -16 : 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      className={`glass pointer-events-auto flex min-h-24 w-full flex-col overflow-hidden rounded-3xl bg-deep/88! gshort:min-h-0 gshort:rounded-2xl ${
        touch ? "" : "gmd:mr-6 gmd:w-96"
      }`}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 py-2 pr-2 pl-5 gshort:py-0.5 gshort:pl-4">
        {orbitMark}
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? controls.close : detail.title}
          {...toggleTap}
          className="focus-ring flex min-h-9 min-w-9 cursor-pointer items-center justify-center gap-2 rounded-full px-2 text-xs text-muted transition-colors hover:text-ink"
        >
          {!open && <span className="truncate">{detail.title}</span>}
          <Icon name={open ? "close" : "down"} className="h-4 w-4 shrink-0" />
        </button>
      </header>

      {open && (
        <div className="min-h-0 touch-pan-y overflow-y-auto overscroll-contain px-5 pb-5 select-text gshort:px-4 gshort:pb-3">
          <p className="font-mono text-[11px] tracking-[0.18em] text-neon uppercase gshort:text-[9px]">
            {detail.eyebrow}
          </p>
          <h2 className="mt-1.5 font-display text-xl leading-tight font-bold gshort:mt-1 gshort:text-[15px]">{detail.title}</h2>
          {detail.subtitle && <p className="mt-1.5 text-sm text-aurora gshort:mt-0.5 gshort:text-xs">{detail.subtitle}</p>}
          {detail.badge && (
            <p className="mt-3 inline-flex rounded-full border border-ember/40 bg-ember/10 px-3 py-1 text-xs text-ember gshort:mt-2 gshort:px-2.5 gshort:py-0.5 gshort:text-[11px]">
              {detail.badge}
            </p>
          )}
          {detail.body && (
            <p className="mt-3 text-sm leading-relaxed text-ink/90 gshort:mt-2 gshort:text-xs gshort:leading-normal">{detail.body}</p>
          )}
          {detail.listTitle && (
            <h3 className="mt-4 text-sm font-semibold text-ink gshort:mt-2.5 gshort:text-xs">{detail.listTitle}</h3>
          )}
          {detail.bullets && detail.bullets.length > 0 && (
            <ul className="mt-2 grid gap-2 text-sm leading-relaxed text-muted gshort:mt-1.5 gshort:gap-1 gshort:text-xs gshort:leading-normal">
              {detail.bullets.map((bullet) => (
                <li key={bullet} className="flex gap-2.5">
                  <span aria-hidden className="mt-2 h-1 w-1 shrink-0 rounded-full bg-plasma gshort:mt-1.5" />
                  {bullet}
                </li>
              ))}
            </ul>
          )}
          {detail.tags && detail.tags.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-1.5 gshort:mt-2.5 gshort:gap-1">
              {detail.tags.map((tag) => (
                <li
                  key={tag}
                  className="rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-ink/90 gshort:px-2 gshort:py-0.5 gshort:text-[10px]"
                >
                  {tag}
                </li>
              ))}
            </ul>
          )}
          {detail.links && (
            <div className="mt-4 flex flex-wrap gap-2 gshort:mt-2.5 gshort:gap-1.5">
              {detail.links.map((link) => (
                <DetailLinkButton key={link.href} link={link} />
              ))}
            </div>
          )}
        </div>
      )}
    </motion.article>
  );
}

/** Yörüngeye girilince açılan ayrıntı kartı. */
export function DetailPanel({ hidden }: { hidden: boolean }) {
  const { world, content } = useSession();
  const touch = useHud((s) => s.touch);
  const id = useHud((s) => (isFreeFlight(s) ? s.orbitBodyId : null));
  const body = id && !hidden ? world.bodyById[id] : undefined;

  return (
    <>
      {/* Kartın tamamı değil, yalnızca varılan yer okunur. */}
      <p role="status" className="sr-only">
        {body ? `${content.strings.hud.inRange}: ${body.detail.title}` : ""}
      </p>
      <AnimatePresence>
        {/* İstasyonun içeriği iletişim panelinin aynısı; onun yanında panel açılır. */}
        {body && body.kind !== "beacon" && <DetailCard key={body.id} body={body} touch={touch} />}
      </AnimatePresence>
    </>
  );
}
