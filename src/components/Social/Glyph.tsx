// INChat's own line icons for the social pages: one stroke weight, with a filled state for the active tab.
import type { ReactNode } from "react";

const shapes = {
  home: <path d="M3.5 10.2 12 3l8.5 7.2V20a1 1 0 0 1-1 1h-4.8v-6.2H9.3V21H4.5a1 1 0 0 1-1-1z" />,
  reels: <><rect x="3" y="3" width="18" height="18" rx="5" /><path d="M10 8.4v7.2l6-3.6z" /></>,
  send: <><path d="M21 3.2 2.8 9.4l8 3.8L21 3.2 14.6 21.2l-3.8-8" /></>,
  chats: <><path d="M4 4.5h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9l-4 3.3v-3.3H4a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z" /><path d="M21.5 9v7.5a2 2 0 0 1-2 2h-.8v2.7l-3.4-2.7h-3.8" /></>,
  search: <><circle cx="10.8" cy="10.8" r="7.3" /><path d="m16.3 16.3 4.9 4.9" /></>,
  heart: <path d="M12 20.6S3 15.2 3 8.9A4.9 4.9 0 0 1 7.9 4c1.8 0 3.2.9 4.1 2.4C12.9 4.9 14.3 4 16.1 4A4.9 4.9 0 0 1 21 8.9c0 6.3-9 11.7-9 11.7z" />,
  comment: <path d="M20.6 17.1A9.4 9.4 0 1 0 17 20.6l4 .9z" />,
  repost: <path d="M4 11V9a4 4 0 0 1 4-4h11m0 0-3-3m3 3-3 3M20 13v2a4 4 0 0 1-4 4H5m0 0 3 3m-3-3 3-3" />,
  save: <path d="M5 3h14v18l-7-6.4L5 21z" />,
  plus: <path d="M12 4v16M4 12h16" />,
  lines: <path d="M4 9h16M4 15.5h10" />,
  bars: <path d="M3.5 6h17M3.5 12h17M3.5 18h17" />,
  grid: <path d="M3 3h5v5H3zM9.5 3h5v5h-5zM16 3h5v5h-5zM3 9.5h5v5H3zM9.5 9.5h5v5h-5zM16 9.5h5v5h-5zM3 16h5v5H3zM9.5 16h5v5h-5zM16 16h5v5h-5z" />,
  person: <><rect x="3" y="4" width="18" height="17" rx="4" /><circle cx="12" cy="11" r="2.8" /><path d="M6.8 20.5a5.4 5.4 0 0 1 10.4 0" /></>,
  addUser: <><circle cx="10" cy="8" r="3.8" /><path d="M3 20a7 7 0 0 1 14 0M19 7v6M16 10h6" /></>,
  users: <><circle cx="9" cy="8.5" r="3.6" /><path d="M2.5 19.5a6.5 6.5 0 0 1 13 0M16 5.3a3.4 3.4 0 0 1 0 6.5M18.2 14.2a6 6 0 0 1 3.3 5.3" /></>,
  compose: <><path d="M20 12.5V18a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h5.5" /><path d="M9 15l.8-3.3L18.6 3a1.8 1.8 0 0 1 2.5 2.5l-8.8 8.7z" /></>,
  back: <path d="M20.5 12h-17m7-7-7 7 7 7" />,
  dots: <><circle cx="12" cy="5" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="12" cy="19" r="1.2" /></>,
  music: <><path d="M9 18V5l11-2v12.5" /><circle cx="6.2" cy="18" r="2.8" /><circle cx="17.2" cy="15.5" r="2.8" /></>,
  sparkle: <path d="M10 4l1.8 5.2L17 11l-5.2 1.8L10 18l-1.8-5.2L3 11l5.2-1.8zM18.5 3v4M16.5 5h4M18.5 16v4M16.5 18h4" />,
  timer: <><circle cx="12" cy="12" r="9" /><path d="M12 6.8V12l3.2 2.2" /></>,
  flash: <path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z" />,
  flashOff: <><path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z" /><path d="m3 3 18 18" /></>,
  flip: <path d="M20 8.5A8.5 8.5 0 0 0 4.6 7.3M4 3.5v4h4M4 15.5a8.5 8.5 0 0 0 15.4 1.2m.6 3.8v-4h-4" />,
  gallery: <><rect x="3" y="3" width="18" height="18" rx="4" /><circle cx="8.6" cy="8.6" r="1.6" /><path d="m3.5 17 5-4.6 4 3.6 3.4-2.8 4.6 4.2" /></>,
  gear: <><circle cx="12" cy="12" r="3.2" /><path d="M12 2.8l1.6 2.6 3-.6.7 3 2.9 1-1.2 2.9 1.2 2.9-2.9 1-.7 3-3-.6L12 21.2l-1.6-2.6-3 .6-.7-3-2.9-1L5 12.3 3.8 8.8l2.9-1 .7-3 3 .6z" /></>,
  lock: <><rect x="4.5" y="10" width="15" height="11" rx="3" /><path d="M8 10V7.5a4 4 0 0 1 8 0V10M12 14.3v2.6" /></>,
  close: <path d="M5 5l14 14M19 5 5 19" />,
  check: <path d="m4.5 12.8 5 5L19.8 6.5" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5.2l3.4 2" /></>,
  mute: <path d="M4 9.5v5h3.6l5 4V5.5l-5 4zM16.5 9.5l5 5M21.5 9.5l-5 5" />,
  sound: <path d="M4 9.5v5h3.6l5 4V5.5l-5 4zM16.2 9a4.2 4.2 0 0 1 0 6M18.8 6.5a7.8 7.8 0 0 1 0 11" />,
  call: <path d="M6.6 3.5 9.5 4l1.2 4.2-2.2 1.7a12.5 12.5 0 0 0 5.6 5.6l1.7-2.2 4.2 1.2.5 2.900a2 2 0 0 1-2 2.6C10.8 20 4 13.2 4 5.5a2 2 0 0 1 2.6-2z" />,
  down: <path d="m6 9.5 6 6 6-6" />,
  right: <path d="m9.5 6 6 6-6 6" />,
  link: <path d="M10 14a4.5 4.5 0 0 0 6.6.4l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.5 1.5M14 10a4.5 4.5 0 0 0-6.6-.4l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.5-1.5" />,
  bell: <path d="M6 10a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 15 6 10zM10 20a2.2 2.2 0 0 0 4 0" />,
  text: <path d="M4 18 9 6h1l5 12M5.8 14h7.4M15.5 18l3-7h.8l2.7 7M16.6 15.5h4.6" />,
  edit: <path d="M4 20l1-4.5L16.5 4a2 2 0 0 1 3 3L8.5 19z" />,
  trash: <path d="M4 6.5h16M9 6.5V4h6v2.5M6.5 6.5 7.5 20h9l1-13.5M10 10.5v6M14 10.5v6" />,
  eyeOff: <path d="M3 3l18 18M10 6.2A9.6 9.6 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-3 3.6M6.300 7.7A15.6 15.6 0 0 0 2.5 12s3.5 6 9.5 6a9 9 0 0 0 4-.9" />,
  report: <><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5M12 16v.2" /></>,
  share: <path d="M12 15V3.5m0 0L8 7.5m4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />,
  archive: <path d="M3.5 4h17v4.5h-17zM5 8.5V20h14V8.5M10 12.5h4" />,
  play: <path d="M8 5v14l11-7z" />,
  moon: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" />,
} satisfies Record<string, ReactNode>;

export type GlyphName = keyof typeof shapes;

export function Glyph({ name, size = 24, filled = false }: { name: GlyphName; size?: number; filled?: boolean }) {
  // An open shape cannot be filled, so its active state is a heavier line.
  const heavy = filled && (name === "search" || name === "grid" || name === "repost");
  const solid = name === "dots" || (filled && !heavy);
  return <svg className={`so-glyph${solid ? " is-filled" : ""}`} viewBox="0 0 24 24" width={size} height={size} fill={solid ? "currentColor" : "none"} stroke="currentColor" strokeWidth={heavy ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {filled && name === "reels"
      ? <><rect x="3" y="3" width="18" height="18" rx="5" /><path d="M10 8.4v7.2l6-3.6z" fill="var(--glyph-cut, var(--app-bg))" stroke="none" /></>
      : filled && name === "person"
        ? <><rect x="3" y="4" width="18" height="17" rx="4" /><circle cx="12" cy="11" r="2.8" fill="var(--app-bg)" stroke="none" /><path d="M6.8 20.5a5.4 5.4 0 0 1 10.4 0z" fill="var(--app-bg)" stroke="none" /></>
        : shapes[name]}
  </svg>;
}
