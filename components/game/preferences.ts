const SOUND = "portfolyo:3d-sound";
const CONTACT = "portfolyo:3d-contact";

/** Depolama kapalıysa (gizli mod vb.) `null` döner; çağıran varsayılanı kullanır. */
function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Kaydedilemezse tercih yalnızca bu oturumda geçerli olur.
  }
}

/** Varsayılan: ses açık. */
export const readMuted = () => read(SOUND) === "off";
export const saveMuted = (muted: boolean) => write(SOUND, muted ? "off" : "on");

/** Varsayılan: yalnızca ayrıntı kartına da yer kalan geniş masaüstü ekranda açık. */
export function readContactOpen(): boolean {
  const saved = read(CONTACT);
  if (saved !== null) return saved === "open";
  return window.matchMedia("(min-width: 1280px) and (min-height: 700px) and (pointer: fine)")
    .matches;
}
export const saveContactOpen = (open: boolean) => write(CONTACT, open ? "open" : "closed");
