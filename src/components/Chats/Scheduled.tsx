// Messages that go out later: the sheet with the time wheels, and the list of what waits in a chat.
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../Icon";
import { Sheet } from "./Dialogs";
import { api, isSupabaseChatMode } from "../../services/api";
import { shortText } from "../../utils/shortText";
import { t } from "../../i18n";
import { sendText } from "../../utils/outbox";
import type { ScheduledMessage } from "../../types";

const rowHeight = 40;
const daysAhead = 365;
const minuteMs = 60_000;

const dayFrom = (offset: number) => { const day = new Date(); day.setHours(0, 0, 0, 0); day.setDate(day.getDate() + offset); return day; };
const dayName = (day: Date) => day.toLocaleDateString([], { day: "numeric", month: "short", ...(day.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
const clockName = (time: Date) => time.toLocaleTimeString("en-US", { hour: "numeric", ...(time.getMinutes() ? { minute: "2-digit" } : {}), hour12: true }).toLowerCase();
/** "today at 5 pm", "tomorrow at 9:30 am" or "31 Dec at 10 pm". */
export function whenName(time: Date) {
  const day = time.toDateString();
  const at = clockName(time);
  return day === dayFrom(0).toDateString() ? t("today at {time}", { time: at }) : day === dayFrom(1).toDateString() ? t("tomorrow at {time}", { time: at }) : t("{day} at {time}", { day: dayName(time), time: at });
}

const days = () => Array.from({ length: daysAhead }, (_, offset) => offset === 0 ? t("Today") : dayFrom(offset).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }));
const hours = Array.from({ length: 12 }, (_, place) => String(place + 1));
const minutes = Array.from({ length: 60 }, (_, place) => String(place).padStart(2, "0"));
const halves = ["AM", "PM"];

/** One wheel: it is an ordinary scrolled list that stops on a row, so it feels the way the phone scrolls. */
function Wheel({ label, items, value, onChange }: { label: string; items: string[]; value: number; onChange: (place: number) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const rest = useRef(0);
  useEffect(() => {
    if (list.current) list.current.scrollTop = value * rowHeight;
    return () => window.clearTimeout(rest.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (place: number) => list.current?.scrollTo({ top: Math.max(0, Math.min(items.length - 1, place)) * rowHeight, behavior: "smooth" });
  return <div ref={list} className="time-wheel" role="spinbutton" tabIndex={0} aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={items.length - 1} aria-valuetext={items[value]}
    onKeyDown={(event) => {
      const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 }[event.key];
      if (!by) return;
      event.preventDefault();
      go(value + by);
    }}
    onScroll={(event) => {
      const at = event.currentTarget.scrollTop;
      window.clearTimeout(rest.current);
      rest.current = window.setTimeout(() => onChange(Math.max(0, Math.min(items.length - 1, Math.round(at / rowHeight)))), 60);
    }}>
    {items.map((item, place) => <span key={item} aria-hidden="true" className={place === value ? "is-chosen" : ""} onClick={() => go(place)}>{item}</span>)}
  </div>;
}

/** Asks when to send. `onPick` rejects with the reason when the time was not taken. */
export function ScheduleSheet({ first, onPick, onClose }: { first?: string; onPick: (sendAt: string) => Promise<unknown>; onClose: () => void }) {
  const [start] = useState(() => {
    const fallback = Math.ceil((Date.now() + 60 * minuteMs) / (5 * minuteMs)) * 5 * minuteMs;
    return new Date(first && Date.parse(first) > Date.now() ? first : fallback);
  });
  const [dayNames] = useState(days);
  const [day, setDay] = useState(() => { const from = new Date(start); from.setHours(0, 0, 0, 0); return Math.max(0, Math.min(daysAhead - 1, Math.round((from.getTime() - dayFrom(0).getTime()) / 86_400_000))); });
  const [hour, setHour] = useState((start.getHours() + 11) % 12);
  const [minute, setMinute] = useState(start.getMinutes());
  const [half, setHalf] = useState(start.getHours() < 12 ? 0 : 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const time = dayFrom(day);
  time.setHours((hour + 1) % 12 + half * 12, minute);
  const past = time.getTime() <= Date.now();
  const pick = async () => {
    if (time.getTime() <= Date.now()) return setError(t("Choose a time that is still to come."));
    setBusy(true);
    setError("");
    try { await onPick(time.toISOString()); onClose(); } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Could not schedule this message."));
      setBusy(false);
    }
  };
  return <Sheet title={t("Schedule message")} onClose={onClose} className="schedule-sheet">
    <p className="tg-sheet-text">{t("Choose the date and time to send the message. Time zone is based on your device settings.")}</p>
    <div className="time-wheels no-drag">
      <Wheel label={t("Date")} items={dayNames} value={day} onChange={setDay} />
      <Wheel label={t("Hour")} items={hours} value={hour} onChange={setHour} />
      <Wheel label={t("Minute")} items={minutes} value={minute} onChange={setMinute} />
      <Wheel label={t("AM or PM")} items={halves} value={half} onChange={setHalf} />
    </div>
    {error && <p className="schedule-error" role="alert">{shortText(error)}</p>}
    <div className="schedule-actions">
      <button type="button" className="primary-button" disabled={busy || past} aria-busy={busy} onClick={() => void pick()}>{past ? t("Choose a later time") : t(day > 1 ? "Send on {when}" : "Send {when}", { when: whenName(time) })}</button>
      <button type="button" className="schedule-cancel" onClick={onClose}>{t("Cancel")}</button>
    </div>
  </Sheet>;
}

/** What this person has waiting, in all chats; kept up to date by the "inchat:scheduled" event (App.tsx). */
export function useScheduled(userId: string) {
  const [items, setItems] = useState<ScheduledMessage[]>([]);
  const load = useCallback(() => {
    if (!isSupabaseChatMode) void api.scheduled(userId).then((answer) => setItems(answer.items), () => undefined);
  }, [userId]);
  useEffect(() => {
    load();
    const onShown = () => { if (!document.hidden) load(); };
    window.addEventListener("inchat:scheduled", load);
    document.addEventListener("visibilitychange", onShown);
    return () => { window.removeEventListener("inchat:scheduled", load); document.removeEventListener("visibilitychange", onShown); };
  }, [load]);
  return [items, setItems] as const;
}

export function ScheduledList({ userId, items, onItems, onClose }: { userId: string; items: ScheduledMessage[]; onItems: (items: ScheduledMessage[]) => void; onClose: () => void }) {
  const [moving, setMoving] = useState<ScheduledMessage | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  // The last one has gone out or was deleted: there is nothing left to show.
  useEffect(() => { if (!items.length) onClose(); }, [items.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (id: string, work: () => Promise<{ items: ScheduledMessage[] }>) => {
    setBusy(id);
    setError("");
    try { onItems((await work()).items); } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("That did not work. Try again."));
      window.dispatchEvent(new Event("inchat:scheduled"));
    }
    setBusy("");
  };
  /** Taken off the waiting list and sealed afresh for the devices of now; the outbox keeps it until it has gone. */
  const sealAgain = async (item: ScheduledMessage) => {
    if (!item.text) throw new Error(t("This message cannot be opened yet."));
    const left = await api.deleteScheduled(userId, item.id);
    sendText(item.chatId, item.text);
    return left;
  };
  return <Sheet title={items.length === 1 ? t("1 scheduled message") : t("{length} scheduled messages", { length: items.length })} onClose={onClose} className="scheduled-sheet">
    {error && <p className="schedule-error" role="alert">{shortText(error)}</p>}
    {items.map((item) => <article key={item.id} className="scheduled-item">
      <small className={item.failed ? "is-failed" : ""}><Icon name={item.failed ? "warning" : "timer"} size={15} />{item.failed ? item.again ? t("Not sent: someone's devices changed. Send it again.") : t("Not sent: you can no longer write to this chat") : t("Sends {when}", { when: whenName(new Date(item.sendAt)) })}</small>
      <p>{item.text || (item.sealed ? t("Waiting for this message") : "")}</p>
      <div>
        <button type="button" disabled={busy === item.id} onClick={() => void act(item.id, () => item.sealed || item.again ? sealAgain(item) : api.sendScheduled(userId, item.id))}>{item.again ? t("Send again") : t("Send now")}</button>
        <button type="button" disabled={busy === item.id} onClick={() => setMoving(item)}>{t("Change time")}</button>
        <button type="button" className="is-danger" disabled={busy === item.id} onClick={() => void act(item.id, () => api.deleteScheduled(userId, item.id))}>{t("Delete")}</button>
      </div>
    </article>)}
    {moving && <ScheduleSheet first={moving.sendAt} onClose={() => setMoving(null)} onPick={async (sendAt) => onItems((await api.moveScheduled(userId, moving.id, sendAt)).items)} />}
  </Sheet>;
}
