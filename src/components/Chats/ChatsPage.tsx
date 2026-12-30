import { startTransition, useEffect, useMemo, useState } from "react";
import { t } from "../../i18n";
import { ChatSidebar, type ChatListActions } from "./ChatSidebar";
import { ConversationPanel } from "./ConversationPanel";
import { LockGate } from "../Security/Locks";
import { chatKey, useLocks } from "../../utils/locks";
import type { CallEntry, Chat, ChatTheme, EventDraft, Message, User } from "../../types";

export function ChatsPage({ user, chats, calls, selectedChat, selectedId, search, setSearch, mobileOpen, pendingRequestCount, chatTheme, showPresenceStatus, typingUserIds, onTypingChange, onCall, onSelect, onBack, onNewMessage, listActions, allChats, onDeleteMessages, onDeleteCall, onPatchMessage, onLoadOlderMessages, onRefreshChat, onSend, onPollVote, onEventRsvp, onShareLocation, onCreatePoll, onCreateEvent, onShareContact, onThemeChange, onSearchExplore, onOpenProfile, onForgotLock }: {
  user: User;
  chats: Chat[];
  calls: CallEntry[];
  selectedChat?: Chat;
  selectedId: string;
  search: string;
  setSearch: (value: string) => void;
  mobileOpen: boolean;
  pendingRequestCount: number;
  chatTheme: ChatTheme;
  showPresenceStatus: boolean;
  typingUserIds: ReadonlySet<string>;
  onTypingChange: (recipientId: string, typing: boolean) => void;
  onCall: (contactId: string, kind: "voice" | "video") => void;
  onSelect: (chat: Chat) => void;
  onBack: () => void;
  onNewMessage: () => void;
  listActions: ChatListActions;
  allChats: Chat[];
  onDeleteMessages: (everyone: number[], mineOnly: number[]) => void;
  onDeleteCall: (callId: number, everyone: boolean) => void;
  onPatchMessage: (messageId: number, change: (message: Message) => Message) => void;
  onLoadOlderMessages: (contactId: string, beforeMessageId: number) => Promise<number>;
  onRefreshChat: () => Promise<void>;
  onSend: React.FormEventHandler<HTMLFormElement>;
  onPollVote: (pollId: number, optionId: number, selected: boolean) => void;
  onEventRsvp: (eventId: number, response: "going" | "interested" | "not_going") => void;
  onShareLocation: (mode: "current" | "live", durationMinutes: 5 | 10 | 15, spot?: { latitude: number; longitude: number }, accuracy?: number | null, label?: string) => Promise<void>;
  onCreatePoll: (question: string, options: string[], multiple: boolean) => Promise<void>;
  onCreateEvent: (event: EventDraft, cover: File | null) => Promise<void>;
  onShareContact: (contactIds: string[]) => Promise<void>;
  onThemeChange: (theme: ChatTheme, everyone: boolean) => Promise<void>;
  onSearchExplore: (query: string) => void;
  onOpenProfile: (userId: string) => void;
  /** Signs out: that removes the locks of this account from this device. */
  onForgotLock: () => void;
}) {
  const openId = selectedChat?.id;
  const locks = useLocks();
  const shut = Boolean(openId && locks.items.has(chatKey(openId)) && !locks.open.has(chatKey(openId)));
  const chatCalls = useMemo(() => calls.filter((call) => call.contactId === openId), [calls, openId]);
  // On a phone the list comes first. The chat behind it is made ready a moment later, so that opening this tab does not wait for it.
  const [ready, setReady] = useState(() => mobileOpen || !window.matchMedia("(max-width: 767px)").matches);
  useEffect(() => {
    if (ready) return;
    const timer = window.setTimeout(() => startTransition(() => setReady(true)), 600);
    return () => window.clearTimeout(timer);
  }, [ready]);
  return <section className={`chat-workspace${mobileOpen ? " mobile-chat-open" : ""}`} aria-label={t("Chats")}>
    <ChatSidebar covered={mobileOpen && window.matchMedia("(max-width: 767px)").matches} userId={user.id} actions={listActions} allChats={allChats} onChanged={onRefreshChat} chats={chats} selectedId={selectedId} search={search} setSearch={setSearch} pendingRequestCount={pendingRequestCount} typingUserIds={typingUserIds} showPresenceStatus={showPresenceStatus} onSelect={onSelect} onNewMessage={onNewMessage} onSearchExplore={onSearchExplore} onOpenProfile={onOpenProfile} />
    {/* A locked chat: nothing of it is drawn, and it is not asked for while only the list shows. */}
    {selectedChat && shut && (mobileOpen || !window.matchMedia("(max-width: 767px)").matches)
      && <LockGate chat key={selectedChat.id} item={chatKey(selectedChat.id)} title={t("The chat with {name} is locked", { name: selectedChat.name })} asks={mobileOpen} onBack={mobileOpen ? onBack : undefined} onForgot={onForgotLock} />}
    {selectedChat && !shut && (ready || mobileOpen)
      ? <ConversationPanel user={user} chat={selectedChat} chats={allChats} calls={chatCalls} theme={chatTheme} darkMode={listActions.darkMode} showPresenceStatus={showPresenceStatus} isTyping={typingUserIds.has(selectedChat.id)} onTypingChange={onTypingChange} onCall={onCall} onSend={onSend} onBack={onBack} onDeleteMessages={onDeleteMessages} onDeleteCall={onDeleteCall} onPatchMessage={onPatchMessage} onLoadOlderMessages={onLoadOlderMessages} onRefreshChat={onRefreshChat} onPollVote={onPollVote} onEventRsvp={onEventRsvp} onShareLocation={onShareLocation} onCreatePoll={onCreatePoll} onCreateEvent={onCreateEvent} onShareContact={onShareContact} onThemeChange={onThemeChange} onOpenProfile={onOpenProfile} />
      : null}
  </section>;
}
