import { t } from "../../i18n";
import { listTime } from "../../utils/listTime";
import { kindWords, looksLikeKindWords } from "../../utils/kindWords";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { lockNow, useLock } from "../../utils/lock";
import { chatKey, isShut, useLocks } from "../../utils/locks";
import { isComing } from "../../utils/chatPlace";
import { useInSteps } from "../../utils/inSteps";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { MiniFace } from "../Avatar/MiniFace";
import { fileLabel, FileName } from "./share/FileBadge";
import { useOpenFiles } from "./useOpenFiles";
import { VideoStill } from "../Social/VideoStill";
import { photoCopy } from "../../utils/speed";
import { isCovered } from "../../utils/adult";
import { Icon } from "../Icon";
import { Logo } from "../Brand/Logo";
import { ChatPeek } from "./ChatPeek";
import { NewGroupSheet, ConfirmSheet, Sheet } from "./Dialogs";
import { api, isSupabaseChatMode } from "../../services/api";
import { shownUpTo } from "../../utils/outbox";
import { buzz, getPrefs, setPrefs, usePrefs, type ChatFolder, type SwipeAction } from "../../utils/prefs";
import { carry } from "../../utils/carry";
import { useDraft } from "../../utils/drafts";
import { inFolder, putIn } from "../../utils/folders";
import { part } from "../../utils/part";
import { animateRemoval } from "../../utils/animateRemoval";
import { shortText } from "../../utils/shortText";
import { groupsOn } from "../../utils/groupsOn";
import { useStable } from "../../utils/useStable";
import { useLayer } from "../../utils/layers";
import { Glyph } from "../Social/Glyph";
import { AccountsToFollow, NotesRow } from "../Social/Notes";
import { useSocial } from "../Social/context";
import { PullToRefresh } from "../Social/usePull";
import type { Chat, IconName, Message } from "../../types";

const FoldersSheet = part(() => import("../Pages/ChatFolders").then((file) => file.FoldersSheet));

export type ChatListActions = {
  darkMode: boolean;
  onToggleTheme: (x: number, y: number) => void;
  onOpenContacts: () => void;
  onOpenCalls: () => void;
};

type Flags = { muted?: boolean; muteSeconds?: number; pinned?: boolean; archived?: boolean };
type Undo = { text: string; seconds: number; undo: () => void; commit?: () => void };

const swipeLabels: Record<Exclude<SwipeAction, "off">, { label: string; icon: IconName }> = {
  archive: { label: "Archive", icon: "archive" },
  pin: { label: "Pin", icon: "pin" },
  mute: { label: "Mute", icon: "mute" },
  delete: { label: "Delete", icon: "delete" },
  read: { label: "Mark read", icon: "checkAll" },
  folder: { label: "Add to folder", icon: "folder" },
};

const ChatRow = memo(function ChatRow({ chat, selected, checked, selecting, typing, showPresenceStatus, lines, tags, swipeAction, secret, onOpen, onToggle, onSwipe, onPeek, onDrag, onOpenProfile }: {
  chat: Chat;
  selected: boolean;
  checked: boolean;
  selecting: boolean;
  typing: boolean;
  showPresenceStatus: boolean;
  lines: 2 | 3;
  /** The folders this chat is in, when Show folder tags is on. */
  tags: ChatFolder[];
  swipeAction: SwipeAction;
  onOpen: (chat: Chat) => void;
  onToggle: (chatId: string) => void;
  onSwipe: (chat: Chat) => void;
  /** Holding the photo shows the chat without opening it. */
  /** Locked: its words do not stand in the list. */
  secret: boolean;
  onPeek: (chat: Chat) => void;
  /** The chat is pulled out of its place. */
  onDrag: (chat: Chat, x: number, y: number) => void;
  onOpenProfile: (userId: string) => void;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const draftText = useDraft(chat.id);
  const gesture = useRef<{ x: number; y: number; timer: number; swiping: boolean; held: boolean } | null>(null);
  const suppressClick = useRef(false);
  const end = () => {
    if (gesture.current) window.clearTimeout(gesture.current.timer);
    gesture.current = null;
    if (contentRef.current) {
      contentRef.current.style.transform = "";
      contentRef.current.parentElement?.classList.remove("is-swiping", "is-held");
    }
  };
  useEffect(() => end, []);
  const start = (event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    suppressClick.current = false;
    gesture.current = {
      x: event.clientX, y: event.clientY, swiping: false, held: false,
      timer: window.setTimeout(() => {
        if (!gesture.current) return;
        gesture.current.held = true;
        contentRef.current?.parentElement?.classList.add("is-held");
        suppressClick.current = true;
        onToggle(chat.id);
      }, 500),
    };
  };
  // The row follows the finger directly (no React re-render) to stay smooth.
  const move = (event: ReactPointerEvent) => {
    const state = gesture.current;
    if (!state) return;
    const dx = event.clientX - state.x;
    const dy = event.clientY - state.y;
    if (state.held || (event.pointerType === "mouse" && Math.hypot(dx, dy) > 10)) {
      if (Math.hypot(dx, dy) < 10) return;
      // Held and then pulled: it is being carried, not chosen.
      if (state.held) onToggle(chat.id);
      end();
      suppressClick.current = true;
      onDrag(chat, event.clientX, event.clientY);
      return;
    }
    if (!state.swiping && Math.hypot(dx, dy) > 10) {
      window.clearTimeout(state.timer);
      if (selecting || swipeAction === "off" || Math.abs(dy) > Math.abs(dx) || dx > 0) return end();
      state.swiping = true;
      suppressClick.current = true;
      contentRef.current?.parentElement?.classList.add("is-swiping");
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (state.swiping && contentRef.current) contentRef.current.style.transform = `translateX(${Math.max(-130, Math.min(0, dx))}px)`;
  };
  const release = (event: ReactPointerEvent) => {
    const state = gesture.current;
    const swiped = state?.swiping && event.clientX - state.x < -80;
    end();
    if (swiped) onSwipe(chat);
  };
  const last = chat.messages[chat.messages.length - 1];
  const sender = chat.group?.kind === "group" && last ? (last.author === "me" ? t("You") : last.senderName) : "";
  // A text is the person's own words. Anything else came as a few English words.
  const preview = last?.kind === "text" ? chat.preview : last || looksLikeKindWords(chat.preview) ? kindWords(chat.preview, t) : chat.preview;
  // A document's line reads "📄 name.pdf": the name is drawn apart, so its ending stays in view.
  const file = last?.kind !== "text" && preview.startsWith("📄 ") ? preview.slice("📄 ".length) : "";
  const action = swipeAction === "off" ? null : swipeLabels[swipeAction];

  return <div className={`tg-chat-row${selected ? " selected" : ""}${checked ? " is-checked" : ""}`} data-chat-item-id={chat.id} data-drop={`chat:${chat.id}`}>
    {action && <div className={`tg-swipe-under is-${swipeAction}`} aria-hidden="true"><Icon name={action.icon} size={20} /><span>{t(action.label)}</span></div>}
    <div className="tg-chat-content" ref={contentRef}>
      <span className="peek-hold" onPointerDown={(event) => {
        if (event.button !== 0 || selecting) return;
        const x = event.clientX;
        const y = event.clientY;
        const timer = window.setTimeout(() => {
          stop();
          const skip = (click: Event) => { click.preventDefault(); click.stopPropagation(); };
          window.addEventListener("click", skip, { capture: true, once: true });
          window.addEventListener("pointerup", () => window.setTimeout(() => window.removeEventListener("click", skip, true), 80), { once: true });
          onPeek(chat);
        }, 450);
        const moved = (move: PointerEvent) => { if (Math.hypot(move.clientX - x, move.clientY - y) > 10) stop(); };
        const stop = () => { window.clearTimeout(timer); window.removeEventListener("pointermove", moved); window.removeEventListener("pointerup", stop); window.removeEventListener("pointercancel", stop); };
        window.addEventListener("pointermove", moved);
        window.addEventListener("pointerup", stop);
        window.addEventListener("pointercancel", stop);
      }} onContextMenu={(event) => event.preventDefault()}><ProfileAvatarButton className="tg-chat-avatar" userId={chat.id} name={chat.name} initials={chat.initials} online={showPresenceStatus && Boolean(chat.online)} onOpenProfile={chat.group || selecting || isSupabaseChatMode ? () => selecting ? onToggle(chat.id) : onOpen(chat) : onOpenProfile} /></span>
      {checked && <span className="tg-checked-badge"><Icon name="check" size={13} /></span>}
      <button type="button" className={`tg-chat-main lines-${lines}`}
        onPointerDown={start} onPointerMove={move} onPointerUp={release} onPointerCancel={end}
        onContextMenu={(event) => {
          event.preventDefault();
          if (gesture.current?.held) return;
          end();
          onToggle(chat.id);
        }}
        onClick={() => {
          if (suppressClick.current) { suppressClick.current = false; return; }
          if (selecting) onToggle(chat.id);
          else onOpen(chat);
        }}>
        <span className="tg-line">
          <strong title={chat.name}>{chat.group?.kind === "group" && <Icon name="group" size={14} />}<span className="tg-name">{chat.name}</span>{chat.admin && <em className="admin-mark">{t("Admin")}</em>}{tags.slice(0, 2).map((tag) => <i className="folder-tag" key={tag.id} title={tag.name} style={tag.color ? { "--tag": tag.color } as CSSProperties : undefined}>{tag.emoji}{tag.name}</i>)}{tags.length > 2 && <i className="folder-tag is-more">+{tags.length - 2}</i>}</strong>
          {chat.muted && <Icon name="mute" size={13} />}
          <span className="tg-line-end">
            {/* One tick sent, two grey delivered, two coloured read; a message still on its way has none. */}
            {last?.author === "me" && !chat.group && last.id > 0 && <Icon name={(chat.peerLastReadMessageId ?? 0) >= last.id || (chat.peerDeliveredMessageId ?? 0) >= last.id ? "checkAll" : "check"} className={(chat.peerLastReadMessageId ?? 0) >= last.id ? "" : "is-quiet"} size={14} />}
            <time>{chat.lastMessageAt ? listTime(chat.lastMessageAt, getPrefs().language, undefined, t("Yesterday")) : chat.time}</time>
          </span>
        </span>
        <span className="tg-line">
          <span className={`tg-preview${secret ? " is-secret" : typing ? " is-typing" : file ? " is-file" : ""}`}>{secret ? <><Icon name="lock" size={13} />{t("Locked chat")}</> : typing ? t("typing…") : draftText ? <><b className="tg-draft">{t("Draft: ")}</b>{draftText.replace(/\s+/g, " ")}</> : <>{sender && <b>{sender}: </b>}{file ? <><span aria-hidden="true">📄</span><FileName name={file} /></> : preview}</>}</span>
          {chat.pinned && !chat.unread && <Icon name="pin" size={13} />}
          {chat.unread > 0 && <span className={`tg-unread${chat.muted ? " is-muted" : ""}`} key={chat.unread}>{chat.unread}</span>}
        </span>
      </button>
    </div>
  </div>;
});

const noTags: ChatFolder[] = [];

type SearchTab = "Chats" | "Media" | "Links" | "Files" | "Voice";
const linkPattern = /https?:\/\/\S+/i;

function searchMessages(chats: Chat[], tab: SearchTab, needle: string) {
  const matches = (message: Message) => {
    const files = message.payload?.kind === "media" ? message.payload.files : [];
    const text = `${message.text} ${files.map((file) => file.name).join(" ")}`.toLowerCase();
    if (needle && !text.includes(needle)) return false;
    if (tab === "Links") return linkPattern.test(message.text);
    if (tab === "Media") return files.some((file) => /^(image|video)\//.test(file.mimeType));
    if (tab === "Voice") return files.some((file) => file.mimeType.startsWith("audio/"));
    if (tab === "Files") return files.some((file) => !/^(image|video|audio)\//.test(file.mimeType));
    return Boolean(needle);
  };
  return chats.flatMap((chat) => chat.messages.filter(matches).map((message) => ({ chat, message })))
    .sort((first, second) => second.message.id - first.message.id).slice(0, 60);
}

/** The first photo or video of a message, beside its search result. The square is there before the picture is. */
function ResultPicture({ message }: { message: Message }) {
  const shared = message.payload?.kind === "media" && !message.payload.once ? message.payload.files.find((file) => /^(image|video)\//.test(file.mimeType)) : undefined;
  const [file] = useOpenFiles(shared ? [shared] : [], () => "small");
  if (!file) return null;
  const covered = isCovered(message);
  return <span className={`tg-result-picture${covered ? " is-covered" : ""}`} aria-hidden="true">
    {file.mimeType.startsWith("image/") ? <img src={photoCopy(file.url, 52)} alt="" loading="lazy" decoding="async" /> : <><VideoStill url={file.url} still={file.still} /><b><Icon name="play" size={18} /></b></>}
    {covered && <span className="adult-cover is-small"><Icon name="eyeOff" size={18} /></span>}
  </span>;
}

export function ChatSidebar({ userId, covered, chats: allChats, allChats: everyChat, selectedId, search, setSearch, pendingRequestCount, typingUserIds, showPresenceStatus, actions, onChanged, onSelect, onNewMessage, onSearchExplore, onOpenProfile }: {
  userId: string;
  /** An open chat hides the list (phones). */
  covered: boolean;
  chats: Chat[];
  allChats: Chat[];
  selectedId: string;
  search: string;
  setSearch: (value: string) => void;
  pendingRequestCount: number;
  typingUserIds: ReadonlySet<string>;
  showPresenceStatus: boolean;
  actions: ChatListActions;
  onChanged: () => Promise<void>;
  onSelect: (chat: Chat) => void;
  onNewMessage: () => void;
  onSearchExplore: (query: string) => void;
  onOpenProfile: (userId: string) => void;
}) {
  const prefs = usePrefs();
  const { username, refresh: reload } = useSocial();
  const [checked, setChecked] = useState<string[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [folderId, setFolderId] = useState("");
  const [menuOpen, setMenuOpen] = useState<"" | "main" | "selection">("");
  const [searching, setSearching] = useState(false);
  const [tab, setTab] = useState<SearchTab>("Chats");
  const [newGroup, setNewGroup] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);
  const [deleting, setDeleting] = useState<Chat[] | null>(null);
  const [folderChats, setFolderChats] = useState<string[] | null>(null);
  /** The folder editor is open; the chats in it go into a folder made there. */
  const [editFolders, setEditFolders] = useState<string[] | null>(null);
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [error, setError] = useState("");
  const locks = useLocks();
  const [comingBack] = useState(isComing);
  const [peeking, setPeeking] = useState<Chat | null>(null);
  const undoRef = useRef<Undo | null>(null);
  undoRef.current = undo;

  const fail = (cause: unknown) => setError(shortText(cause instanceof Error ? cause.message : t("That chat could not be updated.")));
  const run = (work: Promise<unknown>) => {
    setError("");
    return work.then(onChanged).catch(fail);
  };

  // A pending delete is committed when its countdown ends or the list goes away.
  useEffect(() => {
    if (!undo) return;
    if (undo.seconds <= 0) {
      undo.commit?.();
      setUndo(null);
      return;
    }
    const timer = window.setTimeout(() => setUndo((current) => current === undo ? { ...current, seconds: current.seconds - 1 } : current), 1000);
    return () => window.clearTimeout(timer);
  }, [undo]);
  // Leaving the list, or closing or hiding the tab, finishes a pending delete instead of dropping it.
  useEffect(() => {
    const flush = () => {
      const pending = undoRef.current;
      undoRef.current = null;
      pending?.commit?.();
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);
  const chats = useMemo(() => hiddenIds.length ? allChats.filter((chat) => !hiddenIds.includes(chat.id)) : allChats, [allChats, hiddenIds]);
  const folder = prefs.folders.find((item) => item.id === folderId);
  const archived = chats.filter((chat) => chat.archived);
  const viewingArchive = showArchived && archived.length > 0;
  const needle = search.trim().toLowerCase();
  const visible = useMemo(() => {
    const places = new Map(prefs.pinnedOrder.map((id, at) => [id, at]));
    const place = (id: string) => places.get(id) ?? 999;
    // What each chat is sorted by is read once, before sorting.
    const latest = new Map(chats.map((chat) => [chat.id, chat.messages[chat.messages.length - 1]?.createdAt ?? ""]));
    const when = (chat: Chat) => latest.get(chat.id)!;
    return (needle ? chats : chats.filter((chat) => Boolean(chat.archived) === viewingArchive && (!folder || viewingArchive || inFolder(folder, chat))))
      .slice().sort((one, two) => Number(Boolean(two.pinned)) - Number(Boolean(one.pinned))
        || (one.pinned && two.pinned ? place(one.id) - place(two.id) : 0)
        || (when(two) < when(one) ? -1 : when(two) > when(one) ? 1 : 0));
  }, [chats, needle, viewingArchive, folder, prefs.pinnedOrder]);
  /** The folder names shown on each chat's row. */
  const tagsOf = useMemo(() => new Map(prefs.folderTags ? chats.map((chat) => [chat.id, prefs.folders.filter((item) => item.id !== folder?.id && inFolder(item, chat))] as const).filter(([, tags]) => tags.length) : []), [chats, prefs.folderTags, prefs.folders, folder]);
  const selection = chats.filter((chat) => checked.includes(chat.id));

  const offerUndo = (next: Undo) => {
    undoRef.current?.commit?.();
    setUndo(next);
  };
  const setFlags = async (targets: Chat[], flags: Flags) => {
    setChecked([]);
    setMenuOpen("");
    await run(Promise.all(targets.map((chat) => api.setChatFlags(userId, chat.id, flags))));
  };
  const archive = async (targets: Chat[], archived: boolean) => {
    const selector = targets.map((chat) => `[data-chat-item-id="${chat.id}"]`).join(",");
    const restore = await animateRemoval(selector);
    await setFlags(targets, { archived });
    restore();
    offerUndo({ text: targets.length > 1 ? t(archived ? "{count} chats archived." : "{count} chats unarchived.", { count: targets.length }) : t(archived ? "Chat archived." : "Chat unarchived."), seconds: 5, undo: () => void setFlags(targets, { archived: !archived }) });
  };
  const markRead = (targets: Chat[]) => {
    setChecked([]);
    void run(Promise.all(targets.map((chat) => api.markChatRead(userId, chat.id, shownUpTo(chat.messages)))));
  };
  const confirmDelete = async (targets: Chat[], block: boolean) => {
    setChecked([]);
    const ids = targets.map((chat) => chat.id);
    await animateRemoval(ids.map((id) => `[data-chat-item-id="${id}"]`).join(","));
    setHiddenIds((current) => [...current, ...ids]);
    const reveal = () => setHiddenIds((current) => current.filter((id) => !ids.includes(id)));
    offerUndo({
      text: targets.length > 1 ? t("{count} chats deleted.", { count: targets.length }) : t("Chat deleted."),
      seconds: 5,
      undo: reveal,
      commit: () => void run(Promise.all(targets.map(async (chat) => {
        if (block && !chat.group) await api.setBlocked(userId, chat.id, true);
        await api.deleteChat(userId, chat.id);
      }))).then(reveal),
    });
  };
  const swipe = (chat: Chat) => {
    if (isSupabaseChatMode) return;
    if (prefs.swipeAction === "archive") void archive([chat], !chat.archived);
    else if (prefs.swipeAction === "pin") void setFlags([chat], { pinned: !chat.pinned });
    else if (prefs.swipeAction === "mute") void setFlags([chat], { muted: !chat.muted });
    else if (prefs.swipeAction === "read") markRead([chat]);
    else if (prefs.swipeAction === "delete") setDeleting([chat]);
    else if (prefs.swipeAction === "folder") setFolderChats([chat.id]);
  };
  // A pinned chat goes where it is put; any chat can be put into a folder.
  const pinnedIds = visible.filter((chat) => chat.pinned).map((chat) => chat.id);
  const dragChat = (chat: Chat, x: number, y: number) => {
    if (isSupabaseChatMode || searching) return;
    setChecked([]);
    const others = chat.pinned ? pinnedIds.filter((id) => id !== chat.id) : [];
    carry(x, y, {
      label: chat.name,
      accepts: (spot) => spot.startsWith("folder:") || (spot.startsWith("chat:") && others.includes(spot.slice(5))),
      onDrop: (spot) => {
        if (spot.startsWith("folder:")) {
          const id = spot.slice(7);
          const { folders } = getPrefs();
          setPrefs({ folders: folders.map((item) => item.id === id ? putIn(item, [chat.id]) : item) });
          setUndo({ text: t("Added to {name}.", { name: String(folders.find((item) => item.id === id)?.name) }), seconds: 5, undo: () => setPrefs({ folders }) });
        } else if (spot) {
          const to = pinnedIds.indexOf(spot.slice(5));
          others.splice(to, 0, chat.id);
          setPrefs({ pinnedOrder: others });
        }
      },
    });
  };
  // Folder tabs change places as one is pulled along the row.
  const dragFolder = (id: string, x: number, y: number) => carry(x, y, {
    label: prefs.folders.find((item) => item.id === id)?.name ?? "",
    accepts: (spot) => spot.startsWith("folder:") && spot !== `folder:${id}`,
    onDrop: () => undefined,
    onOver: (spot, at) => {
      const { folders } = getPrefs();
      const tab = document.querySelector(`[data-drop="${CSS.escape(spot)}"]`)?.getBoundingClientRect();
      const from = folders.findIndex((item) => item.id === id);
      const to = folders.findIndex((item) => `folder:${item.id}` === spot);
      if (!tab || from < 0 || to < 0 || (to > from ? at < tab.left + tab.width * 0.4 : at > tab.right - tab.width * 0.4)) return;
      const next = folders.filter((item) => item.id !== id);
      next.splice(to, 0, folders[from]);
      setPrefs({ folders: next });
    },
  });
  const folderPress = (id: string) => (event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    const { clientX, clientY, pointerType } = event;
    let ready = pointerType === "mouse";
    const timer = window.setTimeout(() => { ready = true; }, 320);
    const stop = () => { window.clearTimeout(timer); window.removeEventListener("pointermove", moved); window.removeEventListener("pointerup", stop); window.removeEventListener("pointercancel", stop); window.removeEventListener("touchmove", hold); };
    const hold = (touch: TouchEvent) => { if (ready && touch.cancelable) touch.preventDefault(); };
    const moved = (move: PointerEvent) => {
      if (Math.hypot(move.clientX - clientX, move.clientY - clientY) < 8) return;
      stop();
      if (ready) dragFolder(id, move.clientX, move.clientY);
    };
    window.addEventListener("pointermove", moved);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("touchmove", hold, { passive: false });
  };
  const sideRef = useRef<HTMLElement>(null);
  // A chat that is held keeps the list from scrolling, so it can be pulled out.
  useEffect(() => {
    const list = sideRef.current?.querySelector(".chat-list");
    const hold = (event: Event) => { if (event.cancelable && list?.querySelector(".is-held")) event.preventDefault(); };
    list?.addEventListener("touchmove", hold, { passive: false });
    return () => list?.removeEventListener("touchmove", hold);
  }, []);
  const open = (chat: Chat) => {
    if (searching) setPrefs({ recentChats: [chat.id, ...prefs.recentChats.filter((id) => id !== chat.id)].slice(0, 8) });
    onSelect(chat);
  };
  const openSaved = () => {
    setMenuOpen("");
    api.openSavedMessages(userId).then(async ({ id }) => {
      await onChanged();
      onSelect({ id } as Chat);
    }).catch(fail);
  };
  const closeSearch = () => {
    setSearching(false);
    setSearch("");
    setTab("Chats");
    if (document.activeElement instanceof HTMLElement && document.activeElement.closest(".search-box")) document.activeElement.blur();
  };
  // Escape and Back close these one at a time, before they leave the list. A hidden list (a chat is open on a phone) is left alone.
  useLayer(() => setShowArchived(false), viewingArchive && !covered);
  useLayer(closeSearch, searching && !covered);
  useLayer(() => setChecked([]), checked.length > 0 && !covered);
  useLayer(() => setMenuOpen(""), Boolean(menuOpen));
  useLayer(() => setFabOpen(false), fabOpen);

  const rowActs = useStable({
    open,
    toggle: (id: string) => { if (!isSupabaseChatMode) setChecked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]); },
    swipe,
    peek: (chat: Chat) => { if (isShut(chatKey(chat.id))) open(chat); else if (!isSupabaseChatMode) { buzz(14); setPeeking(chat); } },
    drag: dragChat,
    profile: onOpenProfile,
  });
  const row = (chat: Chat) => <ChatRow key={chat.id} chat={chat} secret={locks.items.has(chatKey(chat.id))} selected={selectedId === chat.id} checked={checked.includes(chat.id)} selecting={checked.length > 0} typing={typingUserIds.has(chat.id)} showPresenceStatus={showPresenceStatus} lines={prefs.chatListLines} tags={tagsOf.get(chat.id) ?? noTags} swipeAction={isSupabaseChatMode ? "off" : prefs.swipeAction} onOpen={rowActs.open} onToggle={rowActs.toggle} onSwipe={rowActs.swipe} onPeek={rowActs.peek} onDrag={rowActs.drag} onOpenProfile={rowActs.profile} />;
  const lock = useLock();
  const drawn = useInSteps(visible.length, 14, 14, comingBack);
  const recent = prefs.recentChats.flatMap((id) => everyChat.filter((chat) => chat.id === id));
  const results = useMemo(() => searching ? searchMessages(everyChat.filter((chat) => !isShut(chatKey(chat.id))), tab, needle) : [], [searching, everyChat, tab, needle, locks]);

  return <aside className="chat-sidebar tg-sidebar" ref={sideRef}>
    <div className="side-top">
    {checked.length > 0
      ? <div className="tg-head is-selecting">
        <button type="button" className="icon-button" aria-label={t("Cancel selection")} onClick={() => setChecked([])}><Icon name="close" /></button>
        <strong>{checked.length}</strong>
        <button type="button" className="icon-button" aria-label={selection.every((chat) => chat.pinned) ? t("Unpin") : t("Pin")} onClick={() => void setFlags(selection, { pinned: !selection.every((chat) => chat.pinned) })}><Icon name="pin" /></button>
        <button type="button" className="icon-button" aria-label={selection.every((chat) => chat.muted) ? t("Unmute") : t("Mute")} onClick={() => void setFlags(selection, { muted: !selection.every((chat) => chat.muted) })}><Icon name={selection.every((chat) => chat.muted) ? "bell" : "mute"} /></button>
        <button type="button" className="icon-button" aria-label={t("Delete")} onClick={() => setDeleting(selection)}><Icon name="delete" /></button>
        <button type="button" className="icon-button" aria-label={t("More actions")} onClick={() => setMenuOpen(menuOpen ? "" : "selection")}><Icon name="moreVertical" /></button>
      </div>
      : <div className="tg-head">
        {viewingArchive && <button type="button" className="icon-button" aria-label={t("Back to chats")} onClick={() => setShowArchived(false)}><Icon name="back" /></button>}
        {!viewingArchive && <Logo height={34} className="head-logo" />}
        <h1>{viewingArchive ? t("Archived") : username}</h1>
        {lock.on && !viewingArchive && <button type="button" className="icon-button" aria-label={t("Lock INChat")} title={t("Lock INChat")} onClick={lockNow}><Icon name="lock" /></button>}
        {!isSupabaseChatMode && !viewingArchive && <button type="button" className="icon-button" aria-label={t("Calls")} title={t("Calls")} onClick={actions.onOpenCalls}><Glyph name="call" /></button>}
        {!isSupabaseChatMode && <button type="button" className="icon-button" aria-label={t("Chat list menu")} aria-expanded={menuOpen === "main"} onClick={() => setMenuOpen(menuOpen ? "" : "main")}><Icon name="moreVertical" /></button>}
      </div>}

    <label className="search-box"><Icon name="search" size={19} /><input type="search" value={search} onFocus={() => setSearching(true)} onChange={(event) => { setSearching(true); setSearch(event.target.value); }} placeholder={t("Search chats")} aria-label={t("Search chats by person or message")} />{searching && <button className="clear-search" type="button" aria-label={t("Close search")} onClick={closeSearch}><Icon name="close" size={16} /></button>}</label>

    {!searching && !viewingArchive && prefs.folders.length > 0 && <div className="tg-tabs" role="tablist" aria-label={t("Chat folders")}>
      <button type="button" role="tab" aria-selected={!folder} onClick={() => setFolderId("")}>{t("All")}</button>
      {prefs.folders.map((item) => <button type="button" role="tab" key={item.id} aria-selected={folder?.id === item.id} data-drop={`folder:${item.id}`} onPointerDown={folderPress(item.id)} onContextMenu={(event) => event.preventDefault()} onClick={() => setFolderId(item.id)} style={item.color ? { "--tab-tone": item.color } as CSSProperties : undefined}>{item.emoji && <span className="tab-emoji">{item.emoji}</span>}{item.icon && item.icon !== "folder" && !item.emoji && <Icon name={item.icon} size={18} />}{item.name}</button>)}
      <button type="button" className="tab-add" aria-label={t("New folder")} title={t("New folder")} onClick={() => setEditFolders([])}><Icon name="plus" size={18} /></button>
    </div>}
    {searching && <div className="tg-tabs" role="tablist" aria-label={t("Search categories")}>{(["Chats", "Media", "Links", "Files", "Voice"] as const).map((item) => <button type="button" role="tab" key={item} aria-selected={tab === item} onClick={() => setTab(item)}>{t(item)}</button>)}</div>}
    {error && <p className="feed-error" role="alert">{error}</p>}

    </div>
    {menuOpen && <>
      <div className="tg-menu-catcher" onClick={() => setMenuOpen("")} />
      <div className="tg-menu is-head" role="menu">
        {menuOpen === "main" ? <>
          <button type="button" role="menuitem" onClick={(event) => { setMenuOpen(""); actions.onToggleTheme(event.clientX, event.clientY); }}><Icon name={actions.darkMode ? "sun" : "moon"} size={17} />{actions.darkMode ? t("Day mode") : t("Night mode")}</button>
          <button type="button" role="menuitem" onClick={actions.onOpenContacts}><Icon name="contacts" size={17} />{t("Contacts")}</button>
          <button type="button" role="menuitem" onClick={actions.onOpenCalls}><Icon name="call" size={17} />{t("Calls")}</button>
          {groupsOn && <button type="button" role="menuitem" onClick={() => { setMenuOpen(""); setNewGroup(true); }}><Icon name="group" size={17} />{t("New group")}</button>}
          <button type="button" role="menuitem" onClick={openSaved}><Icon name="bookmark" size={17} />{t("Saved Messages")}</button>
          <button type="button" role="menuitem" onClick={() => { setMenuOpen(""); setEditFolders([]); }}><Icon name="folder" size={17} />{t("Chat folders")}</button>
        </> : <>
          <button type="button" role="menuitem" onClick={() => { setMenuOpen(""); void archive(selection, !selection.every((chat) => chat.archived)); }}><Icon name="archive" size={17} />{selection.every((chat) => chat.archived) ? t("Unarchive") : t("Archive")}</button>
          <button type="button" role="menuitem" onClick={() => { setMenuOpen(""); markRead(selection); }}><Icon name="checkAll" size={17} />{t("Mark as read")}</button>
          <button type="button" role="menuitem" onClick={() => { setMenuOpen(""); setFolderChats(checked); setChecked([]); }}><Icon name="folder" size={17} />{t("Add to folder")}</button>
        </>}
      </div>
    </>}
    <div className="chat-list">
      <PullToRefresh onRefresh={reload} />
      {!isSupabaseChatMode && !searching && !viewingArchive && <>
        <NotesRow />
        <div className="so-section-head so-chat-head"><strong>{t("Messages")}</strong><button type="button" onClick={onNewMessage}>{pendingRequestCount > 0 ? t("Requests ({pendingRequestCount})", { pendingRequestCount }) : t("Requests")}</button></div>
      </>}
      {!searching && !viewingArchive && archived.length > 0 && <button className="tg-archived" type="button" onClick={() => setShowArchived(true)}>
        <span className="tg-archived-icon"><Icon name="archive" size={22} /></span>
        <span><strong>{t("Archived chats")}</strong><small>{archived.map((chat) => chat.name).join(", ")}</small></span>
        <span className="tg-unread is-muted">{archived.length}</span>
      </button>}
      {searching && !needle && tab === "Chats" && <>
        {recent.length > 0 && <div className="tg-caption"><span>{t("Recent")}</span><button type="button" onClick={() => setPrefs({ recentChats: [] })}>{t("Clear all")}</button></div>}
        {(recent.length ? recent : everyChat).map(row)}
      </>}
      {/* A person can be found by name and by a message: each list says which it is. */}
      {searching && needle && tab === "Chats" && visible.length > 0 && <div className="tg-caption"><span>{t("Chats")}</span></div>}
      {(!searching || (needle && tab === "Chats")) && (drawn < visible.length ? visible.slice(0, drawn) : visible).map(row)}
      {searching && tab === "Chats" && results.length > 0 && <div className="tg-caption"><span>{t("Messages")}</span></div>}
      {searching && results.map(({ chat, message }) => <button type="button" className="tg-result" key={`${chat.id}-${message.id}`} onClick={() => open(chat)}>
        <MiniFace id={chat.id} initials={chat.initials} className="tg-mini-avatar tg-result-avatar" />
        <span className="tg-result-copy">
          <span className="tg-line"><strong><span className="tg-name">{chat.name}</span></strong><span className="tg-line-end"><time>{listTime(message.createdAt, getPrefs().language, undefined, t("Yesterday"))}</time></span></span>
          <span className="tg-line"><span className="tg-preview">{message.text || (message.payload?.kind === "media" ? message.payload.once ? t("View once photo") : message.payload.files.length === 1 ? <FileName name={fileLabel(message.payload.files[0].name)} /> : message.payload.files.map((file) => fileLabel(file.name)).join(", ") : t(message.kind))}</span></span>
        </span>
        {tab === "Media" && <ResultPicture message={message} />}
      </button>)}
      {searching && tab !== "Chats" && !results.length && <p className="tg-empty">{t("Nothing here yet.")}</p>}
      {!isSupabaseChatMode && searching && needle && <button className="search-everywhere" type="button" onClick={() => onSearchExplore(search.trim())}><Icon name="search" size={16} /><span>{t("Search people and posts for")}{" "}<strong>“{search.trim()}”</strong></span></button>}
      {!searching && !visible.length && <p className="tg-empty">{folder ? t("No chats in this folder yet. Long-press a chat to add it.") : t("No chats yet. Use + to find people.")}</p>}
      {!isSupabaseChatMode && !searching && !viewingArchive && !folder && <AccountsToFollow />}
    </div>

    {fabOpen && <button type="button" className="fab-scrim" aria-label={t("Close menu")} onClick={() => setFabOpen(false)} />}
    {fabOpen && <div className="fab-dial-menu chats-dial-menu" role="menu" aria-label={t("Start something new")}>
      <button type="button" role="menuitem" style={{ animationDelay: "40ms" }} onClick={() => { setFabOpen(false); setNewGroup(true); }}><span className="fab-dial-label">{t("New group")}</span><span className="fab-dial-icon is-group"><Icon name="group" size={21} /></span></button>
      <button type="button" role="menuitem" style={{ animationDelay: "0ms" }} onClick={() => { setFabOpen(false); onNewMessage(); }}><span className="fab-dial-label">{t("New contact")}{pendingRequestCount > 0 ? ` · ${t(pendingRequestCount === 1 ? "{count} request" : "{count} requests", { count: pendingRequestCount })}` : ""}</span><span className="fab-dial-icon is-contact"><Icon name="invite" size={21} /></span></button>
    </div>}
    <button className={`icon-button new-chat-button${fabOpen ? " is-dial-open" : ""}`} {...(groupsOn && { "aria-haspopup": "menu" as const, "aria-expanded": fabOpen })} aria-label={fabOpen ? t("Close new chat menu") : `${groupsOn ? t("New contact or group") : t("New contact")}${pendingRequestCount ? `, ${t("{count} pending requests", { count: pendingRequestCount })}` : ""}`} onClick={() => { if (groupsOn) setFabOpen((open) => !open); else onNewMessage(); }}>
      <Icon name="plus" />{pendingRequestCount > 0 && !fabOpen && <span className="request-count-badge">{pendingRequestCount}</span>}
    </button>
    {undo && <div className="tg-undo" role="status">
      <span className="tg-countdown">{undo.seconds}</span><span>{undo.text}</span>
      <button type="button" onClick={() => { undo.undo(); setUndo(null); }}>{t("Undo")}</button>
    </div>}
    {peeking && !isShut(chatKey(peeking.id)) && <ChatPeek chat={everyChat.find((chat) => chat.id === peeking.id) ?? peeking} onClose={() => setPeeking(null)} onOpen={() => open(peeking)} onRead={() => markRead([peeking])} onMute={() => void setFlags([peeking], { muted: !peeking.muted })} onPin={() => void setFlags([peeking], { pinned: !peeking.pinned })} />}
    {groupsOn && newGroup && <NewGroupSheet contacts={everyChat.filter((chat) => !chat.group)} onClose={() => setNewGroup(false)} onCreate={(name, members) => {
      api.createGroup(userId, name, members).then(async ({ id }) => {
        await onChanged();
        onSelect({ id } as Chat);
      }).catch(fail);
    }} />}
    {deleting && <ConfirmSheet title={deleting.length > 1 ? t("Delete {length} chats", { length: deleting.length }) : t("Delete chat")}
      message={deleting.length > 1 ? groupsOn ? t("Delete the selected chats? Groups are left; other chats are removed for both people.") : t("Delete the selected chats? They are removed for both people.") : deleting[0].group ? t("Leave and delete “{name}”?", { name: deleting[0].name }) : t("Delete the chat with {name}? Messages and calls are removed for both of you.", { name: deleting[0].name })}
      action={t("Delete chat")} option={deleting.some((chat) => !chat.group) ? t("Block this person") : undefined}
      onClose={() => setDeleting(null)} onConfirm={(block) => void confirmDelete(deleting, block)} />}
    {folderChats && <Sheet title={t("Add to folder")} onClose={() => setFolderChats(null)}>
      {prefs.folders.map((item) => <button type="button" className="tg-row" key={item.id} onClick={() => {
        setPrefs({ folders: prefs.folders.map((other) => other.id === item.id ? putIn(other, folderChats) : other) });
        setFolderChats(null);
      }}><Icon name="folder" size={17} /><span>{item.name}</span></button>)}
      <button type="button" className="tg-row" onClick={() => { setEditFolders(folderChats); setFolderChats(null); }}><Icon name="plus" size={17} /><span>{t("New folder")}</span></button>
    </Sheet>}
    {editFolders && <FoldersSheet chats={everyChat} chosen={editFolders} onClose={() => setEditFolders(null)} />}
  </aside>;
}
