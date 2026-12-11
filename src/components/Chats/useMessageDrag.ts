import { useEffect, useRef, type RefObject } from "react";
import { carry, isCarrying } from "../../utils/carry";
import type { Message } from "../../types";

type Options = {
  on: boolean;
  selected: number[];
  /** The messages that move when this one is pulled: all the chosen ones, or just it. */
  messagesOf: (id: number) => Message[];
  label: (message: Message) => string;
  onStart: (messages: Message[]) => void;
  onDrop: (drop: string, messages: Message[]) => void;
  /** Choosing several by sliding over them. */
  onSweep: (ids: number[]) => void;
};

/** Pulling messages about, and sliding over several to choose them. */
export function useMessageDrag(area: RefObject<HTMLElement | null>, chatId: string, options: Options) {
  const now = useRef(options);
  now.current = options;
  /** True while the finger has been still long enough to lift a message. */
  const lifted = useRef(false);
  useEffect(() => {
    const box = area.current;
    if (!box) return;
    let timer = 0;
    let press: { x: number; y: number; id: number; touch: boolean } | null = null;
    let sweep: { x: number; y: number; from: number; on: boolean; base: number[]; adding: boolean } | null = null;
    let lastY = 0;
    const rows = () => [...box.querySelectorAll<HTMLElement>(".message-row[data-message-id]")].map((row) => ({ id: Number(row.dataset.messageId), box: row.getBoundingClientRect() }));
    const rowAt = (y: number) => {
      const list = rows();
      return list.findIndex((row) => y <= row.box.bottom) < 0 ? list.length - 1 : list.findIndex((row) => y <= row.box.bottom);
    };
    const paint = () => {
      if (!sweep?.on) return;
      const list = rows();
      const from = list.findIndex((row) => row.id === sweep!.from);
      const to = rowAt(lastY);
      const ids = list.slice(Math.min(from, to), Math.max(from, to) + 1).map((row) => row.id).filter((id) => id > 0);
      now.current.onSweep(sweep.adding ? [...new Set([...sweep.base, ...ids])] : sweep.base.filter((id) => !ids.includes(id)));
    };
    const edge = window.setInterval(() => {
      if (!sweep?.on) return;
      const { top, bottom } = box.getBoundingClientRect();
      const by = lastY < top + 90 ? -10 : lastY > bottom - 90 ? 10 : 0;
      if (by) { box.scrollTop += by; paint(); }
    }, 16);
    const drop = () => {
      window.clearTimeout(timer);
      if (sweep?.on) {
        const stop = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
        window.addEventListener("click", stop, { capture: true, once: true });
        window.setTimeout(() => window.removeEventListener("click", stop, true), 60);
      }
      press = null;
      sweep = null;
      lifted.current = false;
    };
    const down = (event: PointerEvent) => {
      drop();
      if (!now.current.on || event.button !== 0 || !event.isPrimary || !(event.target instanceof Element)) return;
      const target = event.target;
      const row = target.closest<HTMLElement>(".message-row[data-message-id]");
      const id = Number(row?.dataset.messageId);
      if (!row || !(id > 0)) return;
      const touch = event.pointerType !== "mouse";
      const start = { x: event.clientX, y: event.clientY };
      if (target.closest(".select-circle") || (!touch && target === row)) {
        sweep = { ...start, from: id, on: false, base: now.current.selected, adding: !now.current.selected.includes(id) };
        return;
      }
      if (!target.closest(".message-bubble") || (target.closest("a, input, textarea, select, video, .voice-player, .message-reactions, .message-actions, button:not(.shared-media-image-link)") && !now.current.selected.length)) return;
      press = { ...start, id, touch };
      const wait = touch ? 430 : target.closest("p") ? 300 : 0;
      if (wait) timer = window.setTimeout(() => { lifted.current = true; }, wait);
      else lifted.current = true;
    };
    const move = (event: PointerEvent) => {
      lastY = event.clientY;
      if (sweep) {
        if (!sweep.on && Math.abs(event.clientY - sweep.y) > 12) sweep.on = true;
        if (sweep.on) { window.getSelection()?.removeAllRanges(); paint(); }
        return;
      }
      if (!press) return;
      const far = Math.hypot(event.clientX - press.x, event.clientY - press.y);
      if (!lifted.current) {
        if (far > 10) drop();
        return;
      }
      if (far < (press.touch ? 14 : 8) || isCarrying()) return;
      const messages = now.current.messagesOf(press.id);
      const label = messages[0] ? now.current.label(messages[0]) : "";
      press = null;
      window.clearTimeout(timer);
      if (!messages.length) return;
      now.current.onStart(messages);
      carry(event.clientX, event.clientY, { label, count: messages.length, accepts: (spot) => /^(chat:|reply$|bin$)/.test(spot) && spot !== `chat:${chatId}`, onDrop: (spot) => { lifted.current = false; now.current.onDrop(spot, messages); } });
    };
    // While a message is lifted, the list stays where it is.
    const hold = (event: TouchEvent) => { if ((lifted.current || sweep) && event.cancelable) event.preventDefault(); };
    const native = (event: DragEvent) => { if (event.target instanceof Element && event.target.closest(".message-row")) event.preventDefault(); };
    box.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", drop);
    window.addEventListener("pointercancel", drop);
    box.addEventListener("touchmove", hold, { passive: false });
    box.addEventListener("dragstart", native);
    return () => {
      drop();
      window.clearInterval(edge);
      box.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", drop);
      window.removeEventListener("pointercancel", drop);
      box.removeEventListener("touchmove", hold);
      box.removeEventListener("dragstart", native);
    };
  }, [chatId]); // eslint-disable-line react-hooks/exhaustive-deps
  return lifted;
}
