// Drawn here because the icon font holds only the app's older icons.
const paths = {
  flash: "M13 3 5 13.5h5.5L11 21l8-10.5h-5.5z",
  flashOff: "M13 3 9.6 7.5m-2.2 2.9L5 13.5h5.5L11 21l3.4-4.4m2-2.7L19 10.5h-5.5M4 4l16 16",
  crop: "M7 2.5V17h14.5M2.5 7H17v14.5",
  draw: "M4 20c4 .6 5.2-1 5.2-3 0-1.7-1.3-2.7-2.7-2.700C4.6 14.3 4.7 17 4 20zM9.5 13.5 19 4l1.5 1.5-9 9.5",
  text: "M5 6V4.5h14V6M12 4.5v15M9 19.5h6",
  filter: "M9 14.5a5 5 0 1 1 0-10 5 5 0 0 1 0 10zM15.5 14.5a5 5 0 1 1 0-9.5M12.5 19.5a5 5 0 1 1 5-5",
  rotate: "M4 12a8 8 0 1 0 2.6-5.900M4 4v4.5h4.5",
  undo: "M9 7 4.5 11.5 9 16M5 11.5h9a5 5 0 0 1 0 10h-3",
  timer: "M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2.5 2M9.5 2.5h5",
  target: "M12 18.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3",
  lock: "M7 10.5V8a5 5 0 0 1 10 0v2.5M5.5 10.5h13v10h-13z",
  up: "M6 14.5 12 8.5l6 6",
  effects: "M12 3.5l1.7 5.3 5.3 1.7-5.3 1.700L12 17.5l-1.7-5.300L5 10.5l5.3-1.700zM18.5 16l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z",
  gif: "M3.5 6h17v12h-17zM9.5 10.300c-.5-.5-1-.8-1.7-.8-1.3 0-2 1-2 2.5s.7 2.5 2 2.5c.8 0 1.4-.3 1.8-.8V12H8.300M12.5 9.5v5M15.5 14.5v-5h3M15.5 12h2.5",
  sticker: "M19.5 12.5V7A2.5 2.5 0 0 0 17 4.5H7A2.5 2.5 0 0 0 4.5 7v10A2.5 2.5 0 0 0 7 19.5h5.5zM12.5 19.5V15a2.5 2.5 0 0 1 2.5-2.5h4.5M8.5 9.5h.01M14 9.5h.01",
  trash: "M4.5 6.5h15M9.5 6V4.5h5V6M6.5 6.5l.8 13h9.400l.8-13M10 10.5v5M14 10.5v5",
  keyboardDown: "M3.5 5.5h17v9h-17zM7 8.5h.01M11 8.5h.01M15 8.5h.01M7.5 11.5h9M9.5 18l2.5 2.5 2.5-2.5",
} as const;

export function ShareIcon({ name, size = 22 }: { name: keyof typeof paths; size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
