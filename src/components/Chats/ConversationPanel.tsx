import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { Icon } from "../Icon";
import { ChatToolsSheet } from "./ChatToolsSheet";
import { ChatThemePicker } from "./ChatThemePicker";
import { MessageContent } from "./MessageContent";
import { chatBubbleThemes, chatWallpaperThemes } from "../../data/chatThemes";
import { formatLastActive } from "../../utils/presence";
import type { CallEntry, Chat, ChatTheme, User } from "../../types";

const chatEmojis = ["😀", "😂", "🥰", "😍", "😊", "😎", "😭", "🤔", "👍", "👏", "🙌", "🙏", "❤️", "🔥", "🎉", "💯"];

function durationLabel(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function endedTime(date: string) {
  return new Date(date).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function messageTimestamp(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const clock = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (date.toDateString() === now.toDateString()) return clock;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday · ${clock}`;
  return `${date.toLocaleDateString([], { month: "short", day: "numeric" })} · ${clock}`;
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function callOutcome(call: CallEntry) {
  switch (call.status) {
    case "completed": return "ended";
    case "missed": return "missed";
    case "declined": return "declined";
    case "cancelled": return "cancelled";
    case "failed": return "failed";
    case "active": return "in progress";
    case "ringing": return "not answered";
  }
}

export function ConversationPanel({ user, chat, chats, calls, theme, showPresenceStatus, draft, setDraft, isTyping, onTypingChange, onCall, onSend, onBack, onRequestDeleteMessage, onDeleteMessage, onLoadOlderMessages, onRefreshChat, onPollVote, onEventRsvp, onShareFiles, onShareLocation, onCreatePoll, onCreateEvent, onShareContact, onThemeChange, onOpenProfile }: {
  user: User;
  chat: Chat;
  chats: Chat[];
  calls: CallEntry[];
  theme: ChatTheme;
  showPresenceStatus: boolean;
  draft: string;
  setDraft: (value: string) => void;
  isTyping: boolean;
  onTypingChange: (recipientId: string, typing: boolean) => void;
  onCall: (contactId: string, kind: "voice" | "video") => void;
  onSend: (event: FormEvent<HTMLFormElement>) => void;
  onBack: () => void;
  onRequestDeleteMessage: (messageId: number) => Promise<boolean>;
  onDeleteMessage: (messageId: number) => Promise<void>;
  onLoadOlderMessages: (contactId: string, beforeMessageId: number) => Promise<number>;
  onRefreshChat: () => Promise<void>;
  onPollVote: (pollId: number, optionId: number) => void;
  onEventRsvp: (eventId: number, response: "going" | "interested" | "not_going") => void;
  onShareFiles: (files: File[]) => Promise<void>;
  onShareLocation: (mode: "current" | "live", durationMinutes: 5 | 10 | 15) => Promise<void>;
  onCreatePoll: (question: string, options: string[]) => Promise<void>;
  onCreateEvent: (event: { title: string; startsAt: string; place: string; description: string }) => Promise<void>;
  onShareContact: (contactId: string) => Promise<void>;
  onThemeChange: (theme: ChatTheme) => Promise<void>;
  onOpenProfile: (userId: string) => void;
}) {
  const [toolsOpen, setToolsOpen] = useState(false);
  const [chatMenuOpen, setChatMenuOpen] = useState(false);
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [isSendingVoice, setIsSendingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [deletingMessageIds, setDeletingMessageIds] = useState<Set<number>>(() => new Set());
  const [isRefreshingChat, setIsRefreshingChat] = useState(false);
  const [isLoadingOlderMessages, setIsLoadingOlderMessages] = useState(false);
  const typingTimerRef = useRef<number | null>(null);
  const typingActiveRef = useRef(false);
  const messageAreaRef = useRef<HTMLDivElement>(null);
  const emojiButtonRef = useRef<HTMLButtonElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const currentChatIdRef = useRef(chat.id);
  currentChatIdRef.current = chat.id;
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const refreshTouchStart = useRef<{ x: number; y: number } | null>(null);
  const previousChatId = useRef(chat.id);
  const followLatestMessage = useRef(true);
  const pendingHistoryScroll = useRef<{ height: number; top: number; firstMessageId: number } | null>(null);
  const loadingOlderMessages = useRef<string | null>(null);
  const bubbleTheme = chatBubbleThemes.find((option) => option.id === theme.bubble) ?? chatBubbleThemes[0];
  const wallpaperTheme = theme.wallpaper === "none" ? undefined : chatWallpaperThemes.find((option) => option.id === theme.wallpaper);
  const themeStyle = {
    "--chat-bubble-mine": bubbleTheme.mine,
    "--chat-bubble-mine-text": bubbleTheme.mineText,
    "--chat-bubble-theirs": bubbleTheme.theirs,
    "--chat-bubble-theirs-text": bubbleTheme.theirsText,
    ...(wallpaperTheme ? { "--chat-wallpaper-background": wallpaperTheme.background } : {}),
  } as CSSProperties;
  useEffect(() => () => {
    const recorder = recorderRef.current;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      if (recorder.state !== "inactive") recorder.stop();
    }
    recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
    recorderRef.current = null;
    recordingStreamRef.current = null;
    recordingChunksRef.current = [];
  }, [chat.id]);

  const startVoiceRecording = async () => {
    setVoiceError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setVoiceError("Voice messages are not supported by this browser.");
      return;
    }
    const mimeType = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm", "audio/ogg"]
      .find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) {
      setVoiceError("This browser does not support a compatible voice recording format.");
      return;
    }

    const recordingChatId = chat.id;
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (currentChatIdRef.current !== recordingChatId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      recordingStreamRef.current = stream;
      recordingChunksRef.current = [];
      const recorder = new MediaRecorder(stream, { mimeType });
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) recordingChunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        setVoiceError("The voice message could not be recorded.");
        recordingChunksRef.current = [];
        if (recorder.state !== "inactive") recorder.stop();
      };
      recorder.onstop = () => {
        stream?.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
        recorderRef.current = null;
        setIsRecordingVoice(false);
        if (currentChatIdRef.current !== recordingChatId) return;
        const blob = new Blob(recordingChunksRef.current, { type: recorder.mimeType || mimeType });
        recordingChunksRef.current = [];
        if (blob.size === 0) {
          setVoiceError("No audio was recorded. Try again.");
          return;
        }
        const type = (recorder.mimeType || mimeType).split(";")[0].toLowerCase();
        const extension = type === "audio/ogg" ? "ogg" : "webm";
        const file = new File([blob], `voice-message-${Date.now()}.${extension}`, { type });
        setIsSendingVoice(true);
        void onShareFiles([file]).catch((error: unknown) => {
          setVoiceError(error instanceof Error ? error.message : "Could not send this voice message.");
        }).finally(() => setIsSendingVoice(false));
      };
      recorder.start(250);
      setIsRecordingVoice(true);
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      recordingStreamRef.current = null;
      recorderRef.current = null;
      setIsRecordingVoice(false);
      setVoiceError(error instanceof Error ? error.message : "Could not access the microphone.");
    }
  };
  const stopVoiceRecording = () => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };
  const deleteMessage = async (messageId: number) => {
    if (deletingMessageIds.has(messageId)) return;
    if (!(await onRequestDeleteMessage(messageId))) return;
    setDeletingMessageIds((current) => new Set(current).add(messageId));
    await new Promise<void>((resolve) => window.setTimeout(resolve, 220));
    try {
      await onDeleteMessage(messageId);
    } catch {
      setDeletingMessageIds((current) => {
        const next = new Set(current);
        next.delete(messageId);
        return next;
      });
    }
  };
  const refreshChat = async () => {
    if (isRefreshingChat) return;
    setIsRefreshingChat(true);
    try {
      await onRefreshChat();
    } catch {
      // The parent surfaces refresh failures; this component only restores the gesture state.
    } finally {
      setIsRefreshingChat(false);
    }
  };
  const loadOlderHistory = async () => {
    const firstMessage = chat.messages[0];
    const messageArea = messageAreaRef.current;
    if (!chat.hasMoreMessages || !firstMessage || !messageArea || loadingOlderMessages.current === chat.id) return;
    loadingOlderMessages.current = chat.id;
    pendingHistoryScroll.current = { height: messageArea.scrollHeight, top: messageArea.scrollTop, firstMessageId: firstMessage.id };
    setIsLoadingOlderMessages(true);
    try {
      const loadedCount = await onLoadOlderMessages(chat.id, firstMessage.id);
      if (loadedCount === 0) pendingHistoryScroll.current = null;
    } catch {
      pendingHistoryScroll.current = null;
    } finally {
      if (loadingOlderMessages.current === chat.id) {
        loadingOlderMessages.current = null;
        setIsLoadingOlderMessages(false);
      }
    }
  };
  const timeline = [
    ...chat.messages.map((message) => ({
      type: "message" as const,
      key: `message-${message.id}`,
      timestamp: message.createdAt,
      message,
    })),
    ...calls.flatMap((call) => [
      {
        type: "call" as const,
        key: `call-${call.id}-started`,
        timestamp: call.createdAt,
        call,
        phase: "started" as const,
      },
      ...(call.endedAt ? [{
        type: "call" as const,
        key: `call-${call.id}-ended`,
        timestamp: call.endedAt,
        call,
        phase: "ended" as const,
      }] : []),
    ]),
  ].sort((first, second) => Date.parse(first.timestamp) - Date.parse(second.timestamp));
  const peerLastReadMessageId = chat.peerLastReadMessageId ?? 0;
  const seenMessageId = peerLastReadMessageId > 0
    ? chat.messages.reduce((latestId, message) => message.author === "me" && message.id <= peerLastReadMessageId ? message.id : latestId, 0)
    : 0;

  useLayoutEffect(() => {
    if (previousChatId.current !== chat.id) {
      previousChatId.current = chat.id;
      followLatestMessage.current = true;
      pendingHistoryScroll.current = null;
      setIsLoadingOlderMessages(false);
      setChatMenuOpen(false);
      setThemePickerOpen(false);
    }

    const messageArea = messageAreaRef.current;
    const historyScroll = pendingHistoryScroll.current;
    if (messageArea && historyScroll && chat.messages[0]?.id < historyScroll.firstMessageId) {
      messageArea.scrollTop = messageArea.scrollHeight - historyScroll.height + historyScroll.top;
      pendingHistoryScroll.current = null;
      followLatestMessage.current = false;
    } else if (messageArea && !historyScroll && followLatestMessage.current) {
      messageArea.scrollTop = messageArea.scrollHeight;
    }
  });

  const stopTyping = () => {
    if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = null;
    if (typingActiveRef.current) {
      typingActiveRef.current = false;
      onTypingChange(chat.id, false);
    }
  };
  const updateDraft = (value: string) => {
    setDraft(value);
    if (!value.trim()) {
      stopTyping();
      return;
    }
    if (!typingActiveRef.current) {
      typingActiveRef.current = true;
      onTypingChange(chat.id, true);
    }
    if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(stopTyping, 1400);
  };
  const submitMessage = (event: FormEvent<HTMLFormElement>) => {
    stopTyping();
    setEmojiOpen(false);
    onSend(event);
  };

  useEffect(() => () => {
    if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = null;
    if (typingActiveRef.current) onTypingChange(chat.id, false);
    typingActiveRef.current = false;
  }, [chat.id, onTypingChange]);

  return <section
    className={`conversation-panel chat-theme-bubble-${theme.bubble} chat-theme-wallpaper-${theme.wallpaper}`}
    style={themeStyle}
    aria-label={`Conversation with ${chat.name}`}
    onClick={(event) => {
      if (emojiOpen && !(event.target instanceof Element && event.target.closest(".composer-wrap"))) setEmojiOpen(false);
    }}
    onKeyDown={(event) => {
      if (emojiOpen && event.key === "Escape") {
        setEmojiOpen(false);
        emojiButtonRef.current?.focus();
      }
    }}
    onTouchStart={(event) => {
      const touch = event.changedTouches[0];
      const target = event.target;
      touchStart.current = touch.clientX <= 28 && !(target instanceof Element && target.closest("button, input, textarea, select, a, video"))
        ? { x: touch.clientX, y: touch.clientY }
        : null;
    }}
    onTouchEnd={(event) => {
      const start = touchStart.current;
      touchStart.current = null;
      const touch = event.changedTouches[0];
      if (start && touch.clientX - start.x > 90 && Math.abs(touch.clientY - start.y) < 70) onBack();
    }}
    onTouchCancel={() => { touchStart.current = null; }}
  >
    <div className="conversation-head">
      <button className="mobile-back icon-button" aria-label="Back to chats" onClick={onBack}><Icon name="back" /></button>
      <ProfileAvatarButton userId={chat.id} name={chat.name} initials={chat.initials} bg={chat.bg} fg={chat.fg} online={showPresenceStatus && Boolean(chat.online)} className="conversation-avatar-link" avatarClassName="conversation-avatar" onOpenProfile={onOpenProfile} />
      <div className="conversation-contact-info">
        <strong title={chat.name}>{chat.name}</strong>
        {showPresenceStatus && <span className={`conversation-presence-label${chat.online ? " is-online" : " is-offline"}`} role="status" aria-live="polite" aria-atomic="true">
          <span className="presence-indicator" aria-hidden="true" />
          {chat.online ? "Online" : formatLastActive(chat.lastSeenAt)}
        </span>}
      </div>
      <div className="conversation-actions">
        <button className="icon-button conversation-call-action" type="button" aria-label={`Start audio call with ${chat.name}`} title={`Start audio call with ${chat.name}`} onClick={() => onCall(chat.id, "voice")}><Icon name="call" size={18} /></button>
        <button className="icon-button conversation-call-action conversation-video-action" type="button" aria-label={`Start video call with ${chat.name}`} title={`Start video call with ${chat.name}`} onClick={() => onCall(chat.id, "video")}><Icon name="video" size={18} /></button>
        <div className="chat-more-wrap">
          <button className="icon-button subtle-action more-contact" aria-label="Chat theme options" aria-expanded={chatMenuOpen} onClick={() => setChatMenuOpen((open) => !open)}><Icon name="moreVertical" /></button>
          {chatMenuOpen && <div className="chat-more-menu">
            <button type="button" onClick={() => { setChatMenuOpen(false); setThemePickerOpen(true); }}><Icon name="palette" size={16} /> Chat theme</button>
          </div>}
        </div>
      </div>
    </div>
    <div className="message-area" ref={messageAreaRef} aria-busy={isRefreshingChat || isLoadingOlderMessages} onTouchStart={(event) => {
      const touch = event.touches[0];
      refreshTouchStart.current = touch && event.currentTarget.scrollTop <= 0 ? { x: touch.clientX, y: touch.clientY } : null;
    }} onTouchEnd={(event) => {
      const start = refreshTouchStart.current;
      refreshTouchStart.current = null;
      const touch = event.changedTouches[0];
      if (start && touch && touch.clientY - start.y >= 72 && Math.abs(touch.clientX - start.x) < 40 && event.currentTarget.scrollTop <= 0) {
        void refreshChat();
      }
    }} onTouchCancel={() => { refreshTouchStart.current = null; }} onScroll={(event) => {
      const area = event.currentTarget;
      followLatestMessage.current = area.scrollHeight - area.scrollTop - area.clientHeight < 80;
    }}>
      {isRefreshingChat && <div className="chat-refresh-indicator" role="status"><span className="chat-refresh-spinner" />Refreshing conversation…</div>}
      {chat.hasMoreMessages && <button className="load-older-messages" type="button" disabled={isLoadingOlderMessages || loadingOlderMessages.current === chat.id} onClick={() => void loadOlderHistory()}>{isLoadingOlderMessages || loadingOlderMessages.current === chat.id ? "Loading older messages…" : "Load older messages"}</button>}
      <div className="day-divider"><span>MESSAGES</span></div>
      <div className="chat-welcome"><ProfileAvatarButton userId={chat.id} name={chat.name} initials={chat.initials} bg={chat.bg} fg={chat.fg} className="welcome-avatar-link" avatarClassName="welcome-avatar" onOpenProfile={onOpenProfile} /><strong>{chat.name}</strong><span>You’re connected on INChat</span></div>
      {timeline.map((item, index) => item.type === "message"
        ? <div key={item.key} className={`message-row ${item.message.author === "me" ? "mine" : "theirs"}${deletingMessageIds.has(item.message.id) ? " is-deleting" : ""}`}>
          {item.message.author === "them" && <ProfileAvatarButton userId={chat.id} name={chat.name} initials={chat.initials} bg={chat.bg} fg={chat.fg} className="message-avatar-link" avatarClassName="message-avatar" onOpenProfile={onOpenProfile} />}
          <div className={`message-bubble ${item.message.author === "me" ? "mine-bubble" : "their-bubble"}`}>
            {item.message.text && <p>{item.message.text}</p>}
            <MessageContent message={item.message} onPollVote={onPollVote} onEventRsvp={onEventRsvp} onOpenProfile={onOpenProfile} />
            <span className="message-time">{messageTimestamp(item.message.createdAt)}{item.message.author === "me" && <Icon name="check" size={13} />}</span>
            {item.message.id === seenMessageId && <span className="message-seen" title={`Seen by ${chat.name}`} aria-label={chat.peerLastReadAt ? `Seen by ${chat.name} at ${new Date(chat.peerLastReadAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : `Seen by ${chat.name}`}>Seen{chat.peerLastReadAt ? ` · ${new Date(chat.peerLastReadAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}</span>}
          </div>
          {item.message.author === "me" && <button className="message-delete-button" type="button" aria-label="Delete message" title="Delete message" disabled={deletingMessageIds.has(item.message.id)} onClick={() => void deleteMessage(item.message.id)}><Icon name="delete" size={14} /></button>}
        </div>
        : <button
          key={item.key}
          type="button"
          className={`call-history-event call-history-${item.call.status}`}
          onClick={() => onCall(chat.id, item.call.kind)}
          disabled={item.call.status === "active" || item.call.status === "ringing"}
          aria-label={`Call ${chat.name} by ${item.call.kind === "video" ? "video" : "audio"}`}
          title={`Call ${chat.name} by ${item.call.kind === "video" ? "video" : "audio"}`}
        >
          <span className={`call-history-icon status-${item.call.status}`} title={`${item.call.kind === "video" ? "Video" : "Audio"} call ${item.phase === "started" ? "started" : callOutcome(item.call)} · ${item.phase === "ended" ? endedTime(item.timestamp) : item.call.time}`}><Icon name={item.call.kind === "video" ? "video" : "call"} size={17} /></span>
          <span className="call-history-copy">
            <strong>{item.call.kind === "video" ? "Video" : "Audio"} call {item.phase === "started" ? "started" : callOutcome(item.call)}</strong>
            <small>{item.phase === "ended" && item.call.status === "completed" ? `Duration ${durationLabel(item.call.durationSeconds)} · ` : ""}{item.phase === "ended" ? endedTime(item.timestamp) : item.call.time}</small>
          </span>
        </button>)}
      {isTyping && <div className="message-row theirs typing-row">
        <ProfileAvatarButton userId={chat.id} name={chat.name} initials={chat.initials} bg={chat.bg} fg={chat.fg} className="message-avatar-link" avatarClassName="message-avatar" onOpenProfile={onOpenProfile} />
        <div className="typing-bubble" role="status" aria-label={`${chat.name} is typing`}>
          <span className="typing-dots" aria-hidden="true"><i /><i /><i /></span><span>Typing…</span>
        </div>
      </div>}
    </div>
    <div className="composer-wrap" onBlur={(event) => {
      const nextTarget = event.relatedTarget;
      if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) setEmojiOpen(false);
    }}>
      {emojiOpen && <div className="emoji-picker" role="group" aria-label="Choose an emoji" onKeyDown={(event) => {
        if (event.key === "Escape") {
          setEmojiOpen(false);
          emojiButtonRef.current?.focus();
        }
      }}>
        {chatEmojis.map((emoji) => <button type="button" key={emoji} aria-label={`Insert ${emoji}`} onClick={() => {
          updateDraft(`${draft}${draft ? " " : ""}${emoji}`);
          emojiButtonRef.current?.focus();
        }}>{emoji}</button>)}
      </div>}
      {(isRecordingVoice || isSendingVoice || voiceError) && <div className={`voice-message-status${voiceError ? " is-error" : ""}`} role={voiceError ? "alert" : "status"} aria-live="polite">
        {voiceError || (isRecordingVoice ? "Recording voice message · select the microphone again to send" : "Sending voice message…")}
      </div>}
      <form className="composer" onSubmit={submitMessage}>
        <button type="button" className="composer-tool" aria-label="Open message tools" aria-expanded={toolsOpen} onClick={() => setToolsOpen(true)}><Icon name="attach" /></button>
        <button type="button" className={`composer-tool voice-message-button${isRecordingVoice ? " is-recording" : ""}`} aria-label={isRecordingVoice ? "Stop and send voice message" : "Record voice message"} title={isRecordingVoice ? "Stop and send voice message" : "Record voice message"} aria-pressed={isRecordingVoice} disabled={isSendingVoice} onClick={() => isRecordingVoice ? stopVoiceRecording() : void startVoiceRecording()}><Icon name={isRecordingVoice ? "micOff" : "mic"} /></button>
        <input value={draft} onChange={(event) => updateDraft(event.target.value)} placeholder={`Message ${chat.name.split(" ")[0]}...`} aria-label="Write a message" />
        <button ref={emojiButtonRef} type="button" className="composer-tool emoji-tool" aria-label="Choose an emoji" aria-haspopup="true" aria-expanded={emojiOpen} onClick={() => setEmojiOpen((open) => !open)}><Icon name="smile" /></button>
        <button type="submit" className="send-button" aria-label="Send message" disabled={!draft.trim()}><Icon name="send" size={19} /></button>
      </form>
    </div>
    {toolsOpen && <ChatToolsSheet
      contacts={chats}
      onClose={() => setToolsOpen(false)}
      onFile={onShareFiles}
      onLocation={onShareLocation}
      onPoll={onCreatePoll}
      onEvent={onCreateEvent}
      onContact={onShareContact}
      onOpenProfile={onOpenProfile}
    />}
    {themePickerOpen && <ChatThemePicker theme={theme} onChange={onThemeChange} onClose={() => setThemePickerOpen(false)} />}
  </section>;
}
