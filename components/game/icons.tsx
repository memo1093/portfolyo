const paths = {
  help: "M9.2 9a2.9 2.9 0 1 1 4.3 2.6c-.9.5-1.5 1.1-1.5 2.1M12 17.2v.1",
  pause: "M9 6v12M15 6v12",
  expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  shrink: "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5",
  exit: "M14 5h5v14h-5M4 12h10M7.5 8.5 4 12l3.5 3.5",
  close: "M6 6l12 12M18 6 6 18",
  up: "M6 14.5l6-6 6 6",
  down: "M6 9.5l6 6 6-6",
  rollLeft: "M5 5v5h5M5.6 10A7.5 7.5 0 1 1 5 14.5",
  rollRight: "M19 5v5h-5M18.4 10A7.5 7.5 0 1 0 19 14.5",
  swap: "M4 8h14l-3.5-3.5M20 16H6l3.5 3.5",
  soundOn: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4ZM15.5 9.2a4 4 0 0 1 0 5.6M18 6.7a7.5 7.5 0 0 1 0 10.6",
  soundOff: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4ZM16 9.5l5 5M21 9.5l-5 5",
  orbit: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM5.2 17.2c-2.4-1-2.7-3.2-.6-5.8 2.8-3.6 8.6-6.4 12.6-6 3.6.4 4.5 3 2.2 6.2-2.7 3.7-8.5 6.6-12.6 6.2",
  contact: "M4 6h16v12H4ZM4.5 7l7.5 6 7.5-6",
  bolt: "M13 3 5 13.5h6L10.5 21 19 10.5h-6L13 3Z",
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, className = "h-5 w-5" }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={paths[name]} />
    </svg>
  );
}
