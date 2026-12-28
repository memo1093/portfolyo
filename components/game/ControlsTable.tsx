"use client";

import { useSession } from "./session";

export const Key = ({ children }: { children: string }) => (
  <kbd className="inline-grid h-6 min-w-6 place-items-center rounded-md border border-white/20 border-b-white/40 bg-white/8 px-1.5 font-mono text-[11px] text-ink">
    {children}
  </kbd>
);

export function ControlsTable({ touch }: { touch: boolean }) {
  const { controls: c, warp } = useSession().content.strings;

  if (touch) {
    const rows = [
      c.touchSteer,
      c.touchBoost,
      c.touchBrake,
      c.touchRoll,
      c.touchOrbit,
      warp.promptTouch,
    ];
    return (
      <ul className="grid gap-1.5 text-left text-xs text-muted">
        {rows.map((row) => (
          <li key={row} className="flex items-center gap-2">
            <span aria-hidden className="h-1 w-1 shrink-0 rounded-full bg-neon" />
            {row}
          </li>
        ))}
      </ul>
    );
  }

  const rows = [
    { keys: ["W", "A", "S", "D"], label: c.steer },
    { keys: ["Q", "E"], label: c.roll },
    { keys: ["Shift"], label: c.boost },
    { keys: ["Ctrl", "X"], label: c.brake },
    { keys: ["Space"], label: c.warp },
    { keys: ["Tab"], label: c.cycle },
    { keys: ["O"], label: c.orbit },
    { keys: ["M"], label: c.sound },
    { keys: ["C"], label: c.contact },
    // Uçuşta Tab motora ait olduğundan klavyeyle çıkışın tek yolu duraklatmadır.
    { keys: ["P", "Esc"], label: c.pause },
    { keys: ["H"], label: c.help },
  ];

  return (
    <dl className="grid gap-x-8 gap-y-2 text-left gsm:grid-cols-2">
      {rows.map(({ keys, label }) => (
        <div key={label} className="flex items-center justify-between gap-4">
          <dt className="flex shrink-0 gap-1">
            {keys.map((key) => (
              <Key key={key}>{key}</Key>
            ))}
          </dt>
          <dd className="text-right text-xs text-muted">{label}</dd>
        </div>
      ))}
    </dl>
  );
}
