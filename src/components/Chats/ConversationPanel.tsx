import { fill, t } from "../../i18n";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { MiniFace } from "../Avatar/MiniFace";
import { Icon } from "../Icon";
import { AttachTray, type AttachChoice } from "./share/AttachTray";
import type { Spot } from "./share/TileMap";
import { CallRow, MessageRow, canForward, tap } from "./MessageRow";
import { followsApp, themeIdOf } from "../../data/chatThemes";
import { ChatWall } from "./ChatWall";
import { formatLastActive } from "../../utils/presence";
import { kindWords, looksLikeKindWords } from "../../utils/kindWords";
import { useNow } from "../../utils/useNow";
import { dissolve, readyToDissolve } from "../../utils/dust";
import { menuPlace } from "../../utils/menuPlace";
import { useLayer } from "../../utils/layers";
import { part } from "../../utils/part";
import { glideFrom } from "../../utils/screens";
import { useBars } from "../../utils/useBars";
import { arrived, keepPlace, placeOf } from "../../utils/chatPlace";
import { whenIdle } from "../../utils/inSteps";
import { chatKey, lockItem, openItem, unlockItem, useLocks } from "../../utils/locks";
import { LockAsk, LockSetup } from "../Security/Locks";
import { PasscodePage } from "../Security/Passcode";
import { inFolder, putIn, takeOut } from "../../utils/folders";
import { isCovered } from "../../utils/adult";
import { buzz, getPrefs, mayMove, nameColors, setPrefs, usePrefs, useThemeOnTrial } from "../../utils/prefs";
import { dateText, dayAndTime } from "../../utils/listTime";
import { setDraftText, useDraft } from "../../utils/drafts";
import { shortText } from "../../utils/shortText";
import { buildTimeline, firstSealed, indexAt, sealPlace } from "../../utils/timeline";
import { useStable } from "../../utils/useStable";
import { undoQueue, type Waiting } from "../../utils/undoQueue";
import { useSocialCore } from "../Social/context";
import { useOnline } from "../../utils/useOnline";
import { burst } from "../../utils/burst";
import { useMessageDrag } from "./useMessageDrag";
import { sendFiles, sendText } from "../../utils/outbox";
import { themeById, themeVariables } from "../../theme/themes";
import { hasHiddenWord, useExtras } from "../../services/extras";
import { ConfirmSheet, DeleteCallSheet, ReportSheet, Sheet, Skin } from "./Dialogs";
import { mayIn, maySendFiles, mayWrite } from "../../utils/groupRights";
import { ScheduledList, ScheduleSheet, useScheduled, whenName } from "./Scheduled";
import { SealedLock, SealedNotice, SealMark } from "./Sealed";
import { saveSealed, useOpenFiles } from "./useOpenFiles";
import { WebLink } from "./WebLink";
import { VoiceRecorder } from "./Voice";
import { fileLabel, FileName, fileSize } from "./share/FileBadge";
import { api, canSend, isSupabaseChatMode } from "../../services/api";
import { photoCopy } from "../../utils/speed";
import type { CallEntry, Chat, ChatTheme, EventDraft, MediaFile, Message, User } from "../../types";
import { initials } from "../../utils/initials";

const ChatCamera = part(() => import("./share/ChatCamera").then((file) => file.ChatCamera));
const MediaReview = part(() => import("./share/MediaReview").then((file) => file.MediaReview));
const ContactsSheet = part(() => import("./share/ShareSheets").then((file) => file.ContactsSheet));
const EventSheet = part(() => import("./share/ShareSheets").then((file) => file.EventSheet));
const LocationSheet = part(() => import("./share/ShareSheets").then((file) => file.LocationSheet));
const PollSheet = part(() => import("./share/ShareSheets").then((file) => file.PollSheet));
const ChatThemePicker = part(() => import("./ChatThemePicker").then((file) => file.ChatThemePicker));
const GroupSheet = part(() => import("./GroupSheet").then((file) => file.GroupSheet));
const GroupCodes = part(() => import("./SealedSheets").then((file) => file.GroupCodes));
const SecurityCode = part(() => import("./SealedSheets").then((file) => file.SecurityCode));
const EmojiPanel = part(() => import("./EmojiPanel").then((file) => file.EmojiPanel));

/** How many rows of a chat are drawn at first, and how many more each time the top comes near. */
const firstRows = 24;
const moreRows = 10;
/** So many stand ready above the screen; they are drawn a few at a time after the chat has opened. */
const readyRows = 80;
/** A message in a few words. The words that go out with a reply stay English (`fill`); what this screen shows is translated. */
const snippet = (message: Message, say: typeof t = t) => {
  const payload = message.payload;
  if (message.text && payload?.kind !== "location") return message.text;
  if (payload?.kind === "media") {
    if (payload.once) return say("View once photo");
    const file = payload.files[0];
    if (!file) return say("File");
    if (file.name.startsWith("sticker-")) return say("Sticker");
    if (file.name.startsWith("videonote-")) return say("Round video");
    if (file.name.startsWith("voice-message-")) return say("Voice message");
    const many = payload.files.length > 1;
    return file.mimeType === "image/gif" ? "GIF" : file.mimeType.startsWith("image/") ? (many ? say("{count} photos", { count: payload.files.length }) : say("Photo")) : file.mimeType.startsWith("video/") ? say("Video") : file.name;
  }
  if (payload?.kind === "poll") return say("Poll: {question}", { question: payload.poll.question });
  if (payload?.kind === "event") return say("Event: {title}", { title: payload.event.title });
  if (payload?.kind === "contact") return payload.contact ? say("Contact: {name}", { name: payload.contact.name }) : say("Contact");
  if (payload?.kind === "location") return payload.liveShareId ? say("Live location") : payload.label || say("Location");
  return payload?.kind === "feed" ? say("Post") : message.text;
};

/** The same few words on this screen: a document's name is cut before its ending, so ".pdf" is always seen. */
const shortly = (message: Message) => {
  const words = snippet(message);
  return message.payload?.kind === "media" && words === message.payload.files[0]?.name ? <FileName name={words} /> : words;
};

/** A reply's quote as this screen says it. What came with it is in English when the quoted message has no text. */
const quoteWords = (reply: NonNullable<Message["replyTo"]>, quoted: Message | undefined) => {
  if (quoted && (quoted.kind === "text" || reply.text === quoted.text)) return reply.text;
  // The server's bare "Attachment" or "poll" says more in Telugu when the message is at hand.
  if (quoted && getPrefs().language === "te" && (reply.text === "Attachment" || reply.text === quoted.kind)) return snippet(quoted);
  return quoted || looksLikeKindWords(reply.text) ? kindWords(reply.text, t) : reply.text;
};

const muteChoices = [["For 1 hour", 3600], ["For 8 hours", 28800], ["For 2 days", 172800], ["Until I turn it on", 0]] as const;
const disappearChoices = [["Off", 0], ["24 hours", 86_400], ["7 days", 604_800], ["90 days", 7_776_000]] as const;
const disappearLabel = (seconds = 0) => disappearChoices.find(([, value]) => value === seconds)?.[0] ?? "Off";
const linkPattern = /https?:\/\/[^\s<>"']+/gi;

/** Saves the loaded conversation as a plain text file. */
function exportChat(chat: Chat, userName: string) {
  const lines = chat.messages.map((message) => {
    const when = dayAndTime(new Date(message.createdAt), {}, getPrefs().language);
    const who = message.author === "me" ? userName : message.senderName ?? chat.name;
    const files = message.payload?.kind === "media" ? message.payload.once ? t("<view once photo>") : message.payload.files.map((file) => `<${file.name}>`).join(" ") : "";
    return `[${when}] ${who}: ${[message.text, files].filter(Boolean).join(" ") || `(${message.kind})`}`;
  });
  const blob = new Blob([`${t("INChat conversation with {name}", { name: chat.name })}\n${t("Exported {time}", { time: dayAndTime(new Date(), {}, getPrefs().language) })}\n\n${lines.join("\n")}\n`], { type: "text/plain;charset=utf-8" });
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
  if (date.toDateString() === now.toDateString()) return t("Today");
  now.setDate(now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return t("Yesterday");
  return dateText(date, { month: "long", day: "numeric", ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) }, getPrefs().language);
}

const dayKey = (value: string) => {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

/** "Active 5 minutes ago", kept true while the chat stays open. */
function LastSeen({ at }: { at?: string | null }) {
  return <>{formatLastActive(at, useNow(), t)}</>;
}

export function ConversationPanel({ user, chat, chats, calls, theme, darkMode, showPresenceStatus, isTyping, onTypingChange, onCall, onSend, onBack, onDeleteMessages, onDeleteCall, onPatchMessage, onLoadOlderMessages, onRefreshChat, onPollVote, onEventRsvp, onShareLocation, onCreatePoll, onCreateEvent, onShareContact, onThemeChange, onOpenProfile }: {
  user: User;
  chat: Chat;
  chats: Chat[];
  calls: CallEntry[];
  theme: ChatTheme;
  darkMode: boolean;
  showPresenceStatus: boolean;
  isTyping: boolean;
  onTypingChange: (recipientId: string, typing: boolean) => void;
  onCall: (contactId: string, kind: "voice" | "video") => void;
  onSend: (event: FormEvent<HTMLFormElement>) => void;
  onBack: () => void;
  /** Deletes messages that have already left the screen. */
  onDeleteMessages: (everyone: number[], mineOnly: number[]) => void;
  /** Deletes a call that has already left the screen, for both people or from one's own history only. */
  onDeleteCall: (callId: number, everyone: boolean) => void;
  /** Shows a change of one message before the server has answered. */
  onPatchMessage: (messageId: number, change: (message: Message) => Message) => void;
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
  // The unsent text lives here, so typing draws this panel again and nothing else of the app.
  const draft = useDraft(chat.id);
  const setDraft = (value: string) => setDraftText(chat.id, value);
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
  /** Coming back from a page that was opened in this chat, such as a reel: the chat stands where it was. */
  const leftAt = useRef(placeOf(chat.id));
  const followLatestMessage = useRef(!leftAt.current);
  /** The newest message and where it stood, so the list can glide when another one comes. */
  const lastRow = useRef<{ row: Element; top: number } | null>(null);
  /** Older rows are about to come in front of this one, which must not move on the screen. */
  const pendingHistoryScroll = useRef<{ row: Element; top: number; key: string } | null>(null);
  // The header and the writing box float over the messages; the newest message stays in sight when they grow.
  useBars(panelRef, { "--chat-top": ".chat-top", "--chat-bottom": ".composer-wrap" }, (grown) => {
    const area = messageAreaRef.current;
    if (!area || !followLatestMessage.current || pendingHistoryScroll.current) return;
    const was = lastRow.current;
    area.scrollTop = area.scrollHeight;
    if (was?.row.isConnected) lastRow.current = { row: was.row, top: was.row.getBoundingClientRect().top };
    // The emoji or attach panel opened or closed: the writing box and the messages glide up or down with it.
    const by = grown["--chat-bottom"] ?? 0;
    if (Math.abs(by) < 90 || !mayMove("interface")) return;
    const moved = was?.row.isConnected && lastRow.current ? was.top - lastRow.current.top : 0;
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
  const sentCount = useMemo(() => chat.messages.reduce((count, message) => count + Number(message.author === "me"), 0), [chat.messages]);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  // The words of a message being changed are kept apart from the draft: an edit that is left never becomes a new message.
  const [editText, setEditText] = useState("");
  const written = editing ? editText : draft;
  const [forwarding, setForwarding] = useState<Message[] | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [deleteTargets, setDeleteTargets] = useState<Message[] | null>(null);
  const [callToDelete, setCallToDelete] = useState<CallEntry | null>(null);
  const [confirming, setConfirming] = useState<"" | "clear" | "block" | "leave">("");
  const [reporting, setReporting] = useState(false);
  const [muteOpen, setMuteOpen] = useState(false);
  const [disappearOpen, setDisappearOpen] = useState(false);
  const [mediaTab, setMediaTab] = useState<"" | "media" | "links" | "docs">("");
  const [revealedIds, setRevealedIds] = useState<Set<number>>(() => new Set());
  const [pendingDeletes, setPendingDeletes] = useState<Waiting<{ count: number; call?: boolean }>[]>([]);
  const [queueUndo] = useState(() => undoQueue<{ count: number; call?: boolean }>(setPendingDeletes));
  const { hiddenWords } = useExtras();
  const [searchList, setSearchList] = useState(false);
  const { sendWithEnter } = usePrefs();
  const isGroup = chat.group?.kind === "group";
  const isSaved = chat.group?.kind === "saved";
  const toggleSelected = (messageId: number) => setSelected((ids) => ids.includes(messageId) ? ids.filter((id) => id !== messageId) : [...ids, messageId]);
  const [actionError, setActionError] = useState("");
  const [groupOpen, setGroupOpen] = useState(false);
  const [farFromEnd, setFarFromEnd] = useState(false);
  useEffect(() => { setFarFromEnd(false); }, [chat.id]);
  const [notice, setNotice] = useState("");
  // Holding the Send button (or the clock beside it) sends the text later.
  const [scheduled, setScheduled] = useScheduled(user.id);
  const scheduledHere = scheduled.filter((item) => item.chatId === chat.id);
  const [scheduling, setScheduling] = useState<"" | "time" | "list">("");
  const sendHold = useRef({ timer: 0, held: false });
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [searchQuery, setSearchQuery] = useState<string | null>(null);
  const online = useOnline();
  const [searchIndex, setSearchIndex] = useState(0);
  const [pinIndex, setPinIndex] = useState(0);
  const [menuOpensDown, setMenuOpensDown] = useState(false);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  /** The writing box is as tall as its words. While the chat waits hidden behind the list (phones) it cannot be measured. */
  const fittedLength = useRef(0);
  const fitComposer = useCallback((again = false) => {
    const field = composerInputRef.current;
    if (!field) return;
    // More words can only make the box taller: it is measured as it stands, without first shrinking it, so the
    // page around it is not laid out twice for every key.
    const longer = !again && field.value.length >= fittedLength.current && field.style.height !== "";
    fittedLength.current = field.value.length;
    if (longer) {
      if (field.scrollHeight > field.clientHeight && field.offsetHeight < 130) field.style.height = `${Math.min(field.scrollHeight + 2, 130)}px`;
      return;
    }
    field.style.height = "auto";
    if (field.value && field.scrollHeight) field.style.height = `${Math.min(field.scrollHeight + 2, 130)}px`;
  }, []);
  useLayoutEffect(() => fitComposer(), [written, fitComposer]);
  // It is measured again once it shows, and when its width changes.
  const composerWatch = useRef<ResizeObserver | null>(null);
  const composerRef = useCallback((field: HTMLTextAreaElement | null) => {
    composerWatch.current?.disconnect();
    composerInputRef.current = field;
    if (!field) return;
    let width = field.clientWidth;
    composerWatch.current = new ResizeObserver(() => {
      if (field.clientWidth !== width) { width = field.clientWidth; fitComposer(true); }
    });
    composerWatch.current.observe(field);
  }, [fitComposer]);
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
    setScheduling("");
  }, [chat.id]);
  // Everyone's name shows in the colour they chose, with their reply icon behind quotes of their messages.
  const { people, notify } = useSocialCore();
  const locks = useLocks();
  const isLockedChat = locks.items.has(chatKey(chat.id));
  const [lockStep, setLockStep] = useState<"" | "setup" | "remove">("");
  /** It stays open now, for whoever has just locked it, and shuts when INChat is left. */
  const keepLocked = () => { openItem(chatKey(chat.id)); lockItem(chatKey(chat.id)); notify(t("This chat is locked. It shuts when you leave INChat.")); };
  const ownLook = usePrefs();
  const lookOf = (id?: string | null) => {
    if (!id) return { color: "", icon: "" };
    if (id === user.id) return { color: ownLook.nameColor, icon: user.replyIcon ?? "" };
    const person = people.get(id);
    const fallback = nameColors[[...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % nameColors.length];
    return { color: person?.nameColor || fallback, icon: person?.replyIcon ?? "" };
  };
  const quoteOf = (message: Message) => ({ id: message.id, authorName: message.author === "me" ? user.name : message.senderName ?? chat.name, authorId: message.author === "me" ? user.id : message.senderId ?? chat.id, text: snippet(message, fill) });
  const send = (files: File[], caption = "", transcript?: string, once = false) => {
    followLatestMessage.current = true;
    // A photo that opens one time is a message of its own, so that each can be opened by itself.
    if (once) { files.forEach((file, place) => sendFiles(chat.id, [file], place ? "" : caption, replyingTo && !place ? quoteOf(replyingTo) : undefined, undefined, true)); setReplyingTo(null); return; }
    sendFiles(chat.id, files, caption, replyingTo ? quoteOf(replyingTo) : undefined, transcript);
    setReplyingTo(null);
  };
  /** In a group its owner may keep writing, or photos and files, to the admins. */
  const silent = !mayWrite(chat.group, user.id);
  const canSendFiles = maySendFiles(chat.group, user.id);
  const canShareFiles = !isSupabaseChatMode && !chat.blocked && !chat.unavailable && canSendFiles;
  const review = (chosen: File[], asDocument = false) => {
    if (!canShareFiles || !chosen.length) return;
    // A blocked kind of file is said so at once, not after it has been "sent".
    const files = chosen.filter(canSend);
    const blocked = chosen.find((file) => !canSend(file));
    if (blocked) notify(t("Cannot send this kind of file: {name}", { name: blocked.name }));
    setToolsOpen(false);
    if (!files.length) return;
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
      setActionError(shortText(error instanceof Error ? error.message : t("Could not do that. Try again.")));
      // What was shown ahead of the server goes back to what the server has.
      void onRefreshChat().catch(() => undefined);
      return false;
    }
  };
  const react = (message: Message, emoji: string) => {
    if (isSupabaseChatMode) return;
    const mine = message.reactions?.find((reaction) => reaction.mine)?.emoji;
    if (mine !== emoji) burst(emoji, messageAreaRef.current?.querySelector(`[data-message-id="${message.id}"] .message-bubble`) ?? null);
    const next = mine === emoji ? null : emoji;
    onPatchMessage(message.id, (shown) => {
      const others = (shown.reactions ?? []).map((reaction) => reaction.mine ? { ...reaction, mine: false, count: reaction.count - 1 } : reaction).filter((reaction) => reaction.count > 0);
      const same = others.find((reaction) => reaction.emoji === next);
      return { ...shown, reactions: !next ? others : same ? others.map((reaction) => reaction === same ? { ...same, mine: true, count: same.count + 1 } : reaction) : [...others, { emoji: next, count: 1, mine: true }] };
    });
    void runAction(() => api.reactToMessage(user.id, message.id, next));
  };
  const jumpToMessage = (messageId: number) => {
    const find = () => messageAreaRef.current?.querySelector(`[data-message-id="${messageId}"]`);
    // It may be loaded but not drawn yet: the rows from there on are drawn first.
    const place = find() ? -1 : timeline.findIndex((item) => item.type === "message" && item.message.id === messageId);
    if (place >= 0) flushSync(() => showFrom(place - 12));
    const row = find();
    if (!row) {
      setActionError(t("Load older messages to reach that one."));
      return;
    }
    followLatestMessage.current = false;
    row.scrollIntoView({ block: "center", behavior: "smooth" });
    row.classList.remove("is-flash");
    void (row as HTMLElement).offsetWidth;
    row.classList.add("is-flash");
  };
  const cancelCompose = () => {
    setEditing(null);
    setReplyingTo(null);
  };
  const pinnedMessages = useMemo(() => chat.messages.filter((message) => message.pinned), [chat.messages]);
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
  const openMenu = (messageId: number | string, anchor: Element) => {
    const area = messageBounds();
    const box = anchor.getBoundingClientRect();
    setMenuOpensDown(Boolean(area && box.top - area.top < area.bottom - box.bottom));
    setMenuId(messageId);
    readyToDissolve();
  };
  /** The message whose menu is open, or the call as "call-<number>". */
  const [menuId, setMenuId] = useState<number | string | null>(null);
  // The message menu (and its reactions) stands by its message, whole between the header and the writing box.
  useLayoutEffect(() => {
    if (menuId === null) return;
    const area = messageAreaRef.current;
    const menu = area?.querySelector<HTMLElement>(".message-menu:not([data-leaving])");
    const row = menu?.closest(".message-row, .call-line");
    const bubble = row?.querySelector(".message-bubble, .call-history-event");
    if (!area || !menu || !row || !bubble) return;
    menu.style.translate = "";
    // Measure at full size: the opening "pop" animation starts scaled down.
    menu.style.animation = "none";
    const box = menu.getBoundingClientRect();
    menu.style.animation = "";
    const bounds = messageBounds() ?? area.getBoundingClientRect();
    const room = { left: Math.max(bounds.left, 0) + 8, top: bounds.top + 8, right: Math.min(bounds.right, window.innerWidth) - 8, bottom: bounds.bottom - 8 };
    const { left, top, most } = menuPlace(bubble.getBoundingClientRect(), box, room, row.classList.contains("mine"), menuOpensDown);
    menu.style.translate = `${Math.round(left - box.left)}px ${Math.round(top - box.top)}px`;
    // Only on a very short screen: the menu itself scrolls.
    if (box.height > most) Object.assign(menu.style, { maxHeight: `${Math.floor(most)}px`, overflowY: "auto" });
  }, [menuId, menuOpensDown]);
  const [dragging, setDragging] = useState<Message[] | null>(null);
  const forwardTo = (messages: Message[], target: Chat) => {
    setForwarding(null);
    setSelected([]);
    void runAction(async () => {
      for (const message of messages) await api.forwardMessage(user.id, message.id, target.id);
    }).then((sent) => { if (sent) setNotice(t("Forwarded to {name}.", { name: target.name })); });
  };
  const dropTargets = chats.filter((target) => target.id !== chat.id && !target.blocked && !target.unavailable);
  const lifted = useMessageDrag(messageAreaRef, chat.id, {
    on: !isSupabaseChatMode,
    selected,
    messagesOf: (id) => chat.messages.filter((message) => selected.includes(id) ? selected.includes(message.id) : message.id === id),
    label: snippet,
    onStart: (messages) => { cancelLongPress(); tap.held = false; setMenuId(null); setDragging(messages); },
    onDrop: (drop, messages) => {
      // The faded message is whole again before anything is drawn from it (a delete without a question turns it to dust at once).
      messageAreaRef.current?.querySelectorAll(".message-row.is-dragged").forEach((row) => row.classList.remove("is-dragged"));
      setDragging(null);
      if (drop === "reply") { setSelected([]); startReply(messages[0]); }
      else if (drop === "bin") requestDelete(messages);
      else if (drop.startsWith("chat:")) {
        const target = dropTargets.find((item) => item.id === drop.slice(5));
        if (target && messages.every(canForward)) forwardTo(messages, target);
        else setActionError(t("These messages cannot be forwarded."));
      }
    },
    onSweep: setSelected,
  });
  const longPress = useRef<{ timer: number; x: number; y: number } | null>(null);
  const cancelLongPress = () => {
    if (longPress.current) window.clearTimeout(longPress.current.timer);
    longPress.current = null;
  };
  useEffect(() => () => {
    cancelLongPress();
    window.clearTimeout(tap.timer);
  }, []);
  useEffect(() => {
    if (menuId === null) return;
    const closeOutside = (event: Event) => {
      if (!(event.target instanceof Element) || !event.target.closest(".is-menu-open")) setMenuId(null);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [menuId]);
  // Escape and Back close these one at a time, before they leave the chat.
  useLayer(() => { setSearchQuery(null); setSearchList(false); }, searchQuery !== null);
  useLayer(() => setSelected([]), selected.length > 0);
  useLayer(() => { setEmojiOpen(false); setToolsOpen(false); }, emojiOpen || toolsOpen);
  useLayer(() => setChatMenuOpen(false), chatMenuOpen);
  useLayer(() => setMenuId(null), menuId !== null);
  // Settings → Chat settings decides whether to ask, what Delete does, and the Undo time.
  /** A chat of two people, where a delete can take a message off both sides whoever wrote it. */
  const pair = !chat.group;
  /** Where a delete can reach everyone, whoever wrote the message: there, and as an admin of a group with that right. */
  const reachesAll = pair || mayIn(chat.group, user.id, "delete");
  const requestDelete = (targets: Message[]) => {
    const prefs = getPrefs();
    if (prefs.deleteConfirm || (prefs.deleteDefault === "ask" && (reachesAll || targets.some((message) => message.author === "me")) && !isSaved && !isSupabaseChatMode)) {
      setDeleteTargets(targets);
      return;
    }
    void deleteMessages(targets, prefs.deleteDefault === "everyone");
  };
  // "Delete for everyone" removes your own messages, and between two people the other one's too; everything else is only hidden on your side.
  const deleteMessages = async (targets: Message[], forEveryone: boolean) => {
    const ids = targets.map((message) => message.id);
    setSelected([]);
    setDeletingMessageIds((current) => new Set([...current, ...ids]));
    // Undo is offered at once; it does not wait for the last grain of dust.
    const [undoRemoval, undone] = await Promise.all([dissolve(ids.map((id) => `.message-row[data-message-id="${id}"]`).join(",")), queueUndo({ count: ids.length }, getPrefs().deleteUndoSeconds)]);
    if (undone) {
      undoRemoval();
      setDeletingMessageIds((current) => new Set([...current].filter((id) => !ids.includes(id))));
      return;
    }
    // The animation was the whole of it: the server is told behind the scenes.
    const everyone = targets.filter((message) => message.author === "me" ? forEveryone || isSaved || isSupabaseChatMode : forEveryone && reachesAll).map((message) => message.id);
    onDeleteMessages(everyone, isSupabaseChatMode ? [] : ids.filter((id) => !everyone.includes(id)));
    setDeletingMessageIds((current) => new Set([...current].filter((id) => !ids.includes(id))));
  };
  const requestDeleteCall = (call: CallEntry) => {
    const { deleteConfirm, deleteDefault } = getPrefs();
    if (deleteConfirm || deleteDefault === "ask") setCallToDelete(call);
    else void deleteCall(call, deleteDefault === "everyone");
  };
  const deleteCall = async (call: CallEntry, everyone: boolean) => {
    const [undoRemoval, undone] = await Promise.all([dissolve(`.message-area .call-line[data-call-id="${call.id}"]`), queueUndo({ count: 1, call: true }, getPrefs().deleteUndoSeconds)]);
    if (undone) undoRemoval(); else onDeleteCall(call.id, everyone);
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
  const timeline = useMemo(() => buildTimeline(chat.messages, calls), [chat.messages, calls]);
  const byId = useMemo(() => new Map(chat.messages.map((message) => [message.id, message])), [chat.messages]);
  // The first row that is encrypted, when older ones stand above it.
  const sealWords = isSaved ? "" : sealPlace(chat.sealed);
  const sealedAfter = sealWords === "line" ? chat.sealed!.after : 0;
  const sealedFrom = useMemo(() => sealedAfter ? firstSealed(timeline, sealedAfter, chat.sealed?.since) : "", [timeline, sealedAfter, chat.sealed?.since]);
  const [codeOf, setCodeOf] = useState("");
  // Only the end of the chat is drawn; more rows come in as the top gets near. The place is kept as a time, so it holds
  // while messages come and go on either side of it.
  const drawnFrom = useRef(leftAt.current ? { chat: chat.id, at: leftAt.current.at } : { chat: "", at: 0 });
  const [, redraw] = useState(0);
  let first = drawnFrom.current.chat === chat.id ? indexAt(timeline, drawnFrom.current.at) : timeline.length;
  if (first > Math.max(0, timeline.length - firstRows)) first = Math.max(0, timeline.length - firstRows);
  drawnFrom.current = { chat: chat.id, at: timeline[first]?.at ?? 0 };
  const firstKey = timeline[first]?.key ?? "";
  const showFrom = (index: number) => {
    const next = Math.max(0, Math.min(index, timeline.length - 1));
    if (next >= first) return;
    const row = messageAreaRef.current?.querySelector(":scope > .message-row, :scope > .call-line");
    if (row) pendingHistoryScroll.current = { row, top: row.getBoundingClientRect().top, key: firstKey };
    drawnFrom.current = { chat: chat.id, at: timeline[next].at };
    redraw((turn) => turn + 1);
  };
  /** Opening a chat sets the list to its end; that is not somebody scrolling to older messages. */
  const openedAt = useRef(Date.now());
  /** Older messages are on their way from the server; draw some of them as soon as they are here. */
  const wantOlder = useRef(false);
  /** After a failure the server is left alone for a few seconds, however much the list is scrolled. */
  const olderPause = useRef(0);
  const loadOlderHistory = async () => {
    const oldest = chat.messages.find((message) => message.id > 0);
    if (!chat.hasMoreMessages || !oldest || loadingOlderMessages.current === chat.id) return;
    loadingOlderMessages.current = chat.id;
    wantOlder.current = true;
    setIsLoadingOlderMessages(true);
    try {
      if (!await onLoadOlderMessages(chat.id, oldest.id)) wantOlder.current = false;
    } catch {
      wantOlder.current = false;
      olderPause.current = Date.now() + 5000;
    } finally {
      if (loadingOlderMessages.current === chat.id) {
        loadingOlderMessages.current = null;
        setIsLoadingOlderMessages(false);
      }
    }
  };
  const showOlder = () => { if (first > 0) showFrom(first - moreRows); else if (!wantOlder.current && Date.now() > olderPause.current) void loadOlderHistory(); };
  useEffect(() => {
    if (!wantOlder.current || first === 0) return;
    wantOlder.current = false;
    showFrom(first - moreRows);
  }, [timeline]); // eslint-disable-line react-hooks/exhaustive-deps
  // Once the chat stands still, more rows are drawn above the screen, a few at a time, so that scrolling up finds them there.
  useEffect(() => whenIdle(() => {
    const area = messageAreaRef.current;
    // Behind the list of chats nothing is made ready: the less stands there, the sooner the chat opens.
    if (!area?.clientHeight || pendingHistoryScroll.current) return;
    if (first > 0 && timeline.length - first < readyRows) showFrom(first - 10);
    else if (area.scrollTop < 900) showOlder();
  }, Date.now() - openedAt.current < 500 ? 520 : 60), [first, chat.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = useStable({
    toggle: toggleSelected,
    select: (id: number) => setSelected([id]),
    openMenu,
    closeMenu: () => setMenuId(null),
    react,
    reply: startReply,
    edit: (message: Message) => { setReplyingTo(null); setEditing(message); setEditText(message.text); composerInputRef.current?.focus(); },
    forward: (message: Message) => setForwarding([message]),
    remove: (message: Message) => requestDelete([message]),
    pin: (message: Message) => { onPatchMessage(message.id, (shown) => ({ ...shown, pinned: !message.pinned })); void runAction(() => api.pinMessage(user.id, message.id, !message.pinned)); },
    markAdult: (message: Message) => { void runAction(() => api.markAdult(user.id, message.id, !message.adult)); },
    reveal: (id: number) => setRevealedIds((ids) => new Set([...ids, id])),
    jump: jumpToMessage,
    openProfile: onOpenProfile,
    call: (kind: "voice" | "video") => onCall(chat.id, kind),
    removeCall: requestDeleteCall,
    vote: onPollVote,
    rsvp: onEventRsvp,
    holdLater: (id: number, anchor: Element, x: number, y: number) => {
      longPress.current = { x, y, timer: window.setTimeout(() => {
        tap.held = true;
        openMenu(id, anchor);
        buzz(15);
      }, 430) };
    },
    holdMoved: (x: number, y: number) => { if (longPress.current && Math.hypot(x - longPress.current.x, y - longPress.current.y) > 10) cancelLongPress(); },
    cancelLongPress,
  });
  const lastMessageId = chat.messages[chat.messages.length - 1]?.id ?? 0;
  const seenToHere = useRef(lastMessageId);
  useEffect(() => { if (!farFromEnd) seenToHere.current = lastMessageId; }, [farFromEnd, lastMessageId, chat.id]);
  const missed = farFromEnd ? chat.messages.filter((message) => message.author === "them" && message.id > seenToHere.current).length : 0;
  const peerLastReadMessageId = chat.peerLastReadMessageId ?? 0;

  useLayoutEffect(() => {
    if (previousChatId.current !== chat.id) {
      previousChatId.current = chat.id;
      openedAt.current = Date.now();
      followLatestMessage.current = true;
      pendingHistoryScroll.current = null;
      wantOlder.current = false;
      setIsLoadingOlderMessages(false);
      setChatMenuOpen(false);
      setThemePickerOpen(false);
    }

    const messageArea = messageAreaRef.current;
    const historyScroll = pendingHistoryScroll.current;
    if (messageArea && historyScroll && firstKey !== historyScroll.key) {
      if (historyScroll.row.isConnected) messageArea.scrollTop += historyScroll.row.getBoundingClientRect().top - historyScroll.top;
      pendingHistoryScroll.current = null;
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
  }, [timeline, firstKey, isTyping, chat.id]);
  useLayoutEffect(() => {
    const area = messageAreaRef.current;
    const back = leftAt.current;
    leftAt.current = null;
    arrived();
    const row = back && area?.querySelector(`:scope > [data-message-id="${back.message}"]`);
    if (!area || !row) return;
    const settle = () => { area.scrollTop += row.getBoundingClientRect().top - area.getBoundingClientRect().top - back.top; };
    settle();
    // Photos above it take their height a moment later; the first touch ends the holding.
    const resized = new ResizeObserver(settle);
    for (const child of area.children) resized.observe(child);
    const stop = () => { resized.disconnect(); window.clearTimeout(timer); };
    const timer = window.setTimeout(stop, 1500);
    area.addEventListener("pointerdown", stop, { once: true, passive: true });
    area.addEventListener("wheel", stop, { once: true, passive: true });
    return stop;
  }, []);
  // Kept when the chat goes off the screen, whatever took its place.
  const chatShown = useRef(chat.id);
  chatShown.current = chat.id;
  useLayoutEffect(() => {
    const area = messageAreaRef.current;
    return () => {
      if (!area) return;
      const top = area.getBoundingClientRect().top;
      const row = followLatestMessage.current ? null : [...area.querySelectorAll<HTMLElement>(":scope > [data-message-id]")].find((item) => item.getBoundingClientRect().bottom > top + 60);
      keepPlace(chatShown.current, row ? { at: drawnFrom.current.at, message: row.dataset.messageId!, top: row.getBoundingClientRect().top - top } : null);
    };
  }, []);
  // A photo or a video takes its height when it arrives, and the list gets shorter under the offline line: the newest
  // message stays in sight then too.
  useEffect(() => {
    const area = messageAreaRef.current;
    if (!area) return;
    let frame = 0;
    const settle = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { if (followLatestMessage.current && !pendingHistoryScroll.current) area.scrollTop = area.scrollHeight; }); };
    area.addEventListener("load", settle, true);
    area.addEventListener("loadedmetadata", settle, true);
    const resized = new ResizeObserver(settle);
    resized.observe(area);
    return () => { cancelAnimationFrame(frame); resized.disconnect(); area.removeEventListener("load", settle, true); area.removeEventListener("loadedmetadata", settle, true); };
  }, []);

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
    if (editing) setEditText(value);
    else setDraft(value);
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
  const canSchedule = !isSupabaseChatMode && !editing && !replyingTo && Boolean(draft.trim());
  const askWhen = () => {
    if (!canSchedule) return;
    buzz(15);
    setEmojiOpen(false);
    setToolsOpen(false);
    composerInputRef.current?.blur();
    setScheduling("time");
  };
  const schedule = async (sendAt: string) => {
    const { items } = await api.scheduleMessage(user.id, chat.id, draft.trim(), sendAt);
    setScheduled(items);
    setDraft("");
    stopTyping();
    setNotice(t("This message goes out {when}.", { when: whenName(new Date(sendAt)) }));
  };
  const submitMessage = (event: FormEvent<HTMLFormElement>) => {
    stopTyping();
    setEmojiOpen(false);
    if (isSupabaseChatMode) return onSend(event);
    event.preventDefault();
    const text = written.trim();
    if (!text) return;
    const target = editing;
    if (!target) setDraft("");
    setEditing(null);
    setReplyingTo(null);
    if (!target) {
      followLatestMessage.current = true;
      sendText(chat.id, text, replyingTo ? quoteOf(replyingTo) : undefined);
      return;
    }
    onPatchMessage(target.id, (shown) => ({ ...shown, text, editedAt: new Date().toISOString() }));
    void runAction(() => api.editMessage(user.id, target.id, text)).then((saved) => {
      if (saved) return;
      setEditText(text);
      setEditing(target);
    });
  };

  const recentGifs = useMemo(() => {
    if (!emojiOpen) return [];
    const byName = new Map<string, MediaFile>();
    for (const item of chats) for (const message of item.messages) {
      if (message.payload?.kind === "media" && !message.sending) for (const file of message.payload.files) if (file.mimeType === "image/gif" && !file.sealed && !byName.has(file.name)) byName.set(file.name, file);
    }
    return [...byName.values()].slice(-40).reverse();
  }, [emojiOpen, chats]);

  useEffect(() => () => {
    if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = null;
    if (typingActiveRef.current) onTypingChange(chat.id, false);
    typingActiveRef.current = false;
  }, [chat.id, onTypingChange]);

  // The rows are made again only when something they show changes; typing in the box leaves them as they are.
  const lookKey = `${ownLook.nameColor}|${user.replyIcon ?? ""}`;
  const rows = useMemo(() => timeline.slice(first).map((item, index) => <Fragment key={item.key}>
        {item.key === sealedFrom && <SealMark onOpen={() => setCodeOf(chat.id)} />}
        {(item.newDay || index === 0) && <div className="day-divider"><span>{dayLabel(item.timestamp)}</span></div>}
        {item.type === "call"
          ? <CallRow call={item.call} timestamp={item.timestamp} me={user.id} myName={user.name} chatId={chat.id} name={chat.name} chatInitials={chat.initials} menu={menuId === `call-${item.call.id}` ? menuOpensDown ? "down" : "up" : ""} act={act} />
          : item.message.kind === "notice"
            ? <div className="day-divider chat-notice" data-message-id={item.message.id}><span>{item.message.author === "me" ? t("You") : item.message.senderName ?? chat.name} {t(item.message.text)}</span></div>
            : <MessageRow
              message={item.message} me={user.id} myName={user.name} faces={!isSaved} chatId={chat.id} chatName={chat.name} chatInitials={chat.initials} isGroup={isGroup} canCall={!chat.group && !chat.unavailable} inSealed={chat.sealed?.on === true}
              starts={item.starts} ends={item.ends}
              seen={item.message.author === "me" && item.message.id > 0 && (isSaved || item.message.id <= peerLastReadMessageId)} seenAt={chat.group ? null : chat.peerLastReadAt}
              delivered={item.message.author === "me" && item.message.id > 0 && item.message.id <= (chat.peerDeliveredMessageId ?? 0)}
              menu={menuId === item.message.id ? menuOpensDown ? "down" : "up" : ""}
              selecting={selected.length > 0} chosen={selected.includes(item.message.id)} deleting={deletingMessageIds.has(item.message.id)} dragged={Boolean(dragging?.some((moved) => moved.id === item.message.id))}
              covered={item.message.author === "them" && !revealedIds.has(item.message.id) && hasHiddenWord(item.message.text, hiddenWords)}
              nameTone={isGroup && item.message.author === "them" && item.starts ? lookOf(item.message.senderId).color : ""}
              quoteText={item.message.replyTo ? quoteWords(item.message.replyTo, byId.get(item.message.replyTo.id)) : ""} quoteTone={item.message.replyTo ? lookOf(item.message.replyTo.authorId).color : ""} quoteIcon={item.message.replyTo ? lookOf(item.message.replyTo.authorId).icon : ""}
              act={act}
            />}
      </Fragment>), // eslint-disable-line react-hooks/exhaustive-deps
    [timeline, first, sealedFrom, chat.id, chat.name, chat.initials, chat.group, chat.unavailable, chat.sealed?.on, chat.peerLastReadAt, chat.peerDeliveredMessageId, user.id, user.name, isGroup, isSaved, peerLastReadMessageId,
      menuId, menuOpensDown, selected, deletingMessageIds, dragging, revealedIds, hiddenWords, people, lookKey, act, byId, prefs.language]);
  return <Skin.Provider value={skin}><section
    ref={panelRef}
    data-secret={isLockedChat || undefined}
    className={`conversation-panel chat-theme-bubble-${theme.bubble} chat-theme-wallpaper-${theme.wallpaper} is-app-theme${skin ? " skin" : ""}${isGroup ? " is-group" : ""}`}
    style={skin}
    aria-label={t("Conversation with {name}", { name: chat.name })}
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
      {selectedMessages.length > 0 && <div className="selection-bar" role="toolbar" aria-label={t("Selected messages")}>
        <button type="button" className="icon-button" aria-label={t("Cancel selection")} onClick={() => setSelected([])}><Icon name="close" /></button>
        <strong>{t("{count} selected", { count: selectedMessages.length })}</strong>
        {selectedMessages.some((message) => message.text) && <button type="button" className="icon-button" aria-label={t("Copy")} onClick={() => { void navigator.clipboard?.writeText(selectedMessages.map((message) => message.text).filter(Boolean).join("\n")); setSelected([]); }}><Icon name="copy" /></button>}
        {!isSupabaseChatMode && selectedMessages.every(canForward) && <button type="button" className="icon-button" aria-label={t("Forward")} onClick={() => setForwarding(selectedMessages)}><Icon name="forward" /></button>}
        {(!isSupabaseChatMode || selectedMessages.every((message) => message.author === "me")) && <button type="button" className="icon-button" aria-label={t("Delete")} onClick={() => requestDelete(selectedMessages)}><Icon name="delete" /></button>}
      </div>}
      <button className="mobile-back icon-button" aria-label={t("Back to chats")} onClick={onBack}><Icon name="back" /></button>
      <ProfileAvatarButton userId={chat.id} name={chat.name} initials={chat.initials} online={showPresenceStatus && Boolean(chat.online)} className="conversation-avatar-link" avatarClassName="conversation-avatar" onOpenProfile={isGroup ? () => setGroupOpen(true) : chat.group ? () => undefined : onOpenProfile} />
      <div className="conversation-contact-info">
        <div className="conversation-name">
          <strong title={chat.name}>{chat.name}</strong>
          {chat.admin && <em className="admin-mark">{t("Admin")}</em>}
          {Boolean(chat.disappearSeconds) && <button type="button" className="conversation-timer" aria-label={`${t("Disappearing messages are on")} · ${t(disappearLabel(chat.disappearSeconds))}`} title={`${t("Disappearing messages are on")} · ${t(disappearLabel(chat.disappearSeconds))}`} onClick={() => { setMuteOpen(false); setDisappearOpen(true); setChatMenuOpen(true); }}><Icon name="timer" size={17} /></button>}
        </div>
        {isGroup && <span className="conversation-presence-label" title={chat.group!.members.map((member) => member.name).join(", ")}>{chat.group!.members.length} {chat.group!.members.length === 1 ? t("member") : t("members")}</span>}
        {isSaved && <span className="conversation-presence-label">{t("Notes and files only you can see")}</span>}
        {showPresenceStatus && !chat.group && chat.presenceHidden && <span className="conversation-presence-label">{t("last seen recently")}</span>}
        {showPresenceStatus && !chat.group && !chat.presenceHidden && <span className={`conversation-presence-label${chat.online ? " is-online" : " is-offline"}`} role="status" aria-live="polite" aria-atomic="true">
          <span className="presence-indicator" aria-hidden="true" />
          {chat.online ? t("Online") : <LastSeen at={chat.lastSeenAt} />}
        </span>}
      </div>
      <div className="conversation-actions">
        {!isSaved && !chat.blocked && !chat.unavailable && <SealedLock key={chat.id} chat={chat} onOpen={() => setCodeOf(chat.id)} />}
        {!isSupabaseChatMode && !chat.group && !chat.blocked && !chat.unavailable && !chat.messagesOnly && <><button className="icon-button conversation-call-action" type="button" aria-label={t("Start audio call with {name}", { name: chat.name })} title={t("Start audio call with {name}", { name: chat.name })} onClick={() => onCall(chat.id, "voice")}><Icon name="call" size={18} /></button>
        <button className="icon-button conversation-call-action conversation-video-action" type="button" aria-label={t("Start video call with {name}", { name: chat.name })} title={t("Start video call with {name}", { name: chat.name })} onClick={() => onCall(chat.id, "video")}><Icon name="video" size={18} /></button></>}
        <div className="chat-more-wrap">
          <button className="icon-button subtle-action more-contact" aria-label={t("Chat options")} aria-expanded={chatMenuOpen} onClick={() => { setMuteOpen(false); setDisappearOpen(false); setChatMenuOpen((open) => !open); }}><Icon name="moreVertical" /></button>
          {chatMenuOpen && <><div className="tg-menu-catcher" onClick={() => setChatMenuOpen(false)} /><div className="chat-more-menu" role="menu" aria-label={t("Chat options")}>
            {disappearOpen ? <>
              <button type="button" onClick={() => setDisappearOpen(false)}><Icon name="back" size={16} />{" "}{t("Back")}</button>
              {disappearChoices.map(([label, seconds]) => <button type="button" key={label} aria-pressed={(chat.disappearSeconds ?? 0) === seconds} onClick={() => {
                setChatMenuOpen(false);
                setDisappearOpen(false);
                void runAction(async () => {
                  await api.setDisappearing(user.id, chat.id, seconds);
                  setNotice(seconds ? t("New messages will disappear after {label}.", { label: t(label) }) : t("Disappearing messages are off."));
                  await onRefreshChat();
                });
              }}>{(chat.disappearSeconds ?? 0) === seconds ? <Icon name="check" size={16} /> : <span className="menu-icon-space" />} {t(label)}</button>)}
            </> : muteOpen ? <>
              <button type="button" onClick={() => setMuteOpen(false)}><Icon name="back" size={16} />{" "}{t("Back")}</button>
              {muteChoices.map(([label, seconds]) => <button type="button" key={label} onClick={() => { setChatMenuOpen(false); void runAction(() => api.setChatFlags(user.id, chat.id, { muted: true, muteSeconds: seconds })); }}><Icon name="mute" size={16} /> {t(label)}</button>)}
            </> : moreMenu ? <>
              <button type="button" onClick={() => setMoreMenu(false)}><Icon name="back" size={16} />{" "}{t("Back")}</button>
              {!isSupabaseChatMode && !isSaved && <button type="button" onClick={() => {
                if (!chat.muted) return setMuteOpen(true);
                setChatMenuOpen(false);
                void runAction(() => api.setChatFlags(user.id, chat.id, { muted: false }));
              }}><Icon name={chat.muted ? "bell" : "mute"} size={16} /> {chat.muted ? t("Unmute") : t("Mute")}</button>}
              {!isSupabaseChatMode && !isSaved && !chat.blocked && !chat.unavailable && <button type="button" onClick={() => { setChatMenuOpen(false); void runAction(() => onShareContact([user.id])); }}><Icon name="contact" size={16} />{" "}{t("Send my contact")}</button>}
              <button type="button" onClick={() => { setChatMenuOpen(false); exportChat(chat, user.name); setNotice(t("Chat saved as a text file.")); }}><Icon name="document" size={16} />{" "}{t("Export chat")}</button>
              <button type="button" onClick={() => { setChatMenuOpen(false); setListOpen(true); }}><Icon name="folder" size={16} />{" "}{t("Add to list")}</button>
              <button type="button" onClick={() => { setChatMenuOpen(false); if (isLockedChat) setLockStep("remove"); else if (locks.on) keepLocked(); else setLockStep("setup"); }}><Icon name={isLockedChat ? "lockOpen" : "lock"} size={16} />{" "}{isLockedChat ? t("Remove lock") : t("Lock chat")}</button>
              {!isSupabaseChatMode && <>
                <button type="button" onClick={() => { setChatMenuOpen(false); setConfirming("clear"); }}><Icon name="clear" size={16} />{" "}{t("Clear chat")}</button>
                {!isSaved && <button type="button" onClick={() => { setChatMenuOpen(false); setReporting(true); }}><Icon name="report" size={16} />{" "}{t("Report")}</button>}
                {!chat.group && <button type="button" className="is-danger" onClick={() => { setChatMenuOpen(false); setConfirming("block"); }}><Icon name="block" size={16} />{" "}{t("Delete and block")}</button>}
                {isGroup && <button type="button" className="is-danger" onClick={() => { setChatMenuOpen(false); setConfirming("leave"); }}><Icon name="delete" size={16} />{" "}{t("Leave group")}</button>}
              </>}
            </> : <>
              {isGroup && <button type="button" onClick={() => { setChatMenuOpen(false); setGroupOpen(true); }}><Icon name="contact" size={16} />{" "}{t("Group info")}</button>}
              <button type="button" onClick={() => { setChatMenuOpen(false); setSearchQuery(""); setSearchIndex(0); }}><Icon name="search" size={16} />{" "}{t("Search")}</button>
              <button type="button" onClick={() => { setChatMenuOpen(false); setMediaTab("media"); }}><Icon name="image" size={16} />{" "}{t("Media, links and docs")}</button>
              {!isSupabaseChatMode && !chat.group && !chat.blocked && !chat.unavailable && <button type="button" onClick={() => setDisappearOpen(true)}><Icon name="timer" size={16} />{" "}{t("Disappearing messages")}<small className="menu-value">{t(disappearLabel(chat.disappearSeconds))}</small></button>}
              <button type="button" onClick={() => { setChatMenuOpen(false); setThemePickerOpen(true); }}><Icon name="palette" size={16} />{" "}{t("Chat theme")}</button>
              <button type="button" onClick={() => setMoreMenu(true)}><Icon name="more" size={16} />{" "}{t("More")}<Icon name="chevron" size={17} className="menu-next" /></button>
            </>}
          </div></>}
        </div>
      </div>
    </div>
    {searchQuery !== null && <div className="chat-search-bar" role="search">
      <input autoFocus type="search" value={searchQuery} placeholder={t("Search in this chat")} aria-label={t("Search in this chat")} onChange={(event) => { setSearchQuery(event.target.value); setSearchIndex(-1); }} onKeyDown={(event) => {
        if (event.key === "Enter") showMatch(searchIndex + 1);
      }} />
      <small>{needle ? (matches.length ? t("{at} of {total}", { at: Math.max(searchIndex, 0) + 1, total: matches.length }) : online ? t("No results") : t("You are offline")) : ""}</small>
      <button type="button" className="icon-button" aria-label={t("Older match")} disabled={!matches.length} onClick={() => showMatch(searchIndex + 1)}><Icon name="minimize" size={18} className="flip-vertical" /></button>
      <button type="button" className="icon-button" aria-label={t("Newer match")} disabled={!matches.length} onClick={() => showMatch(searchIndex - 1)}><Icon name="minimize" size={18} /></button>
      <label className="icon-button date-jump" title={t("Jump to date")}><Icon name="calendar" size={18} /><input type="date" aria-label={t("Jump to date")} max={dayKey(new Date().toISOString())} onChange={(event) => { if (event.target.value) jumpToDate(event.target.value); }} /></label>
      <button type="button" className="icon-button search-close" aria-label={t("Close search")} onClick={() => { setSearchQuery(null); setSearchList(false); }}><Icon name="close" size={18} /></button>
      {matches.length > 0 && <button type="button" className="search-list-toggle" aria-expanded={searchList} onClick={() => setSearchList((open) => !open)}>{searchList ? t("Hide list") : t("Show as list")}</button>}
    </div>}
    {searchQuery !== null && searchList && matches.length > 0 && <div className="search-result-list">
      {matches.map((message, index) => <button type="button" key={message.id} onClick={() => { setSearchList(false); setSearchIndex(index); jumpToMessage(message.id); }}>
        <strong>{message.author === "me" ? t("You") : message.senderName ?? chat.name}</strong><time>{dayLabel(message.createdAt)}</time><span>{message.text}</span>
      </button>)}
    </div>}
    {pinnedMessage && <button type="button" className="pinned-bar" onClick={() => { jumpToMessage(pinnedMessage.id); setPinIndex((index) => index + 1); }}>
      <Icon name="pin" size={16} />
      <span className="bar-copy"><strong>{t("Pinned message")}{pinnedMessages.length > 1 ? ` · ${pinnedMessages.length}` : ""}</strong><small>{shortly(pinnedMessage)}</small></span>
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
      if (area.scrollTop < 900 && !pendingHistoryScroll.current && Date.now() - openedAt.current > 500) showOlder();
    }}>
      {first === 0 && chat.hasMoreMessages && <button className="load-older-messages" type="button" disabled={isLoadingOlderMessages || loadingOlderMessages.current === chat.id} onClick={() => void loadOlderHistory()}>{isLoadingOlderMessages || loadingOlderMessages.current === chat.id ? t("Loading older messages…") : t("Load older messages")}</button>}
      {first === 0 && !chat.hasMoreMessages && <div className="chat-welcome"><ProfileAvatarButton userId={chat.id} name={chat.name} initials={chat.initials} className="welcome-avatar-link" avatarClassName="welcome-avatar" onOpenProfile={isGroup ? () => setGroupOpen(true) : chat.group ? () => undefined : onOpenProfile} /><strong>{chat.name}</strong><span>{isSaved ? t("Send yourself notes, links and files.") : isGroup ? `${t("Group")} · ${chat.group!.members.length} ${chat.group!.members.length === 1 ? t("member") : t("members")}` : t(!chat.messagesOnly ? "You’re connected on INChat" : chat.admin ? "The admin of INChat writes to you here" : "You write to them as the admin")}</span>{sealWords === "start" && <SealMark onOpen={() => setCodeOf(chat.id)} />}</div>}
      {rows}
      {sealedAfter > 0 && !sealedFrom && <SealMark onOpen={() => setCodeOf(chat.id)} />}
      {isTyping && <div className="message-row theirs typing-row">
        <ProfileAvatarButton userId={chat.id} name={chat.name} initials={chat.initials} className="message-avatar-link" avatarClassName="message-avatar" onOpenProfile={onOpenProfile} />
        <div className="typing-bubble" role="status" aria-label={t("{name} is typing", { name: chat.name })}>
          <span className="typing-dots" aria-hidden="true"><i /><i /><i /></span><span>{t("Typing…")}</span>
        </div>
      </div>}
    </div>
    {isRefreshingChat && <div className="chat-refresh-indicator" role="status" aria-label={t("Refreshing")}><i /><i /><i /></div>}
    {lockStep === "setup" && <LockSetup name={user.name} onClose={() => setLockStep("")} onDone={() => { setLockStep(""); keepLocked(); }} />}
    {lockStep === "remove" && <PasscodePage onClose={() => setLockStep("")}><LockAsk title={t("Remove the lock of this chat")} asks onPass={() => { setLockStep(""); unlockItem(chatKey(chat.id)); notify(t("The lock is gone.")); }} /></PasscodePage>}
    {farFromEnd && <button type="button" className="jump-end" aria-label={missed ? t("{missed} new messages, go to the last one", { missed }) : t("Go to the last message")} onClick={() => messageAreaRef.current?.scrollTo({ top: messageAreaRef.current.scrollHeight, behavior: "smooth" })}><Icon name="down" size={24} />{missed > 0 && <b>{missed}</b>}</button>}
    </div>
    <div className="composer-wrap" data-drop="reply" data-drop-hint={dragging ? t("Reply") : undefined}>
      <SealedNotice key={chat.id} chat={chat} onCode={setCodeOf} />
      {pendingDeletes.length > 0 && <div className="undo-stack">{pendingDeletes.map((pending) => <div className="undo-delete-bar" role="status" key={pending.key}>
        <span>{pending.call ? t("Call deleted") : pending.count > 1 ? t("{count} messages deleted", { count: pending.count }) : t("Message deleted")}</span>
        <button type="button" onClick={pending.undo}>{t("Undo")}{" "}<small>{t("{seconds}s", { seconds: pending.left })}</small></button>
      </div>)}</div>}
      {notice && <div className="voice-message-status" role="status">{notice}</div>}
      {(voiceError || actionError) && <div className="voice-message-status is-error" role="alert">{shortText(voiceError || actionError)}</div>}
      {scheduledHere.length > 0 && !selectedMessages.length && <button type="button" className={`scheduled-line${scheduledHere.some((item) => item.failed) ? " is-failed" : ""}`} onClick={() => setScheduling("list")}><Icon name="timer" size={16} /><span>{scheduledHere.length === 1 ? t("1 scheduled message") : t("{length} scheduled messages", { length: scheduledHere.length })}</span><Icon name="chevron" size={16} /></button>}
      {(editing || replyingTo) && !selectedMessages.length && <div className="compose-context">
        <Icon name={editing ? "edit" : "reply"} size={18} />
        <span className="bar-copy"><strong>{editing ? t("Edit message") : replyingTo!.author === "me" ? t("Reply to yourself") : t("Reply to {name}", { name: chat.name })}</strong><small>{shortly(editing ?? replyingTo!)}</small></span>
        <button type="button" className="icon-button" aria-label={t("Cancel")} onClick={cancelCompose}><Icon name="close" size={18} /></button>
      </div>}
      {selectedMessages.length > 0
        ? <div className="composer selection-actions">
          {!isSupabaseChatMode && selectedMessages.length === 1 && <button type="button" onClick={() => { setReplyingTo(selectedMessages[0]); setEditing(null); setSelected([]); }}><Icon name="reply" size={18} />{t("Reply")}</button>}
          {!isSupabaseChatMode && selectedMessages.every(canForward) && <button type="button" onClick={() => setForwarding(selectedMessages)}><Icon name="forward" size={18} />{t("Forward")}</button>}
        </div>
        : chat.blocked || chat.unavailable
        ? <div className="composer composer-blocked">{chat.blocked
          ? <button type="button" onClick={() => void runAction(() => api.setBlocked(user.id, chat.id, false))}>{t("Unblock")}{" "}{chat.name}</button>
          : <span>{t("You can’t send messages to this person.")}</span>}</div>
        : silent && !editing ? <div className="composer composer-blocked"><span>{t("Only admins write in this group.")}</span></div>
        : <form className={`composer${isRecordingVoice ? " is-recording" : ""}`} onSubmit={submitMessage}>
          {isRecordingVoice && <VoiceRecorder key={chat.id} hold={voiceHold.current} onSend={(file, transcript) => send([file], "", transcript)} onClose={() => setIsRecordingVoice(false)} onError={setVoiceError} />}
          <button ref={emojiButtonRef} type="button" className="composer-tool emoji-tool" aria-label={t("Choose an emoji")} aria-haspopup="true" aria-expanded={emojiOpen} onClick={() => {
            setToolsOpen(false);
            if (emojiOpen) composerInputRef.current?.focus();
            else composerInputRef.current?.blur();
            setEmojiOpen(!emojiOpen);
          }}><Icon name={emojiOpen ? "keyboard" : "smile"} /></button>
          {/* Hosted (Supabase) chat sends text only, so attachments and voice notes are not offered there. */}
          <textarea ref={composerRef} rows={1} value={written} onFocus={() => { setEmojiOpen(false); setToolsOpen(false); }} onPaste={(event) => {
            const files = Array.from(event.clipboardData.files);
            if (!files.length || !canShareFiles) return;
            event.preventDefault();
            review(files);
          }} onChange={(event) => updateDraft(event.target.value)} onKeyDown={(event) => {
            if (event.key === "Escape" && (editing || replyingTo)) cancelCompose();
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || !(sendWithEnter || event.ctrlKey || event.metaKey)) return;
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }} placeholder={isSaved ? t("Note to self…") : t("Message {name}...", { name: chat.name.split(" ")[0] })} aria-label={t("Write a message")} />
          {!isSupabaseChatMode && !editing && <button type="button" className={`composer-tool attach-tool${toolsOpen ? " is-open" : ""}`} aria-label={t("Attach")} aria-expanded={toolsOpen} onClick={() => {
            setEmojiOpen(false);
            composerInputRef.current?.blur();
            followLatestMessage.current ||= !farFromEnd;
            setToolsOpen(!toolsOpen);
          }}><Icon name="attach" /></button>}
          {canSendFiles && !isSupabaseChatMode && !editing && !draft && <button type="button" className="composer-tool camera-tool" aria-label={t("Open camera")} onClick={() => { setToolsOpen(false); setEmojiOpen(false); setSharing("camera"); }}><Icon name="camera" /></button>}
          {canSchedule && <button type="button" className="composer-tool schedule-tool" aria-label={t("Schedule message")} onClick={askWhen}><Icon name="timer" /></button>}
          {written.trim() || editing || isSupabaseChatMode || !canSendFiles
            ? <button key="send" type="submit" className="send-button composer-swap" title={canSchedule ? t("Hold to schedule") : undefined} onContextMenu={(event) => { event.preventDefault(); if (!sendHold.current.held) { window.clearTimeout(sendHold.current.timer); sendHold.current.held = true; askWhen(); } }} onPointerDown={(event) => {
                window.clearTimeout(sendHold.current.timer);
                sendHold.current.held = false;
                if (event.button === 0 && canSchedule) sendHold.current.timer = window.setTimeout(() => { sendHold.current.held = true; askWhen(); }, 450);
              }} onPointerUp={() => window.clearTimeout(sendHold.current.timer)} onPointerLeave={() => window.clearTimeout(sendHold.current.timer)} onPointerCancel={() => window.clearTimeout(sendHold.current.timer)} onClick={(event) => {
                // The finger that held the button lets go of it: that is not a tap on Send. A key press has no pointer before it.
                if (sendHold.current.held && event.detail) event.preventDefault();
                sendHold.current.held = false;
              }} aria-label={editing ? t("Save edit") : t("Send message")} disabled={!written.trim()}><Icon name={editing ? "check" : "send"} size={19} /></button>
            : <button key="mic" type="button" className="send-button composer-swap voice-message-button" aria-label={t("Record voice message")} title={t("Hold to record, or tap")} onContextMenu={(event) => event.preventDefault()} onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.currentTarget.releasePointerCapture(event.pointerId);
                startVoice({ x: event.clientX, y: event.clientY });
              }} onClick={(event) => { event.preventDefault(); startVoice(null); }}><Icon name="mic" size={19} /></button>}
        </form>}
      {emojiOpen && !silent && !selectedMessages.length && !chat.blocked && !chat.unavailable && !isRecordingVoice && <EmojiPanel
        onPick={(emoji) => updateDraft(`${written}${emoji}`)}
        onBackspace={() => updateDraft(written.replace(lastGrapheme, ""))}
        gifs={recentGifs}
        onSticker={isSupabaseChatMode || !canSendFiles ? undefined : (file) => { setEmojiOpen(false); send([file]); }}
      />}
      {toolsOpen && !silent && !selectedMessages.length && !isSupabaseChatMode && !isRecordingVoice && <AttachTray files={canShareFiles} onFiles={review} onChoose={(choice) => { setToolsOpen(false); setSharing(choice); }} />}
    </div>
    {forwarding && <Sheet title={forwarding.length > 1 ? t("Forward {length} messages to…", { length: forwarding.length }) : t("Forward to…")} onClose={() => setForwarding(null)} className="forward-sheet">
      {chats.filter((target) => !target.blocked && !target.unavailable && mayWrite(target.group, user.id)).map((target) => <button type="button" className="tg-row forward-target" key={target.id} onClick={() => {
        forwardTo(forwarding, target);
      }}><MiniFace id={target.id} initials={target.initials} className="tg-mini-avatar" /><span>{target.name}</span></button>)}
    </Sheet>}
    {mediaTab && <MediaLinksDocs chat={chat} tab={mediaTab} onTab={setMediaTab} onClose={() => setMediaTab("")} onJump={(id) => { setMediaTab(""); jumpToMessage(id); }} />}
    {deleteTargets && <ConfirmSheet
      title={deleteTargets.length > 1 ? t("Delete {length} messages", { length: deleteTargets.length }) : t("Delete message")}
      message={deleteTargets.length > 1 ? t("Delete the selected messages?") : t("Delete this message?")}
      action={t("Delete")}
      option={!isSaved && !isSupabaseChatMode && (reachesAll || deleteTargets.some((message) => message.author === "me")) ? isGroup ? t("Also delete for everyone") : t("Also delete for {name}", { name: chat.name }) : undefined}
      optionDefault={getPrefs().deleteDefault === "everyone" || getPrefs().deleteDefault === "ask" && deleteTargets.every((message) => message.author === "me")}
      onClose={() => setDeleteTargets(null)}
      onConfirm={(forEveryone) => void deleteMessages(deleteTargets, forEveryone)}
    />}
    {callToDelete && <DeleteCallSheet name={chat.name} onClose={() => setCallToDelete(null)} onDelete={(everyone) => void deleteCall(callToDelete, everyone)} />}
    {confirming === "clear" && <ConfirmSheet title={t("Clear history")} message={pair ? t("All messages, photos and calls in this chat go. This cannot be undone.") : t("Remove all messages in “{name}” from your side? Others keep their copy.", { name: chat.name })} action={t("Clear history")}
      option={pair ? t("Also delete for {name}", { name: chat.name }) : undefined} optionDefault={getPrefs().deleteDefault === "everyone"} onClose={() => setConfirming("")} onConfirm={(everyone) => {
      void dissolve(".message-area :is(.message-row[data-message-id], .call-line[data-call-id])").then((restore) => runAction(() => api.clearChatHistory(user.id, chat.id, pair && everyone, getPrefs().deleteAnimation)).then((cleared) => { if (!cleared) restore(); }));
    }} />}
    {confirming === "block" && <ConfirmSheet title={t("Delete and block")} message={t("Block {name} and delete this chat, including calls, for both of you? This cannot be undone.", { name: chat.name })} action={t("Delete and block")} onClose={() => setConfirming("")} onConfirm={() => {
      void runAction(async () => {
        await api.setBlocked(user.id, chat.id, true);
        await api.deleteChat(user.id, chat.id);
        onBack();
      });
    }} />}
    {codeOf && (chat.group && codeOf === chat.id ? <GroupCodes chat={chat} me={user} onClose={() => setCodeOf("")} />
      : <SecurityCode userId={codeOf} name={chat.group?.members.find((member) => member.id === codeOf)?.name ?? chat.name} me={user} chat={chat.group ? undefined : chat} onClose={() => setCodeOf("")} />)}
    {confirming === "leave" && <ConfirmSheet title={t("Leave group")} message={t("Leave “{name}”? It disappears from your chats.", { name: chat.name })} action={t("Leave group")} onClose={() => setConfirming("")} onConfirm={() => {
      void runAction(async () => {
        await api.deleteChat(user.id, chat.id);
        onBack();
      });
    }} />}
    {groupOpen && isGroup && <GroupSheet chat={chat} me={user} contacts={chats} run={runAction} onClose={() => setGroupOpen(false)} />}
    {reporting && <ReportSheet name={chat.name} onClose={() => setReporting(false)} onReport={(reason, details) => {
      void runAction(() => api.report(user.id, chat.id, reason, details)).then((sent) => { if (sent) setNotice(t("Report sent. Thank you.")); });
    }} />}
    {dragging && <div className="drag-dock" aria-hidden="true">{dropTargets.slice(0, 12).map((target) => <span key={target.id} data-drop={`chat:${target.id}`}><MiniFace id={target.id} initials={target.initials} className="tg-mini-avatar" /><small>{target.name.split(" ")[0]}</small></span>)}</div>}
    {dragging && <div className={`drag-bin${dragging[0]?.author === "me" ? " is-left" : ""}`} data-drop="bin" aria-hidden="true"><Icon name="delete" size={28} /></div>}
    {dropping && <div className="drop-here" aria-hidden="true"><span><Icon name="attach" size={30} />{t("Let go to send to")}{" "}{chat.name}</span></div>}
    {sharing === "camera" && <ChatCamera onClose={() => setSharing("")} onGallery={() => cameraGallery.current?.click()} onCapture={(file) => { setSharing(""); review([file]); }} />}
    <input ref={cameraGallery} type="file" accept="image/*,video/*" multiple hidden onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; if (files.length) { setSharing(""); review(files); } }} />
    {reviewing && <MediaReview files={reviewing.files} asDocument={reviewing.asDocument} to={chat.name} mayOnce={!isSaved} onClose={() => setReviewing(null)} onSend={(files, caption, once) => { setReviewing(null); send(files, caption, undefined, once); }} />}
    {scheduling === "time" && <ScheduleSheet onClose={() => setScheduling("")} onPick={schedule} />}
    {scheduling === "list" && <ScheduledList userId={user.id} items={scheduledHere} onItems={setScheduled} onClose={() => setScheduling("")} />}
    {sharing === "location" && <LocationSheet onClose={() => setSharing("")} onSend={(spot, accuracy, label) => onShareLocation("current", 15, spot, accuracy, label)} onLive={(minutes) => onShareLocation("live", minutes)} />}
    {sharing === "contact" && <ContactsSheet contacts={chats.filter((contact) => !contact.group && contact.id !== chat.id)} me={{ id: user.id, name: user.name, initials: initials(user.name) }} onClose={() => setSharing("")} onSend={onShareContact} />}
    {sharing === "poll" && <PollSheet onClose={() => setSharing("")} onSend={onCreatePoll} />}
    {sharing === "event" && <EventSheet group={isGroup} onClose={() => setSharing("")} onSend={onCreateEvent} />}
    {listOpen && <Sheet title={t("Add to list")} onClose={() => setListOpen(false)}>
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
      }}><input name="list" className="tg-field" maxLength={24} placeholder={t("New list")} aria-label={t("New list name")} /><button type="submit" className="pill-button">{t("Add")}</button></form>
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
  const small = useOpenFiles(media.map(({ file }) => file), (file) => tab === "media" && file.mimeType.startsWith("image/") ? "small" : "none");
  const counts = { media: media.length, links: links.length, docs: docs.length };
  return <Sheet title={t("Media, links and docs")} onClose={onClose}>
    <div className="mld-tabs" role="tablist">
      {(["media", "links", "docs"] as const).map((name) => <button key={name} type="button" role="tab" aria-selected={tab === name} className={tab === name ? "selected" : ""} onClick={() => onTab(name)}>{name === "media" ? t("Media") : name === "links" ? t("Links") : t("Docs")} <small>{counts[name]}</small></button>)}
    </div>
    {tab === "media" && (media.length ? <div className="mld-grid">{media.map(({ message }, place) => ({ file: small[place], message })).map(({ file, message }) => <button type="button" key={file.id} className={isCovered(message) ? "is-covered" : undefined} aria-label={isCovered(message) ? t("Photo or video marked 18+") : t("Open {name}", { name: file.name })} onClick={() => onJump(message.id)}>
      {file.mimeType.startsWith("image/") ? <img src={photoCopy(file.url, 130)} alt={file.name} loading="lazy" decoding="async" /> : <span className="mld-video"><Icon name="play" size={22} /></span>}
      {isCovered(message) && <span className="adult-cover is-small"><Icon name="eyeOff" size={20} /><strong>18+</strong></span>}
    </button>)}</div> : <p className="mld-empty">{t("No photos or videos in this chat yet.")}</p>)}
    {tab === "links" && (links.length ? <div className="mld-list">{links.map(({ url, message }, index) => <div key={`${message.id}-${index}`} className="mld-row">
      <Icon name="link" size={18} />
      <WebLink href={url} sealed={message.sealed}>{url.replace(/^https?:\/\//, "")}</WebLink>
      <button type="button" className="icon-button" aria-label={t("Show in chat")} onClick={() => onJump(message.id)}><Icon name="chat" size={16} /></button>
    </div>)}</div> : <p className="mld-empty">{t("No links in this chat yet.")}</p>)}
    {tab === "docs" && (docs.length ? <div className="mld-list">{docs.map(({ file, message }) => <div key={file.id} className="mld-row">
      <Icon name={file.mimeType.startsWith("audio/") ? "mic" : "document"} size={18} />
      {file.sealed ? <button type="button" className="phone-link" onClick={() => void saveSealed(file).catch(() => undefined)}><FileName name={fileLabel(file.name)} /></button> : <a href={file.url} target="_blank" rel="noreferrer noopener"><FileName name={fileLabel(file.name)} /></a>}
      <small>{fileSize(file.sizeBytes)}</small>
      <button type="button" className="icon-button" aria-label={t("Show in chat")} onClick={() => onJump(message.id)}><Icon name="chat" size={16} /></button>
    </div>)}</div> : <p className="mld-empty">{t("No documents or voice messages in this chat yet.")}</p>)}
    {chat.hasMoreMessages && <p className="mld-note">{t("Showing what is loaded. Scroll up in the chat to load older messages.")}</p>}
  </Sheet>;
}
