import { Icon } from "../Icon";
import { MessageText } from "./MessageText";
import { Sheet } from "./Dialogs";
import type { Chat, Message } from "../../types";

const about = (message: Message) => message.payload?.kind === "media" ? message.payload.once ? "📷 View once photo" : message.payload.files.every((file) => file.mimeType.startsWith("image/")) ? "📷 Photo" : message.payload.files.some((file) => file.mimeType.startsWith("audio/")) ? "🎤 Voice message" : "📎 File"
  : { poll: "📊 Poll", event: "📅 Event", location: "📍 Location", contact: "👤 Contact", feed: "🖼️ Post" }[message.kind as string] ?? message.kind;

/** The last messages of a chat, without opening it or telling anyone they were read. */
export function ChatPeek({ chat, onOpen, onRead, onMute, onPin, onClose }: { chat: Chat; onOpen: () => void; onRead: () => void; onMute: () => void; onPin: () => void; onClose: () => void }) {
  const messages = chat.messages.slice(-14);
  const act = (work: () => void) => () => { onClose(); work(); };
  return <Sheet title={chat.name} onClose={onClose} className="peek-sheet">
    <div className="peek-messages" ref={(list) => { if (list) list.scrollTop = list.scrollHeight; }} onClick={act(onOpen)}>
      {messages.map((message) => <div key={message.clientId ?? message.id} className={message.kind === "notice" ? "is-notice" : message.author === "me" ? "is-mine" : "is-theirs"}>{message.text ? <MessageText text={message.text} /> : <p>{about(message)}</p>}</div>)}
      {!messages.length && <p className="tg-empty">No messages yet.</p>}
    </div>
    <div className="peek-actions">
      <button type="button" className="is-main" onClick={act(onOpen)}><Icon name="chat" size={20} />Open</button>
      {chat.unread > 0 && <button type="button" onClick={act(onRead)}><Icon name="checkAll" size={20} />Read</button>}
      <button type="button" onClick={act(onMute)}><Icon name={chat.muted ? "bell" : "mute"} size={20} />{chat.muted ? "Unmute" : "Mute"}</button>
      <button type="button" onClick={act(onPin)}><Icon name="pin" size={20} />{chat.pinned ? "Unpin" : "Pin"}</button>
    </div>
  </Sheet>;
}
