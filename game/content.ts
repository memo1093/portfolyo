import {
  experienceSpan,
  experienceTech,
  profile,
  projectMeta,
  school,
  skillGroups,
} from "@/data/profile";
import type { Dictionary } from "@/dictionaries/types";
import type { Locale } from "@/lib/i18n";
import type { GameContent } from "./types";

/**
 * Sözlük + dilden bağımsız veriyi 3D modun içeriğine dönüştürür.
 * Saf fonksiyondur; sunucu layout'unda çalışır ve sonucu istemciye prop olarak geçer.
 */
export function buildGameContent(dict: Dictionary, lang: Locale): GameContent {
  return {
    lang,
    strings: dict.game,
    profile: {
      name: profile.name,
      role: dict.hero.role,
      years: dict.hero.years,
      tagline: dict.hero.tagline,
    },
    projects: dict.projects.items.flatMap((item) => {
      const meta = projectMeta[item.id];
      if (!meta) return [];
      return {
        id: item.id,
        title: item.title,
        description: item.description,
        company: meta.company,
        tech: meta.tech,
        planet: meta.planet,
        ring: meta.ring ?? false,
      };
    }),
    skills: skillGroups.map((group) => ({
      id: group.id,
      title: dict.skills.groups[group.id].title,
      caption: dict.skills.groups[group.id].caption,
      cols: group.cols,
      items: group.items,
    })),
    experience: dict.experience.items.flatMap((item) => {
      const span = experienceSpan[item.id];
      if (!span) return [];
      return { ...item, ...span, tech: experienceTech[item.id] ?? [] };
    }),
    education: {
      school: school.name,
      years: school.years,
      degree: dict.education.degree,
      field: dict.education.field,
      certsTitle: dict.education.certsTitle,
      certs: dict.education.certs,
    },
    contact: {
      title: dict.contact.title,
      subtitle: dict.contact.subtitle,
      email: profile.email,
      emailCta: dict.contact.emailCta,
      links: [
        { label: "GitHub", href: profile.github.url },
        { label: "LinkedIn", href: profile.linkedin.url },
      ],
      cv: {
        label: dict.cv.download,
        href: `/${lang}/cv.pdf`,
        fileName: dict.cv.fileName,
      },
    },
  };
}
