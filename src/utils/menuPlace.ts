// Where the menu of a message stands: under the message or above it, on the message's own side, and whole on the screen.
type Box = { left: number; top: number; right: number; bottom: number };

const gap = 6;
/** The lower limit wins when there is no room for both, so the first line of a menu can always be reached. */
const between = (value: number, least: number, most: number) => Math.max(least, Math.min(value, most));

/** `room` is what can be seen between the bars. `most` is the height a menu may have there; a taller one scrolls. */
export function menuPlace(bubble: Box, menu: { width: number; height: number }, room: Box, mine: boolean, down: boolean) {
  const most = Math.max(0, room.bottom - room.top);
  const height = Math.min(menu.height, most);
  return {
    left: between(mine ? bubble.right - menu.width : bubble.left, room.left, room.right - menu.width),
    top: between(down ? bubble.bottom + gap : bubble.top - gap - height, room.top, room.bottom - height),
    most,
  };
}
