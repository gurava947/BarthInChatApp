import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { MiniFace } from "../Avatar/MiniFace";
import { Icon } from "../Icon";
import { AttachTray, type AttachChoice } from "./share/AttachTray";
import { ChatCamera } from "./share/ChatCamera";
import { MediaReview } from "./share/MediaReview";
import { ContactsSheet, EventSheet, LocationSheet, PollSheet } from "./share/ShareSheets";
import type { Spot } from "./share/TileMap";
import { ChatThemePicker } from "./ChatThemePicker";
import { MessageContent } from "./MessageContent";
import { followsApp, themeIdOf } from "../../data/chatThemes";
import { ChatWall } from "./ChatWall";
import { formatLastActive } from "../../utils/presence";
import { dissolve } from "../../utils/dust";
import { useLayer } from "../../utils/layers";
import { glideFrom } from "../../utils/screens";
import { useBars } from "../../utils/useBars";
import { inFolder, putIn, takeOut } from "../../utils/folders";
import { canMarkAdult, isCovered } from "../../utils/adult";
import { buzz, getPrefs, mayMove, nameColors, quickReactions, setPrefs, usePrefs, useThemeOnTrial } from "../../utils/prefs";
import { iconList, nameDuo, nameVars } from "../../utils/looks";
import { useSocial } from "../Social/context";
import { burst } from "../../utils/burst";
import { useMessageDrag } from "./useMessageDrag";
import { discardMessage, justSent, retryMessage, sendFiles, sendText } from "../../utils/outbox";
import { themeById, themeVariables } from "../../theme/themes";
import { hasHiddenWord, useExtras } from "../../services/extras";
import { ConfirmSheet, ReportSheet, Sheet, Skin } from "./Dialogs";
import { EmojiPanel } from "./EmojiPanel";
import { MessageText } from "./MessageText";
import { WebLink } from "./WebLink";
import { VoiceRecorder } from "./Voice";
import { api, isSupabaseChatMode } from "../../services/api";
import { withRing } from "../../utils/progress";
import type { CallEntry, Chat, ChatTheme, EventDraft, Message, User } from "../../types";

const reactionEmojis = quickReactions;
const canForward = (message: Message) => ["text", "media", "feed"].includes(message.kind)
  || (message.payload?.kind === "location" && !message.payload.liveShareId);
const snippet = (message: Message) => {
  const payload = message.payload;
  if (message.text && payload?.kind !== "location") return message.text;
  if (payload?.kind === "media") {
    const file = payload.files[0];
    if (!file) return "File";
    if (file.name.startsWith("sticker-")) return "Sticker";
    if (file.name.startsWith("videonote-")) return "Round video";
    if (file.name.startsWith("voice-message-")) return "Voice message";
    const many = payload.files.length > 1;
    return file.mimeType === "image/gif" ? "GIF" : file.mimeType.startsWith("image/") ? (many ? `${payload.files.length} photos` : "Photo") : file.mimeType.startsWith("video/") ? "Video" : file.name;
  }
  if (payload?.kind === "poll") return `Poll: ${payload.poll.question}`;
  if (payload?.kind === "event") return `Event: ${payload.event.title}`;
  if (payload?.kind === "contact") return payload.contact ? `Contact: ${payload.contact.name}` : "Contact";
  if (payload?.kind === "location") return payload.liveShareId ? "Live location" : payload.label || "Location";
  return payload?.kind === "feed" ? "Post" : message.text;
};

const muteChoices = [["For 1 hour", 3600], ["For 8 hours", 28800], ["For 2 days", 172800], ["Until I turn it on", 0]] as const;
const disappearChoices = [["Off", 0], ["24 hours", 86_400], ["7 days", 604_800], ["90 days", 7_776_000]] as const;
const disappearLabel = (seconds = 0) => disappearChoices.find(([, value]) => value === seconds)?.[0] ?? "Off";
const linkPattern = /https?:\/\/[^\s<>"']+/gi;

/** Saves the loaded conversation as a plain text file. */
function exportChat(chat: Chat, userName: string) {
  const lines = chat.messages.map((message) => {
    const when = new Date(message.createdAt).toLocaleString();
    const who = message.author === "me" ? userName : message.senderName ?? chat.name;
    const files = message.payload?.kind === "media" ? message.payload.files.map((file) => `<${file.name}>`).join(" ") : "";
    return `[${when}] ${who}: ${[message.text, files].filter(Boolean).join(" ") || `(${message.kind})`}`;
  });
  const blob = new Blob([`INChat conversation with ${chat.name}\nExported ${new Date().toLocaleString()}\n\n${lines.join("\n")}\n`], { type: "text/plain;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `INChat - ${chat.name.replace(/[\\/:*?"<>|]/g, "_")}.txt`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// One character, including multi-part emoji such as skin tones and joined families.
const lastGrapheme = /(?:\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier})?(?:‍\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier})?)*|[\s\S])$/u;

function dayLabel(value: string) {
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return "Today";
  now.setDate(now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], { month: "long", day: "numeric", ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
}

const dayKey = (value: string) => {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

function durationLabel(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function endedTime(date: string) {
  return new Date(date).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function messageTimestamp(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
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

const Clock = () => <svg className="message-clock" viewBox="0 0 24 24" width="12" height="12" role="img" aria-label="Sending" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.2 2" /></svg>;

export function ConversationPanel({ user, chat, chats, calls, theme, darkMode, showPresenceStatus, draft, setDraft, isTyping, onTypingChange, onCall, onSend, onBack, onDeleteMessage, onLoadOlderMessages, onRefreshChat, onPollVote, onEventRsvp, onShareLocation, onCreatePoll, onCreateEvent, onShareContact, onThemeChange, onOpenProfile }: {
  user: User;
  chat: Chat;
  chats: Chat[];
  calls: CallEntry[];
  theme: ChatTheme;
  darkMode: boolean;
  showPresenceStatus: boolean;
  draft: string;
  setDraft: (value: string) => void;
  isTyping: boolean;
  onTypingChange: (recipientId: string, typing: boolean) => void;
  onCall: (contactId: string, kind: "voice" | "video") => void;
  onSend: (event: FormEvent<HTMLFormElement>) => void;
  onBack: () => void;
  onDeleteMessage: (messageId: number) => Promise<void>;
  onLoadOlderMessages: (contactId: string, beforeMessageId: number) => Promise<number>;
  onRefreshChat: () => Promise<void>;
  onPollVote: (pollId: number, optionId: number, selected: boolean) => void;
  onEventRsvp: (eventId: number, response: "going" | "interested" | "not_going") => void;
  onShareLocation: (mode: "current" | "live", durationMinutes: 5 | 10 | 15, spot?: Spot, accuracy?: number | null, label?: string) => Promise<void>;
  onCreatePoll: (question: string, options: string[], multiple: boolean) => Promise<void>;
  onCreateEvent: (event: EventDraft, cover: File | null) => Promise<void>;
  onShareContact: (contactIds: string[]) => Promise<void>;
  onThemeChange: (theme: ChatTheme, everyone: boolean) => Promise<void>;
  onOpenProfile: (userId: string) => void;
}) {
  const [toolsOpen, setToolsOpen] = useState(false);
  const [sharing, setSharing] = useState<"" | AttachChoice>("");
  const [reviewing, setReviewing] = useState<{ files: File[]; asDocument: boolean } | null>(null);
  const [dropping, setDropping] = useState(false);
  const [moreMenu, setMoreMenu] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const cameraGallery = useRef<HTMLInputElement>(null);
  const [chatMenuOpen, setChatMenuOpen] = useState(false);
  useEffect(() => { setChatMenuOpen(false); setDisappearOpen(false); setToolsOpen(false); setSharing(""); setReviewing(null); setListOpen(false); }, [chat.id]);
  useEffect(() => { if (!chatMenuOpen) setMoreMenu(false); }, [chatMenuOpen]);
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const voiceHold = useRef<{ x: number; y: number } | null>(null);
  const [voiceError, setVoiceError] = useState("");
  const [deletingMessageIds, setDeletingMessageIds] = useState<Set<number>>(() => new Set());
  const [isRefreshingChat, setIsRefreshingChat] = useState(false);
  const [isLoadingOlderMessages, setIsLoadingOlderMessages] = useState(false);
  const typingTimerRef = useRef<number | null>(null);
  const typingActiveRef = useRef(false);
  const panelRef = useRef<HTMLElement>(null);
  const messageAreaRef = useRef<HTMLDivElement>(null);
  const emojiButtonRef = useRef<HTMLButtonElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const refreshTouchStart = useRef<{ x: number; y: number } | null>(null);
  const previousChatId = useRef(chat.id);
  const followLatestMessage = useRef(true);
  /** The newest message and where it stood, so the list can glide when another one comes. */
  const lastRow = useRef<{ row: Element; top: number } | null>(null);
  const pendingHistoryScroll = useRef<{ height: number; top: number; firstMessageId: number } | null>(null);
  // The header and the writing box float over the messages; the newest message stays in sight when they grow.
  useBars(panelRef, { "--chat-top": ".chat-top", "--chat-bottom": ".composer-wrap" }, (grown) => {
    const area = messageAreaRef.current;
    if (!area || !followLatestMessage.current || pendingHistoryScroll.current) return;
    const was = lastRow.current;
    area.scrollTop = area.scrollHeight;
    // The emoji or attach panel opened or closed: the writing box and the messages glide up or down with it.
    const by = grown["--chat-bottom"] ?? 0;
    if (Math.abs(by) < 90 || !mayMove("interface")) return;
    const moved = was?.row.isConnected ? was.top - was.row.getBoundingClientRect().top : 0;
    glideFrom(panelRef.current?.querySelectorAll(":scope > .composer-wrap") ?? [], 0, by);
    if (moved) glideFrom(area.children, 0, moved);
  });
  /** The part of the screen where messages can be seen: between the header and the writing box. */
  const messageBounds = () => {
    const area = messageAreaRef.current?.getBoundingClientRect();
    const barHeight = (selector: string) => panelRef.current?.querySelector<HTMLElement>(selector)?.offsetHeight ?? 0;
    return area && { left: area.left, right: area.right, top: area.top + barHeight(".chat-top"), bottom: area.bottom - barHeight(".composer-wrap") };
  };
  const loadingOlderMessages = useRef<string | null>(null);
  // A chat wears the app's theme, another one of its themes, or one made from a colour; its dialogs wear it too.
  const prefs = usePrefs();
  const { folders } = prefs;
  const trial = useThemeOnTrial();
  const follows = followsApp(theme);
  const themeId = themeIdOf(theme, trial ?? prefs.colorTheme);
  const skin = useMemo(() => follows ? undefined : themeVariables(themeById(themeId), darkMode) as CSSProperties, [follows, themeId, darkMode]);
  const ownWall = theme.wallpaper !== "none" || !follows;
  const sentCount = chat.messages.filter((message) => message.author === "me").length;
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [forwarding, setForwarding] = useState<Message[] | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [deleteTargets, setDeleteTargets] = useState<Message[] | null>(null);
  const [confirming, setConfirming] = useState<"" | "clear" | "block" | "leave">("");
  const [reporting, setReporting] = useState(false);
  const [muteOpen, setMuteOpen] = useState(false);
  const [disappearOpen, setDisappearOpen] = useState(false);
  const [mediaTab, setMediaTab] = useState<"" | "media" | "links" | "docs">("");
  const [revealedIds, setRevealedIds] = useState<Set<number>>(() => new Set());
  const [pendingDelete, setPendingDelete] = useState<{ count: number; left: number; undo: () => void } | null>(null);
  const { hiddenWords } = useExtras();
  const [searchList, setSearchList] = useState(false);
  const { sendWithEnter } = usePrefs();
  const isGroup = chat.group?.kind === "group";
  const isSaved = chat.group?.kind === "saved";
  const toggleSelected = (messageId: number) => setSelected((ids) => ids.includes(messageId) ? ids.filter((id) => id !== messageId) : [...ids, messageId]);
  const [actionError, setActionError] = useState("");
  const [farFromEnd, setFarFromEnd] = useState(false);
  useEffect(() => { setFarFromEnd(false); }, [chat.id]);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [searchQuery, setSearchQuery] = useState<string | null>(null);
  const [searchIndex, setSearchIndex] = useState(0);
  const [pinIndex, setPinIndex] = useState(0);
  const [menuOpensDown, setMenuOpensDown] = useState(false);
  const composerInputRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const field = composerInputRef.current;
    if (!field) return;
    field.style.height = "auto";
    if (draft) field.style.height = `${Math.min(field.scrollHeight + 2, 130)}px`;
  }, [draft]);
  useEffect(() => {
    setSelected([]);
    setDeleteTargets(null);
    setConfirming("");
    setReporting(false);
    setMuteOpen(false);
    setSearchList(false);
    setEmojiOpen(false);
    setReplyingTo(null);
    setEditing(null);
    setForwarding(null);
    setActionError("");
    setSearchQuery(null);
    setPinIndex(0);
    setIsRecordingVoice(false);
    setVoiceError("");
  }, [chat.id]);
  // Everyone's name shows in the colour they chose, with their reply icon behind quotes of their messages.
  const { people } = useSocial();
  const ownLook = usePrefs();
  const lookOf = (id?: string | null) => {
    if (!id) return { color: "", icon: "" };
    if (id === user.id) return { color: ownLook.nameColor, icon: user.replyIcon ?? "" };
    const person = people.get(id);
    const fallback = nameColors[[...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % nameColors.length];
    return { color: person?.nameColor || fallback, icon: person?.replyIcon ?? "" };
  };
  const nameStyle = (id?: string | null) => nameVars(lookOf(id).color);
  const quoteOf = (message: Message) => ({ id: message.id, authorName: message.author === "me" ? user.name : message.senderName ?? chat.name, authorId: message.author === "me" ? user.id : message.senderId ?? chat.id, text: snippet(message) });
  const send = (files: File[], caption = "", transcript?: string) => {
    followLatestMessage.current = true;
    sendFiles(chat.id, files, caption, replyingTo ? quoteOf(replyingTo) : undefined, transcript);
    setReplyingTo(null);
  };
  const canShareFiles = !isSupabaseChatMode && !chat.blocked && !chat.unavailable;
  const review = (files: File[], asDocument = false) => {
    if (!canShareFiles || !files.length) return;
    setToolsOpen(false);
    setReviewing({ files, asDocument: asDocument || !files.every((file) => /^(image|video)\//.test(file.type)) });
  };
  const startVoice = (hold: { x: number; y: number } | null) => {
    if (isRecordingVoice) return;
    voiceHold.current = hold;
    setVoiceError("");
    setEmojiOpen(false);
    setToolsOpen(false);
    setIsRecordingVoice(true);
  };
  const startReply = (message: Message) => {
    if (editing) setDraft("");
    setEditing(null);
    setReplyingTo(message);
    composerInputRef.current?.focus();
  };
  // Pulling a message to the right answers it, to the left forwards it.
  const replySwipe = useRef<{ row: HTMLElement; id: number; x: number; y: number; way: 1 | -1; on: boolean; ready: boolean } | null>(null);
  const endReplySwipe = () => {
    const swipe = replySwipe.current;
    replySwipe.current = null;
    if (!swipe?.on) return;
    swipe.row.style.removeProperty("--reply-pull");
    swipe.row.classList.remove("is-pulled", "is-pulled-left", "is-pull-ready");
    const message = swipe.ready && chat.messages.find((item) => item.id === swipe.id);
    if (message && swipe.way === 1) startReply(message);
    else if (message && canForward(message)) setForwarding([message]);
  };
  useEffect(() => {
    const area = messageAreaRef.current;
    if (!area) return;
    const start = (event: TouchEvent) => {
      replySwipe.current = null;
      const touch = event.touches[0];
      const row = event.target instanceof Element ? event.target.closest<HTMLElement>(".message-row[data-message-id]") : null;
      const id = Number(row?.dataset.messageId);
      if (event.touches.length !== 1 || !row || id < 0 || touch.clientX < 30 || isSupabaseChatMode || (event.target as Element).closest(".voice-wave, .message-menu, video")) return;
      replySwipe.current = { row, id, x: touch.clientX, y: touch.clientY, way: 1, on: false, ready: false };
    };
    const move = (event: TouchEvent) => {
      const swipe = replySwipe.current;
      if (!swipe || lifted.current) return;
      const dx = event.touches[0].clientX - swipe.x;
      const dy = event.touches[0].clientY - swipe.y;
      if (!swipe.on) {
        if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
        if (Math.abs(dy) > Math.abs(dx) * 0.7) { replySwipe.current = null; return; }
        swipe.on = true;
        swipe.way = dx > 0 ? 1 : -1;
        cancelLongPress();
        swipe.row.classList.add("is-pulled");
        swipe.row.classList.toggle("is-pulled-left", swipe.way < 0);
      }
      event.preventDefault();
      const pull = Math.min(84, Math.max(0, dx * swipe.way - 12) * 0.7);
      swipe.row.style.setProperty("--reply-pull", `${pull * swipe.way}px`);
      if (pull > 46 !== swipe.ready) {
        swipe.ready = pull > 46;
        swipe.row.classList.toggle("is-pull-ready", swipe.ready);
        if (swipe.ready) buzz(12);
      }
    };
    area.addEventListener("touchstart", start, { passive: true });
    area.addEventListener("touchmove", move, { passive: false });
    return () => {
      area.removeEventListener("touchstart", start);
      area.removeEventListener("touchmove", move);
    };
  }, [chat.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const runAction = async (action: () => Promise<unknown>) => {
    setActionError("");
    try {
      await action();
      await onRefreshChat();
      return true;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "That action could not be completed.");
      return false;
    }
  };
  const react = (message: Message, emoji: string) => {
    if (isSupabaseChatMode) return;
    const mine = message.reactions?.find((reaction) => reaction.mine)?.emoji;
    if (mine !== emoji) burst(emoji, messageAreaRef.current?.querySelector(`[data-message-id="${message.id}"] .message-bubble`) ?? null);
    void runAction(() => api.reactToMessage(user.id, message.id, mine === emoji ? null : emoji));
  };
  const jumpToMessage = (messageId: number) => {
    const row = messageAreaRef.current?.querySelector(`[data-message-id="${messageId}"]`);
    if (!row) {
      setActionError("Load older messages to reach that one.");
      return;
    }
    followLatestMessage.current = false;
    row.scrollIntoView({ block: "center", behavior: "smooth" });
    row.classList.remove("is-flash");
    void (row as HTMLElement).offsetWidth;
    row.classList.add("is-flash");
  };
  const cancelCompose = () => {
    if (editing) setDraft("");
    setEditing(null);
    setReplyingTo(null);
  };
  const pinnedMessages = chat.messages.filter((message) => message.pinned);
  const pinnedMessage = pinnedMessages.length ? pinnedMessages[pinnedMessages.length - 1 - (pinIndex % pinnedMessages.length)] : null;
  const needle = searchQuery?.trim().toLowerCase() ?? "";
  const matches = needle ? chat.messages.filter((message) => message.text.toLowerCase().includes(needle)).reverse() : [];
  const jumpToDate = (day: string) => {
    const target = chat.messages.find((message) => dayKey(message.createdAt) >= day);
    if (target) jumpToMessage(target.id);
  };
  const selectedMessages = chat.messages.filter((message) => selected.includes(message.id));
  const showMatch = (index: number) => {
    if (!matches.length) return;
    const next = (index + matches.length) % matches.length;
    setSearchIndex(next);
    jumpToMessage(matches[next].id);
  };
  const openMenu = (messageId: number, anchor: Element) => {
    const area = messageBounds();
    const box = anchor.getBoundingClientRect();
    setMenuOpensDown(Boolean(area && box.top - area.top < area.bottom - box.bottom));
    setMenuMessageId(messageId);
  };
  const [menuMessageId, setMenuMessageId] = useState<number | null>(null);
  // Keep the message menu (and its reactions) inside the chat area on narrow screens.
  useLayoutEffect(() => {
    if (menuMessageId === null) return;
    const area = messageAreaRef.current;
    const menu = area?.querySelector<HTMLElement>(".message-menu:not([data-leaving])");
    if (!area || !menu) return;
    menu.style.translate = "";
    // Measure at full size: the opening "pop" animation starts scaled down.
    menu.style.animation = "none";
    const box = menu.getBoundingClientRect();
    menu.style.animation = "";
    const bounds = messageBounds() ?? area.getBoundingClientRect();
    const minLeft = Math.max(bounds.left, 0) + 8;
    const maxRight = Math.min(bounds.right, window.innerWidth) - 8;
    const shift = box.right > maxRight ? Math.max(maxRight - box.right, minLeft - box.left) : box.left < minLeft ? minLeft - box.left : 0;
    if (shift) menu.style.translate = `${Math.round(shift)}px 0`;
  }, [menuMessageId, menuOpensDown]);
  const [dragging, setDragging] = useState<Message[] | null>(null);
  const forwardTo = (messages: Message[], target: Chat) => {
    setForwarding(null);
    setSelected([]);
    void runAction(async () => {
      for (const message of messages) await api.forwardMessage(user.id, message.id, target.id);
    }).then((sent) => { if (sent) setNotice(`Forwarded to ${target.name}.`); });
  };
  const dropTargets = chats.filter((target) => target.id !== chat.id && !target.blocked && !target.unavailable);
  const lifted = useMessageDrag(messageAreaRef, chat.id, {
    on: !isSupabaseChatMode,
    selected,
    messagesOf: (id) => chat.messages.filter((message) => selected.includes(id) ? selected.includes(message.id) : message.id === id),
    label: snippet,
    onStart: (messages) => { cancelLongPress(); tap.current.held = false; setMenuMessageId(null); setDragging(messages); },
    onDrop: (drop, messages) => {
      // The faded message is whole again before anything is drawn from it (a delete without a question turns it to dust at once).
      messageAreaRef.current?.querySelectorAll(".message-row.is-dragged").forEach((row) => row.classList.remove("is-dragged"));
      setDragging(null);
      if (drop === "reply") { setSelected([]); startReply(messages[0]); }
      else if (drop === "bin") requestDelete(messages);
      else if (drop.startsWith("chat:")) {
        const target = dropTargets.find((item) => item.id === drop.slice(5));
        if (target && messages.every(canForward)) forwardTo(messages, target);
        else setActionError("These messages cannot be forwarded.");
      }
    },
    onSweep: setSelected,
  });
  const longPress = useRef<{ timer: number; x: number; y: number } | null>(null);
  const tap = useRef<{ timer: number; held: boolean }>({ timer: 0, held: false });
  const cancelLongPress = () => {
    if (longPress.current) window.clearTimeout(longPress.current.timer);
    longPress.current = null;
  };
  useEffect(() => () => {
    cancelLongPress();
    window.clearTimeout(tap.current.timer);
  }, []);
  useEffect(() => {
    if (menuMessageId === null) return;
    const closeOutside = (event: Event) => {
      if (!(event.target instanceof Element) || !event.target.closest(".message-row.is-menu-open")) setMenuMessageId(null);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [menuMessageId]);
  // Escape and Back close these one at a time, before they leave the chat.
  useLayer(() => { setSearchQuery(null); setSearchList(false); }, searchQuery !== null);
  useLayer(() => setSelected([]), selected.length > 0);
  useLayer(() => { setEmojiOpen(false); setToolsOpen(false); }, emojiOpen || toolsOpen);
  useLayer(() => setChatMenuOpen(false), chatMenuOpen);
  useLayer(() => setMenuMessageId(null), menuMessageId !== null);
  // Settings → Chat settings → Deleting messages decides whether to ask, what Delete does, and the Undo time.
  const requestDelete = (targets: Message[]) => {
    const prefs = getPrefs();
    if (prefs.deleteConfirm || (prefs.deleteDefault === "ask" && targets.some((message) => message.author === "me") && !isSaved && !isSupabaseChatMode)) {
      setDeleteTargets(targets);
      return;
    }
    void deleteMessages(targets, prefs.deleteDefault === "everyone");
  };
  // "Delete for everyone" removes your own messages; everything else is only hidden on your side.
  const deleteMessages = async (targets: Message[], forEveryone: boolean) => {
    const ids = targets.map((message) => message.id);
    setSelected([]);
    setDeletingMessageIds((current) => new Set([...current, ...ids]));
    const undoRemoval = await dissolve(ids.map((id) => `.message-row[data-message-id="${id}"]`).join(","));
    const undoSeconds = getPrefs().deleteUndoSeconds;
    if (undoSeconds > 0) {
      const undone = await new Promise<boolean>((resolve) => {
        let left = undoSeconds;
        const finish = (value: boolean) => { window.clearInterval(timer); setPendingDelete(null); resolve(value); };
        const timer = window.setInterval(() => {
          left -= 1;
          if (left <= 0) finish(false);
          else setPendingDelete((current) => current && { ...current, left });
        }, 1000);
        setPendingDelete({ count: ids.length, left, undo: () => finish(true) });
      });
      if (undone) {
        undoRemoval();
        setDeletingMessageIds((current) => new Set([...current].filter((id) => !ids.includes(id))));
        return;
      }
    }
    try {
      const everyone = targets.filter((message) => message.author === "me" && (forEveryone || isSaved || isSupabaseChatMode)).map((message) => message.id);
      const mineOnly = ids.filter((id) => !everyone.includes(id));
      // One message: the ring climbs by itself. Several: it counts the messages that are gone.
      await withRing("Deleting", async (ring) => {
        let finished = 0;
        for (const id of everyone) { await onDeleteMessage(id); ring.step(++finished, ids.length); }
        if (mineOnly.length && !isSupabaseChatMode) {
          await api.hideMessages(user.id, mineOnly);
          await onRefreshChat();
          ring.step(finished += mineOnly.length, ids.length);
        }
      }, { auto: ids.length < 2 });
    } catch (error) {
      undoRemoval();
      setActionError(error instanceof Error ? error.message : "Could not delete the message.");
    } finally {
      setDeletingMessageIds((current) => new Set([...current].filter((id) => !ids.includes(id))));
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
      key: `message-${message.clientId ?? message.id}`,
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
  // Messages one person sends within a few minutes sit close together, as one group.
  const joined = (first: number, second: number) => {
    const one = timeline[first];
    const two = timeline[second];
    return one?.type === "message" && two?.type === "message" && one.message.kind !== "notice" && two.message.kind !== "notice" && one.message.author === two.message.author
      && (one.message.author === "me" || one.message.senderName === two.message.senderName)
      && dayKey(one.timestamp) === dayKey(two.timestamp) && Date.parse(two.timestamp) - Date.parse(one.timestamp) < 300_000;
  };
  const startsRun = (index: number) => !joined(index - 1, index);
  const endsRun = (index: number) => !joined(index, index + 1);
  const lastMessageId = chat.messages[chat.messages.length - 1]?.id ?? 0;
  const seenToHere = useRef(lastMessageId);
  useEffect(() => { if (!farFromEnd) seenToHere.current = lastMessageId; }, [farFromEnd, lastMessageId, chat.id]);
  const missed = farFromEnd ? chat.messages.filter((message) => message.author === "them" && message.id > seenToHere.current).length : 0;
  const peerLastReadMessageId = chat.peerLastReadMessageId ?? 0;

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
    const rows = messageArea?.querySelectorAll(":scope > .message-row");
    const newest = rows?.[rows.length - 1] ?? null;
    const before = lastRow.current;
    const top = newest?.getBoundingClientRect().top ?? 0;
    if (messageArea && before && before.row !== newest && before.row.isConnected && followLatestMessage.current && mayMove("messages")) {
      const by = before.top - before.row.getBoundingClientRect().top;
      const older = [...messageArea.children];
      if (by > 2 && by < 480) glideFrom(older.slice(0, older.indexOf(before.row) + 1), 0, by);
    }
    lastRow.current = newest && { row: newest, top };
  });

  // On a computer: Ctrl+F searches this chat, and typing anywhere goes into the writing box.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('[role="dialog"][aria-modal="true"]') || !messageAreaRef.current?.offsetParent) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setSearchQuery((query) => query ?? "");
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      if (event.key.length === 1 && event.key !== " " && event.key !== "?" && !event.ctrlKey && !event.metaKey && !event.altKey && !target?.closest("input, textarea, select, button, a, [role='slider']")) composerInputRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [chat.id]);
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
    if (isSupabaseChatMode) return onSend(event);
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const target = editing;
    setDraft("");
    setEditing(null);
    setReplyingTo(null);
    if (!target) {
      followLatestMessage.current = true;
      sendText(chat.id, text, replyingTo ? quoteOf(replyingTo) : undefined);
      return;
    }
    void runAction(() => api.editMessage(user.id, target.id, text)).then((saved) => {
      if (saved) return;
      setDraft(text);
      setEditing(target);
    });
  };

  useEffect(() => () => {
    if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = null;
    if (typingActiveRef.current) onTypingChange(chat.id, false);
    typingActiveRef.current = false;
  }, [chat.id, onTypingChange]);

  return <Skin.Provider value={skin}><section
    ref={panelRef}
    className={`conversation-panel chat-theme-bubble-${theme.bubble} chat-theme-wallpaper-${theme.wallpaper} is-app-theme${skin ? " skin" : ""}${isGroup ? " is-group" : ""}`}
    style={skin}
    aria-label={`Conversation with ${chat.name}`}
    onClick={(event) => {
      if ((emojiOpen || toolsOpen) && !(event.target instanceof Element && event.target.closest(".composer-wrap"))) { setEmojiOpen(false); setToolsOpen(false); }
    }}
    onDragOver={(event) => {
      if (!canShareFiles || dragging || !event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      setDropping(true);
    }}
    onDragLeave={(event) => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDropping(false); }}
    onDrop={(event) => {
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      setDropping(false);
      review(Array.from(event.dataTransfer.files));
    }}
    onTouchStart={(event) => {
      const touch = event.changedTouches[0];
      const target = event.target;
      touchStart.current = touch.clientX <= 28 && !selected.length && !(target instanceof Element && target.closest("button, input, textarea, select, a, video"))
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
    <div className="chat-top">
    <div className="conversation-head">
      {selectedMessages.length > 0 && <div className="selection-bar" role="toolbar" aria-label="Selected messages">
        <button type="button" className="icon-button" aria-label="Cancel selection" onClick={() => setSelected([])}><Icon name="close" /></button>
        <strong>{selectedMessages.length} selected</strong>
        {selectedMessages.some((message) => message.text) && <button type="button" className="icon-button" aria-label="Copy" onClick={() => { void navigator.clipboard?.writeText(selectedMessages.map((message) => message.text).filter(Boolean).join("\n")); setSelected([]); }}><Icon name="copy" /></button>}
        {!isSupabaseChatMode && selectedMessages.every(canForward) && <button type="button" className="icon-button" aria-label="Forward" onClick={() => setForwarding(selectedMessages)}><Icon name="forward" /></button>}
        {(!isSupabaseChatMode || selectedMessages.every((message) => message.author === "me")) && <button type="button" className="icon-button" aria-label="Delete" onClick={() => requestDelete(selectedMessages)}><Icon name="delete" /></button>}
      </div>}
      <button className="mobile-back icon-button" aria-label="Back to chats" onClick={onBack}><Icon name="back" /></button>
      <ProfileAvatarButton userId={chat.id} name={chat.name} initials={chat.initials} online={showPresenceStatus && Boolean(chat.online)} className="conversation-avatar-link" avatarClassName="conversation-avatar" onOpenProfile={chat.group ? () => undefined : onOpenProfile} />
      <div className="conversation-contact-info">
        <strong title={chat.name}>{chat.name}</strong>
        {isGroup && <span className="conversation-presence-label" title={chat.group!.members.map((member) => member.name).join(", ")}>{chat.group!.members.length} {chat.group!.members.length === 1 ? "member" : "members"}</span>}
        {isSaved && <span className="conversation-presence-label">Notes and files only you can see</span>}
        {Boolean(chat.disappearSeconds) && <span className="conversation-disappear-label" title="Disappearing messages are on"><Icon name="calendar" size={12} /> Messages disappear after {disappearLabel(chat.disappearSeconds)}</span>}
        {showPresenceStatus && !chat.group && chat.presenceHidden && <span className="conversation-presence-label">last seen recently</span>}
        {showPresenceStatus && !chat.group && !chat.presenceHidden && <span className={`conversation-presence-label${chat.online ? " is-online" : " is-offline"}`} role="status" aria-live="polite" aria-atomic="true">
          <span className="presence-indicator" aria-hidden="true" />
          {chat.online ? "Online" : formatLastActive(chat.lastSeenAt)}
        </span>}
      </div>
      <div className="conversation-actions">
        {!isSupabaseChatMode && !chat.group && !chat.blocked && !chat.unavailable && <><button className="icon-button conversation-call-action" type="button" aria-label={`Start audio call with ${chat.name}`} title={`Start audio call with ${chat.name}`} onClick={() => onCall(chat.id, "voice")}><Icon name="call" size={18} /></button>
        <button className="icon-button conversation-call-action conversation-video-action" type="button" aria-label={`Start video call with ${chat.name}`} title={`Start video call with ${chat.name}`} onClick={() => onCall(chat.id, "video")}><Icon name="video" size={18} /></button></>}
        <div className="chat-more-wrap">
          <button className="icon-button subtle-action more-contact" aria-label="Chat options" aria-expanded={chatMenuOpen} onClick={() => { setMuteOpen(false); setDisappearOpen(false); setChatMenuOpen((open) => !open); }}><Icon name="moreVertical" /></button>
          {chatMenuOpen && <><div className="tg-menu-catcher" onClick={() => setChatMenuOpen(false)} /><div className="chat-more-menu" role="menu" aria-label="Chat options">
            {disappearOpen ? <>
              <button type="button" onClick={() => setDisappearOpen(false)}><Icon name="back" size={16} /> Back</button>
              {disappearChoices.map(([label, seconds]) => <button type="button" key={label} aria-pressed={(chat.disappearSeconds ?? 0) === seconds} onClick={() => {
                setChatMenuOpen(false);
                setDisappearOpen(false);
                void runAction(async () => {
                  await api.setDisappearing(user.id, chat.id, seconds);
                  setNotice(seconds ? `New messages will disappear after ${label}.` : "Disappearing messages are off.");
                  await onRefreshChat();
                });
              }}>{(chat.disappearSeconds ?? 0) === seconds ? <Icon name="check" size={16} /> : <span className="menu-icon-space" />} {label}</button>)}
            </> : muteOpen ? <>
              <button type="button" onClick={() => setMuteOpen(false)}><Icon name="back" size={16} /> Back</button>
              {muteChoices.map(([label, seconds]) => <button type="button" key={label} onClick={() => { setChatMenuOpen(false); void runAction(() => api.setChatFlags(user.id, chat.id, { muted: true, muteSeconds: seconds })); }}><Icon name="mute" size={16} /> {label}</button>)}
            </> : moreMenu ? <>
              <button type="button" onClick={() => setMoreMenu(false)}><Icon name="back" size={16} /> Back</button>
              {!isSupabaseChatMode && !isSaved && <button type="button" onClick={() => {
                if (!chat.muted) return setMuteOpen(true);
                setChatMenuOpen(false);
                void runAction(() => api.setChatFlags(user.id, chat.id, { muted: false }));
              }}><Icon name={chat.muted ? "bell" : "mute"} size={16} /> {chat.muted ? "Unmute" : "Mute"}</button>}
              {!isSupabaseChatMode && !isSaved && !chat.blocked && !chat.unavailable && <button type="button" onClick={() => { setChatMenuOpen(false); void runAction(() => onShareContact([user.id])); }}><Icon name="contact" size={16} /> Send my contact</button>}
              <button type="button" onClick={() => { setChatMenuOpen(false); exportChat(chat, user.name); setNotice("Chat saved as a text file."); }}><Icon name="document" size={16} /> Export chat</button>
              <button type="button" onClick={() => { setChatMenuOpen(false); setListOpen(true); }}><Icon name="folder" size={16} /> Add to list</button>
              {!isSupabaseChatMode && <>
                <button type="button" onClick={() => { setChatMenuOpen(false); setConfirming("clear"); }}><Icon name="clear" size={16} /> Clear chat</button>
                {!isSaved && <button type="button" onClick={() => { setChatMenuOpen(false); setReporting(true); }}><Icon name="report" size={16} /> Report</button>}
                {!chat.group && <button type="button" className="is-danger" onClick={() => { setChatMenuOpen(false); setConfirming("block"); }}><Icon name="block" size={16} /> Delete and block</button>}
                {isGroup && <button type="button" className="is-danger" onClick={() => { setChatMenuOpen(false); setConfirming("leave"); }}><Icon name="delete" size={16} /> Leave group</button>}
              </>}
            </> : <>
              <button type="button" onClick={() => { setChatMenuOpen(false); setSearchQuery(""); setSearchIndex(0); }}><Icon name="search" size={16} /> Search</button>
              <button type="button" onClick={() => { setChatMenuOpen(false); setMediaTab("media"); }}><Icon name="image" size={16} /> Media, links and docs</button>
              {!isSupabaseChatMode && !chat.group && !chat.blocked && !chat.unavailable && <button type="button" onClick={() => setDisappearOpen(true)}><Icon name="calendar" size={16} /> Disappearing messages<small className="menu-value">{disappearLabel(chat.disappearSeconds)}</small></button>}
              <button type="button" onClick={() => { setChatMenuOpen(false); setThemePickerOpen(true); }}><Icon name="palette" size={16} /> Chat theme</button>
              <button type="button" onClick={() => setMoreMenu(true)}><Icon name="more" size={16} /> More<Icon name="chevron" size={17} className="menu-next" /></button>
            </>}
          </div></>}
        </div>
      </div>
    </div>
    {searchQuery !== null && <div className="chat-search-bar" role="search">
      <input autoFocus type="search" value={searchQuery} placeholder="Search in this chat" aria-label="Search in this chat" onChange={(event) => { setSearchQuery(event.target.value); setSearchIndex(-1); }} onKeyDown={(event) => {
        if (event.key === "Enter") showMatch(searchIndex + 1);
      }} />
      <small>{needle ? (matches.length ? `${Math.max(searchIndex, 0) + 1} of ${matches.length}` : "No results") : ""}</small>
      <button type="button" className="icon-button" aria-label="Older match" disabled={!matches.length} onClick={() => showMatch(searchIndex + 1)}><Icon name="minimize" size={18} className="flip-vertical" /></button>
      <button type="button" className="icon-button" aria-label="Newer match" disabled={!matches.length} onClick={() => showMatch(searchIndex - 1)}><Icon name="minimize" size={18} /></button>
      <label className="icon-button date-jump" title="Jump to date"><Icon name="calendar" size={18} /><input type="date" aria-label="Jump to date" max={dayKey(new Date().toISOString())} onChange={(event) => { if (event.target.value) jumpToDate(event.target.value); }} /></label>
      <button type="button" className="icon-button" aria-label="Close search" onClick={() => { setSearchQuery(null); setSearchList(false); }}><Icon name="close" size={18} /></button>
      {matches.length > 0 && <button type="button" className="search-list-toggle" aria-expanded={searchList} onClick={() => setSearchList((open) => !open)}>{searchList ? "Hide list" : "Show as list"}</button>}
    </div>}
    {searchQuery !== null && searchList && matches.length > 0 && <div className="search-result-list">
      {matches.map((message, index) => <button type="button" key={message.id} onClick={() => { setSearchList(false); setSearchIndex(index); jumpToMessage(message.id); }}>
        <strong>{message.author === "me" ? "You" : message.senderName ?? chat.name}</strong><time>{dayLabel(message.createdAt)}</time><span>{message.text}</span>
      </button>)}
    </div>}
    {pinnedMessage && <button type="button" className="pinned-bar" onClick={() => { jumpToMessage(pinnedMessage.id); setPinIndex((index) => index + 1); }}>
      <Icon name="pin" size={16} />
      <span><strong>Pinned message{pinnedMessages.length > 1 ? ` · ${pinnedMessages.length}` : ""}</strong><small>{snippet(pinnedMessage)}</small></span>
    </button>}
    </div>
    <div className="chat-body">
    <ChatWall id={ownWall ? theme.wallpaper : prefs.wallpaper} themeId={themeId} night={darkMode} viewerId={user.id} blur={ownWall ? theme.blur : theme.blur || prefs.wallpaperBlur} motion={theme.motion || !ownWall && prefs.wallpaperMotion} step={sentCount} />
    <div className="message-area" ref={messageAreaRef} aria-busy={isRefreshingChat || isLoadingOlderMessages} onTouchStart={(event) => {
      const touch = event.touches[0];
      refreshTouchStart.current = touch && event.currentTarget.scrollTop <= 0 ? { x: touch.clientX, y: touch.clientY } : null;
    }} onTouchEnd={(event) => {
      endReplySwipe();
      const start = refreshTouchStart.current;
      refreshTouchStart.current = null;
      const touch = event.changedTouches[0];
      if (start && touch && touch.clientY - start.y >= 72 && Math.abs(touch.clientX - start.x) < 40 && event.currentTarget.scrollTop <= 0) {
        void refreshChat();
      }
    }} onTouchCancel={() => { refreshTouchStart.current = null; endReplySwipe(); }} onScroll={(event) => {
      const area = event.currentTarget;
      const below = area.scrollHeight - area.scrollTop - area.clientHeight;
      followLatestMessage.current = below < 80;
      setFarFromEnd(below > 260);
    }}>
      {isRefreshingChat && <div className="chat-refresh-indicator" role="status"><span className="chat-refresh-spinner" />Refreshing conversation…</div>}
      {chat.hasMoreMessages && <button className="load-older-messages" type="button" disabled={isLoadingOlderMessages || loadingOlderMessages.current === chat.id} onClick={() => void loadOlderHistory()}>{isLoadingOlderMessages || loadingOlderMessages.current === chat.id ? "Loading older messages…" : "Load older messages"}</button>}
      <div className="chat-welcome"><ProfileAvatarButton userId={chat.id} name={chat.name} initials={chat.initials} className="welcome-avatar-link" avatarClassName="welcome-avatar" onOpenProfile={chat.group ? () => undefined : onOpenProfile} /><strong>{chat.name}</strong><span>{isSaved ? "Send yourself notes, links and files." : isGroup ? `Group · ${chat.group!.members.length} ${chat.group!.members.length === 1 ? "member" : "members"}` : "You’re connected on INChat"}</span></div>
      {timeline.map((item, index) => <Fragment key={item.key}>
        {(index === 0 || dayKey(timeline[index - 1].timestamp) !== dayKey(item.timestamp)) && <div className="day-divider"><span>{dayLabel(item.timestamp)}</span></div>}
        {item.type === "message" && item.message.kind === "notice"
        ? <div className="day-divider chat-notice" data-message-id={item.message.id}><span>{item.message.author === "me" ? "You" : item.message.senderName ?? chat.name} {item.message.text}</span></div>
        : item.type === "message"
        ? <div data-message-id={item.message.id} className={`message-row ${item.message.author === "me" ? "mine" : "theirs"}${startsRun(index) ? " starts-run" : ""}${endsRun(index) ? " ends-run" : ""}${item.message.reactions?.length ? " has-reactions" : ""}${item.message.sending ? ` is-${item.message.sending}` : ""}${justSent(item.message.clientId) ? " is-flying" : item.message.author === "them" && Date.now() - Date.parse(item.message.createdAt) < 1600 ? " is-arriving" : ""}${deletingMessageIds.has(item.message.id) ? " is-deleting" : ""}${menuMessageId === item.message.id ? " is-menu-open" : ""}${selected.length ? " is-selecting" : ""}${selected.includes(item.message.id) ? " is-selected" : ""}${dragging?.some((moved) => moved.id === item.message.id) ? " is-dragged" : ""}`}
          onClickCapture={(event) => {
            if (!selected.length || item.message.id < 0) return;
            event.preventDefault();
            event.stopPropagation();
            if (tap.current.held) tap.current.held = false;
            else toggleSelected(item.message.id);
          }}>
          {selected.length > 0 && <span className="select-circle" aria-hidden="true">{selected.includes(item.message.id) && <Icon name="check" size={14} />}</span>}
          {isGroup && item.message.author === "them" && <ProfileAvatarButton userId={item.message.senderId ?? chat.id} name={item.message.senderName ?? chat.name} initials={item.message.senderName ? initials(item.message.senderName) : chat.initials} className="message-avatar-link" avatarClassName="message-avatar" onOpenProfile={item.message.senderId ? onOpenProfile : () => undefined} />}
          <div className={`message-bubble ${item.message.author === "me" ? "mine-bubble" : "their-bubble"}${item.message.payload?.kind && item.message.payload.kind !== "text" ? ` has-card is-${item.message.payload.kind}${item.message.payload.kind === "media" && !item.message.text && item.message.payload.files.every((file) => /^(image|video)\//.test(file.mimeType) && !file.name.startsWith("sticker-")) ? " is-picture" : ""}` : " is-text"}`}
            onContextMenu={(event) => {
              event.preventDefault();
              if (tap.current.held || selected.length || item.message.id < 0) return;
              cancelLongPress();
              openMenu(item.message.id, event.currentTarget);
            }}
            onClick={(event) => {
              // Touch: one tap opens the menu, two taps react, a long press selects.
              if (tap.current.held) { tap.current.held = false; return; }
              if (item.message.id < 0) return;
              if ((event.nativeEvent as PointerEvent).pointerType !== "touch" || (event.target as Element).closest("button, a, video, audio, input, label, .voice-player")) return;
              window.clearTimeout(tap.current.timer);
              const anchor = event.currentTarget;
              if (event.detail < 2) tap.current.timer = window.setTimeout(() => openMenu(item.message.id, anchor), 250);
            }}
            onDoubleClick={(event) => {
              window.clearTimeout(tap.current.timer);
              if (!(event.target instanceof Element && event.target.closest("button, a, video, .voice-player"))) { const { quickReaction } = getPrefs(); if (quickReaction) { window.getSelection()?.removeAllRanges(); react(item.message, quickReaction); } }
            }}
            onPointerDown={(event) => {
              cancelLongPress();
              tap.current.held = false;
              if (event.pointerType !== "touch" || selected.length || item.message.id < 0) return;
              const messageId = item.message.id;
              const anchor = event.currentTarget;
              longPress.current = { x: event.clientX, y: event.clientY, timer: window.setTimeout(() => {
                tap.current.held = true;
                openMenu(messageId, anchor);
                buzz(15);
              }, 430) };
            }}
            onPointerMove={(event) => {
              if (longPress.current && Math.hypot(event.clientX - longPress.current.x, event.clientY - longPress.current.y) > 10) cancelLongPress();
            }}
            onPointerUp={cancelLongPress}
            onPointerCancel={cancelLongPress}
          >
            {isGroup && item.message.author === "them" && startsRun(index) && <strong className="sender-name" data-duo={nameDuo(lookOf(item.message.senderId).color)} style={nameStyle(item.message.senderId)}>{item.message.senderName}</strong>}
            {item.message.forwardedFrom && (item.message.forwardedId
              ? <button type="button" className="forwarded-label" onClick={() => onOpenProfile(item.message.forwardedId!)}>Forwarded from {item.message.forwardedFrom}</button>
              : <small className="forwarded-label">Forwarded from {item.message.forwardedFrom}</small>)}
            {item.message.automatic && <small className="forwarded-label automatic-label"><Icon name="reply" size={12} /> Automatic reply</small>}
            {item.message.replyTo && <button type="button" className="reply-quote" data-duo={nameDuo(lookOf(item.message.replyTo.authorId).color)} style={nameStyle(item.message.replyTo.authorId)} onClick={() => jumpToMessage(item.message.replyTo!.id)}><strong>{item.message.replyTo.authorName}</strong><span>{item.message.replyTo.text}</span>{iconList(lookOf(item.message.replyTo.authorId).icon).map((icon, at) => <i className="reply-icon" data-at={at} key={at} aria-hidden="true">{icon}</i>)}</button>}
            {item.message.author === "them" && !revealedIds.has(item.message.id) && hasHiddenWord(item.message.text, hiddenWords)
              ? <button type="button" className="hidden-word-message" onClick={() => setRevealedIds((ids) => new Set([...ids, item.message.id]))}><Icon name="eye" size={14} /> Hidden by your hidden words · Tap to show</button>
              : <>
                {item.message.text && item.message.payload?.kind !== "location" && item.message.payload?.kind !== "media" && <MessageText text={item.message.text} />}
                <MessageContent message={item.message} me={user.id} chatKind={chat.group?.kind === "group" ? "group" : "private"} onPollVote={onPollVote} onEventRsvp={onEventRsvp} onOpenProfile={onOpenProfile} onCall={chat.group || chat.unavailable ? undefined : (kind) => onCall(chat.id, kind)} />
                {item.message.text && item.message.payload?.kind === "media" && <MessageText text={item.message.text} />}
              </>}
            <span className="message-time" title={item.message.author === "me" && !chat.group && item.message.id > 0 && item.message.id <= peerLastReadMessageId && chat.peerLastReadAt ? `Seen ${new Date(chat.peerLastReadAt).toLocaleString()}` : undefined}>{item.message.pinned && <Icon name="pin" size={11} />}{item.message.editedAt ? "edited · " : ""}{messageTimestamp(item.message.createdAt)}{item.message.author === "me" && (item.message.sending === "queued" ? <Clock /> : item.message.sending === "failed" ? null : <span className={`message-ticks${item.message.id > 0 && (isSaved || item.message.id <= peerLastReadMessageId) ? " is-read" : ""}`} role="img" aria-label={isSaved || (item.message.id > 0 && item.message.id <= peerLastReadMessageId) ? "Seen" : "Sent"}><Icon name={item.message.id > 0 && (isSaved || item.message.id <= peerLastReadMessageId) ? "checkAll" : "check"} size={14} /></span>)}</span>
            {item.message.sending === "failed" && <span className="message-failed" role="alert">{item.message.error ?? "Not sent"} <button type="button" onClick={() => retryMessage(item.message.clientId!)}>Try again</button><button type="button" onClick={() => discardMessage(item.message.clientId!)}>Remove</button></span>}
            {Boolean(item.message.reactions?.length) && <span className="message-reactions">{item.message.reactions!.map((reaction) => <button type="button" key={reaction.emoji} className={reaction.mine ? "is-mine" : ""} aria-pressed={reaction.mine} aria-label={`${reaction.emoji} ${reaction.count}`} onClick={() => react(item.message, reaction.emoji)}>{reaction.emoji}{reaction.count > 1 ? <small>{reaction.count}</small> : null}</button>)}</span>}
          </div>
          {item.message.id > 0 && <div className="message-actions" style={{ order: item.message.author === "me" ? -1 : 1 }}>
            {!isSupabaseChatMode && item.message.payload?.kind === "media" && <button className="message-forward" type="button" aria-label="Forward" title="Forward" onClick={() => setForwarding([item.message])}><Icon name="forward" size={17} /></button>}
            <button className="message-more" type="button" aria-label="Message options" aria-haspopup="menu" aria-expanded={menuMessageId === item.message.id} onClick={(event) => menuMessageId === item.message.id ? setMenuMessageId(null) : openMenu(item.message.id, event.currentTarget)}><Icon name="moreVertical" size={15} /></button>
            {menuMessageId === item.message.id && <div className={`message-menu${menuOpensDown ? " opens-down" : ""}`} role="menu">
              {!isSupabaseChatMode && <div className="reaction-picker" role="group" aria-label="React">{reactionEmojis.map((emoji) => <button type="button" key={emoji} aria-label={`React ${emoji}`} onClick={() => { setMenuMessageId(null); react(item.message, emoji); }}>{emoji}</button>)}</div>}
              {!isSupabaseChatMode && <button type="button" role="menuitem" onClick={() => { setMenuMessageId(null); startReply(item.message); }}><Icon name="reply" size={14} />Reply</button>}
              {item.message.text && <button type="button" role="menuitem" onClick={() => {
                setMenuMessageId(null);
                void navigator.clipboard?.writeText(item.message.text);
              }}><Icon name="copy" size={14} />Copy</button>}
              {!isSupabaseChatMode && item.message.author === "me" && item.message.kind === "text" && <button type="button" role="menuitem" onClick={() => { setMenuMessageId(null); setReplyingTo(null); setEditing(item.message); setDraft(item.message.text); composerInputRef.current?.focus(); }}><Icon name="edit" size={14} />Edit</button>}
              {!isSupabaseChatMode && <button type="button" role="menuitem" onClick={() => { setMenuMessageId(null); void runAction(() => api.pinMessage(user.id, item.message.id, !item.message.pinned)); }}><Icon name="pin" size={14} />{item.message.pinned ? "Unpin" : "Pin"}</button>}
              {!isSupabaseChatMode && canMarkAdult(item.message) && <button type="button" role="menuitem" onClick={() => { setMenuMessageId(null); void runAction(() => api.markAdult(user.id, item.message.id, !item.message.adult)); }}><Icon name="eyeOff" size={14} />{item.message.adult ? "Remove 18+ mark" : "Mark as 18+"}</button>}
              {!isSupabaseChatMode && canForward(item.message) && <button type="button" role="menuitem" onClick={() => { setMenuMessageId(null); setForwarding([item.message]); }}><Icon name="forward" size={14} />Forward</button>}
              <button type="button" role="menuitem" onClick={() => { setMenuMessageId(null); setSelected([item.message.id]); }}><Icon name="check" size={14} />Select</button>
              {(!isSupabaseChatMode || item.message.author === "me") && <button className="is-danger" type="button" role="menuitem" disabled={deletingMessageIds.has(item.message.id)} onClick={() => {
                setMenuMessageId(null);
                requestDelete([item.message]);
              }}><Icon name="delete" size={14} />Delete</button>}
            </div>}
          </div>}
        </div>
        : <button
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
        </button>}
      </Fragment>)}
      {isTyping && <div className="message-row theirs typing-row">
        <ProfileAvatarButton userId={chat.id} name={chat.name} initials={chat.initials} className="message-avatar-link" avatarClassName="message-avatar" onOpenProfile={onOpenProfile} />
        <div className="typing-bubble" role="status" aria-label={`${chat.name} is typing`}>
          <span className="typing-dots" aria-hidden="true"><i /><i /><i /></span><span>Typing…</span>
        </div>
      </div>}
    </div>
    {farFromEnd && <button type="button" className="jump-end" aria-label={missed ? `${missed} new messages, go to the last one` : "Go to the last message"} onClick={() => messageAreaRef.current?.scrollTo({ top: messageAreaRef.current.scrollHeight, behavior: "smooth" })}><Icon name="down" size={24} />{missed > 0 && <b>{missed}</b>}</button>}
    </div>
    <div className="composer-wrap" data-drop="reply" data-drop-hint={dragging ? "Reply" : undefined}>
      {pendingDelete && <div className="undo-delete-bar" role="status">
        <span>{pendingDelete.count > 1 ? `${pendingDelete.count} messages deleted` : "Message deleted"}</span>
        <button type="button" onClick={pendingDelete.undo}>Undo <small>{pendingDelete.left}s</small></button>
      </div>}
      {notice && <div className="voice-message-status" role="status">{notice}</div>}
      {(voiceError || actionError) && <div className="voice-message-status is-error" role="alert">{voiceError || actionError}</div>}
      {(editing || replyingTo) && <div className="compose-context">
        <Icon name={editing ? "edit" : "reply"} size={18} />
        <span><strong>{editing ? "Edit message" : `Reply to ${replyingTo!.author === "me" ? "yourself" : chat.name}`}</strong><small>{snippet(editing ?? replyingTo!)}</small></span>
        <button type="button" className="icon-button" aria-label="Cancel" onClick={cancelCompose}><Icon name="close" size={18} /></button>
      </div>}
      {selectedMessages.length > 0
        ? <div className="composer selection-actions">
          {!isSupabaseChatMode && selectedMessages.length === 1 && <button type="button" onClick={() => { setReplyingTo(selectedMessages[0]); setEditing(null); setSelected([]); }}><Icon name="reply" size={18} />Reply</button>}
          {!isSupabaseChatMode && selectedMessages.every(canForward) && <button type="button" onClick={() => setForwarding(selectedMessages)}><Icon name="forward" size={18} />Forward</button>}
        </div>
        : chat.blocked || chat.unavailable
        ? <div className="composer composer-blocked">{chat.blocked
          ? <button type="button" onClick={() => void runAction(() => api.setBlocked(user.id, chat.id, false))}>Unblock {chat.name}</button>
          : <span>You can’t send messages to this person.</span>}</div>
        : <form className={`composer${isRecordingVoice ? " is-recording" : ""}`} onSubmit={submitMessage}>
          {isRecordingVoice && <VoiceRecorder key={chat.id} hold={voiceHold.current} onSend={(file, transcript) => send([file], "", transcript)} onClose={() => setIsRecordingVoice(false)} onError={setVoiceError} />}
          <button ref={emojiButtonRef} type="button" className="composer-tool emoji-tool" aria-label="Choose an emoji" aria-haspopup="true" aria-expanded={emojiOpen} onClick={() => {
            setToolsOpen(false);
            if (emojiOpen) composerInputRef.current?.focus();
            else composerInputRef.current?.blur();
            setEmojiOpen(!emojiOpen);
          }}><Icon name={emojiOpen ? "keyboard" : "smile"} /></button>
          {/* Hosted (Supabase) chat sends text only, so attachments and voice notes are not offered there. */}
          <textarea ref={composerInputRef} rows={1} value={draft} onFocus={() => { setEmojiOpen(false); setToolsOpen(false); }} onPaste={(event) => {
            const files = Array.from(event.clipboardData.files);
            if (!files.length || !canShareFiles) return;
            event.preventDefault();
            review(files);
          }} onChange={(event) => updateDraft(event.target.value)} onKeyDown={(event) => {
            if (event.key === "Escape" && (editing || replyingTo)) cancelCompose();
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || !(sendWithEnter || event.ctrlKey || event.metaKey)) return;
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }} placeholder={isSaved ? "Note to self…" : `Message ${chat.name.split(" ")[0]}...`} aria-label="Write a message" />
          {!isSupabaseChatMode && !editing && <button type="button" className={`composer-tool attach-tool${toolsOpen ? " is-open" : ""}`} aria-label="Attach" aria-expanded={toolsOpen} onClick={() => {
            setEmojiOpen(false);
            composerInputRef.current?.blur();
            followLatestMessage.current ||= !farFromEnd;
            setToolsOpen(!toolsOpen);
          }}><Icon name="attach" /></button>}
          {!isSupabaseChatMode && !editing && !draft && <button type="button" className="composer-tool camera-tool" aria-label="Open camera" onClick={() => { setToolsOpen(false); setEmojiOpen(false); setSharing("camera"); }}><Icon name="camera" /></button>}
          {draft.trim() || editing || isSupabaseChatMode
            ? <button key="send" type="submit" className="send-button composer-swap" aria-label={editing ? "Save edit" : "Send message"} disabled={!draft.trim()}><Icon name={editing ? "check" : "send"} size={19} /></button>
            : <button key="mic" type="button" className="send-button composer-swap voice-message-button" aria-label="Record voice message" title="Hold to record, or tap" onContextMenu={(event) => event.preventDefault()} onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.currentTarget.releasePointerCapture(event.pointerId);
                startVoice({ x: event.clientX, y: event.clientY });
              }} onClick={(event) => { event.preventDefault(); startVoice(null); }}><Icon name="mic" size={19} /></button>}
        </form>}
      {emojiOpen && !selectedMessages.length && !chat.blocked && !chat.unavailable && !isRecordingVoice && <EmojiPanel
        onPick={(emoji) => updateDraft(`${draft}${emoji}`)}
        onBackspace={() => updateDraft(draft.replace(lastGrapheme, ""))}
        gifs={chats.flatMap((item) => item.messages).flatMap((message) => message.payload?.kind === "media" && !message.sending ? message.payload.files.filter((file) => file.mimeType === "image/gif") : []).filter((file, place, all) => all.findIndex((other) => other.name === file.name) === place).slice(-40).reverse()}
        onSticker={isSupabaseChatMode ? undefined : (file) => { setEmojiOpen(false); send([file]); }}
      />}
      {toolsOpen && !selectedMessages.length && canShareFiles && !isRecordingVoice && <AttachTray onFiles={review} onChoose={(choice) => { setToolsOpen(false); setSharing(choice); }} />}
    </div>
    {forwarding && <Sheet title={forwarding.length > 1 ? `Forward ${forwarding.length} messages to…` : "Forward to…"} onClose={() => setForwarding(null)} className="forward-sheet">
      {chats.filter((target) => !target.blocked && !target.unavailable).map((target) => <button type="button" className="tg-row forward-target" key={target.id} onClick={() => {
        forwardTo(forwarding, target);
      }}><MiniFace id={target.id} initials={target.initials} className="tg-mini-avatar" /><span>{target.name}</span></button>)}
    </Sheet>}
    {mediaTab && <MediaLinksDocs chat={chat} tab={mediaTab} onTab={setMediaTab} onClose={() => setMediaTab("")} onJump={(id) => { setMediaTab(""); jumpToMessage(id); }} />}
    {deleteTargets && <ConfirmSheet
      title={deleteTargets.length > 1 ? `Delete ${deleteTargets.length} messages` : "Delete message"}
      message={deleteTargets.length > 1 ? "Delete the selected messages?" : "Delete this message?"}
      action="Delete"
      option={!isSaved && !isSupabaseChatMode && deleteTargets.some((message) => message.author === "me") ? `Also delete for ${isGroup ? "everyone" : chat.name}` : undefined}
      optionDefault={getPrefs().deleteDefault !== "me"}
      onClose={() => setDeleteTargets(null)}
      onConfirm={(forEveryone) => void deleteMessages(deleteTargets, forEveryone)}
    />}
    {confirming === "clear" && <ConfirmSheet title="Clear history" message={`Remove all messages in “${chat.name}” from your side? Others keep their copy.`} action="Clear history" onClose={() => setConfirming("")} onConfirm={() => {
      void dissolve(".message-area .message-row[data-message-id]").then((restore) => runAction(() => api.clearChatHistory(user.id, chat.id)).then((cleared) => { if (!cleared) restore(); }));
    }} />}
    {confirming === "block" && <ConfirmSheet title="Delete and block" message={`Block ${chat.name} and delete this chat, including calls, for both of you? This cannot be undone.`} action="Delete and block" onClose={() => setConfirming("")} onConfirm={() => {
      void runAction(async () => {
        await api.setBlocked(user.id, chat.id, true);
        await api.deleteChat(user.id, chat.id);
        onBack();
      });
    }} />}
    {confirming === "leave" && <ConfirmSheet title="Leave group" message={`Leave “${chat.name}”? It disappears from your chats.`} action="Leave group" onClose={() => setConfirming("")} onConfirm={() => {
      void runAction(async () => {
        await api.deleteChat(user.id, chat.id);
        onBack();
      });
    }} />}
    {reporting && <ReportSheet name={chat.name} onClose={() => setReporting(false)} onReport={(reason, details) => {
      void runAction(() => api.report(user.id, chat.id, reason, details)).then((sent) => { if (sent) setNotice("Report sent. Thank you."); });
    }} />}
    {dragging && <div className="drag-dock" aria-hidden="true">{dropTargets.slice(0, 12).map((target) => <span key={target.id} data-drop={`chat:${target.id}`}><MiniFace id={target.id} initials={target.initials} className="tg-mini-avatar" /><small>{target.name.split(" ")[0]}</small></span>)}</div>}
    {dragging && <div className={`drag-bin${dragging[0]?.author === "me" ? " is-left" : ""}`} data-drop="bin" aria-hidden="true"><Icon name="delete" size={28} /></div>}
    {dropping && <div className="drop-here" aria-hidden="true"><span><Icon name="attach" size={30} />Let go to send to {chat.name}</span></div>}
    {sharing === "camera" && <ChatCamera onClose={() => setSharing("")} onGallery={() => cameraGallery.current?.click()} onCapture={(file) => { setSharing(""); review([file]); }} />}
    <input ref={cameraGallery} type="file" accept="image/*,video/*" multiple hidden onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; if (files.length) { setSharing(""); review(files); } }} />
    {reviewing && <MediaReview files={reviewing.files} asDocument={reviewing.asDocument} to={chat.name} onClose={() => setReviewing(null)} onSend={(files, caption) => { setReviewing(null); send(files, caption); }} />}
    {sharing === "location" && <LocationSheet onClose={() => setSharing("")} onSend={(spot, accuracy, label) => onShareLocation("current", 15, spot, accuracy, label)} onLive={(minutes) => onShareLocation("live", minutes)} />}
    {sharing === "contact" && <ContactsSheet contacts={chats.filter((contact) => !contact.group && contact.id !== chat.id)} me={{ id: user.id, name: user.name, initials: initials(user.name) }} onClose={() => setSharing("")} onSend={onShareContact} />}
    {sharing === "poll" && <PollSheet onClose={() => setSharing("")} onSend={onCreatePoll} />}
    {sharing === "event" && <EventSheet group={isGroup} onClose={() => setSharing("")} onSend={onCreateEvent} />}
    {listOpen && <Sheet title="Add to list" onClose={() => setListOpen(false)}>
      {folders.map((folder) => {
        const on = inFolder(folder, chat);
        return <button type="button" className="tg-row" key={folder.id} aria-pressed={on} onClick={() => setPrefs({ folders: getPrefs().folders.map((item) => item.id === folder.id ? on ? takeOut(item, chat.id) : putIn(item, [chat.id]) : item) })}><Icon name="folder" size={18} /><span>{folder.name}</span>{on && <Icon name="check" size={18} />}</button>;
      })}
      <form className="new-list" onSubmit={(event) => {
        event.preventDefault();
        const field = event.currentTarget.elements.namedItem("list") as HTMLInputElement;
        const name = field.value.trim();
        if (!name) return;
        setPrefs({ folders: [...getPrefs().folders, { id: `f${Date.now()}`, name, chatIds: [chat.id] }] });
        field.value = "";
      }}><input name="list" className="tg-field" maxLength={24} placeholder="New list" aria-label="New list name" /><button type="submit" className="pill-button">Add</button></form>
    </Sheet>}
    {themePickerOpen && <ChatThemePicker theme={theme} userId={user.id} darkMode={darkMode} canShare={!isSupabaseChatMode && !isSaved} chatName={chat.name} onChange={onThemeChange} onClose={() => setThemePickerOpen(false)} />}
  </section></Skin.Provider>;
}

/** Everything shared in this chat, in three tabs; tapping an item jumps to its message. */
function MediaLinksDocs({ chat, tab, onTab, onClose, onJump }: {
  chat: Chat;
  tab: "media" | "links" | "docs";
  onTab: (tab: "media" | "links" | "docs") => void;
  onClose: () => void;
  onJump: (messageId: number) => void;
}) {
  const files = chat.messages.flatMap((message) => message.payload?.kind === "media" ? message.payload.files.map((file) => ({ file, message })) : []);
  const media = files.filter(({ file }) => file.mimeType.startsWith("image/") || file.mimeType.startsWith("video/"));
  const docs = files.filter(({ file }) => !file.mimeType.startsWith("image/") && !file.mimeType.startsWith("video/"));
  const links = chat.messages.flatMap((message) => (message.text.match(linkPattern) ?? []).map((url) => ({ url, message })));
  const counts = { media: media.length, links: links.length, docs: docs.length };
  return <Sheet title="Media, links and docs" onClose={onClose}>
    <div className="mld-tabs" role="tablist">
      {(["media", "links", "docs"] as const).map((name) => <button key={name} type="button" role="tab" aria-selected={tab === name} className={tab === name ? "selected" : ""} onClick={() => onTab(name)}>{name === "media" ? "Media" : name === "links" ? "Links" : "Docs"} <small>{counts[name]}</small></button>)}
    </div>
    {tab === "media" && (media.length ? <div className="mld-grid">{media.map(({ file, message }) => <button type="button" key={file.id} className={isCovered(message) ? "is-covered" : undefined} aria-label={isCovered(message) ? "Photo or video marked 18+" : `Open ${file.name}`} onClick={() => onJump(message.id)}>
      {file.mimeType.startsWith("image/") ? <img src={file.url} alt={file.name} loading="lazy" /> : <span className="mld-video"><Icon name="play" size={22} /></span>}
      {isCovered(message) && <span className="adult-cover is-small"><Icon name="eyeOff" size={20} /><strong>18+</strong></span>}
    </button>)}</div> : <p className="mld-empty">No photos or videos in this chat yet.</p>)}
    {tab === "links" && (links.length ? <div className="mld-list">{links.map(({ url, message }, index) => <div key={`${message.id}-${index}`} className="mld-row">
      <Icon name="link" size={18} />
      <WebLink href={url}>{url.replace(/^https?:\/\//, "")}</WebLink>
      <button type="button" className="icon-button" aria-label="Show in chat" onClick={() => onJump(message.id)}><Icon name="chat" size={16} /></button>
    </div>)}</div> : <p className="mld-empty">No links in this chat yet.</p>)}
    {tab === "docs" && (docs.length ? <div className="mld-list">{docs.map(({ file, message }) => <div key={file.id} className="mld-row">
      <Icon name={file.mimeType.startsWith("audio/") ? "mic" : "document"} size={18} />
      <a href={file.url} target="_blank" rel="noreferrer noopener">{file.name}</a>
      <small>{(file.sizeBytes / 1024).toFixed(0)} KB</small>
      <button type="button" className="icon-button" aria-label="Show in chat" onClick={() => onJump(message.id)}><Icon name="chat" size={16} /></button>
    </div>)}</div> : <p className="mld-empty">No documents or voice messages in this chat yet.</p>)}
    {chat.hasMoreMessages && <p className="mld-note">Showing what is loaded. Scroll up in the chat to load older messages.</p>}
  </Sheet>;
}
