// One message of a chat. It is drawn again only when something about this very message changes: typing, a new message or an
// opened menu leaves the others alone, however long the chat is.
import { memo } from "react";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { Icon } from "../Icon";
import { MessageContent } from "./MessageContent";
import { MessageText } from "./MessageText";
import { MessageProblem } from "./Sealed";
import { endsAsFile, FileName } from "./share/FileBadge";
import { t } from "../../i18n";
import { isSupabaseChatMode } from "../../services/chatBackend";
import { canMarkAdult } from "../../utils/adult";
import { personName } from "../../utils/kindWords";
import { iconList, nameDuo, nameVars } from "../../utils/looks";
import { discardMessage, justSent, retryMessage } from "../../utils/outbox";
import { clockTime, dayAndTime } from "../../utils/listTime";
import { getPrefs, quickReactions } from "../../utils/prefs";
import { shortText } from "../../utils/shortText";
import type { CallEntry, Message } from "../../types";
import { initials } from "../../utils/initials";

/** What a row can ask the chat to do. The functions keep their identity (see useStable). */
export type RowActions = {
  toggle: (id: number) => void;
  select: (id: number) => void;
  /** A message by its number, a call as "call-<number>". */
  openMenu: (id: number | string, anchor: Element) => void;
  closeMenu: () => void;
  react: (message: Message, emoji: string) => void;
  reply: (message: Message) => void;
  edit: (message: Message) => void;
  forward: (message: Message) => void;
  remove: (message: Message) => void;
  pin: (message: Message) => void;
  markAdult: (message: Message) => void;
  reveal: (id: number) => void;
  jump: (id: number) => void;
  openProfile: (id: string) => void;
  call: (kind: "voice" | "video") => void;
  removeCall: (call: CallEntry) => void;
  vote: (pollId: number, optionId: number, selected: boolean) => void;
  rsvp: (eventId: number, response: "going" | "interested" | "not_going") => void;
  /** Opens the menu once the finger has rested on the message. */
  holdLater: (id: number, anchor: Element, x: number, y: number) => void;
  holdMoved: (x: number, y: number) => void;
  cancelLongPress: () => void;
};

/** One finger, one tap: shared by all rows. `held`: the press has already opened a menu, so its click means nothing. */
export const tap = { timer: 0, held: false };

const noProfile = () => undefined;
const reactionEmojis = quickReactions;
export const canForward = (message: Message) => (["text", "media", "feed"].includes(message.kind) && !(message.payload?.kind === "media" && message.payload.once))
  || (message.payload?.kind === "location" && !message.payload.liveShareId);
const messageTimestamp = (value: string) => { const at = Date.parse(value); return Number.isNaN(at) ? "" : clockTime(at, getPrefs().language); };
const durationLabel = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

function callOutcome(call: CallEntry) {
  switch (call.status) {
    case "completed": return t("ended");
    case "missed": return t("missed");
    case "declined": return t("declined");
    case "cancelled": return t("cancelled");
    case "failed": return t("failed");
    case "active": return t("in progress");
    case "ringing": return t("not answered");
  }
}

const Clock = () => <svg className="message-clock" viewBox="0 0 24 24" width="12" height="12" role="img" aria-label={t("Sending")} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.2 2" /></svg>;

/** The photo of who wrote, on that person's side; a tap opens the profile. It stands at the last message of a run, and the
 *  others keep its room, so that all bubbles of a side are in line. */
function RowFace({ id, name, letters, shown, onOpen }: { id: string; name: string; letters: string; shown: boolean; onOpen: (id: string) => void }) {
  return shown
    ? <ProfileAvatarButton userId={id} name={name} initials={letters} className="message-avatar-link" avatarClassName="message-avatar" onOpenProfile={onOpen} />
    : <span className="message-avatar-room" aria-hidden="true" />;
}

export const MessageRow = memo(function MessageRow({ message, me, myName, faces, chatId, chatName, chatInitials, isGroup, canCall, inSealed, starts, ends, seen, delivered, seenAt, menu, selecting, chosen, deleting, dragged, covered, nameTone, quoteText, quoteTone, quoteIcon, act }: {
  message: Message;
  me: string;
  myName: string;
  /** Photos beside the messages: in every chat but the notes to oneself. */
  faces: boolean;
  chatId: string;
  chatName: string;
  chatInitials: string;
  isGroup: boolean;
  canCall: boolean;
  /** The chat is end-to-end encrypted. */
  inSealed: boolean;
  /** The first and the last of a run of messages by one person. */
  starts: boolean;
  ends: boolean;
  seen: boolean;
  /** It reached the other person's device. */
  delivered: boolean;
  seenAt?: string | null;
  menu: "" | "up" | "down";
  selecting: boolean;
  chosen: boolean;
  deleting: boolean;
  dragged: boolean;
  /** Holds a word this person hides. */
  covered: boolean;
  nameTone: string;
  /** The quoted line as this screen says it. */
  quoteText: string;
  quoteTone: string;
  quoteIcon: string;
  act: RowActions;
}) {
  const mine = message.author === "me";
  return <div data-message-id={message.id} className={`message-row ${mine ? "mine" : "theirs"}${starts ? " starts-run" : ""}${ends ? " ends-run" : ""}${message.reactions?.length ? " has-reactions" : ""}${message.sending ? ` is-${message.sending}` : ""}${justSent(message.clientId) ? " is-flying" : message.author === "them" && Date.now() - Date.parse(message.createdAt) < 1600 ? " is-arriving" : ""}${deleting ? " is-deleting" : ""}${menu ? " is-menu-open" : ""}${selecting ? " is-selecting" : ""}${chosen ? " is-selected" : ""}${dragged ? " is-dragged" : ""}`}
          onClickCapture={(event) => {
            if (!selecting || message.id < 0) return;
            event.preventDefault();
            event.stopPropagation();
            if (tap.held) tap.held = false;
            else act.toggle(message.id);
          }}>
          {selecting && <span className="select-circle" aria-hidden="true">{chosen && <Icon name="check" size={14} />}</span>}
          {faces && !mine && <RowFace shown={ends} id={isGroup ? message.senderId ?? chatId : chatId} name={isGroup ? message.senderName ?? chatName : chatName} letters={isGroup && message.senderName ? initials(message.senderName) : chatInitials} onOpen={isGroup && !message.senderId ? noProfile : act.openProfile} />}
          <div className={`message-bubble ${message.author === "me" ? "mine-bubble" : "their-bubble"}${message.payload?.kind && message.payload.kind !== "text" ? ` has-card is-${message.payload.kind}${message.payload.kind === "media" && !message.text && message.payload.files.length > 0 && message.payload.files.every((file) => /^(image|video)\//.test(file.mimeType) && !file.name.startsWith("sticker-")) ? " is-picture" : ""}` : " is-text"}`}
            onContextMenu={(event) => {
              event.preventDefault();
              if (tap.held || selecting || message.id < 0) return;
              act.cancelLongPress();
              act.openMenu(message.id, event.currentTarget);
            }}
            onClick={(event) => {
              // Touch: one tap opens the menu, two taps react, a long press selects.
              if (tap.held) { tap.held = false; return; }
              if (message.id < 0) return;
              if ((event.nativeEvent as PointerEvent).pointerType !== "touch" || (event.target as Element).closest("button, a, video, audio, input, label, .voice-player")) return;
              window.clearTimeout(tap.timer);
              const anchor = event.currentTarget;
              if (event.detail < 2) tap.timer = window.setTimeout(() => act.openMenu(message.id, anchor), 250);
            }}
            onDoubleClick={(event) => {
              window.clearTimeout(tap.timer);
              if (!(event.target instanceof Element && event.target.closest("button, a, video, .voice-player"))) { const { quickReaction } = getPrefs(); if (quickReaction) { window.getSelection()?.removeAllRanges(); act.react(message, quickReaction); } }
            }}
            onPointerDown={(event) => {
              act.cancelLongPress();
              tap.held = false;
              if (event.pointerType !== "touch" || selecting || message.id < 0) return;
              const messageId = message.id;
              const anchor = event.currentTarget;
              act.holdLater(messageId, anchor, event.clientX, event.clientY);
            }}
            onPointerMove={(event) => act.holdMoved(event.clientX, event.clientY)}
            onPointerUp={act.cancelLongPress}
            onPointerCancel={act.cancelLongPress}
          >
            {isGroup && !mine && starts && <strong className="sender-name" data-duo={nameDuo(nameTone)} style={nameVars(nameTone)}>{message.senderName}</strong>}
            {message.forwardedFrom && (message.forwardedId
              ? <button type="button" className="forwarded-label" onClick={() => act.openProfile(message.forwardedId!)}>{t("Forwarded from")}{" "}{message.forwardedFrom}</button>
              : <small className="forwarded-label">{t("Forwarded from")}{" "}{message.forwardedFrom}</small>)}
            {message.automatic && <small className="forwarded-label automatic-label"><Icon name="reply" size={12} /> {inSealed ? t("Automatic reply, not end-to-end encrypted") : t("Automatic reply")}</small>}
            {message.replyTo && <button type="button" className="reply-quote" data-duo={nameDuo(quoteTone)} style={nameVars(quoteTone)} onClick={() => act.jump(message.replyTo!.id)}><strong>{personName(message.replyTo.authorName, t)}</strong><span>{endsAsFile(quoteText) ? <FileName name={quoteText} /> : quoteText}</span>{iconList(quoteIcon).map((icon, at) => <i className="reply-icon" data-at={at} key={at} aria-hidden="true">{icon}</i>)}</button>}
            {covered
              ? <button type="button" className="hidden-word-message" onClick={() => act.reveal(message.id)}><Icon name="eye" size={14} />{" "}{t("Hidden by your hidden words · Tap to show")}</button>
              : <>
                {message.text && message.payload?.kind !== "location" && message.payload?.kind !== "media" && <MessageText text={message.text} sealed={message.sealed} />}
                <MessageProblem message={message} />
                <MessageContent message={message} me={me} chatKind={isGroup ? "group" : "private"} onPollVote={act.vote} onEventRsvp={act.rsvp} onOpenProfile={act.openProfile} onCall={canCall ? act.call : undefined} />
                {message.text && message.payload?.kind === "media" && <MessageText text={message.text} sealed={message.sealed} />}
              </>}
            <span className="message-time" title={seen && seenAt ? t("Seen {time}", { time: dayAndTime(new Date(seenAt), {}, getPrefs().language) }) : undefined}>{message.problem === "restored" && <span className="sealed-restored" role="img" aria-label={t("Restored with your keys")} title={t("Restored with your keys")}><Icon name="key" size={11} /></span>}{message.pinned && <Icon name="pin" size={11} />}{message.editedAt ? t("edited · ") : ""}{messageTimestamp(message.createdAt)}{mine && (message.sending === "queued" ? <Clock /> : message.sending === "failed" ? null : <span className={`message-ticks${seen ? " is-read" : ""}`} role="img" aria-label={seen ? t("Seen") : delivered ? t("Delivered") : t("Sent")}><Icon name={seen || delivered ? "checkAll" : "check"} size={14} /></span>)}</span>
            {message.sending === "failed" && <span className="message-failed" role="alert">{shortText(message.error ? t(message.error) : t("Not sent"))} <button type="button" onClick={() => retryMessage(message.clientId!)}>{t("Try again")}</button><button type="button" onClick={() => discardMessage(message.clientId!)}>{t("Remove")}</button></span>}
            {Boolean(message.reactions?.length) && <span className="message-reactions">{message.reactions!.map((reaction) => <button type="button" key={reaction.emoji} className={reaction.mine ? "is-mine" : ""} aria-pressed={reaction.mine} aria-label={`${reaction.emoji} ${reaction.count}`} onClick={() => act.react(message, reaction.emoji)}>{reaction.emoji}{reaction.count > 1 ? <small>{reaction.count}</small> : null}</button>)}</span>}
          </div>
          {faces && mine && <RowFace shown={ends} id={me} name={myName} letters={initials(myName)} onOpen={act.openProfile} />}
          {message.id > 0 && <div className="message-actions" style={{ order: message.author === "me" ? -1 : 1 }}>
            {!isSupabaseChatMode && message.payload?.kind === "media" && <button className="message-forward" type="button" aria-label={t("Forward")} title={t("Forward")} onClick={() => act.forward(message)}><Icon name="forward" size={17} /></button>}
            <button className="message-more" type="button" aria-label={t("Message options")} aria-haspopup="menu" aria-expanded={Boolean(menu)} onClick={(event) => menu ? act.closeMenu() : act.openMenu(message.id, event.currentTarget)}><Icon name="moreVertical" size={15} /></button>
            {menu && <div className={`message-menu${menu === "down" ? " opens-down" : ""}`} role="menu">
              {!isSupabaseChatMode && <div className="reaction-picker" role="group" aria-label={t("React")}>{reactionEmojis.map((emoji) => <button type="button" key={emoji} aria-label={t("React {emoji}", { emoji })} onClick={() => { act.closeMenu(); act.react(message, emoji); }}>{emoji}</button>)}</div>}
              {message.problem === "restored" && <small className="sealed-restored-note"><Icon name="key" size={13} /> {t("Restored with your keys")}</small>}
              {!isSupabaseChatMode && <button type="button" role="menuitem" onClick={() => { act.closeMenu(); act.reply(message); }}><Icon name="reply" size={14} />{t("Reply")}</button>}
              {message.text && <button type="button" role="menuitem" onClick={() => {
                act.closeMenu();
                void navigator.clipboard?.writeText(message.text);
              }}><Icon name="copy" size={14} />{t("Copy")}</button>}
              {!isSupabaseChatMode && message.author === "me" && message.kind === "text" && <button type="button" role="menuitem" onClick={() => { act.closeMenu(); act.edit(message); }}><Icon name="edit" size={14} />{t("Edit")}</button>}
              {!isSupabaseChatMode && <button type="button" role="menuitem" onClick={() => { act.closeMenu(); act.pin(message); }}><Icon name="pin" size={14} />{message.pinned ? t("Unpin") : t("Pin")}</button>}
              {!isSupabaseChatMode && canMarkAdult(message) && <button type="button" role="menuitem" onClick={() => { act.closeMenu(); act.markAdult(message); }}><Icon name="eyeOff" size={14} />{message.adult ? t("Remove 18+ mark") : t("Mark as 18+")}</button>}
              {!isSupabaseChatMode && canForward(message) && <button type="button" role="menuitem" onClick={() => { act.closeMenu(); act.forward(message); }}><Icon name="forward" size={14} />{t("Forward")}</button>}
              <button type="button" role="menuitem" onClick={() => { act.closeMenu(); act.select(message.id); }}><Icon name="check" size={14} />{t("Select")}</button>
              {(!isSupabaseChatMode || message.author === "me") && <button className="is-danger" type="button" role="menuitem" disabled={deleting} onClick={() => {
                act.closeMenu();
                act.remove(message);
              }}><Icon name="delete" size={14} />{t("Delete")}</button>}
            </div>}
          </div>}
        </div>;
});

/** A call between the messages, on the side of the person who made it. A tap opens its menu: call again, or delete. */
export const CallRow = memo(function CallRow({ call, timestamp, me, myName, chatId, name, chatInitials, menu, act }: { call: CallEntry; timestamp: string; me: string; myName: string; chatId: string; name: string; chatInitials: string; menu: "" | "up" | "down"; act: RowActions }) {
  // call.time is written by the server in its own time zone (UTC when hosted); the moment is told in this device's.
  const time = messageTimestamp(timestamp) || call.time;
  const said = t(call.kind === "video" ? "Video call {state}" : "Audio call {state}", { state: call.endedAt ? callOutcome(call) : t("started") });
  const mine = call.direction === "outgoing";
  const toggle = (anchor: Element) => menu ? act.closeMenu() : act.openMenu(`call-${call.id}`, anchor);
  return <div className={`call-line ${mine ? "mine" : "theirs"}${menu ? " is-menu-open" : ""}`} data-call-id={call.id}>
    {!mine && <RowFace shown id={chatId} name={name} letters={chatInitials} onOpen={act.openProfile} />}
    <div className="call-spot">
      <button
        type="button"
        className={`call-history-event call-history-${call.status}`}
        onClick={(event) => toggle(event.currentTarget)}
        onContextMenu={(event) => { event.preventDefault(); toggle(event.currentTarget); }}
        disabled={call.status === "active" || call.status === "ringing"}
        aria-haspopup="menu"
        aria-expanded={Boolean(menu)}
      >
        <span className={`call-history-icon status-${call.status}`}><Icon name={call.kind === "video" ? "video" : "call"} size={17} /></span>
        <span className="call-history-copy">
          <strong>{said}</strong>
          <small>{call.status === "completed" ? t("Duration {length} · ", { length: durationLabel(call.durationSeconds) }) : ""}{time}</small>
        </span>
      </button>
      {menu && <div className={`message-menu${menu === "down" ? " opens-down" : ""}`} role="menu">
        <button type="button" role="menuitem" onClick={() => { act.closeMenu(); act.call(call.kind); }}><Icon name={call.kind === "video" ? "video" : "call"} size={14} />{t("Call again")}</button>
        <button className="is-danger" type="button" role="menuitem" onClick={() => { act.closeMenu(); act.removeCall(call); }}><Icon name="delete" size={14} />{t("Delete")}</button>
      </div>}
    </div>
    {mine && <RowFace shown id={me} name={myName} letters={initials(myName)} onOpen={act.openProfile} />}
  </div>;
});
