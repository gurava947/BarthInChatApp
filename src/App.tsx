import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, FormEvent, TouchEvent } from "react";
import { flushSync } from "react-dom";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { BottomNav, Topbar } from "./components/Layout";
import { ChatsPage, NewMessageModal } from "./components/Chats";
import { CallOverlay } from "./components/Pages/CallOverlay";
import { LoginPage } from "./components/Pages/LoginPage";
// Pages other than Chats load on first visit, so the app opens faster.
const CallsPage = lazy(() => import("./components/Pages/CallsPage").then((module) => ({ default: module.CallsPage })));
const ContactsPage = lazy(() => import("./components/Pages/ContactsPage").then((module) => ({ default: module.ContactsPage })));
const ExplorePage = lazy(() => import("./components/Pages/ExplorePage").then((module) => ({ default: module.ExplorePage })));
const ProfilePage = lazy(() => import("./components/Pages/ProfilePage").then((module) => ({ default: module.ProfilePage })));
const ReelsPage = lazy(() => import("./components/Pages/ReelsPage").then((module) => ({ default: module.ReelsPage })));
const SettingsPage = lazy(() => import("./components/Pages/SettingsPage").then((module) => ({ default: module.SettingsPage })));
const UpdatesPage = lazy(() => import("./components/Pages/UpdatesPage").then((module) => ({ default: module.UpdatesPage })));
// Warm the other pages in the background once the app is idle, so switching tabs stays instant.
const preloadPages = () => {
  void import("./components/Pages/ContactsPage"); void import("./components/Pages/UpdatesPage");
  void import("./components/Pages/ReelsPage"); void import("./components/Pages/CallsPage");
  void import("./components/Pages/SettingsPage"); void import("./components/Pages/ProfilePage");
};
import { Icon } from "./components/Icon";
import { api, isSupabaseChatMode } from "./services/api";
import { openLive, type LiveConnection } from "./services/live";
import { getPrefs, playMessageSound, revealThemeChange, setPrefs, usePrefs } from "./utils/prefs";
import { animateRemoval } from "./utils/animateRemoval";
import { supabaseChatTopic } from "./services/chatBackend";
import { useCallSession } from "./hooks/useCallSession";
import { defaultChatTheme } from "./data/chatThemes";
import type { Chat, ChatTheme, MessageKind, MessagePayloadInput, Page, User } from "./types";
import { loadExtras } from "./services/extras";

const userStorageKey = "inchat-local-user";
const presenceStatusStorageKey = (userId: string) => `inchat-show-presence-${userId}`;
const loadSupabase = async () => (await import("./services/supabase")).supabase;
type ActiveLocationShare = { id: string; contactId: string; contactName: string; senderId: string; expiresAt: string; watchId: number | null };
type ReelsEntry = { mode: "reels" | "posts"; postId: string | null };

function currentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
  });
}

function locationError(error: unknown) {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "number") {
    if (error.code === 1) return new Error("Allow location permission in your browser to share your location.");
    if (error.code === 2) return new Error("Your current location is unavailable.");
    if (error.code === 3) return new Error("The browser timed out while finding your location.");
  }
  return error instanceof Error ? error : new Error("Could not read your location.");
}

function storedProfileAvatar(userId: string) {
  try {
    const profile = JSON.parse(localStorage.getItem(`inchat-profile-${userId}`) ?? "null") as { avatarUrl?: unknown } | null;
    return typeof profile?.avatarUrl === "string" ? profile.avatarUrl : "";
  } catch {
    return "";
  }
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [profileAvatarUrl, setProfileAvatarUrl] = useState("");
  const [authReady, setAuthReady] = useState(false);
  const [mfaChallenge, setMfaChallenge] = useState<{ factorId: string; challengeId: string } | null>(null);
  const [passwordRecovery, setPasswordRecovery] = useState(() => window.location.hash.includes("type=recovery"));
  const [page, setPage] = useState<Page>("Chats");
  const [profileTargetId, setProfileTargetId] = useState("");
  const [profileReturnLocation, setProfileReturnLocation] = useState<{ page: Page; selectedId: string; mobileChatOpen: boolean }>({
    page: "Chats",
    selectedId: "",
    mobileChatOpen: false,
  });
  const [exploreQuery, setExploreQuery] = useState("");
  const [showNewMessage, setShowNewMessage] = useState(false);
  const [newMessageSearch, setNewMessageSearch] = useState("");
  const [toast, setToast] = useState("");
  const [deleteConfirmation, setDeleteConfirmation] = useState<{ title: string; message: string } | null>(null);
  const [serverError, setServerError] = useState("");
  const [data, setData] = useState<Awaited<ReturnType<typeof api.bootstrap>> | null>(null);
  const [isInitialLoading, setIsInitialLoading] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState("");
  const [notificationsOn, setNotificationsOn] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [showPresenceStatus, setShowPresenceStatus] = useState(true);
  const [reelsAutoplay, setReelsAutoplay] = useState(true);
  const [loopReels, setLoopReels] = useState(true);
  const [reelsEntry, setReelsEntry] = useState<ReelsEntry>({ mode: "reels", postId: null });
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [typingUserIds, setTypingUserIds] = useState<Set<string>>(() => new Set());
  const liveRef = useRef<LiveConnection | null>(null);
  const chatChannelRef = useRef<RealtimeChannel | null>(null);
  const typingExpiryTimersRef = useRef(new Map<string, number>());
  const toastTimerRef = useRef<number | null>(null);
  const deleteConfirmationResolverRef = useRef<((confirmed: boolean) => void) | null>(null);
  const pageSwipeStart = useRef<{ x: number; y: number; axis: "" | "x" | "y" } | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const [slideFrom, setSlideFrom] = useState<"" | "left" | "right">("");
  const activeModalRef = useRef<HTMLElement | null>(null);
  const modalReturnFocusRef = useRef<HTMLElement | null>(null);
  const [liveLocation, setLiveLocation] = useState<ActiveLocationShare | null>(null);
  const liveLocationRef = useRef<ActiveLocationShare | null>(null);
  const locationExpiryTimer = useRef<number | null>(null);
  const lastLocationUpdate = useRef(0);
  const { themeMode, badgeCount, callSound } = usePrefs();
  const groupChatIds = useRef<Set<string>>(new Set());
  const mutedChatIds = useRef<Set<string>>(new Set());
  mutedChatIds.current = new Set(data?.chats.filter((chat) => chat.muted).map((chat) => chat.id));
  useEffect(() => { if (user?.id) loadExtras(user.id); }, [user?.id]);
  useEffect(() => {
    if (!data) return;
    const idle = (window as Window & { requestIdleCallback?: (callback: () => void) => number }).requestIdleCallback;
    if (idle) idle(preloadPages); else window.setTimeout(preloadPages, 1500);
  }, [Boolean(data)]); // eslint-disable-line react-hooks/exhaustive-deps
  // The "IN" splash in index.html stays until we know what to show: sign-in, or the loaded app.
  useEffect(() => { if (authReady && (!user || data)) (window as Window & { __hideSplash?: () => void }).__hideSplash?.(); }, [authReady, user, data]);
  useEffect(() => {
    if (!user || themeMode !== "system") return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => setDarkMode(query.matches);
    follow();
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, [themeMode, user]);
  groupChatIds.current = new Set(data?.chats.filter((chat) => chat.group?.kind === "group").map((chat) => chat.id));
  useEffect(() => {
    if (!user || themeMode !== "schedule") return;
    const follow = () => {
      const hour = new Date().getHours();
      setDarkMode(hour >= 19 || hour < 7);
    };
    follow();
    const timer = window.setInterval(follow, 60_000);
    return () => window.clearInterval(timer);
  }, [themeMode, user]);
  useEffect(() => {
    const isDark = Boolean(user && (darkMode || page === "Reels"));
    document.documentElement.classList.toggle("theme-dark", isDark);
    document.body.classList.toggle("theme-dark", isDark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", page === "Reels" && user ? "#000000" : isDark ? "#121212" : "#fafafa");
  }, [darkMode, page, user]);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;
    void loadSupabase().then((supabase) => {
      if (!active) return;
      const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
        if (event === "PASSWORD_RECOVERY") {
          setPasswordRecovery(true);
          setMfaChallenge(null);
          setAuthReady(true);
        }
        if (event === "SIGNED_OUT") {
          setUser(null);
          setData(null);
          setMfaChallenge(null);
        }
      });
      unsubscribe = () => subscription.unsubscribe();
    }).catch((error: unknown) => {
      if (active) {
        setServerError(error instanceof Error ? error.message : "Could not load Supabase authentication.");
        setAuthReady(true);
      }
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    const focusableSelector = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const focusReturnByModal = new WeakMap<HTMLElement, HTMLElement | null>();
    const getTopModal = () => {
      const modals = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
      return modals.item(modals.length - 1) || null;
    };
    const focusFirst = (modal: HTMLElement) => {
      const target = modal.querySelector<HTMLElement>(`[autofocus], ${focusableSelector}`);
      if (target) target.focus();
      else {
        modal.setAttribute("tabindex", "-1");
        modal.focus();
      }
    };
    const syncModal = () => {
      const nextModal = getTopModal();
      const currentModal = activeModalRef.current;
      if (nextModal === currentModal) return;

      if (nextModal) {
        if (!currentModal) {
          modalReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }
        activeModalRef.current = nextModal;
        const previousFocus = currentModal ? focusReturnByModal.get(currentModal) : null;
        focusReturnByModal.set(nextModal, document.activeElement instanceof HTMLElement ? document.activeElement : null);
        if (previousFocus && nextModal.contains(previousFocus)) previousFocus.focus();
        else if (!nextModal.contains(document.activeElement)) focusFirst(nextModal);
        return;
      }

      activeModalRef.current = null;
      const returnTarget = currentModal ? focusReturnByModal.get(currentModal) : modalReturnFocusRef.current;
      const fallbackTarget = modalReturnFocusRef.current;
      modalReturnFocusRef.current = null;
      if (returnTarget?.isConnected) returnTarget.focus();
      else if (fallbackTarget?.isConnected) fallbackTarget.focus();
    };
    const containFocus = (event: FocusEvent) => {
      const modal = getTopModal();
      if (modal && event.target instanceof Node && !modal.contains(event.target)) focusFirst(modal);
    };
    const cycleFocus = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const modal = getTopModal();
      if (!modal) return;
      const focusable = [...modal.querySelectorAll<HTMLElement>(focusableSelector)].filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        focusFirst(modal);
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    const observer = new MutationObserver(syncModal);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("focusin", containFocus, true);
    document.addEventListener("keydown", cycleFocus, true);
    syncModal();
    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", containFocus, true);
      document.removeEventListener("keydown", cycleFocus, true);
      const returnTarget = modalReturnFocusRef.current;
      activeModalRef.current = null;
      modalReturnFocusRef.current = null;
      if (returnTarget?.isConnected) returnTarget.focus();
    };
  }, []);

  const setActiveLocation = useCallback((share: ActiveLocationShare | null) => {
    liveLocationRef.current = share;
    setLiveLocation(share);
  }, []);
  const notify = useCallback((message: string, durationMs = 2600) => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setToast(message);
    toastTimerRef.current = window.setTimeout(() => {
      setToast("");
      toastTimerRef.current = null;
    }, durationMs);
  }, []);
  useEffect(() => () => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
  }, []);

  const [undoToast, setUndoToast] = useState<{ label: string; left: number; undo: () => void } | null>(null);
  /** Waits for the undo time from Settings › Deleting messages. Resolves true when the person taps Undo. */
  const waitForUndo = (label: string) => new Promise<boolean>((resolve) => {
    const seconds = getPrefs().deleteUndoSeconds;
    if (!seconds) { resolve(false); return; }
    let left = seconds;
    let done = false;
    const finish = (undone: boolean) => {
      if (done) return;
      done = true;
      window.clearInterval(timer);
      setUndoToast(null);
      resolve(undone);
    };
    const timer = window.setInterval(() => {
      left -= 1;
      if (left <= 0) finish(false);
      else setUndoToast({ label, left, undo: () => finish(true) });
    }, 1000);
    setUndoToast({ label, left, undo: () => finish(true) });
  });
  /** Removes rows with the same particle effect as chat messages, honouring the undo time. Resolves false when undone. */
  const removeWithUndo = async (selector: string, label: string) => {
    const restore = await animateRemoval(selector);
    if (await waitForUndo(label)) { restore(); return { go: false, restore }; }
    return { go: true, restore };
  };
  const confirmDelete = (message: string, title = "Delete this item?") => new Promise<boolean>((resolve) => {
    if (!getPrefs().deleteConfirm) { resolve(true); return; }
    deleteConfirmationResolverRef.current = resolve;
    setDeleteConfirmation({ title, message });
  });
  const resolveDeleteConfirmation = (confirmed: boolean) => {
    const resolve = deleteConfirmationResolverRef.current;
    deleteConfirmationResolverRef.current = null;
    setDeleteConfirmation(null);
    resolve?.(confirmed);
  };

  const refresh = useCallback(async (accountId: string) => {
    const next = await api.bootstrap(accountId);
    setData(next);
    setSelectedId((current) => next.chats.some((chat) => chat.id === current) ? current : (next.chats[0]?.id ?? ""));
    setServerError("");
  }, []);
  const retryInitialLoad = async () => {
    if (!user) return;
    setServerError("");
    setIsInitialLoading(true);
    try {
      await refresh(user.id);
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "Could not load local account data.");
    } finally {
      setIsInitialLoading(false);
    }
  };
  const refreshCurrentUser = useCallback(() => {
    if (user) void refresh(user.id);
  }, [refresh, user]);
  const refreshChat = async () => {
    if (!user) return;
    try {
      await refresh(user.id);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not refresh this conversation.");
      throw error;
    }
  };
  const loadOlderMessages = async (contactId: string, beforeMessageId: number): Promise<number> => {
    if (!user) return 0;
    try {
      const result = await api.loadOlderMessages(contactId, beforeMessageId);
      setData((current) => current ? {
        ...current,
        chats: current.chats.map((chat) => {
          if (chat.id !== contactId) return chat;
          const existingIds = new Set(chat.messages.map((message) => message.id));
          const olderMessages = result.messages.filter((message) => !existingIds.has(message.id));
          return {
            ...chat,
            messages: [...olderMessages, ...chat.messages],
            hasMoreMessages: result.hasMore,
          };
        }),
      } : current);
      return result.messages.length;
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not load older messages.");
      throw error;
    }
  };
  const callSession = useCallSession(user, refreshCurrentUser, notify);
  const emitTyping = useCallback((recipientId: string, typing: boolean) => {
    if (isSupabaseChatMode) {
      const channel = chatChannelRef.current;
      if (!channel || !user || recipientId !== selectedId) return;
      void channel.send({
        type: "broadcast",
        event: "typing",
        payload: { senderId: user.id, recipientId, typing },
      }).then((status) => {
        if (status !== "ok") setServerError("Could not send the chat typing update. Check the Supabase Realtime configuration.");
      });
      return;
    }
    liveRef.current?.emit("chat:typing", { recipientId, typing });
  }, [selectedId, user]);

  useEffect(() => {
    if (!user) {
      setData(null);
      setIsInitialLoading(false);
      return;
    }

    let active = true;
    let initialDataLoaded = data !== null;
    let pendingInitialLoads = 0;
    const load = () => {
      const isInitialLoad = !initialDataLoaded;
      if (isInitialLoad) {
        pendingInitialLoads += 1;
        setIsInitialLoading(true);
      }
      void api.bootstrap(user.id).then((next) => {
        if (!active) return;
        setData(next);
        initialDataLoaded = true;
        const currentShare = liveLocationRef.current;
        if (currentShare && !next.locationShares.some((share) => share.id === currentShare.id)) {
          if (currentShare.watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(currentShare.watchId);
          if (locationExpiryTimer.current !== null) window.clearTimeout(locationExpiryTimer.current);
          locationExpiryTimer.current = null;
          setActiveLocation(null);
        } else if (!currentShare) {
          const restored = next.locationShares.find((share) => share.senderId === user.id);
          if (restored) {
            const contactId = restored.recipientId;
            const contactName = next.chats.find((chat) => chat.id === contactId)?.name
              ?? next.directory.find((person) => person.id === contactId)?.name
              ?? "your connection";
            setActiveLocation({ id: restored.id, contactId, contactName, senderId: restored.senderId, expiresAt: restored.expiresAt, watchId: null });
            locationExpiryTimer.current = window.setTimeout(() => {
              if (liveLocationRef.current?.id === restored.id) setActiveLocation(null);
              locationExpiryTimer.current = null;
            }, Math.max(0, Date.parse(restored.expiresAt) - Date.now()));
          }
        }
        setSelectedId((current) => next.chats.some((chat) => chat.id === current) ? current : (next.chats[0]?.id ?? ""));
        setServerError("");
      }).catch((error: unknown) => {
        if (active) setServerError(error instanceof Error ? error.message : "Could not load local account data.");
      }).finally(() => {
        if (!active || !isInitialLoad) return;
        pendingInitialLoads -= 1;
        if (pendingInitialLoads === 0) setIsInitialLoading(false);
      });
    };

    load();
    // One action can raise several events at once; reload only once for the burst.
    let reloadTimer = 0;
    const reload = () => {
      window.clearTimeout(reloadTimer);
      reloadTimer = window.setTimeout(load, 80);
    };
    if (isSupabaseChatMode) {
      let channel: RealtimeChannel | null = null;
      void loadSupabase().then((supabase) => {
        if (!active) return;
        channel = supabase.channel(`inchat-messages:${user.id}`);
        channel
          .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, (payload) => {
            if (!active) return;
            load();
            const message = payload.new as { recipient_id?: unknown; body?: unknown } | null;
            if (message?.recipient_id === user.id && document.hidden && notificationsOn && "Notification" in window && Notification.permission === "granted") {
              new Notification("New INChat message", { body: typeof message.body === "string" ? message.body : "" });
            }
          })
          .on("postgres_changes", { event: "*", schema: "public", table: "connections" }, load)
          .on("postgres_changes", { event: "*", schema: "public", table: "connection_requests" }, load)
          .on("postgres_changes", { event: "*", schema: "public", table: "chat_reads" }, load)
          .subscribe((status) => {
            if (!active) return;
            if (status === "SUBSCRIBED") load();
            else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
              setServerError("Could not connect to Supabase Realtime. Check that the messages table is in the Realtime publication.");
            }
          });
      }).catch((error: unknown) => {
        if (active) setServerError(error instanceof Error ? error.message : "Could not connect to Supabase Realtime.");
      });
      return () => {
        active = false;
        const activeChannel = channel;
        if (activeChannel) void loadSupabase().then((supabase) => supabase.removeChannel(activeChannel));
        for (const timer of typingExpiryTimersRef.current.values()) window.clearTimeout(timer);
        typingExpiryTimersRef.current.clear();
        setTypingUserIds(new Set());
      };
    }
    const socket = openLive(user.id);
    liveRef.current = socket;
    socket.on("connect", reload);
    socket.on("chat:typing", (event: { senderId?: unknown; recipientId?: unknown; typing?: unknown }) => {
      if (typeof event.senderId !== "string" || event.recipientId !== user.id || typeof event.typing !== "boolean") return;
      const senderId = event.senderId;
      const existingTimer = typingExpiryTimersRef.current.get(senderId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        typingExpiryTimersRef.current.delete(senderId);
      }
      setTypingUserIds((current) => {
        const next = new Set(current);
        if (event.typing) next.add(senderId);
        else next.delete(senderId);
        return next;
      });
      if (event.typing) {
        const timer = window.setTimeout(() => {
          typingExpiryTimersRef.current.delete(senderId);
          setTypingUserIds((current) => {
            if (!current.has(senderId)) return current;
            const next = new Set(current);
            next.delete(senderId);
            return next;
          });
        }, 3200);
        typingExpiryTimersRef.current.set(senderId, timer);
      }
    });
    socket.on("data:changed", (event: { type?: string; senderId?: string; recipientId?: string; body?: string }) => {
      reload();
      if (event.type !== "message" || !event.senderId || event.senderId === user.id) return;
      const chatId = event.recipientId === user.id ? event.senderId : event.recipientId ?? "";
      if ((event.recipientId !== user.id && !groupChatIds.current.has(chatId)) || mutedChatIds.current.has(chatId)) return;
      const prefs = getPrefs();
      if (prefs.messageSound) playMessageSound();
      if (document.hidden && notificationsOn && "Notification" in window && Notification.permission === "granted") {
        new Notification("New INChat message", { body: prefs.messagePreview ? event.body ?? "" : "" });
      }
    });
    socket.on("presence:changed", reload);
    socket.on("location:update", reload);
    socket.on("location:expired", reload);
    socket.on("location:revoked", reload);
    socket.on("connect_error", (error?: unknown) => setServerError(error instanceof Error && error.message && !/xhr poll|websocket/i.test(error.message)
      ? `Live updates are unavailable: ${error.message}`
      : "Could not connect to the INChat server for live updates."));
    return () => {
      active = false;
      window.clearTimeout(reloadTimer);
      if (liveRef.current === socket) liveRef.current = null;
      for (const timer of typingExpiryTimersRef.current.values()) window.clearTimeout(timer);
      typingExpiryTimersRef.current.clear();
      setTypingUserIds(new Set());
      socket.close();
    };
  }, [user, notificationsOn, notify, setActiveLocation]);

  useEffect(() => {
    if (!isSupabaseChatMode || !user || !selectedId || selectedId === user.id) return;
    let active = true;
    let channel: RealtimeChannel | null = null;
    void loadSupabase().then((supabase) => {
      if (!active) return;
      channel = supabase.channel(supabaseChatTopic(user.id, selectedId), {
        config: { private: true },
      });
      channel
        .on("broadcast", { event: "typing" }, ({ payload }) => {
          if (!active || payload.senderId !== selectedId || payload.recipientId !== user.id || typeof payload.typing !== "boolean") return;
          const senderId = payload.senderId;
          const previousTimer = typingExpiryTimersRef.current.get(senderId);
          if (previousTimer !== undefined) window.clearTimeout(previousTimer);
          setTypingUserIds((current) => {
            const next = new Set(current);
            if (payload.typing) next.add(senderId);
            else next.delete(senderId);
            return next;
          });
          if (payload.typing) {
            const timer = window.setTimeout(() => {
              typingExpiryTimersRef.current.delete(senderId);
              setTypingUserIds((current) => {
                if (!current.has(senderId)) return current;
                const next = new Set(current);
                next.delete(senderId);
                return next;
              });
            }, 3200);
            typingExpiryTimersRef.current.set(senderId, timer);
          }
        })
        .on("broadcast", { event: "message-deleted" }, ({ payload }) => {
          if (!active || typeof payload.messageId !== "number" || !Number.isSafeInteger(payload.messageId)) return;
          void refresh(user.id).catch((error: unknown) => {
            if (active) setServerError(error instanceof Error ? error.message : "Could not refresh the deleted message.");
          });
        })
        .subscribe((status) => {
          if (!active) return;
          if (status === "SUBSCRIBED") {
            chatChannelRef.current = channel;
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            setServerError("Could not join this Supabase chat channel. Check its Realtime access policy.");
          }
        });
    }).catch((error: unknown) => {
      if (active) setServerError(error instanceof Error ? error.message : "Could not connect to the chat channel.");
    });
    return () => {
      active = false;
      const activeChannel = channel;
      if (chatChannelRef.current === activeChannel) chatChannelRef.current = null;
      for (const timer of typingExpiryTimersRef.current.values()) window.clearTimeout(timer);
      typingExpiryTimersRef.current.clear();
      setTypingUserIds(new Set());
      if (activeChannel) void loadSupabase().then((supabase) => supabase.removeChannel(activeChannel));
    };
  }, [refresh, selectedId, user]);

  const openPage = (next: Page) => {
    if (isSupabaseChatMode && next !== "Chats" && next !== "Settings") {
      notify("Hosted Supabase mode currently supports chat and account settings; other sections still use the local API.");
      return;
    }
    if (next === page) {
      // Tapping the current tab again goes back to its start, like native apps.
      setTabResetKey((key) => key + 1);
      document.querySelector(".main-content")?.scrollTo({ top: 0, behavior: "smooth" });
    }
    if (next !== "Reels" && next !== "Profile") setReelsEntry({ mode: "reels", postId: null });
    if (next !== "Profile") setProfileTargetId(user?.id ?? "");
    setPage(next);
    setSearch("");
    setMobileChatOpen(false);
    setShowNewMessage(false);
  };
  const openProfile = (profileId: string) => {
    if (isSupabaseChatMode) {
      notify("Profiles are not yet available in hosted Supabase chat.");
      return;
    }
    if (page !== "Profile") setProfileReturnLocation({ page, selectedId, mobileChatOpen });
    setProfileTargetId(profileId);
    openPage("Profile");
  };
  const returnFromProfile = () => {
    const destination = profileReturnLocation.page === "Profile"
      ? { ...profileReturnLocation, page: "Chats" as Page, mobileChatOpen: false }
      : profileReturnLocation;
    openPage(destination.page);
    setSelectedId(destination.selectedId);
    setMobileChatOpen(destination.page === "Chats" && destination.mobileChatOpen);
  };
  const openSearchResults = (query: string) => { setExploreQuery(query); openPage("Explore"); };
  const openProfilePost = (postId: string, kind: "post" | "reel") => {
    setReelsEntry({ mode: kind === "reel" ? "reels" : "posts", postId: kind === "reel" ? postId : null });
    openPage("Reels");
  };
  const [tabResetKey, setTabResetKey] = useState(0);
  const startPageSwipe = (event: TouchEvent<HTMLElement>) => {
    const target = event.target;
    if (page === "Profile" || showNewMessage || (page === "Chats" && mobileChatOpen)
      || (target instanceof Element && target.closest("button, input, textarea, select, a, video, [role='dialog'], .status-list, .chat-list, .message-area, .reels-feed"))) {
      pageSwipeStart.current = null;
      return;
    }
    const touch = event.changedTouches[0];
    pageSwipeStart.current = { x: touch.clientX, y: touch.clientY, axis: "" };
  };
  const swipePages: Page[] = ["Chats", "Contacts", "Updates", "Reels", "Calls", "Settings"];
  const resetSwipe = (animate: boolean) => {
    const main = mainRef.current;
    if (!main) return;
    main.style.transition = animate ? "transform .22s cubic-bezier(.2, .8, .2, 1), opacity .22s" : "";
    main.style.transform = "";
    main.style.opacity = "";
  };
  // The page follows the finger, like native tab swipes.
  const movePageSwipe = (event: TouchEvent<HTMLElement>) => {
    const start = pageSwipeStart.current;
    const main = mainRef.current;
    if (!start || !main) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (!start.axis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      start.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y";
    }
    if (start.axis !== "x") return;
    const index = swipePages.indexOf(page);
    const atEdge = (dx > 0 && index <= 0) || (dx < 0 && index >= swipePages.length - 1);
    const shift = atEdge ? dx * 0.15 : dx * 0.6;
    main.style.transition = "none";
    main.style.transform = `translate3d(${shift}px, 0, 0)`;
    main.style.opacity = String(1 - Math.min(0.35, Math.abs(shift) / 900));
  };
  const finishPageSwipe = (event: TouchEvent<HTMLElement>) => {
    const start = pageSwipeStart.current;
    pageSwipeStart.current = null;
    if (!start) return;
    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (start.axis !== "x" || Math.abs(deltaX) < 70 || Math.abs(deltaX) < Math.abs(deltaY) * 1.35) {
      resetSwipe(true);
      return;
    }
    const currentIndex = swipePages.indexOf(page);
    const nextIndex = Math.max(0, Math.min(swipePages.length - 1, currentIndex + (deltaX < 0 ? 1 : -1)));
    if (nextIndex === currentIndex) {
      resetSwipe(true);
      return;
    }
    resetSwipe(false);
    setSlideFrom(deltaX < 0 ? "right" : "left");
    openPage(swipePages[nextIndex]);
  };
  const selectedChat = data?.chats.find((chat) => chat.id === selectedId);
  const selectedChatLastMessageId = selectedChat?.messages[selectedChat.messages.length - 1]?.id;
  const selectedChatTheme: ChatTheme = data?.chatPreferences.find((preference) => preference.contactId === selectedId)?.theme ?? (darkMode
    ? { bubble: "featured-4", wallpaper: "none" }
    : defaultChatTheme);
  const unreadMessageCount = data?.chats.reduce((total, chat) => total + chat.unread, 0) ?? 0;
  useEffect(() => {
    // On narrow screens the conversation is only visible once it has been opened.
    if (!user || page !== "Chats" || !selectedChat || (!mobileChatOpen && window.matchMedia("(max-width: 767px)").matches)) return;
    void api.markChatRead(user.id, selectedChat.id)
      .then(() => isSupabaseChatMode ? refresh(user.id) : undefined)
      .catch((error: unknown) => {
        if (error instanceof Error && /not (found|connected|a member)|forbidden|blocked|accepted connection/i.test(error.message)) return;
        notify(error instanceof Error ? error.message : "Could not mark this conversation as read.");
      });
  }, [mobileChatOpen, notify, page, refresh, selectedChat?.id, selectedChatLastMessageId, user?.id]);

  useEffect(() => {
    document.title = user && badgeCount && unreadMessageCount ? `(${unreadMessageCount}) INChat` : "INChat";
  }, [badgeCount, unreadMessageCount, user]);
  const ringing = callSession.activeCall?.status === "incoming";
  useEffect(() => {
    if (!ringing || !callSound) return;
    playMessageSound();
    const timer = window.setInterval(playMessageSound, 1500);
    return () => window.clearInterval(timer);
  }, [callSound, ringing]);

  useEffect(() => () => {
    const active = liveLocationRef.current;
    if (active && active.watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(active.watchId);
    if (locationExpiryTimer.current !== null) window.clearTimeout(locationExpiryTimer.current);
  }, []);

  const filteredChats = data?.chats.filter((chat) => {
    const needle = search.trim().toLowerCase();
    return !needle || `${chat.name} ${chat.preview} ${chat.messages.map((message) => message.text).join(" ")}`.toLowerCase().includes(needle);
  }) ?? [];
  const selectChat = (chat: Chat) => { setSelectedId(chat.id); setMobileChatOpen(true); };
  const chooseNewMessage = (chat: Chat) => { setSelectedId(chat.id); setShowNewMessage(false); setNewMessageSearch(""); setMobileChatOpen(true); };
  const openConnection = (contactId: string) => {
    const contact = data?.chats.find((chat) => chat.id === contactId);
    if (contact) chooseNewMessage(contact);
  };

  const applyAuthenticatedUser = (authenticatedUser: User) => {
    localStorage.setItem(userStorageKey, JSON.stringify(authenticatedUser));
    setNotificationsOn(localStorage.getItem(`inchat-notifications-${authenticatedUser.id}`) === "true");
    setDarkMode(localStorage.getItem(`inchat-theme-${authenticatedUser.id}`) === "dark");
    setShowPresenceStatus(localStorage.getItem(presenceStatusStorageKey(authenticatedUser.id)) !== "false");
    setReelsAutoplay(localStorage.getItem(`inchat-reels-autoplay-${authenticatedUser.id}`) !== "false");
    setLoopReels(localStorage.getItem(`inchat-reels-loop-${authenticatedUser.id}`) !== "false");
    setProfileTargetId(authenticatedUser.id);
    setIsInitialLoading(true);
    setUser(authenticatedUser);
    setProfileAvatarUrl(storedProfileAvatar(authenticatedUser.id));
    setPage("Chats");
    setServerError("");
  };

  const activateUser = async (name: string, email: string) => {
    const result = await api.login(name, email);
    applyAuthenticatedUser(result.user);
  };

  const startMfaChallenge = async () => {
    const supabase = await loadSupabase();
    const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors();
    if (factorsError) throw new Error(factorsError.message);
    const factor = factors.totp.find((candidate) => candidate.status === "verified");
    if (!factor) return false;

    const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assuranceError) throw new Error(assuranceError.message);
    if (assurance.currentLevel === "aal2" || assurance.nextLevel !== "aal2") return false;

    const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: factor.id });
    if (challengeError) throw new Error(challengeError.message);
    setMfaChallenge({ factorId: factor.id, challengeId: challenge.id });
    return true;
  };

  const handleLogin = async (name: string, email: string, password: string, mode: "sign-in" | "sign-up"): Promise<string | void> => {
    if (mode === "sign-up") {
      if (name.length < 1 || name.length > 60) throw new Error("Enter a display name between 1 and 60 characters.");
      const supabase = await loadSupabase();
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { name },
          emailRedirectTo: window.location.origin,
        },
      });
      if (error) throw new Error(error.message);
      if (!data.session) return "Check your email and confirm your address before signing in.";
      await activateUser(name, email);
      return;
    }

    const supabase = await loadSupabase();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    if (!data.session) throw new Error("Supabase did not create a sign-in session.");
    if (await startMfaChallenge()) return;
    const metadataName = typeof data.user.user_metadata.name === "string" ? data.user.user_metadata.name.trim() : "";
    await activateUser(metadataName || email.split("@")[0], email);
  };

  const verifyMfaLogin = async (code: string) => {
    if (!mfaChallenge) throw new Error("The authenticator challenge expired. Sign in again.");
    if (!/^\d{6}$/.test(code)) throw new Error("Enter the six-digit code from your authenticator app.");
    const supabase = await loadSupabase();
    const { error } = await supabase.auth.mfa.verify({ ...mfaChallenge, code });
    if (error) throw new Error(error.message);
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw new Error(sessionError.message);
    const session = data.session;
    if (!session?.user.email) throw new Error("The verified session does not include an email address.");
    const email = session.user.email;
    const metadataName = typeof session.user.user_metadata.name === "string"
      ? session.user.user_metadata.name.trim()
      : "";
    setMfaChallenge(null);
    await activateUser(metadataName || email.split("@")[0], email);
  };

  const cancelMfaLogin = () => {
    setMfaChallenge(null);
    setPasswordRecovery(false);
    void loadSupabase().then((supabase) => supabase.auth.signOut({ scope: "local" })).then(({ error }) => {
      if (error) setServerError(`Could not clear the pending sign-in: ${error.message}`);
    }).catch((error: unknown) => {
      setServerError(error instanceof Error ? error.message : "Could not clear the pending sign-in.");
    });
  };

  const updatePassword = async (password: string): Promise<string> => {
    if (password.length < 12) throw new Error("Use a password with at least 12 characters.");
    const supabase = await loadSupabase();
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw new Error(error.message);
    const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
    if (signOutError) throw new Error(`Password updated, but this session could not be cleared: ${signOutError.message}`);
    setPasswordRecovery(false);
    window.history.replaceState(null, "", window.location.pathname);
    return "Password updated. Sign in with your new password.";
  };

  const resetPassword = async (email: string) => {
    const supabase = await loadSupabase();
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
    if (error) throw new Error(error.message);
  };

  useEffect(() => {
    if (passwordRecovery) {
      setAuthReady(true);
      return;
    }
    let active = true;
    const restoreSession = async () => {
      try {
        const supabase = await loadSupabase();
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (!data.session) {
          localStorage.removeItem(userStorageKey);
          return;
        }
        const email = data.session.user.email;
        if (!email) throw new Error("The signed-in account does not have an email address.");
        if (await startMfaChallenge()) return;
        const metadataName = typeof data.session.user.user_metadata.name === "string"
          ? data.session.user.user_metadata.name.trim()
          : "";
        const result = await api.login(metadataName || email.split("@")[0], email);
        if (active) applyAuthenticatedUser(result.user);
      } catch (error) {
        if (!active) return;
        localStorage.removeItem(userStorageKey);
        setUser(null);
        setServerError(error instanceof Error ? error.message : "Could not restore the sign-in session.");
      } finally {
        if (active) setAuthReady(true);
      }
    };
    void restoreSession();
    return () => { active = false; };
  }, [passwordRecovery]);

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (!user || !selectedChat || !text) return;
    // Clear at once so the next message can be typed; put the text back if sending fails.
    setDraft("");
    try {
      await api.sendMessage(user.id, selectedChat.id, text);
    } catch (error) {
      setDraft((current) => current || text);
      notify(error instanceof Error ? error.message : "Could not send this message.");
      return;
    }
    await refresh(user.id).catch(() => undefined);
  };

  const sendTypedMessage = async (kind: Exclude<MessageKind, "text">, payload: MessagePayloadInput, body = "") => {
    if (!user || !selectedChat) throw new Error("Open a connected conversation before sharing.");
    if (isSupabaseChatMode) throw new Error("Hosted Supabase chat currently supports text messages only.");
    await api.sendMessage(user.id, selectedChat.id, body, kind, payload);
    await refresh(user.id);
  };

  const cleanupUploadedMedia = async (userId: string, mediaIds: string[], cause: unknown): Promise<never> => {
    const cleanupErrors: string[] = [];
    for (const mediaId of mediaIds) {
      try {
        await api.deleteMedia(mediaId, userId);
      } catch (error) {
        cleanupErrors.push(error instanceof Error ? error.message : "An uploaded file could not be removed.");
      }
    }
    if (cleanupErrors.length > 0) {
      const originalMessage = cause instanceof Error ? cause.message : "The content could not be saved.";
      throw new Error(`${originalMessage} Uploaded file cleanup failed: ${cleanupErrors.join("; ")}`);
    }
    throw cause;
  };

  const [upload, setUpload] = useState<{ name: string; index: number; total: number; fraction: number } | null>(null);
  const uploadWithProgress = async (accountId: string, file: File, index = 0, total = 1) => {
    setUpload({ name: file.name, index, total, fraction: 0 });
    try {
      return await api.uploadMedia(accountId, file, (fraction) => setUpload({ name: file.name, index, total, fraction }));
    } finally {
      setUpload(null);
    }
  };
  const sendFiles = async (files: File[]) => {
    if (!user || !selectedChat) throw new Error("Open a connected conversation before sharing files.");
    if (isSupabaseChatMode) throw new Error("Media uploads are not enabled in hosted Supabase chat yet.");
    const uploadedIds: string[] = [];
    try {
      for (const [index, file] of files.entries()) uploadedIds.push((await uploadWithProgress(user.id, file, index, files.length)).id);
      await api.sendMessage(user.id, selectedChat.id, "", "media", { mediaIds: uploadedIds });
    } catch (error) {
      return cleanupUploadedMedia(user.id, uploadedIds, error);
    }
    await refresh(user.id);
  };

  const createPoll = async (question: string, options: string[]) => {
    await sendTypedMessage("poll", { question, options });
  };

  const createEvent = async (event: { title: string; startsAt: string; place: string; description: string }) => {
    await sendTypedMessage("event", event);
  };

  const shareContact = async (contactId: string) => {
    await sendTypedMessage("contact", { contactId });
  };

  const stopLiveLocationShare = async () => {
    const active = liveLocationRef.current;
    if (!active) return;
    if (active.watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(active.watchId);
    if (user) await api.stopLiveLocation(user.id, active.id);
    if (locationExpiryTimer.current !== null) window.clearTimeout(locationExpiryTimer.current);
    locationExpiryTimer.current = null;
    setActiveLocation(null);
  };

  const shareLocation = async (mode: "current" | "live", durationMinutes: 5 | 10 | 15) => {
    if (!user || !selectedChat) throw new Error("Open a connected conversation before sharing your location.");
    if (isSupabaseChatMode) throw new Error("Location sharing is not enabled in hosted Supabase chat yet.");
    if (!("geolocation" in navigator)) throw new Error("This browser does not support location sharing.");
    const position = await currentPosition().catch((error: unknown) => { throw locationError(error); });
    const { latitude, longitude, accuracy } = position.coords;
    if (mode === "current") {
      await sendTypedMessage("location", { latitude, longitude, accuracy, consent: true });
      notify("Current location shared with this conversation.");
      return;
    }

    if (liveLocationRef.current) await stopLiveLocationShare();
    const share = await api.startLiveLocation(user.id, selectedChat.id, latitude, longitude, accuracy, durationMinutes);
    let watchId: number;
    try {
      watchId = navigator.geolocation.watchPosition((nextPosition) => {
        const now = Date.now();
        if (now - lastLocationUpdate.current < 4000) return;
        lastLocationUpdate.current = now;
        void api.updateLiveLocation(user.id, share.shareId, nextPosition.coords.latitude, nextPosition.coords.longitude, nextPosition.coords.accuracy)
          .catch((error: unknown) => {
            notify(error instanceof Error ? error.message : "Could not update your live location.");
            void stopLiveLocationShare().catch((stopError: unknown) => notify(stopError instanceof Error ? stopError.message : "Could not stop the live location share."));
          });
      }, (error) => {
        notify(locationError(error).message);
        void stopLiveLocationShare().catch((stopError: unknown) => notify(stopError instanceof Error ? stopError.message : "Could not stop the live location share."));
      }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
    } catch (error) {
      await api.stopLiveLocation(user.id, share.shareId);
      throw error;
    }
    const active = { id: share.shareId, contactId: selectedChat.id, contactName: selectedChat.name, senderId: user.id, expiresAt: share.expiresAt, watchId };
    setActiveLocation(active);
    const remaining = Math.max(0, Date.parse(share.expiresAt) - Date.now());
    locationExpiryTimer.current = window.setTimeout(() => {
      if (navigator.geolocation) navigator.geolocation.clearWatch(watchId);
      if (liveLocationRef.current?.id === share.shareId) setActiveLocation(null);
      locationExpiryTimer.current = null;
      notify("Live location sharing expired.");
    }, remaining);
    notify(`Live location shared for up to ${durationMinutes} minutes. You can stop it at any time.`);
  };

  const votePoll = async (pollId: number, optionId: number) => {
    if (!user) return;
    await api.votePoll(user.id, pollId, optionId);
    await refresh(user.id);
  };

  const rsvpEvent = async (eventId: number, response: "going" | "interested" | "not_going") => {
    if (!user) return;
    await api.rsvpEvent(user.id, eventId, response);
    await refresh(user.id);
  };

  const changeChatTheme = async (theme: ChatTheme) => {
    if (!user || !selectedChat) throw new Error("Open a connected conversation before changing its theme.");
    const contactId = selectedChat.id;
    const previous = data?.chatPreferences.find((preference) => preference.contactId === contactId);
    setData((current) => current ? {
      ...current,
      chatPreferences: [
        { contactId, theme, updatedAt: new Date().toISOString() },
        ...current.chatPreferences.filter((preference) => preference.contactId !== contactId),
      ],
    } : current);
    try {
      await api.setChatTheme(user.id, contactId, theme);
    } catch (error) {
      setData((current) => current ? {
        ...current,
        chatPreferences: [
          ...(previous ? [previous] : []),
          ...current.chatPreferences.filter((preference) => preference.contactId !== contactId),
        ],
      } : current);
      throw error;
    }
    notify("Chat theme saved.");
  };

  const sendConnectionRequest = async (recipientId: string) => {
    if (!user) return;
    try {
      await api.sendConnectionRequest(user.id, recipientId);
      await refresh(user.id);
      notify("Connection request sent.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not send this connection request.");
    }
  };

  const toggleProfileFollow = async (followeeId: string, isFollowing: boolean) => {
    if (!user) return;
    try {
      if (isFollowing) {
        await api.unfollowUser(user.id, followeeId);
        await refresh(user.id);
        notify("Unfollowed this profile.");
      } else {
        const result = await api.followUser(user.id, followeeId);
        await refresh(user.id);
        notify(result.status === "pending" ? "Follow request sent." : "Following this profile.");
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not update this follow.");
    }
  };

  const acceptConnectionRequest = async (requestId: number) => {
    if (!user) return;
    const request = data?.incomingRequests.find((item) => item.id === requestId);
    try {
      await api.acceptConnectionRequest(requestId, user.id);
      await refresh(user.id);
      setShowNewMessage(false);
      if (request) {
        setSelectedId(request.senderId);
        setMobileChatOpen(true);
      }
      notify("Connection accepted. Chat is now open.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not accept this connection request.");
    }
  };

  const declineConnectionRequest = async (requestId: number) => {
    if (!user) return;
    try {
      await api.declineConnectionRequest(requestId, user.id);
      await refresh(user.id);
      notify("Connection request declined.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not decline this connection request.");
    }
  };

  const startCall = (contactId: string, kind: "voice" | "video") => {
    if (isSupabaseChatMode) {
      notify("Voice and video calls are not enabled in hosted Supabase chat yet.");
      return;
    }
    if (!user) return;
    const contact = data?.chats.find((chat) => chat.id === contactId);
    if (!contact) {
      notify("This connection is no longer available.");
      return;
    }
    void callSession.startCall(contactId, contact.name, kind).catch((error: unknown) => notify(error instanceof Error ? error.message : "Could not start this call."));
  };

  const deleteMessage = async (messageId: number) => {
    if (!user) throw new Error("Sign in before deleting a message.");
    try {
      await api.deleteMessage(messageId, user.id);
      if (isSupabaseChatMode && chatChannelRef.current) {
        const status = await chatChannelRef.current.send({
          type: "broadcast",
          event: "message-deleted",
          payload: { messageId },
        });
        if (status !== "ok") setServerError("The message was deleted, but the other participant may need to refresh.");
      }
      await refresh(user.id);
      notify("Message deleted.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not delete this message.");
      throw error;
    }
  };

  const deleteCallHistoryEntry = async (callId: number) => {
    if (!user || !(await confirmDelete("This call record will be removed for both connected accounts. This cannot be undone."))) return;
    const { go, restore: undoRemoval } = await removeWithUndo(`[data-call-id="${callId}"]`, "Call deleted");
    if (!go) return;
    try {
      await api.deleteCall(callId, user.id);
      await refresh(user.id);
      notify("Call record deleted for both accounts.");
    } catch (error) {
      undoRemoval();
      notify(error instanceof Error ? error.message : "Could not delete this call record.");
    }
  };

  const clearCallHistory = async () => {
    if (!user || !(await confirmDelete("All call history shared with your connected accounts will be removed for both participants. Active calls will not be affected."))) return;
    const { go, restore: undoRemoval } = await removeWithUndo(".calls-page .call-row", "Call history cleared");
    if (!go) return;
    try {
      const result = await api.clearCallHistory(user.id);
      await refresh(user.id);
      notify(`${result.deletedCalls} call records deleted for both accounts.`);
    } catch (error) {
      undoRemoval();
      notify(error instanceof Error ? error.message : "Could not clear call history.");
    }
  };

  const publishUpdate = async (file: File | null, caption: string, audience: "all" | "close" = "all") => {
    if (!user) throw new Error("Sign in before sharing an update.");
    const media = file ? await uploadWithProgress(user.id, file) : null;
    try {
      await api.createUpdate(user.id, media?.id ?? null, caption, audience);
    } catch (error) {
      if (media) return cleanupUploadedMedia(user.id, [media.id], error);
      throw error;
    }
    await refresh(user.id);
  };

  const createNote = async (text: string) => {
    if (!user) throw new Error("Sign in before sharing a note.");
    await api.createNote(user.id, text);
    await refresh(user.id);
  };

  const deleteUpdate = async (updateId: string) => {
    if (!user) throw new Error("Sign in before deleting an update.");
    if (!(await confirmDelete("This update and its saved media will be permanently deleted."))) return false;
    const { go, restore } = await removeWithUndo(`[data-update-id="${updateId}"]`, "Update deleted");
    if (!go) return false;
    await api.deleteUpdate(updateId, user.id).catch((error: unknown) => { restore(); throw error; });
    await refresh(user.id);
    notify("Update deleted.");
    return true;
  };
  const viewUpdate = async (updateId: string) => {
    if (!user) throw new Error("Sign in before viewing an update.");
    await api.viewUpdate(updateId);
    await refresh(user.id);
  };

  const deleteNote = async (noteId: string) => {
    if (!user) throw new Error("Sign in before deleting a note.");
    if (!(await confirmDelete("This note will be permanently deleted."))) return;
    const { go, restore: undoRemoval } = await removeWithUndo(`[data-note-id="${noteId}"]`, "Note deleted");
    if (!go) return;
    try {
      await api.deleteNote(noteId, user.id);
      await refresh(user.id);
    } catch (error) {
      undoRemoval();
      throw error;
    }
    notify("Note deleted.");
  };

  const createFeedPost = async (kind: "post" | "reel", file: File | null, caption: string) => {
    if (!user) throw new Error("Sign in before sharing a post.");
    const media = file ? await uploadWithProgress(user.id, file) : null;
    try {
      await api.createFeedPost(user.id, kind, media?.id ?? null, caption);
    } catch (error) {
      if (media) return cleanupUploadedMedia(user.id, [media.id], error);
      throw error;
    }
    await refresh(user.id);
  };

  const shareFeedPost = async (postId: string, contactId: string) => {
    if (!user) throw new Error("Sign in before sharing a post.");
    if (!data?.chats.some((chat) => chat.id === contactId)) {
      throw new Error("Choose an accepted connection to share this post.");
    }
    await api.sendMessage(user.id, contactId, "", "feed", { postId });
    await refresh(user.id);
  };

  const feedAction = async (postId: string, action: "like" | "repost" | "save", active: boolean) => {
    if (!user) return;
    await api.feedAction(postId, user.id, action, active);
    await refresh(user.id);
  };

  const loadFeedComments = async (postId: string) => {
    if (!user) throw new Error("Sign in before viewing comments.");
    return (await api.getFeedComments(postId, user.id)).comments;
  };

  const addFeedComment = async (postId: string, text: string) => {
    if (!user) throw new Error("Sign in before commenting.");
    const comment = await api.addFeedComment(postId, user.id, text);
    await refresh(user.id);
    return comment;
  };

  const deleteFeedPost = async (postId: string) => {
    if (!user || !(await confirmDelete("This post or reel and its saved media will be permanently deleted."))) return;
    const { go, restore } = await removeWithUndo(`[data-post-id="${postId}"]`, "Post deleted");
    if (!go) return;
    try {
      await api.deleteFeedPost(postId, user.id).catch((error: unknown) => { restore(); throw error; });
      await refresh(user.id);
      notify("Post deleted.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not delete this post.");
    }
  };

  const updateFeedPost = async (postId: string, caption: string) => {
    if (!user) throw new Error("Sign in before editing a post.");
    await api.updateFeedPost(postId, user.id, caption);
    await refresh(user.id);
  };

  const toggleNotifications = async () => {
    if (!user) return;
    if (notificationsOn) {
      setNotificationsOn(false);
      localStorage.setItem(`inchat-notifications-${user.id}`, "false");
      return;
    }
    if (!("Notification" in window)) {
      notify("This browser does not support desktop notifications.");
      return;
    }
    const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (permission !== "granted") {
      notify("Allow browser notifications to turn this setting on.");
      return;
    }
    setNotificationsOn(true);
    localStorage.setItem(`inchat-notifications-${user.id}`, "true");
  };

  const toggleTheme = () => {
    if (!user) return;
    const next = !darkMode;
    setPrefs({ themeMode: next ? "dark" : "light" });
    setDarkMode(next);
    localStorage.setItem(`inchat-theme-${user.id}`, next ? "dark" : "light");
  };

  const revealTheme = (x: number, y: number) => revealThemeChange(() => flushSync(toggleTheme), x, y);

  const togglePresenceStatus = () => {
    if (!user) return;
    const next = !showPresenceStatus;
    setShowPresenceStatus(next);
    localStorage.setItem(presenceStatusStorageKey(user.id), String(next));
  };

  const toggleReelsAutoplay = () => {
    if (!user) return;
    const next = !reelsAutoplay;
    setReelsAutoplay(next);
    localStorage.setItem(`inchat-reels-autoplay-${user.id}`, String(next));
  };

  const toggleLoopReels = () => {
    if (!user) return;
    const next = !loopReels;
    setLoopReels(next);
    localStorage.setItem(`inchat-reels-loop-${user.id}`, String(next));
  };

  const clearStorage = async () => {
    if (isSupabaseChatMode) {
      notify("Storage cleanup is not enabled in hosted Supabase chat yet.");
      return;
    }
    const accountId = user?.id;
    if (!accountId) return;
    if (!(await confirmDelete("Your message and call history will be hidden from this account. Other participants keep their copies. Your outgoing live-location shares will stop."))) return;
    try {
      await api.clearStorage(accountId);
      await refresh(accountId);
      notify("Your message and call history were cleared. Connections were kept.", 5000);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not clear local storage.");
    }
  };

  const signOut = async () => {
    try {
      await stopLiveLocationShare();
    } catch (error) {
      notify(error instanceof Error ? error.message : "The live location share could not be stopped.");
    }
    try {
      await api.logout();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not clear the server sign-in session.");
      return;
    }
    try {
      const supabase = await loadSupabase();
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch (error) {
      notify(error instanceof Error ? `Could not sign out securely: ${error.message}` : "Could not sign out securely.");
      return;
    }
    localStorage.removeItem(userStorageKey);
    setUser(null);
    setProfileTargetId("");
    setProfileAvatarUrl("");
    setData(null);
    setSelectedId("");
    setPage("Chats");
  };

  const deleteAccount = async (confirmationEmail: string) => {
    if (!user) return;
    if (isSupabaseChatMode) {
      notify("Account deletion is managed in Supabase Auth for hosted chat.");
      return;
    }
    await api.deleteAccount(user.id, confirmationEmail);
    const supabase = await loadSupabase();
    const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
    if (signOutError) throw new Error(`Account data was deleted, but this session could not be cleared: ${signOutError.message}`);
    localStorage.removeItem(userStorageKey);
    localStorage.removeItem(`inchat-notifications-${user.id}`);
    localStorage.removeItem(`inchat-theme-${user.id}`);
    localStorage.removeItem(presenceStatusStorageKey(user.id));
    localStorage.removeItem(`inchat-reels-autoplay-${user.id}`);
    localStorage.removeItem(`inchat-reels-loop-${user.id}`);
    const active = liveLocationRef.current;
    if (active && active.watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(active.watchId);
    if (locationExpiryTimer.current !== null) window.clearTimeout(locationExpiryTimer.current);
    locationExpiryTimer.current = null;
    setActiveLocation(null);
    setUser(null);
    setProfileTargetId("");
    setProfileAvatarUrl("");
    setData(null);
    setSelectedId("");
    setPage("Chats");
  };

  const saveProfile = (fields: { name: string; username: string; pronouns: string; bio: string; avatarUrl: string }) => {
    setUser((current) => current ? { ...current, name: fields.name } : current);
    setProfileAvatarUrl(fields.avatarUrl);
    notify("Profile updated.");
  };

  if (!authReady) return <div className="app-shell loading-shell"><section className="loading-card" role="status">Checking your secure session…</section></div>;
  if (!user) return <div className="app-shell"><LoginPage onLogin={handleLogin} onResetPassword={resetPassword} passwordRecovery={passwordRecovery} onUpdatePassword={updatePassword} mfaPending={Boolean(mfaChallenge)} onVerifyMfa={verifyMfaLogin} onCancelMfa={cancelMfaLogin} error={serverError} /></div>;
  if (!data && !isInitialLoading) return <div className="app-shell loading-shell">
    <main className="loading-error-main">
      <section className="loading-error-card" role="alert">
        <strong>Could not load your account</strong>
        <p>{serverError || "Could not load local account data."}</p>
        <div className="loading-error-actions">
          <button className="primary-button" type="button" onClick={() => void retryInitialLoad()}>Retry connection</button>
          <button className="text-button" type="button" onClick={signOut}>Sign out</button>
        </div>
      </section>
    </main>
  </div>;
  if (!data) return <div className="app-shell loading-shell">
    <div className="app-shell is-authenticated is-chats-page loading-app-shell" aria-busy="true" aria-label="Loading INChat" role="status">
      <header className="topbar loading-topbar">
        <div className="topbar-inner"><div className="loading-brand"><span className="skeleton-block loading-brand-mark" /><span className="skeleton-block loading-brand-name" /></div><div className="loading-topbar-actions"><span className="skeleton-block loading-status" /><span className="skeleton-block loading-avatar" /></div></div>
      </header>
      <main className="main-content loading-main-content">
        <div className="loading-workspace">
          <aside className="loading-sidebar">
            <div className="loading-sidebar-heading"><span className="skeleton-block loading-heading" /><span className="skeleton-block loading-add-button" /></div>
            <span className="skeleton-block loading-search" />
            <span className="skeleton-block loading-section-label" />
            <div className="loading-chat-list">
              {Array.from({ length: 5 }, (_, index) => <div className="loading-chat-row" key={index}><span className="skeleton-block loading-chat-avatar" /><span className="loading-chat-copy"><span className="skeleton-block loading-chat-name" /><span className="skeleton-block loading-chat-preview" /></span></div>)}
            </div>
          </aside>
          <section className="loading-conversation">
            <div className="loading-conversation-header"><span className="skeleton-block loading-chat-avatar" /><span className="loading-chat-copy"><span className="skeleton-block loading-chat-name" /><span className="skeleton-block loading-chat-preview" /></span><span className="loading-header-actions"><span className="skeleton-block loading-icon-button" /><span className="skeleton-block loading-icon-button" /></span></div>
            <div className="loading-message-area"><span className="skeleton-block loading-message loading-message-left" /><span className="skeleton-block loading-message loading-message-left loading-message-short" /><span className="skeleton-block loading-message loading-message-right" /><span className="skeleton-block loading-message loading-message-right loading-message-medium" /><span className="skeleton-block loading-message loading-message-left loading-message-last" /></div>
            <div className="loading-composer"><span className="skeleton-block loading-composer-input" /><span className="skeleton-block loading-send-button" /></div>
          </section>
        </div>
      </main>
      <nav className="bottom-nav loading-bottom-nav" aria-hidden="true">{Array.from({ length: 5 }, (_, index) => <span className="loading-nav-item" key={index}><span className="skeleton-block loading-nav-icon" /><span className="skeleton-block loading-nav-label" /></span>)}</nav>
    </div>
  </div>;

  const profileDirectoryUser = data.directory.find((person) => person.id === profileTargetId);
  const profileChat = data.chats.find((chat) => chat.id === profileTargetId);
  const profilePost = data.feed.find((post) => post.authorId === profileTargetId);
  const profileUpdate = data.updates.find((update) => update.authorId === profileTargetId);
  const profileOwner: User = profileTargetId === user.id ? user : {
    id: profileTargetId,
    name: profileDirectoryUser?.name ?? profileChat?.name ?? profilePost?.authorName ?? profileUpdate?.authorName ?? "INChat member",
    email: profileDirectoryUser?.email ?? profileChat?.email ?? `member-${profileTargetId.slice(0, 8)}@inchat.local`,
    createdAt: "",
  };
  const isOwnProfile = profileOwner.id === user.id;
  const profileUpdates = data.updates.filter((update) => update.authorId === profileOwner.id);

  return <div className={`app-shell is-authenticated${darkMode || page === "Reels" ? " theme-dark" : ""}${page === "Chats" ? " is-chats-page" : ""}${page === "Reels" ? " is-reels-page" : ""}${page === "Chats" && mobileChatOpen ? " is-mobile-chat" : ""}`}>
    {page === "Chats" && <Topbar onHome={() => openPage("Chats")} onProfile={() => openProfile(user.id)} userName={user.name} avatarUrl={profileAvatarUrl} unreadCount={unreadMessageCount} darkMode={darkMode} onToggleTheme={revealTheme} />}
    {serverError && <div className="connection-banner" role="alert">{serverError}</div>}
    {undoToast && <div className="undo-delete-bar is-floating" role="status"><span>{undoToast.label}</span><button type="button" onClick={undoToast.undo}>Undo <small>{undoToast.left}s</small></button></div>}
    {upload && <div className="upload-progress-pill" role="status" aria-live="polite">
      <span className="upload-progress-ring" style={{ "--upload": `${Math.round(upload.fraction * 100)}%` } as CSSProperties} />
      <span className="upload-progress-copy"><strong>{upload.total > 1 ? `Sending ${upload.index + 1} of ${upload.total}` : "Uploading"}</strong><small>{upload.name}</small></span>
      <b>{Math.round(upload.fraction * 100)}%</b>
    </div>}
    {liveLocation && <div className="live-location-bar" role="status"><Icon name="location" size={17} /><span>{liveLocation.senderId === user.id ? <>Sharing live location with <strong>{liveLocation.contactName}</strong></> : <><strong>{liveLocation.contactName}</strong> is sharing live location with you</>} until {new Date(liveLocation.expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>{liveLocation.senderId === user.id && <button type="button" onClick={() => void stopLiveLocationShare().then(() => notify("Live location sharing stopped.")).catch((error: unknown) => notify(error instanceof Error ? error.message : "Could not stop live location sharing."))}>Stop sharing</button>}</div>}
    <main ref={mainRef} key={page} className={`main-content${slideFrom ? ` slide-from-${slideFrom}` : ""}`} onAnimationEnd={(event) => { if (event.target === event.currentTarget) setSlideFrom(""); }} onTouchStart={startPageSwipe} onTouchMove={movePageSwipe} onTouchEnd={finishPageSwipe} onTouchCancel={() => { pageSwipeStart.current = null; resetSwipe(true); }}>
      <Suspense fallback={<div className="page-skeleton" aria-busy="true" aria-label="Loading"><span /><span /><span /><span /></div>}>
      {page === "Chats" && (showNewMessage
        ? <NewMessageModal directory={data.directory} incomingRequests={data.incomingRequests} search={newMessageSearch} setSearch={setNewMessageSearch} onClose={() => { setShowNewMessage(false); setNewMessageSearch(""); }} onChoose={openConnection} onRequest={sendConnectionRequest} onAccept={acceptConnectionRequest} onDecline={declineConnectionRequest} onOpenProfile={openProfile} />
        : <ChatsPage user={user} chats={filteredChats} calls={data.calls} selectedChat={selectedChat} selectedId={selectedId} search={search} setSearch={setSearch} draft={draft} setDraft={setDraft} mobileOpen={mobileChatOpen} pendingRequestCount={data.incomingRequests.length} chatTheme={selectedChatTheme} showPresenceStatus={showPresenceStatus} typingUserIds={typingUserIds} onTypingChange={emitTyping} onCall={(contactId, kind) => startCall(contactId, kind)} onSelect={selectChat} onBack={() => setMobileChatOpen(false)} onNewMessage={() => { setNewMessageSearch(""); setShowNewMessage(true); }} allChats={data.chats} listActions={{ darkMode, stories: data.updates, onToggleTheme: revealTheme, onOpenContacts: () => openPage("Contacts"), onOpenCalls: () => openPage("Calls"), onOpenUpdates: () => openPage("Updates") }} onDeleteMessage={deleteMessage} onLoadOlderMessages={loadOlderMessages} onRefreshChat={refreshChat} onSend={sendMessage} onPollVote={(pollId, optionId) => void votePoll(pollId, optionId).catch((error: unknown) => notify(error instanceof Error ? error.message : "Could not vote in this poll."))} onEventRsvp={(eventId, response) => void rsvpEvent(eventId, response).catch((error: unknown) => notify(error instanceof Error ? error.message : "Could not update your event response."))} onShareFiles={sendFiles} onShareLocation={shareLocation} onCreatePoll={createPoll} onCreateEvent={createEvent} onShareContact={shareContact} onThemeChange={(theme) => changeChatTheme(theme)} onSearchExplore={openSearchResults} onOpenProfile={openProfile} />)}
      {page === "Contacts" && <ContactsPage contacts={data.chats} showPresenceStatus={showPresenceStatus} onOpenChat={(chat) => { openPage("Chats"); chooseNewMessage(chat); }} onOpenCalls={() => openPage("Calls")} onAdd={() => { openPage("Chats"); setNewMessageSearch(""); setShowNewMessage(true); }} onCreateGroup={(name, members) => { api.createGroup(user.id, name, members).then(async ({ id }) => { await refresh(user.id); openPage("Chats"); setSelectedId(id); setMobileChatOpen(true); }).catch(() => notify("The group could not be created.")); }} notify={notify} onOpenProfile={openProfile} />}
      {page === "Updates" && <UpdatesPage user={user} updates={data.updates} notes={data.notes} onAddUpdate={publishUpdate} onViewUpdate={viewUpdate} onCreateNote={createNote} onDeleteUpdate={deleteUpdate} onDeleteNote={deleteNote} notify={notify} onOpenProfile={openProfile} />}
      {page === "Explore" && <ExplorePage userId={user.id} people={data.directory} feed={data.feed} initialQuery={exploreQuery} onConnect={sendConnectionRequest} onOpenPost={openProfilePost} onOpenProfile={openProfile} />}
      {page === "Reels" && <ReelsPage feed={data.feed} chats={data.chats} userId={user.id} autoplayReels={reelsAutoplay} loopReels={loopReels} initialMode={reelsEntry.mode} initialPostId={reelsEntry.postId} onCreatePost={createFeedPost} onUpdatePost={updateFeedPost} onShare={shareFeedPost} onLike={(postId, active) => feedAction(postId, "like", active)} onSave={(postId, active) => feedAction(postId, "save", active)} onRepost={(postId, active) => feedAction(postId, "repost", active)} onComment={addFeedComment} onLoadComments={loadFeedComments} onConnect={sendConnectionRequest} onDeletePost={deleteFeedPost} onOpenProfile={openProfile} notify={notify} />}
      {page === "Calls" && <CallsPage calls={data.calls} onCall={(contactId, kind) => void startCall(contactId, kind)} onDeleteCall={(callId) => void deleteCallHistoryEntry(callId)} onClearCallHistory={() => void clearCallHistory()} onOpenProfile={openProfile} />}
      {page === "Profile" && <ProfilePage key={profileOwner.id} viewerId={user.id} user={profileOwner} isOwnProfile={isOwnProfile} connectionStatus={isOwnProfile ? "self" : profileDirectoryUser?.status ?? "available"} connections={isOwnProfile ? data.chats.length : 0} connectionsList={isOwnProfile ? data.directory.filter((person) => person.status === "connected") : []} followingIds={data.following.filter((relation) => relation.status === "accepted").map((relation) => relation.followeeId)} feed={data.feed} updates={profileUpdates} updateCount={profileUpdates.length} directory={data.directory} onOpenProfile={openProfile} onGoBack={returnFromProfile} onOpenPost={(post) => openProfilePost(post.id, post.kind)} onOpenSettings={() => openPage("Settings")} onConnect={(personId) => void sendConnectionRequest(personId)} onToggleFollow={toggleProfileFollow} onCreatePost={() => openPage("Reels")} onDeletePost={(postId) => void deleteFeedPost(postId)} onDeleteUpdate={(updateId) => void deleteUpdate(updateId).catch((error: unknown) => notify(error instanceof Error ? error.message : "Could not delete this update."))} onSaveProfile={saveProfile} />}
      {page === "Settings" && <SettingsPage key={tabResetKey} user={user} avatarUrl={profileAvatarUrl} storage={data.storage} notificationsOn={notificationsOn} darkMode={darkMode} showPresenceStatus={showPresenceStatus} reelsAutoplay={reelsAutoplay} loopReels={loopReels} onToggleNotifications={() => void toggleNotifications()} onThemeMode={(mode) => {
        setPrefs({ themeMode: mode });
        if (mode === "system" || mode === "schedule") return;
        setDarkMode(mode === "dark");
        localStorage.setItem(`inchat-theme-${user.id}`, mode);
      }} onRenamed={(renamed) => { localStorage.setItem(userStorageKey, JSON.stringify(renamed)); setUser(renamed); }} onTogglePresenceStatus={togglePresenceStatus} onToggleReelsAutoplay={toggleReelsAutoplay} onToggleLoopReels={toggleLoopReels} onClearStorage={() => void clearStorage()} onSignOut={signOut} onOpenProfile={() => openProfile(user.id)} onDeleteAccount={deleteAccount} chats={data.chats} onToggleTheme={revealTheme} onChanged={() => void refreshCurrentUser()} />}
      </Suspense>
    </main>
    {callSession.activeCall && <CallOverlay
      peerOnline={Boolean(data.chats.find((chat) => chat.id === callSession.activeCall?.peerId)?.online)}
      call={callSession.activeCall}
      presenceHidden={Boolean(data.chats.find((chat) => chat.id === callSession.activeCall?.peerId)?.presenceHidden)}
      cameraFacing={callSession.cameraFacing}
      localStream={callSession.localStream}
      remoteStream={callSession.remoteStream}
      muted={callSession.muted}
      cameraEnabled={callSession.cameraEnabled}
      cameraSwitchSupported={callSession.cameraSwitchSupported}
      noiseSuppression={callSession.noiseSuppression}
      audioTouchUp={callSession.audioTouchUp}
      audioSettingsSupport={callSession.audioSettingsSupport}
      error={callSession.callError}
      onAccept={callSession.acceptCall}
      onFinish={() => callSession.finishCall()}
      onToggleMicrophone={callSession.toggleMicrophone}
      onToggleCamera={callSession.toggleCamera}
      onToggleCameraFacing={callSession.toggleCameraFacing}
      onToggleNoiseSuppression={callSession.toggleNoiseSuppression}
      onToggleAudioTouchUp={callSession.toggleAudioTouchUp}
      onError={notify}
    />}
    <BottomNav page={page} onNavigate={(nextPage) => nextPage === "Profile" ? openProfile(user.id) : openPage(nextPage)} supabaseChatMode={isSupabaseChatMode} unreadCount={badgeCount ? unreadMessageCount : 0} />
    {deleteConfirmation && <div className="delete-confirm-backdrop" onClick={() => resolveDeleteConfirmation(false)} onKeyDown={(event) => {
      if (event.key === "Escape") resolveDeleteConfirmation(false);
    }}>
      <section className="delete-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-confirm-title" aria-describedby="delete-confirm-message" onClick={(event) => event.stopPropagation()}>
        <span className="delete-confirm-icon"><Icon name="delete" size={20} /></span>
        <h2 id="delete-confirm-title">{deleteConfirmation.title}</h2>
        <p id="delete-confirm-message">{deleteConfirmation.message}</p>
        <div className="delete-confirm-actions">
          <button type="button" className="delete-confirm-cancel" onClick={() => resolveDeleteConfirmation(false)}>Cancel</button>
          <button type="button" className="delete-confirm-accept" onClick={() => resolveDeleteConfirmation(true)}>Delete</button>
        </div>
      </section>
    </div>}
    {toast && <div className="toast" role="status"><span className="toast-check"><Icon name="check" size={15} /></span>{toast}</div>}
  </div>;
}

export default App;
