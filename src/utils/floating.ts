// The arithmetic of the small call window, on its own so that it can be tested.
export type Spot = { x: number; y: number; width: number };
/** `top`: what stands at the top of the screen and must not be covered. */
export type Room = { width: number; height: number; margin: number; top?: number };
export type Size = { ratio: number; least: number; most: number };

export const within = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));
/** The widest the window may be: up to the edges of the screen, whichever way it runs out first. */
export const widest = (room: Room, size: Size) => Math.max(size.least, Math.min(size.most, room.width - room.margin * 2, (room.height - (room.top ?? 0) - room.margin * 2) / size.ratio));

/** How wide the window of a video call is at first, and between which widths two fingers can take it. */
export function pictureLimits(screenWidth: number) {
  const start = Math.round(within(screenWidth * 0.32, 104, 168));
  return { start, least: 92, most: Math.round(within(screenWidth * 0.75, start * 2, 440)) };
}
/** Where the window is when it still fills the screen; it shrinks from there. */
export const wholeScreen = (room: Room, size: Size): Spot => ({ x: 0, y: (room.height - room.width * size.ratio) / 2, width: room.width });

/** The nearest place where the whole window is on the screen. */
export function fit(spot: Spot, room: Room, size: Size): Spot {
  const width = within(spot.width, size.least, widest(room, size));
  return {
    width,
    x: within(spot.x, room.margin, room.width - width - room.margin),
    y: within(spot.y, (room.top ?? 0) + room.margin, room.height - width * size.ratio - room.margin),
  };
}

/** Where it comes to rest when let go at this speed (pixels a millisecond): it glides on, then goes to the nearer side. */
export function restingPlace(spot: Spot, speed: { x: number; y: number }, room: Room, size: Size): Spot {
  const glide = 160;
  const middle = spot.x + speed.x * glide + spot.width / 2;
  return fit({ width: spot.width, x: middle < room.width / 2 ? 0 : room.width, y: spot.y + speed.y * glide }, room, size);
}

/** Past its limits the window still follows the fingers, but a third as far, like a rubber band. */
export function stretched(width: number, least: number, most: number) {
  return width < least ? least - (least - width) * 0.3 : width > most ? most + (width - most) * 0.3 : width;
}

/** Two fingers: the point between them stays between them while the window grows or shrinks. */
export function pinched(from: Spot, start: { x: number; y: number; apart: number }, now: { x: number; y: number; apart: number }, room: Room, size: Size): Spot {
  const width = stretched(from.width * (now.apart / Math.max(1, start.apart)), size.least, widest(room, size));
  const scale = width / from.width;
  return { width, x: now.x - (start.x - from.x) * scale, y: now.y - (start.y - from.y) * scale };
}

/** One step of a spring with no bounce to speak of. `dt` in seconds, so 60, 120 and 165 frames a second all look the same. */
export function springStep(value: number, speed: number, target: number, dt: number): [value: number, speed: number] {
  const stiffness = 320;
  const damping = 33;
  let left = dt;
  while (left > 0) {
    const step = Math.min(left, 1 / 240);
    speed += (-stiffness * (value - target) - damping * speed) * step;
    value += speed * step;
    left -= step;
  }
  return [value, speed];
}
