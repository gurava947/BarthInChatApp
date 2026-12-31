import { Suspense, lazy, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, FormEvent, TouchEvent } from "react";
import { flushSync } from "react-dom";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { BottomNav } from "./components/Layout";
import { saveNewPassword } from "./services/password";
import { nameFrom, readLinkProblem, sendPhoneCode, signInWith, verifyPhoneCode } from "./services/auth";
import { HomePage } from "./components/Pages/HomePage";
import { Shortcuts } from "./components/Layout/Shortcuts";
import { SocialProvider, type CreateMode, type FollowState, type Social } from "./components/Social/context";
import { PostSheets } from "./components/Social/PostSheets";
import type { CreateOptions } from "./components/Pages/CreatePage";
import type { PostsView } from "./components/Pages/PostsPage";
import type { Section as SettingsSection } from "./components/Pages/SettingsPage";
import { takeInviter } from "./utils/invite";
import { cleanUsername } from "./utils/username";
// Pages other than Home and Chats load on first visit, so the app opens faster.
// The chat screens are the biggest part of the app; Home is what opens first, so they come a moment later.
import { loadParts, page as lazyPage, part } from "./utils/part";
const ChatsPage = lazyPage(() => import("./components/Chats/ChatsPage").then((module) => module.ChatsPage));
const NewMessageModal = lazyPage(() => import("./components/Chats/NewMessageModal").then((module) => module.NewMessageModal));
const CallsPage = lazyPage(() => import("./components/Pages/CallsPage").then((module) => module.CallsPage));
const ContactsPage = lazyPage(() => import("./components/Pages/ContactsPage").then((module) => module.ContactsPage));
const ExplorePage = lazyPage(() => import("./components/Pages/ExplorePage").then((module) => module.ExplorePage));
const ProfilePage = lazyPage(() => import("./components/Pages/ProfilePage").then((module) => module.ProfilePage));
const ReelsPage = lazyPage(() => import("./components/Pages/ReelsPage").then((module) => module.ReelsPage));
const SettingsPage = lazyPage(() => import("./components/Pages/SettingsPage").then((module) => module.SettingsPage));
const NotificationsPage = lazyPage(() => import("./components/Pages/NotificationsPage").then((module) => module.NotificationsPage));
const PostsPage = lazyPage(() => import("./components/Pages/PostsPage").then((module) => module.PostsPage));
const HistoryPage = lazyPage(() => import("./components/Pages/HistoryPage").then((module) => module.HistoryPage));
const CreatePage = lazyPage(() => import("./components/Pages/CreatePage").then((module) => module.CreatePage));
const CallOverlay = part(() => import("./components/Pages/CallOverlay").then((module) => module.CallOverlay));
const LinkSheet = part(() => import("./components/Pages/Devices").then((module) => module.LinkSheet));
const NewSignIn = part(() => import("./components/Pages/Devices").then((module) => module.NewSignIn));
const ThemeOffer = part(() => import("./components/Pages/ThemePanel").then((module) => module.ThemeOffer));
const StoryViewer = part(() => import("./components/Social/StoryViewer").then((module) => module.StoryViewer));
const ApprovalDesk = part(() => import("./components/Chats/SealedSheets").then((module) => module.ApprovalDesk));
const FolderInviteSheet = part(() => import("./components/Pages/FolderLink").then((module) => module.FolderInviteSheet));
const loadLogin = () => import("./components/Pages/LoginPage").then((module) => ({ default: module.LoginPage }));
const LoginPage = lazy(loadLogin);
// Warm the other pages in the background once the app is idle, so opening one stays instant. The sign-in page is for
// signing out while there is no connection.
const preloadPages = () => {
  void loadParts();
  void loadLogin().catch(() => undefined);
};
import { Icon } from "./components/Icon";
import { api, canSend, coreKeys, isSupabaseChatMode, mergeBootstrap, scopeOfEvent, socialKeys } from "./services/api";
import type { BootstrapScope } from "./services/api";
import { openLive, type LiveConnection } from "./services/live";
import { keepTrying } from "./utils/keepTrying";
import { alertAllowed, buzz, getPrefs, keepSoundReady, playMessageSound, revealThemeChange, setPrefs, usePrefs, type NotificationKind } from "./utils/prefs";
import { animateRemoval } from "./utils/animateRemoval";
import { historyAt } from "./utils/history";
import { kindWords } from "./utils/kindWords";
import { withRing, type Ring } from "./utils/progress";
import { keepMine } from "./utils/speed";
import { bringBack, isGone, markGone, withoutGone, type GoneKind } from "./utils/gone";
import { dueNow } from "./utils/expiry";
import { shortText } from "./utils/shortText";
import { groupsOn } from "./utils/groupsOn";
import { ProgressHost } from "./components/ProgressRing";
import { slideScreen } from "./utils/screens";
import { closeTopLayer } from "./utils/layers";
import { ConfirmSheet, DeleteCallSheet } from "./components/Chats/Dialogs";
import { LockScreen } from "./components/Security/Passcode";
import { isLocked, keepOpenWhile, removePasscode, useLock } from "./utils/lock";
import { chatKey, dropLocks, hides, isLockedPage, isShut, locksFor, pageKey, useLocks } from "./utils/locks";
import { LockGate } from "./components/Security/Locks";
import { supabaseChatTopic } from "./services/chatBackend";
import { useCallSession } from "./hooks/useCallSession";
import { defaultChatTheme } from "./data/chatThemes";
import { isThemeId, type ThemeId } from "./theme/themes";
import { openOutbox, sendFiles, sendText, shownUpTo, useOutbox, withOutbox } from "./utils/outbox";
import { ShareIntoSheet, takeShared, type Shared } from "./components/Chats/ShareInto";
import { Logo } from "./components/Brand/Logo";
import { setFaces } from "./utils/faces";
import { closeChatNotices, onAndroid, showNotice, takeReply, turnOffPush, turnOnPush } from "./utils/push";
import { alertPlan } from "./utils/messageAlert";
import { AskForAlerts, GetTheApp, MessageBanner, type Banner } from "./components/Layout/MessageAlerts";
import { ApiError, OfflineError, forgetSignIn, linkedKey, secondStepEvent, setLinkedKey, signedOutEvent, stoppedEvent } from "./services/api";
import { nameColors, prefsSource, pullPrefs, setPrefsAccount, type DeleteAnimation } from "./utils/prefs";
import { clockTime } from "./utils/listTime";
import { checkRing } from "./utils/ringHere";
import { ringFor } from "./utils/callSounds";
import { armStartup, openStartup } from "./services/startup";
import { markLanguage, t, tellsOfProblem } from "./i18n";
import { withPresence } from "./utils/presence";
import { sealingNow, wipeAccount } from "./services/sealing";
import { applyMediaLimit, forgetMedia } from "./utils/mediaCache";
import { forgetKept } from "./services/keptChats";
import { useCover } from "./utils/playing";
import { comeBackTo } from "./utils/chatPlace";
import { ringsNow, type RingChoice } from "./utils/ring";
import { markStarted } from "./utils/speedLog";
import { follow, isFlick, paceOf, settleTime } from "./utils/fling";
import { afterSignOut, cancelAdd, rememberAccount, waitingAccounts } from "./services/accounts";
import { getDraft, setDraftText, setDraftsAccount } from "./utils/drafts";
import { loadStickers, setStickersAccount } from "./services/stickers";
import type { Credential } from "./services/passkey";
import { undoQueue, type Waiting } from "./utils/undoQueue";
import type { BootstrapData, CallEntry, Chat, ChatTheme, DirectoryUser, EventDraft, FeedPost, Message, MessageKind, MessagePayloadInput, Page, ProfileFields, User } from "./types";
import { loadExtras } from "./services/extras";

const userStorageKey = "inchat-local-user";
// Nobody is signed in: the sign-in page is what comes next.
try { if (!localStorage.getItem(userStorageKey)) void loadLogin().catch(() => undefined); } catch { /* it loads when it is shown */ }
/** Settings earlier versions kept on the device under their own names. */
function adoptOldSettings(userId: string) {
  for (const [name, key] of [["show-presence", "showPresence"], ["reels-autoplay", "reelsAutoplay"], ["reels-loop", "loopReels"]] as const) {
    const old = `inchat-${name}-${userId}`;
    if (localStorage.getItem(old) === "false") setPrefs({ [key]: false });
    localStorage.removeItem(old);
  }
}
function fileFromDataUrl(url: string, name: string) {
  const [head, body] = url.split(",");
  const type = /data:([^;]+)/.exec(head)?.[1] ?? "image/jpeg";
  return new File([Uint8Array.from(atob(body), (letter) => letter.charCodeAt(0))], name, { type });
}
/** In an open chat a toast goes above the message box and what is stacked on it, such as the scheduled messages bar. */
function aboveTheComposer(toast: HTMLElement | null) {
  const foot = document.querySelector(".composer-wrap")?.getBoundingClientRect();
  if (toast && foot?.height) toast.style.bottom = `${Math.round(window.innerHeight - foot.top) + 8}px`;
}
/** The profile an earlier version kept only on this device. */
function localProfile(userId: string) {
  try { return JSON.parse(localStorage.getItem(`inchat-profile-${userId}`) ?? "null") as Partial<ProfileFields> | null; } catch { return null; }
}
/** The account this device last signed in to, kept so that INChat opens without a connection. */
function keptUser(): User | null {
  try {
    const user = JSON.parse(localStorage.getItem(userStorageKey) ?? "null") as User | null;
    return user?.id ? user : null;
  } catch { return null; }
}
/** Not a refusal: no connection, a server between two versions, or a part of the app that could not be fetched. */
const unreachable = (error: unknown) => !navigator.onLine || error instanceof OfflineError
  || error instanceof ApiError && [502, 503, 504].includes(error.status)
  || error instanceof Error && (error.name === "AuthRetryableFetchError" || /dynamically imported module|module script failed/i.test(error.message));
const loadSupabase = async () => (await import("./services/supabase")).supabase;
/**
 * True when a sign-in may be kept on this device or is on its way in the address. Without one there is no session for the
 * sign-in library to find, so the sign-in page opens without waiting for that library (about 57 KB).
 */
const mayBeSignedIn = () => {
  try {
    return Boolean(linkedKey()) || Object.keys(localStorage).some((key) => /^sb-.+-auth-token(-code-verifier)?$/.test(key))
      || /access_token|refresh_token|error_description|[?&#]code=|type=recovery/.test(window.location.href);
  } catch { return true; }
};
/** Ends the sign-in kept on this device, also while there is no connection. */
async function clearSession() {
  forgetSignIn();
  void forgetMedia();
  void forgetKept();
  localStorage.removeItem(userStorageKey);
  const failed = await loadSupabase().then((supabase) => supabase.auth.signOut({ scope: "local" })).then(({ error }) => Boolean(error), () => true);
  if (failed) for (const key of Object.keys(localStorage)) if (/^sb-.+-auth-token/.test(key)) localStorage.removeItem(key);
}
type ActiveLocationShare = { id: string; contactId: string; contactName: string; senderId: string; expiresAt: string; watchId: number | null };
/** Somewhere the person was, so Back can return there. */
type Place = { page: Page; profileId: string; selectedId: string; /** On a phone: the chat itself was open, not the list. */ chatOpen: boolean; reelId: string | null; posts: PostsView | null; section: SettingsSection | null };
const startPage: Page = isSupabaseChatMode ? "Chats" : "Home";
/** Pages in the bottom bar; every other page opens on top of one of these. */
const rootPages: Page[] = isSupabaseChatMode ? ["Chats", "Settings"] : ["Home", "Reels", "Chats", "Explore", "Profile"];
const alertText: Record<string, [NotificationKind, string]> = { "feed:like": ["likes", "liked your post."], "feed:comment": ["comments", "commented on your post."], "feed:repost": ["reposts", "reposted your post."], "feed:mention": ["comments", "mentioned you."] };
/** Posts put in their place, newest first; one that is there already stays as it is. */
const addPosts = (feed: FeedPost[], more: FeedPost[]) => {
  const have = new Set(feed.map((post) => post.id));
  return [...feed, ...more.filter((post) => !have.has(post.id))].sort((one, two) => two.createdAt.localeCompare(one.createdAt) || two.id.localeCompare(one.id));
};
const seenKey = (userId: string) => `inchat-notif-seen-${userId}`;

function currentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
  });
}

function locationError(error: unknown) {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "number") {
    if (error.code === 1) return new Error(t("Allow location permission in your browser to share your location."));
    if (error.code === 2) return new Error(t("Your current location is unavailable."));
    if (error.code === 3) return new Error(t("The browser timed out while finding your location."));
  }
  return error instanceof Error ? error : new Error(t("Could not read your location."));
}

function storedUsername(user: User) {
  const fallback = cleanUsername(user.name);
  try {
    const profile = JSON.parse(localStorage.getItem(`inchat-profile-${user.id}`) ?? "null") as { username?: string } | null;
    return cleanUsername(profile?.username ?? "") || fallback;
  } catch {
    return fallback;
  }
}

function storedProfileAvatar(userId: string) {
  try {
    const profile = JSON.parse(localStorage.getItem(`inchat-profile-${userId}`) ?? "null") as { avatarUrl?: unknown } | null;
    return typeof profile?.avatarUrl === "string" ? profile.avatarUrl : "";
  } catch {
    return "";
  }
}

/** One tap on like, save or repost, and when the server had it. */
type FeedTap = { postId: string; action: "like" | "repost" | "save"; on: boolean; sent: Promise<unknown>; doneAt: number };

function withTap(feed: FeedPost[], { postId, action, on }: Pick<FeedTap, "postId" | "action" | "on">) {
  const step = on ? 1 : -1;
  return feed.map((post) => {
    if (post.id !== postId) return post;
    if (action === "save") return { ...post, saved: on };
    if (action === "like") return post.liked === on ? post : { ...post, liked: on, likeCount: Math.max(0, post.likeCount + step) };
    return post.reposted === on ? post : { ...post, reposted: on, repostCount: Math.max(0, post.repostCount + step) };
  });
}

/** Said by an emailed link, Google or Microsoft when the app was opened; read once, as reading clears it. */
const linkProblem = readLinkProblem();

/** How many messages of each chat are read again when a new one arrives; the page keeps the ones before them. */
const recentMessages = 20;
/** The directory by id, made once for each list the server sends. */
const directories = new WeakMap<DirectoryUser[], Map<string, DirectoryUser>>();
function peopleOf(directory: DirectoryUser[]) {
  let people = directories.get(directory);
  if (!people) directories.set(directory, people = new Map(directory.map((person) => [person.id, person])));
  return people;
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  // Known before anything of the account is drawn: what is locked must not show for a moment.
  locksFor(user?.id ?? "");
  useLocks();
  const [profileAvatarUrl, setProfileAvatarUrl] = useState("");
  const [authReady, setAuthReady] = useState(false);
  const [mfaChallenge, setMfaChallenge] = useState<{ factorId: string; challengeId: string } | null>(null);
  const [passwordRecovery, setPasswordRecovery] = useState(() => window.location.hash.includes("type=recovery"));
  const [page, setPage] = useState<Page>(startPage);
  const [profileTargetId, setProfileTargetId] = useState("");
  const [trail, setTrail] = useState<Place[]>([]);
  const [reelId, setReelId] = useState<string | null>(null);
  const [postsView, setPostsView] = useState<PostsView | null>(null);
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null);
  const [storyAuthor, setStoryAuthor] = useState<string | null>(null);
  const [shared, setShared] = useState<Shared | null>(null);
  const [folderCode, setFolderCode] = useState("");
  const [creating, setCreating] = useState<{ mode: CreateMode; options?: CreateOptions } | null>(null);
  const [hasNews, setHasNews] = useState(false);
  const scrollMemory = useRef(new Map<string, number>());
  const acceptedFollows = useRef<Set<string>>(new Set());
  const checkNewsRef = useRef<() => void>(() => undefined);
  /** Chats this device has just marked as read, and when: the server's note about that read changes nothing here. */
  const ownReads = useRef(new Map<string, number>());
  const goBackRef = useRef<() => boolean>(() => false);
  const swipedBackAt = useRef(0);
  const linkOpened = useRef(false);
  const [exploreQuery, setExploreQuery] = useState("");
  const [showNewMessage, setShowNewMessage] = useState(false);
  const [newMessageSearch, setNewMessageSearch] = useState("");
  const [toast, setToast] = useState("");
  const [deleteConfirmation, setDeleteConfirmation] = useState<{ title: string; message: string; action?: string } | null>(null);
  /** Why the sign-in page is shown. What goes wrong behind the screens of the app is not told: it is tried again. */
  const [signInProblem, setSignInProblem] = useState(linkProblem);
  const [data, setData] = useState<BootstrapData | null>(null);
  /** For what listens for long and must see the newest. */
  const dataRef = useRef(data);
  dataRef.current = data;
  const [isInitialLoading, setIsInitialLoading] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const setDraft = (value: string | ((current: string) => string), chatId = selectedId) => setDraftText(chatId, typeof value === "function" ? value(getDraft(chatId)) : value);
  const [notificationsOn, setNotificationsOn] = useState(false);
  // The live connection reads it from here: turning notifications on or off must not reconnect and read everything again.
  const notificationsRef = useRef(notificationsOn);
  notificationsRef.current = notificationsOn;
  const [darkMode, setDarkMode] = useState(false);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [typingUserIds, setTypingUserIds] = useState<Set<string>>(() => new Set());
  const liveRef = useRef<LiveConnection | null>(null);
  const chatChannelRef = useRef<RealtimeChannel | null>(null);
  const typingExpiryTimersRef = useRef(new Map<string, number>());
  const toastTimerRef = useRef<number | null>(null);
  const deleteConfirmationResolverRef = useRef<((confirmed: boolean) => void) | null>(null);
  const pageSwipeStart = useRef<{ x: number; y: number; axis: "" | "x" | "y"; back: boolean; rightOnly: boolean; at: number; points: { at: number; place: number }[] } | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const [slideFrom, setSlideFrom] = useState<"" | "left" | "right">("");
  /** The tab that was tapped, while its page is still being drawn. */
  const [goingTo, setGoingTo] = useState<Page | null>(null);
  const activeModalRef = useRef<HTMLElement | null>(null);
  const modalReturnFocusRef = useRef<HTMLElement | null>(null);
  const [liveLocation, setLiveLocation] = useState<ActiveLocationShare | null>(null);
  const liveLocationRef = useRef<ActiveLocationShare | null>(null);
  const locationExpiryTimer = useRef<number | null>(null);
  const lastLocationUpdate = useRef(0);
  const { themeMode, badgeCount, callSound, reelsAutoplay, loopReels, showPresence: showPresenceStatus, language } = usePrefs();
  useEffect(() => markLanguage(language), [language]);
  const { mediaCacheMB } = usePrefs();
  useEffect(() => { void applyMediaLimit(mediaCacheMB).catch(() => undefined); }, [mediaCacheMB]);
  useEffect(() => { if (themeMode === "dark" || themeMode === "light") setDarkMode(themeMode === "dark"); }, [themeMode, user?.id]);
  /** This device is told about messages by the server even while the page is hidden. */
  const pushOn = useRef(false);
  useEffect(keepSoundReady, []);
  /** The new message shown at the top while another page is open. */
  const [banner, setBanner] = useState<Banner | null>(null);
  const lastTone = useRef(0);
  /** The conversation on screen, if any. */
  const openChatId = useRef("");
  const [secondStep, setSecondStep] = useState(false);
  /** Which of the account's signed-in devices this one is. */
  const deviceId = useRef("");
  const [newDevice, setNewDevice] = useState<{ id: string; name: string; place: string } | null>(null);
  const [linking, setLinking] = useState("");
  const groupChatIds = useRef<Set<string>>(new Set());
  const chatNames = useRef<Map<string, string>>(new Map());
  const mutedChatIds = useRef<Set<string>>(new Set());
  mutedChatIds.current = new Set(data?.chats.filter((chat) => chat.muted).map((chat) => chat.id));
  useEffect(() => { if (user?.id) loadExtras(user.id); }, [user?.id]);
  useEffect(() => {
    if (!data) return;
    const idle = (window as Window & { requestIdleCallback?: (callback: () => void) => number }).requestIdleCallback;
    if (idle) idle(preloadPages); else window.setTimeout(preloadPages, 1500);
  }, [Boolean(data)]); // eslint-disable-line react-hooks/exhaustive-deps
  // The "IN" splash in index.html stays until we know what to show: sign-in, or the loaded app.
  useEffect(() => { if (authReady && (!user || data)) { (window as Window & { __hideSplash?: () => void }).__hideSplash?.(); markStarted(); } }, [authReady, user, data]);
  useEffect(() => {
    if (themeMode !== "system" && (user || themeMode)) return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => setDarkMode(query.matches);
    follow();
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, [themeMode, user]);
  chatNames.current = new Map(data?.chats.map((chat) => [chat.id, chat.name]));
  groupChatIds.current = new Set(data?.chats.filter((chat) => chat.group?.kind === "group").map((chat) => chat.id));
  useEffect(() => {
    if (themeMode !== "schedule") return;
    const follow = () => {
      const hour = new Date().getHours();
      setDarkMode(hour >= 19 || hour < 7);
    };
    follow();
    const timer = window.setInterval(follow, 60_000);
    return () => window.clearInterval(timer);
  }, [themeMode, user]);
  useEffect(() => {
    const isDark = darkMode || Boolean(user) && page === "Reels";
    document.documentElement.classList.toggle("theme-dark", isDark);
    document.body.classList.toggle("theme-dark", isDark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", page === "Reels" && user ? "#000000" : isDark ? "#0c1014" : "#ffffff");
  }, [darkMode, page, user]);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;
    // Signed out: the library comes once the sign-in page is up.
    const idle = (window as Window & { requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number }).requestIdleCallback;
    const library = mayBeSignedIn() ? loadSupabase() : new Promise<void>((resolve) => idle ? idle(() => resolve(), { timeout: 3000 }) : window.setTimeout(resolve, 1500)).then(loadSupabase);
    void library.then((supabase) => {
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
        setSignInProblem(error instanceof OfflineError ? error.message : t("Sign-in could not start. Check your connection and reload."));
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
    // Sheets lie over the page, so nothing has to scroll for the focus. Without the scroll the browser does not lay
    // the page out again in the middle of opening one.
    const focusFirst = (modal: HTMLElement) => {
      const target = modal.querySelector<HTMLElement>(`[autofocus], ${focusableSelector}`);
      if (target) target.focus({ preventScroll: true });
      else {
        modal.setAttribute("tabindex", "-1");
        modal.focus({ preventScroll: true });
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
        if (previousFocus && nextModal.contains(previousFocus)) previousFocus.focus({ preventScroll: true });
        else if (!nextModal.contains(document.activeElement)) focusFirst(nextModal);
        return;
      }

      activeModalRef.current = null;
      const returnTarget = currentModal ? focusReturnByModal.get(currentModal) : modalReturnFocusRef.current;
      const fallbackTarget = modalReturnFocusRef.current;
      modalReturnFocusRef.current = null;
      if (returnTarget?.isConnected) returnTarget.focus({ preventScroll: true });
      else if (fallbackTarget?.isConnected) fallbackTarget.focus({ preventScroll: true });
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
    setToast(shortText(message));
    toastTimerRef.current = window.setTimeout(() => {
      setToast("");
      toastTimerRef.current = null;
    }, durationMs);
  }, []);
  useEffect(() => () => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
  }, []);

  const [callToRemove, setCallToRemove] = useState<CallEntry | null>(null);
  const [undoToasts, setUndoToasts] = useState<Waiting<{ label: string }>[]>([]);
  const [queueUndo] = useState(() => undoQueue<{ label: string }>(setUndoToasts));
  /** Waits for the undo time from Settings › Chat settings. Resolves true when the person taps Undo. */
  const waitForUndo = (label: string) => queueUndo({ label }, getPrefs().deleteUndoSeconds);
  /** Removes rows with the same particle effect as chat messages, honouring the undo time. Resolves false when undone. */
  const removeWithUndo = async (selector: string, label: string) => {
    const restore = await animateRemoval(selector);
    if (await waitForUndo(label)) { restore(); return { go: false, restore }; }
    return { go: true, restore };
  };
  /**
   * The animation is all a person sees of a delete. The item leaves the page's data at once, the server is told behind the
   * scenes, and only a refusal shows: the item comes back with a short note.
   */
  const dropNow = (kind: GoneKind, ids: (string | number)[], send: () => Promise<unknown>, scope: BootstrapScope, problem: string) => {
    markGone(kind, ids);
    setData((current) => current && withoutGone(current));
    void send().then(() => refresh(signedInId.current, scope).catch(() => undefined), async (error: unknown) => {
      // Already gone on the server (deleted on another device): nothing to bring back.
      if (error instanceof ApiError && error.status === 404) return;
      bringBack(kind, ids);
      notify(error instanceof OfflineError ? t("You are offline. Not deleted.") : problem);
      await refresh(signedInId.current, scope).catch(() => undefined);
    });
  };
  /** What somebody else deleted, or this person on another device: on an open page it goes with the animation chosen there. */
  const goneElsewhere = async (messages: number[], calls: number[], effect?: DeleteAnimation) => {
    const rows = [...messages.filter((id) => !isGone("message", id)).map((id) => `.message-row[data-message-id="${id}"]`), ...calls.filter((id) => !isGone("call", id)).map((id) => `[data-call-id="${id}"]`)].join(",");
    if (!rows) return;
    if (!document.hidden && [...document.querySelectorAll<HTMLElement>(rows)].some((row) => row.offsetParent)) await animateRemoval(rows, true, effect);
    markGone("message", messages);
    markGone("call", calls);
    setData((current) => current && withoutGone(current));
  };
  const confirmDelete = (message: string, title = t("Delete this item?"), action?: string) => new Promise<boolean>((resolve) => {
    if (!action && !getPrefs().deleteConfirm) { resolve(true); return; }
    deleteConfirmationResolverRef.current = resolve;
    setDeleteConfirmation({ title, message, action });
  });
  const resolveDeleteConfirmation = (confirmed: boolean) => {
    const resolve = deleteConfirmationResolverRef.current;
    deleteConfirmationResolverRef.current = null;
    setDeleteConfirmation(null);
    resolve?.(confirmed);
  };

  /** Likes, saves and reposts that an answer from the server may not include yet. */
  const feedTaps = useRef(new Map<string, FeedTap>());
  /** The newest answer shown for each half of the data; an older one that arrives late is dropped. */
  const reads = useRef({ asked: 0, core: 0, social: 0 });
  const signedInId = useRef("");
  signedInId.current = user?.id ?? "";
  /** Reads the account's data again, or only the half that changed. Null when newer answers were shown first. */
  const readData = useCallback(async (accountId: string, scope: BootstrapScope = "all", recent = 0) => {
    const turn = ++reads.current.asked;
    const startedAt = performance.now();
    const next = await api.bootstrap(accountId, scope, recent);
    // Someone else signed in while this was on its way: its answer belongs to the other account.
    if (signedInId.current !== accountId) return null;
    let fresh = false;
    for (const [half, keys] of [["core", coreKeys], ["social", socialKeys]] as const) {
      if (next[keys[0]] === undefined) continue;
      if (turn < reads.current[half]) for (const key of keys) delete next[key];
      else { reads.current[half] = turn; fresh = true; }
    }
    if (!fresh) return null;
    if (next.feed) {
      for (const [key, tap] of feedTaps.current) {
        if (tap.doneAt <= startedAt) feedTaps.current.delete(key);
        else next.feed = withTap(next.feed, tap);
      }
    }
    return next;
  }, []);
  /** Reads everything again after a pause, and again until it works. */
  const readLater = useRef<() => void>(() => undefined);
  const refresh = useCallback(async (accountId: string, scope: BootstrapScope = "all", recent = 0) => {
    let next: Awaited<ReturnType<typeof readData>>;
    // What a person did has worked by now, or was never theirs to hear about: a missed look at the news is made up for later.
    try { next = await readData(accountId, scope, recent); } catch { readLater.current(); return; }
    if (!next) return;
    setData((current) => mergeBootstrap(current, next));
    const chats = next.chats;
    if (chats) setSelectedId((current) => chats.some((chat) => chat.id === current) ? current : (chats[0]?.id ?? ""));
  }, [readData]);
  /** After something was saved: brings the news without holding anything up. The next live update brings what was missed. */
  const catchUp = () => { if (user) void refresh(user.id); };
  const retryInitialLoad = async () => {
    if (!user) return;
    setIsInitialLoading(true);
    await refresh(user.id);
    setIsInitialLoading(false);
  };
  const refreshCurrentUser = useCallback(() => {
    if (user) void refresh(user.id);
  }, [refresh, user]);
  const refreshChat = async () => {
    if (user) await refresh(user.id, "core");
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
      // Scrolling asks for them by itself, and asks again; the button for it stays.
      if (error instanceof ApiError && error.status < 500) notify(t("Could not load older messages."));
      throw error;
    }
  };
  // A disappearing message leaves the screen when its time is up, also with its chat open; then the server is asked for the rest.
  const [expiryTurn, setExpiryTurn] = useState(0);
  useEffect(() => {
    if (!data || !user) return;
    const { due, next } = dueNow(data.chats);
    if (due.length) {
      markGone("message", due);
      void sealingNow()?.forgetMessages(due);
      setData((current) => current && withoutGone(current));
      void refresh(user.id, "core").catch(() => undefined);
      return;
    }
    if (next === null) return;
    const timer = window.setTimeout(() => setExpiryTurn((turn) => turn + 1), Math.min(next - Date.now(), 2 ** 31 - 1));
    return () => window.clearTimeout(timer);
  }, [data?.chats, user?.id, expiryTurn, refresh]); // eslint-disable-line react-hooks/exhaustive-deps
  const callSession = useCallSession(user, refreshCurrentUser, notify);
  const emitTyping = useCallback((recipientId: string, typing: boolean) => {
    if (isSupabaseChatMode) {
      const channel = chatChannelRef.current;
      if (!channel || !user || recipientId !== selectedId) return;
      void channel.send({
        type: "broadcast",
        event: "typing",
        payload: { senderId: user.id, recipientId, typing },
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
    /** The page shows what this device kept; the first answer of the server takes its place whole. */
    let showsKept = false;
    if (!initialDataLoaded) setIsInitialLoading(true);
    // Nothing to show after this long: the page says so and offers to try now. Behind it the tries go on.
    const slowTimer = window.setTimeout(() => { if (!initialDataLoaded) setIsInitialLoading(false); }, 20_000);
    let turnedAway = 0;
    // The first read brings everything; after that only the half a change touches.
    const read = (scope?: BootstrapScope, recent = 0) => {
      const isInitialLoad = !initialDataLoaded;
      return readData(user.id, isInitialLoad || (scope !== "core" && scope !== "social") ? "all" : scope, isInitialLoad ? 0 : recent).then((next) => {
        if (!active) return;
        initialDataLoaded = true;
        if (!next) return;
        const inPlace = showsKept;
        showsKept = false;
        setData((current) => mergeBootstrap(inPlace ? null : current, next) ?? current);
        const shares = next.locationShares;
        const currentShare = liveLocationRef.current;
        if (shares && currentShare && !shares.some((share) => share.id === currentShare.id)) {
          if (currentShare.watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(currentShare.watchId);
          if (locationExpiryTimer.current !== null) window.clearTimeout(locationExpiryTimer.current);
          locationExpiryTimer.current = null;
          setActiveLocation(null);
        } else if (shares && !currentShare) {
          const restored = shares.find((share) => share.senderId === user.id);
          if (restored) {
            const contactId = restored.recipientId;
            const contactName = next.chats?.find((chat) => chat.id === contactId)?.name
              ?? next.directory?.find((person) => person.id === contactId)?.name
              ?? t("your connection");
            setActiveLocation({ id: restored.id, contactId, contactName, senderId: restored.senderId, expiresAt: restored.expiresAt, watchId: null });
            locationExpiryTimer.current = window.setTimeout(() => {
              if (liveLocationRef.current?.id === restored.id) setActiveLocation(null);
              locationExpiryTimer.current = null;
            }, Math.max(0, Date.parse(restored.expiresAt) - Date.now()));
          }
        }
        const chats = next.chats;
        if (chats) setSelectedId((current) => chats.some((chat) => chat.id === current) ? current : (chats[0]?.id ?? ""));
        if (isInitialLoad) setIsInitialLoading(false);
        turnedAway = 0;
      }).catch((error: unknown) => {
        // The one thing only the person can put right. A single no can be a mistake of the moment.
        if (active && error instanceof ApiError && error.status === 401 && ++turnedAway === 3) notify(t("Your session has expired. Sign in again."));
        throw error;
      }).finally(() => { if (isInitialLoad) openStartup(); });
    };
    // A read that fails is not told: everything is read again a little later, until it works.
    const reading = keepTrying(() => read());
    readLater.current = reading.later;
    const load = (scope?: BootstrapScope, recent = 0) => void read(scope, recent).then(() => { if (!scope || scope === "all") reading.done(); }, reading.later);
    window.addEventListener("online", reading.hurry);

    load();
    if (!initialDataLoaded) void api.keptBootstrap(user.id).then((kept) => {
      const first = kept && mergeBootstrap(null, kept);
      if (!active || initialDataLoaded || !first) return;
      showsKept = true;
      setData((current) => current ?? first);
      setSelectedId((current) => first.chats.some((chat) => chat.id === current) ? current : (first.chats[0]?.id ?? ""));
      setIsInitialLoading(false);
    }).catch(() => undefined);
    // One action can raise several events at once; reload only once for the burst.
    // The burst reads the half of the data its events touch, or both when they touch both. Slow news (who came online)
    // never holds back a quick one (a message).
    let reloadTimer = 0;
    let reloadDue = 0;
    let reloadScope: BootstrapScope | "" = "";
    let reloadLight = true;
    /** `light`: something new was said or read, so the last messages of each chat are enough. */
    let presenceTimer = 0;
    const reload = (scope: BootstrapScope = "all", wait = 80, light = false) => {
      reloadLight = reloadLight && light;
      reloadScope = reloadScope && reloadScope !== scope ? "all" : scope;
      const due = Date.now() + wait;
      if (reloadTimer && reloadDue <= due) return;
      window.clearTimeout(reloadTimer);
      reloadDue = due;
      reloadTimer = window.setTimeout(() => {
        reloadTimer = 0;
        const asked = reloadScope || "all";
        const recent = reloadLight ? recentMessages : 0;
        reloadScope = "";
        reloadLight = true;
        load(asked, recent);
      }, wait);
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
            if (message?.recipient_id === user.id && document.hidden && notificationsRef.current && !pushOn.current && "Notification" in window && Notification.permission === "granted") {
              new Notification(t("New INChat message"), { body: isLocked() ? "" : typeof message.body === "string" ? message.body : "" });
            }
          })
          .on("postgres_changes", { event: "*", schema: "public", table: "connections" }, () => load())
          .on("postgres_changes", { event: "*", schema: "public", table: "connection_requests" }, () => load())
          .on("postgres_changes", { event: "*", schema: "public", table: "chat_reads" }, () => load())
          .subscribe((status) => {
            if (!active) return;
            if (status === "SUBSCRIBED") load();
          });
      }).catch(() => undefined);
      return () => {
        active = false;
        reading.stop();
        window.clearTimeout(slowTimer);
        window.removeEventListener("online", reading.hurry);
        const activeChannel = channel;
        if (activeChannel) void loadSupabase().then((supabase) => supabase.removeChannel(activeChannel));
        for (const timer of typingExpiryTimersRef.current.values()) window.clearTimeout(timer);
        typingExpiryTimersRef.current.clear();
        setTypingUserIds(new Set());
      };
    }
    const socket = openLive(user.id);
    liveRef.current = socket;
    // Heard after every break too: what was said meanwhile is read then.
    socket.on("connect", () => reload());
    // While the live connection is away, somebody who looks at the app still gets the news, only a little later.
    const standIn = window.setInterval(() => { if (!document.hidden && !socket.connected) reload("core", 0, true); }, 15_000);
    // Keys came in, or a chat became encrypted: what could not be read a moment ago can be read now.
    const opened = () => reload("core", 0);
    window.addEventListener("inchat:sealed", opened);
    // The server cannot read an encrypted event, so the open app reminds of it.
    const reminding = window.setInterval(() => {
      for (const { id, chatId, title, minutes } of sealingNow()?.dueReminders() ?? []) {
        if (!alertAllowed("messages", true)) continue;
        const text = t("Starts in {n} min", { n: minutes });
        const said = isLocked() ? t("Event") : title;
        if (!document.hidden) setBanner({ key: -id, chatId, title: said, text });
        else if (notificationsRef.current && "Notification" in window && Notification.permission === "granted") void showNotice(said, { body: text, tag: `event-${id}`, url: `/?chat=${encodeURIComponent(chatId)}` });
      }
    }, 30_000);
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
    socket.on("data:changed", (event: { type?: string; source?: string; contactId?: string; messageId?: number; messageIds?: number[]; callId?: number; effect?: DeleteAnimation; senderId?: string; senderName?: string; recipientId?: string; body?: string; summary?: string; kind?: string; actorId?: string; actorName?: string; authorId?: string }) => {
      // Another device of this person changed a setting.
      if (event.type === "prefs") { if (event.source !== prefsSource) void pullPrefs().catch(() => undefined); return; }
      if (event.type === "stickers") { loadStickers(true); return; }
      if (event.type === "scheduled") { window.dispatchEvent(new Event("inchat:scheduled")); return; }
      // Someone deleted a message or a call for everyone: it turns to dust here too, and an older page that still holds it
      // does not bring it back. The chats are read again after that, or the row would vanish in the middle of it.
      const deleted = event.type === "message" && !event.senderId ? event.messageIds ?? (event.messageId ? [event.messageId] : []) : [];
      const calls = event.type === "call-deleted" && event.callId ? [event.callId] : [];
      if (deleted.length || calls.length) {
        if (deleted.length) void sealingNow()?.forgetMessages(deleted);
        void goneElsewhere(deleted, calls, event.effect).finally(() => reload("core", 80));
        return;
      }
      // A whole chat was cleared, with its calls: here too, as far as it is on this device.
      if (event.type === "chat-cleared" && event.contactId) {
        const cleared = dataRef.current?.chats.find((chat) => chat.id === event.contactId);
        void sealingNow()?.forgetChat(event.contactId);
        void goneElsewhere(cleared?.messages.map((message) => message.id) ?? [], dataRef.current?.calls.filter((call) => call.contactId === event.contactId).map((call) => call.id) ?? [], event.effect).finally(() => reload("core", 80));
        return;
      }
      const readHere = event.type === "read" && typeof event.contactId === "string" && Date.now() - (ownReads.current.get(event.contactId) ?? 0) < 4000;
      if (readHere) ownReads.current.delete(event.contactId!);
      else reload(scopeOfEvent(event.type), 80, event.type === "read" || event.type === "delivered" || (event.type === "message" && Boolean(event.senderId)));
      // Reads and deliveries make no notifications.
      if (event.type !== "message" && event.type !== "delivered" && event.type !== "read") checkNewsRef.current();
      const alert = alertText[event.type ?? ""];
      if (alert && event.authorId === user.id && event.actorId && event.actorId !== user.id && document.hidden && notificationsRef.current && !pushOn.current
        && "Notification" in window && Notification.permission === "granted" && alertAllowed(alert[0], acceptedFollows.current.has(event.actorId))) {
        void showNotice(isLocked() ? t("New activity in INChat") : `${event.actorName ?? t("Someone")} ${t(alert[1])}`, { tag: event.type ?? "activity", url: "/?open=notifications" });
      }
      if (event.type !== "message" || !event.senderId || event.senderId === user.id || event.kind === "notice") return;
      const chatId = event.recipientId === user.id ? event.senderId : event.recipientId ?? "";
      if ((event.recipientId !== user.id && !groupChatIds.current.has(chatId)) || mutedChatIds.current.has(chatId)) return;
      const prefs = getPrefs();
      if (!alertAllowed("messages", acceptedFollows.current.has(event.senderId))) return;
      const plan = alertPlan({
        hidden: document.hidden, focused: document.hasFocus(), chatOpen: openChatId.current === chatId, locked: isLocked(), pushOn: pushOn.current, onPhone: onAndroid(),
        noticesAllowed: notificationsRef.current && "Notification" in window && Notification.permission === "granted", sound: prefs.messageSound,
      });
      // Several messages at once ring one time.
      if (plan.tone && Date.now() - lastTone.current > 700) {
        lastTone.current = Date.now();
        playMessageSound();
        buzz([120, 60, 120]);
      }
      const group = chatId === event.recipientId ? chatNames.current.get(chatId) : undefined;
      const sealed = event.kind === "encrypted";
      const secret = isLocked() || hides(chatId);
      const title = secret || sealed ? "INChat" : [event.senderName ?? chatNames.current.get(event.senderId) ?? "INChat", group].filter(Boolean).join(" · ");
      const text = secret || !prefs.messagePreview ? t("New message") : sealed ? t("New message from {name}", { name: event.senderName ?? chatNames.current.get(event.senderId) ?? "INChat" }) : (event.kind === "text" ? event.summary || event.body : kindWords(event.summary || event.body || "", t)) || t("New message");
      if (plan.banner) setBanner({ key: event.messageId ?? Date.now(), chatId, title, text });
      if (plan.notice) void showNotice(title, { body: text, tag: `chat-${chatId}`, url: `/?chat=${encodeURIComponent(chatId)}`, silent: !prefs.messageSound });
    });
    socket.on("device:new", (device?: { id?: string; name?: string; place?: string }) => {
      window.dispatchEvent(new Event("inchat:devices"));
      if (device?.id && device.id !== deviceId.current) setNewDevice({ id: device.id, name: device.name ?? t("A browser"), place: device.place ?? "" });
    });
    socket.on("device:changed", () => window.dispatchEvent(new Event("inchat:devices")));
    socket.on("device:ended", (device?: { id?: string }) => {
      if (device?.id && device.id === deviceId.current) window.dispatchEvent(new Event(signedOutEvent));
      else { window.dispatchEvent(new Event("inchat:devices")); setNewDevice((shown) => shown?.id === device?.id ? null : shown); }
    });
    // Everyone hears when anyone comes or goes; a short wait lets a crowd of them be read once. Only who is online is read, not
    // every chat and post.
    socket.on("presence:changed", () => {
      if (presenceTimer) return;
      presenceTimer = window.setTimeout(() => {
        presenceTimer = 0;
        void api.presence(user.id).then(({ people }) => { if (active) setData((current) => current && withPresence(current, people)); }).catch(() => undefined);
      }, 1200);
    });
    socket.on("location:update", () => reload("core"));
    socket.on("location:expired", () => reload("core"));
    socket.on("location:revoked", () => reload("core"));
    return () => {
      active = false;
      reading.stop();
      window.clearTimeout(slowTimer);
      window.clearInterval(standIn);
      window.removeEventListener("online", reading.hurry);
      window.clearTimeout(reloadTimer);
      window.clearTimeout(presenceTimer);
      window.removeEventListener("inchat:sealed", opened);
      window.clearInterval(reminding);
      if (liveRef.current === socket) liveRef.current = null;
      for (const timer of typingExpiryTimersRef.current.values()) window.clearTimeout(timer);
      typingExpiryTimersRef.current.clear();
      setTypingUserIds(new Set());
      socket.close();
    };
  }, [user, notify, setActiveLocation, readData]);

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
          void refresh(user.id);
        })
        .subscribe((status) => {
          if (!active) return;
          if (status === "SUBSCRIBED") chatChannelRef.current = channel;
        });
    }).catch(() => undefined);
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

  const screenKey = page === "Profile" ? `Profile:${profileTargetId}` : page === "Reels" ? `Reels:${reelId ?? ""}`
    : page === "Posts" ? `Posts:${trail.length}:${postsView?.title ?? ""}:${postsView?.startId ?? ""}` : page;
  const scroller = () => mainRef.current?.querySelector<HTMLElement>(".chat-list") ?? mainRef.current;
  // Coming back to a page continues where it was left.
  useLayoutEffect(() => {
    const top = scrollMemory.current.get(screenKey) ?? 0;
    if (!top) return;
    let tries = 0;
    const restore = () => {
      const element = scroller();
      if (!element) return;
      // Photos may still be loading: hold the place until their heights are known.
      element.style.overflowAnchor = "none";
      element.scrollTop = top;
      if (++tries > 12) stop();
    };
    const timer = window.setInterval(restore, 60);
    const stop = () => {
      window.clearInterval(timer);
      const element = scroller();
      if (element) element.style.overflowAnchor = "";
    };
    restore();
    window.addEventListener("pointerdown", stop, { once: true, passive: true });
    window.addEventListener("wheel", stop, { once: true, passive: true });
    return () => {
      stop();
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("wheel", stop);
    };
  }, [screenKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const here: Place = { page, profileId: profileTargetId, selectedId, chatOpen: page === "Chats" && mobileChatOpen, reelId, posts: postsView, section: settingsSection };
  const moveTo = (place: Partial<Place> & { page: Page }, nextTrail: Place[]) => {
    scrollMemory.current.set(screenKey, scroller()?.scrollTop ?? 0);
    setTrail(nextTrail);
    setPage(place.page);
    setProfileTargetId(place.profileId ?? user?.id ?? "");
    setReelId(place.reelId ?? null);
    setPostsView(place.posts ?? null);
    setSettingsSection(place.section ?? null);
    if (place.selectedId) setSelectedId(place.selectedId);
    setSearch("");
    setMobileChatOpen(Boolean(place.chatOpen));
    setShowNewMessage(false);
  };
  /** Opens a page on top of the current one. */
  const pushPage = (place: Partial<Place> & { page: Page }) => {
    const key = place.page === "Profile" ? `Profile:${place.profileId}` : place.page;
    for (const saved of [...scrollMemory.current.keys()]) if (saved === key || (place.page === "Posts" && saved.startsWith(`Posts:${trail.length + 1}:`))) scrollMemory.current.delete(saved);
    slideScreen("in", () => moveTo(place, [...trail, here]));
  };
  const isOpen = (next: Page) => next === page && (next !== "Profile" || profileTargetId === user?.id) && (next !== "Reels" || !reelId);
  const openPage = (next: Page, from: "" | "left" | "right" = "") => {
    if (isSupabaseChatMode && next !== "Chats" && next !== "Settings") {
      notify(t("Hosted Supabase mode currently supports chat and account settings; other sections still use the local API."));
      resetSwipe(true);
      return;
    }
    if (!rootPages.includes(next)) {
      if (next !== page) pushPage({ page: next });
      return;
    }
    setExploreQuery("");
    // While a page is still being drawn (goingTo), the one on the screen is not where the person is heading: asking for it
    // is a new request, not a second tap on the current tab, or it would be dropped and the older one would win.
    if (isOpen(next) && !trail.length && !goingTo) {
      // Tapping the current tab again goes back to its start, like native apps.
      setTabResetKey((key) => key + 1);
      setMobileChatOpen(false);
      setShowNewMessage(false);
      scroller()?.scrollTo({ top: 0, behavior: "smooth" });
      mainRef.current?.querySelector(".reel-viewer-feed")?.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (next === "Reels" || next === "Profile" || next === "Chats") scrollMemory.current.delete(next === "Profile" ? `Profile:${user?.id ?? ""}` : next);
    // The bar answers the tap at once. The page is drawn in small pieces meanwhile, so nothing on the screen stands still.
    setGoingTo(next);
    startTransition(() => {
      moveTo({ page: next }, []);
      setSlideFrom(from);
      setGoingTo(null);
    });
  };
  const openProfile = (profileId: string) => {
    if (isSupabaseChatMode) {
      notify(t("Profiles are not yet available in hosted Supabase chat."));
      return;
    }
    if (profileId === user?.id) openPage("Profile");
    else if (page !== "Profile" || profileTargetId !== profileId) pushPage({ page: "Profile", profileId });
  };
  const closeChat = () => slideScreen("out", () => { resetSwipe(false); setMobileChatOpen(false); setShowNewMessage(false); });
  /** Closes what is on top: an open chat on a phone, or the last opened page. */
  const goBack = () => {
    if (page === "Chats" && (mobileChatOpen || showNewMessage)) {
      closeChat();
      return true;
    }
    const last = trail[trail.length - 1];
    if (!last) return false;
    if (last.page === "Chats") comeBackTo(last.selectedId);
    slideScreen("out", () => { resetSwipe(false); moveTo(last, trail.slice(0, -1)); });
    return true;
  };
  goBackRef.current = () => goBack() || (page !== startPage && (openPage(startPage), true));
  // The phone's back button closes sheets and pages before it leaves the app.
  useEffect(() => {
    if (!user) return;
    if (window.history.state?.inchat !== true) window.history.pushState({ inchat: true }, "");
    const onBack = () => {
      // Some browsers also go back on the same edge swipe the app has just handled.
      if (Date.now() - swipedBackAt.current < 700) { window.history.pushState({ inchat: true }, ""); return; }
      if (!closeTopLayer() && !goBackRef.current()) { window.history.back(); return; }
      window.history.pushState({ inchat: true }, "");
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const openSearchResults = (query: string) => { openPage("Explore"); setExploreQuery(query); };
  const openPosts = (title: string, ids: string[], startId?: string) => pushPage({ page: "Posts", posts: { title, ids, startId } });
  const openReel = (id: string) => pushPage({ page: "Reels", reelId: id });
  /** What someone sent in a chat can be older than the posts that are loaded; then it is fetched first. */
  const openShared: Social["openShared"] = async ({ id, kind }) => {
    const gone = () => { notify(kind === "reel" ? t("This reel is no longer available.") : t("This post is no longer available.")); if (user) void refresh(user.id); };
    const show = () => { if (kind === "reel") openReel(id); else openPosts("Post", [id], id); };
    if (user && data?.feed.some((post) => post.id === id)) {
      show();
      // Its author may have deleted it since; that is asked while it opens, so that nobody waits for the answer.
      void api.olderPosts(user.id, { postId: id }).then(({ posts }) => {
        if (posts.length) return;
        setData((current) => current && { ...current, feed: current.feed.filter((post) => post.id !== id) });
        gone();
      }).catch(() => undefined);
      return;
    }
    try {
      if (await loadPost(id)) show(); else gone();
    } catch { notify(t("It could not be opened. Check your connection.")); }
  };
  const openChat = (id: string) => {
    if (!data?.chats.some((chat) => chat.id === id)) { notify(t("Follow each other to start a chat.")); return; }
    slideScreen("in", () => {
      moveTo({ page: "Chats", selectedId: id }, []);
      setShowNewMessage(false);
      setNewMessageSearch("");
      setMobileChatOpen(true);
    });
  };
  const [tabResetKey, setTabResetKey] = useState(0);
  const startPageSwipe = (event: TouchEvent<HTMLElement>) => {
    pageSwipeStart.current = null;
    const target = event.target;
    const touch = event.changedTouches[0];
    if (event.touches.length !== 1 || !(target instanceof Element) || target.closest("input, textarea, select, [role='dialog'], .message-row.is-selecting")) return;
    // From the left edge a swipe goes back; elsewhere it changes the tab.
    const back = touch.clientX < 28 && (trail.length > 0 || (page === "Chats" && (mobileChatOpen || showNewMessage)));
    if (!back && (trail.length > 0 || !swipePages.includes(page) || showNewMessage || (page === "Chats" && mobileChatOpen)
      || target.closest(".so-stories, .so-notes, .so-chips, .so-highlights, .so-suggestions, .so-complete, .message-area, .tg-tabs, .so-pager:not([data-at='0'])"))) return;
    // To the left, a chat has its own action, a reel opens its author, and a profile goes to its next tab.
    const rightOnly = !back && (page === "Profile" || Boolean(target.closest(".reel-viewer-feed")) || (Boolean(target.closest(".chat-list")) && getPrefs().swipeAction !== "off"));
    if (!back && target.closest(".chat-list") && document.querySelector(".tg-chat-row.is-checked")) return;
    pageSwipeStart.current = { x: touch.clientX, y: touch.clientY, axis: "", back, rightOnly, at: Date.now(), points: [] };
  };
  const swipePages: Page[] = ["Home", "Reels", "Chats", "Explore", "Profile"];
  const resetSwipe = (animate: boolean) => {
    const main = mainRef.current;
    if (!main) return;
    main.style.transition = animate ? "transform .26s cubic-bezier(.22, .9, .28, 1)" : "";
    main.classList.remove("is-swiped");
    main.style.transform = "";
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
      // Held first: a chat is being carried, or a reel is paused.
      if (start.rightOnly && (dx < 0 || event.defaultPrevented || Date.now() - start.at > 280)) { pageSwipeStart.current = null; return; }
    }
    if (start.axis !== "x") return;
    follow(start.points, touch.clientX, event.timeStamp);
    main.classList.add("is-swiped");
    const index = swipePages.indexOf(page);
    // Right from Home opens the camera.
    const atEdge = start.back ? dx < 0 : dx > 0 ? index < 0 : index >= swipePages.length - 1;
    const shift = atEdge ? Math.max(0, dx) * 0.15 : start.back ? dx : dx * 0.6;
    main.style.transition = "none";
    main.style.transform = `translate3d(${shift}px, 0, 0)`;
  };
  const finishPageSwipe = (event: TouchEvent<HTMLElement>) => {
    const start = pageSwipeStart.current;
    pageSwipeStart.current = null;
    if (!start) return;
    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    // A flick is enough; a finger that turned back before it let go changes nothing.
    const pace = paceOf(start.points, event.timeStamp);
    const turnedBack = Math.abs(pace) > 0.3 && Math.sign(pace) !== Math.sign(deltaX);
    if (start.axis !== "x" || turnedBack || (Math.abs(deltaX) < 70 && !isFlick(deltaX, pace)) || Math.abs(deltaX) < Math.abs(deltaY) * 1.35) {
      resetSwipe(true);
      return;
    }
    if (start.back) {
      if (deltaX < 0) resetSwipe(true);
      else { swipedBackAt.current = Date.now(); goBack(); }
      return;
    }
    const currentIndex = swipePages.indexOf(page);
    if (currentIndex === 0 && deltaX > 0) {
      resetSwipe(true);
      setCreating({ mode: "story" });
      return;
    }
    const nextIndex = Math.max(0, Math.min(swipePages.length - 1, currentIndex + (deltaX < 0 ? 1 : -1)));
    if (nextIndex === currentIndex) {
      resetSwipe(true);
      return;
    }
    // The old page goes on in the direction of the finger until the new one is there.
    const main = mainRef.current;
    if (main) {
      main.style.transition = `transform ${settleTime(main.clientWidth - Math.abs(deltaX) * 0.6, pace, 200)}ms cubic-bezier(.3, .6, .4, 1)`;
      main.style.transform = `translate3d(${deltaX < 0 ? -100 : 100}%, 0, 0)`;
    }
    openPage(swipePages[nextIndex], deltaX < 0 ? "right" : "left");
  };
  const waiting = useOutbox();
  const shownChats = useMemo(() => withOutbox(data?.chats ?? [], waiting), [data?.chats, waiting]);
  const chatsNow = useRef<Chat[]>([]);
  chatsNow.current = data?.chats ?? [];
  const arrived = (clientId: string) => chatsNow.current.some((chat) => chat.messages.some((message) => message.clientId === clientId));
  useEffect(() => openOutbox(user && !isSupabaseChatMode ? user.id : "", async (clientId) => {
    if (!user) return;
    // The live connection brings the saved message within a moment. The chats are read again only when it did not.
    for (let waited = 0; waited < 1500 && !arrived(clientId); waited += 250) await new Promise((done) => window.setTimeout(done, 250));
    if (!arrived(clientId)) await refresh(user.id, "core", recentMessages);
  }), [user?.id, refresh]); // eslint-disable-line react-hooks/exhaustive-deps
  const selectedChat = shownChats.find((chat) => chat.id === selectedId);
  const selectedChatLastMessageId = selectedChat?.messages[selectedChat.messages.length - 1]?.id;
  const selectedChatTheme: ChatTheme = data?.chatPreferences.find((preference) => preference.contactId === selectedId)?.theme ?? defaultChatTheme;
  // What is locked and not opened yet: the page itself, or the chat on it.
  const pageLock = isLockedPage(page) && (page !== "Profile" || profileTargetId === user?.id) && isShut(pageKey(page)) ? page : null;
  const chatShut = Boolean(pageLock || (selectedChat && isShut(chatKey(selectedChat.id))));
  openChatId.current = page === "Chats" && selectedChat && !chatShut && (mobileChatOpen || !window.matchMedia("(max-width: 767px)").matches) ? selectedChat.id : "";
  const unreadMessageCount = data?.chats.reduce((total, chat) => total + chat.unread, 0) ?? 0;
  useEffect(() => {
    // On narrow screens the conversation is only visible once it has been opened.
    if (!user || page !== "Chats" || !selectedChat || chatShut || (!mobileChatOpen && window.matchMedia("(max-width: 767px)").matches)) return;
    void closeChatNotices(selectedChat.id);
    // Nothing unread, for example right after sending: the server has nothing to change, and nobody has to be told.
    if (!selectedChat.unread && !isSupabaseChatMode) return;
    const chatId = selectedChat.id;
    // Said again by itself until the server has it; nobody has to be told.
    const saying = keepTrying(() => { ownReads.current.set(chatId, Date.now()); return api.markChatRead(user.id, chatId, shownUpTo(selectedChat.messages))
      .then((answer) => {
        if (isSupabaseChatMode) return refresh(user.id);
        // The count goes to nothing here, so the live note about this read does not have to read the chats again.
        const upTo = answer && "lastReadMessageId" in answer ? answer.lastReadMessageId : 0;
        setData((current) => current && { ...current, chats: current.chats.map((chat) => chat.id === chatId && chat.unread
          && chat.messages.every((message) => message.author === "me" || message.id <= upTo) ? { ...chat, unread: 0 } : chat) });
      })
      .catch((error: unknown) => {
        // This chat is not there any more, or not for this person.
        if (!(error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 401 && error.status !== 429)) throw error;
      }); });
    saying.now();
    window.addEventListener("online", saying.hurry);
    return () => { saying.stop(); window.removeEventListener("online", saying.hurry); };
  }, [mobileChatOpen, notify, page, refresh, selectedChat?.id, selectedChatLastMessageId, user?.id, chatShut]);

  useEffect(() => {
    document.title = user && badgeCount && unreadMessageCount ? `(${unreadMessageCount}) INChat` : "INChat";
  }, [badgeCount, unreadMessageCount, user]);
  const ringing = callSession.activeCall?.status === "incoming";
  /** What was chosen with the sound button of an incoming call; the call can be answered either way. */
  const [ringChoice, setRingChoice] = useState<RingChoice>(null);
  const rings = ringsNow(ringChoice, callSession.activeCall?.id ?? "", callSound);
  useEffect(() => {
    const call = callSession.activeCall;
    if (!ringing || !rings || !call) return;
    return ringFor({ id: call.id, name: call.peerName, kind: call.kind });
  }, [rings, ringing, callSession.activeCall?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => {
    const active = liveLocationRef.current;
    if (active && active.watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(active.watchId);
    if (locationExpiryTimer.current !== null) window.clearTimeout(locationExpiryTimer.current);
  }, []);

  const filteredChats = shownChats.filter((chat) => {
    const needle = search.trim().toLowerCase();
    return !needle || (isShut(chatKey(chat.id)) ? chat.name : `${chat.name} ${chat.preview} ${chat.messages.map((message) => message.text).join(" ")}`).toLowerCase().includes(needle);
  });
  const selectChat = (chat: Chat) => slideScreen("in", () => { setSelectedId(chat.id); setMobileChatOpen(true); });
  const chooseNewMessage = (chat: Chat) => { setSelectedId(chat.id); setShowNewMessage(false); setNewMessageSearch(""); setMobileChatOpen(true); };
  const applyAuthenticatedUser = ({ user: authenticatedUser, device }: { user: User; device?: string }) => {
    armStartup(authenticatedUser.id);
    deviceId.current = device ?? "";
    localStorage.setItem(userStorageKey, JSON.stringify(authenticatedUser));
    // A permission taken back in the browser means that nothing would arrive, so the switch says so.
    setNotificationsOn(localStorage.getItem(`inchat-notifications-${authenticatedUser.id}`) === "true" && "Notification" in window && Notification.permission === "granted");
    setDarkMode(localStorage.getItem(`inchat-theme-${authenticatedUser.id}`) === "dark");
    if (getPrefs().themeMode === "dark") setDarkMode(true);
    setDraftsAccount(authenticatedUser.id);
    setStickersAccount(authenticatedUser.id);
    rememberAccount(authenticatedUser);
    if (!isSupabaseChatMode) {
      void checkRing(true);
      setPrefsAccount(authenticatedUser.id);
      adoptOldSettings(authenticatedUser.id);
      if (localStorage.getItem(`inchat-notifications-${authenticatedUser.id}`) === "true" && "Notification" in window && Notification.permission === "granted") void turnOnPush(authenticatedUser.id).then((on) => { pushOn.current = on; }).catch(() => undefined);
    }
    setSecondStep(false);
    setProfileTargetId(authenticatedUser.id);
    setIsInitialLoading(true);
    setUser(authenticatedUser);
    setProfileAvatarUrl(storedProfileAvatar(authenticatedUser.id));
    setPage(startPage);
    setTrail([]);
    setSignInProblem("");
  };

  const activateUser = async (name: string, email: string) => {
    try {
      applyAuthenticatedUser(await api.login(name, email));
    } catch (error) {
      // The server asks for the code; the sign-in page shows the box for it.
      if (error instanceof ApiError && error.code === "mfa_required") return;
      throw error;
    }
  };
  useEffect(() => {
    const ask = (event: Event) => {
      if ((event as CustomEvent<string>).detail === "supabase") { void startMfaChallenge().then((shown) => { if (shown) { setUser(null); setData(null); } }).catch(() => undefined); return; }
      setSecondStep(true);
      setUser(null);
      setData(null);
      setAuthReady(true);
    };
    const ended = () => void wipeAccount(signedInId.current).catch(() => undefined).then(clearSession).then(() => leaveDevice(t("You were signed out of INChat on this device.")));
    window.addEventListener(secondStepEvent, ask);
    // Unlike a device that was signed out, nothing is wiped: the account may be let in again, and its messages open then.
    const stopped = () => { if (signedInId.current) void clearSession().then(() => leaveDevice(t("This account was stopped by INChat."))); };
    window.addEventListener(signedOutEvent, ended);
    window.addEventListener(stoppedEvent, stopped);
    return () => {
      window.removeEventListener(secondStepEvent, ask);
      window.removeEventListener(signedOutEvent, ended);
      window.removeEventListener(stoppedEvent, stopped);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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

  const handleLogin = async (name: string, email: string, password: string, mode: "sign-in" | "sign-up"): Promise<"confirm" | void> => {
    setLinkedKey("");
    if (mode === "sign-up") {
      if (name.length < 1 || name.length > 60) throw new Error(t("Enter a display name between 1 and 60 characters."));
      const supabase = await loadSupabase();
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { name },
          emailRedirectTo: window.location.origin,
        },
      });
      if (error) throw error;
      // Supabase answers like this, and sends nothing, when the address already has an account.
      if (data.user && !data.session && data.user.identities?.length === 0) throw new Error(t("This email may already have an account. Sign in, or choose Forgot password."));
      if (!data.session) return "confirm";
      await activateUser(name, email);
      return;
    }

    const supabase = await loadSupabase();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    if (!data.session) throw new Error(t("You could not be signed in. Try again."));
    if (await startMfaChallenge()) return;
    await activateUser(nameFrom(data.user), email);
  };

  /** The six digits that were texted to a number: signs in, and makes the account the first time. */
  const verifyPhone = async (phone: string, code: string, name: string) => {
    setLinkedKey("");
    const person = await verifyPhoneCode(phone, code);
    if (await startMfaChallenge()) return;
    await activateUser(name || nameFrom(person), "");
  };

  /** A phone that is signed in has let this computer in. */
  const signInByPhone = async (key: string) => {
    setLinkedKey(key);
    try {
      applyAuthenticatedUser(await api.login("", ""));
    } catch (error) {
      setLinkedKey("");
      throw error;
    }
  };

  /** Asks for a kept fingerprint or face. False when this person has none. */
  const enterByPasskey = async (trust: boolean) => {
    const { publicKey } = await api.askPasskey();
    if (!publicKey) return false;
    const { showPasskey } = await import("./services/passkey");
    await verifyMfaLogin("", trust, await showPasskey(publicKey));
    return true;
  };
  const verifyMfaLogin = async (code: string, trust: boolean, finger?: Credential) => {
    if (secondStep) {
      const result = finger ? await api.verifyPasskey(finger, trust) : await api.verifySecondStep(code.trim(), trust);
      const { data } = await (await loadSupabase()).auth.getSession();
      const person = data.session?.user;
      if (!person || (!person.email && !person.phone)) throw new Error(t("Your sign-in has ended. Sign in again."));
      await activateUser(nameFrom(person), person.email ?? "");
      if (result.usedBackupCode) notify(result.codesLeft ? t("Backup code used. {count} left.", { count: result.codesLeft }) : t("That was your last backup code. Make new ones in Settings."), 6000);
      return;
    }
    if (!mfaChallenge) throw new Error(t("The authenticator challenge expired. Sign in again."));
    if (!/^\d{6}$/.test(code)) throw new Error(t("Enter the six-digit code from your authenticator app."));
    const supabase = await loadSupabase();
    const { error } = await supabase.auth.mfa.verify({ ...mfaChallenge, code });
    if (error) throw new Error(error.message);
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw new Error(sessionError.message);
    const session = data.session;
    if (!session || (!session.user.email && !session.user.phone)) throw new Error(t("The verified session does not include an email address."));
    setMfaChallenge(null);
    await activateUser(nameFrom(session.user), session.user.email ?? "");
  };

  const cancelMfaLogin = () => {
    setMfaChallenge(null);
    setSecondStep(false);
    // The sign-in of the emailed link goes first, or leaving this page would use it to come in.
    void loadSupabase().then((supabase) => supabase.auth.signOut({ scope: "local" })).then(() => setPasswordRecovery(false), () => undefined);
  };

  const updatePassword = async (password: string): Promise<string> => {
    const everywhere = await saveNewPassword(password);
    const supabase = await loadSupabase();
    const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
    if (signOutError) throw new Error(t("Password updated, but this session could not be cleared: {error}", { error: signOutError.message }));
    setPasswordRecovery(false);
    window.history.replaceState(null, "", window.location.pathname);
    return everywhere ? t("Password updated. Sign in with your new password.") : t("Password updated. Sign in, then check Settings › Devices: some may still be signed in.");
  };

  const resetPassword = async (email: string) => {
    const supabase = await loadSupabase();
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
    if (error) throw error;
  };

  const resendConfirmation = async (email: string) => {
    const supabase = await loadSupabase();
    const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: window.location.origin } });
    if (error) throw error;
  };

  useEffect(() => {
    if (passwordRecovery) {
      setAuthReady(true);
      return;
    }
    let active = true;
    let retry = 0;
    /** The sign-in this device keeps, checked with the server; null when it is not signed in (or a code is asked for). */
    const signIn = async () => {
      if (linkedKey()) return api.login("", "");
      if (!mayBeSignedIn()) {
        localStorage.removeItem(userStorageKey);
        return null;
      }
      const supabase = await loadSupabase();
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (!data.session) {
        localStorage.removeItem(userStorageKey);
        return null;
      }
      const person = data.session.user;
      if (!person.email && !person.phone) {
        await clearSession();
        throw new Error(t("That account did not share an email address. Use another one."));
      }
      if (await startMfaChallenge()) return null;
      return api.login(nameFrom(person), person.email ?? "");
    };
    const refused = (error: unknown) => {
      if (error instanceof ApiError && error.status === 401) setLinkedKey("");
      localStorage.removeItem(userStorageKey);
      setUser(null);
      setData(null);
      setSignInProblem(shortText(error instanceof Error ? error.message : t("Sign in again.")));
    };
    // INChat opened without a connection: the sign-in is checked once there is one.
    const checkAgain = () => {
      window.removeEventListener("online", checkAgain);
      window.clearTimeout(retry);
      void signIn().then((result) => {
        if (!active) return;
        if (!result) { setUser(null); setData(null); return; }
        deviceId.current = result.device ?? "";
        localStorage.setItem(userStorageKey, JSON.stringify(result.user));
      }).catch((error: unknown) => {
        if (!active || (error instanceof ApiError && error.code === "mfa_required")) return;
        if (unreachable(error)) later();
        else refused(error);
      });
    };
    const later = () => {
      window.addEventListener("online", checkAgain);
      retry = window.setTimeout(checkAgain, 30_000);
    };
    const restoreSession = async () => {
      try {
        const result = await signIn();
        if (active && result) applyAuthenticatedUser(result);
      } catch (error) {
        if (!active || (error instanceof ApiError && error.code === "mfa_required")) return;
        // No connection is not a sign-out: open with what this device kept.
        const kept = unreachable(error) ? keptUser() : null;
        if (!kept) return refused(error);
        applyAuthenticatedUser({ user: kept });
        later();
      } finally {
        if (active) setAuthReady(true);
      }
    };
    void restoreSession();
    return () => {
      active = false;
      window.removeEventListener("online", checkAgain);
      window.clearTimeout(retry);
    };
  }, [passwordRecovery]);

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = getDraft(selectedId).trim();
    if (!user || !selectedChat || !text) return;
    const chatId = selectedChat.id;
    // Clear at once so the next message can be typed; put the text back if sending fails.
    setDraft("", chatId);
    try {
      await api.sendMessage(user.id, chatId, text);
    } catch (error) {
      setDraft((current) => current || text, chatId);
      notify(error instanceof Error ? error.message : t("Could not send this message."));
      return;
    }
    await refresh(user.id, "core").catch(() => undefined);
  };

  const sendTypedMessage = async (kind: Exclude<MessageKind, "text">, payload: MessagePayloadInput, body = "") => {
    if (!user || !selectedChat) throw new Error(t("Open a connected conversation before sharing."));
    if (isSupabaseChatMode) throw new Error(t("Hosted Supabase chat currently supports text messages only."));
    await api.sendMessage(user.id, selectedChat.id, body, kind, payload);
    await refresh(user.id, "core");
  };

  const cleanupUploadedMedia = async (userId: string, mediaIds: string[], cause: unknown): Promise<never> => {
    const cleanupErrors: string[] = [];
    for (const mediaId of mediaIds) {
      try {
        await api.deleteMedia(mediaId, userId);
      } catch (error) {
        cleanupErrors.push(error instanceof Error ? error.message : t("An uploaded file could not be removed."));
      }
    }
    if (cleanupErrors.length > 0) {
      const originalMessage = cause instanceof Error ? cause.message : t("The content could not be saved.");
      throw new Error(t("{message} Uploaded file cleanup failed: {errors}", { message: originalMessage, errors: cleanupErrors.join("; ") }));
    }
    throw cause;
  };

  /**
   * Sends a file up. Only a reel or story video shows the ring, with the share of its bytes that has arrived. `ring`: one
   * that is already on the screen for the whole job; the upload then fills it from `from` on.
   */
  const uploadWithProgress = (accountId: string, file: File, ring?: Ring, from = 0) => {
    if (!file.type.startsWith("video/")) return api.uploadMedia(accountId, file);
    const send = (shown: Ring) => api.uploadMedia(accountId, file, (fraction, phase) => {
      shown.label(phase === "preparing" ? t("Preparing video") : t("Uploading"));
      // The last few hundredths are for the server to save the post: 100% means it is really there.
      shown.set(from + fraction * (0.97 - from));
    });
    return ring ? send(ring) : withRing(t("Uploading"), send, { auto: false, target: ".so-create .so-review video" });
  };
  const createPoll = async (question: string, options: string[], multiple: boolean) => {
    await sendTypedMessage("poll", { question, options, ...(multiple ? { multiple } : {}) });
  };

  const createEvent = async (event: EventDraft, cover: File | null) => {
    if (!user) return;
    if (!cover) return sendTypedMessage("event", event);
    const saved = await api.uploadMedia(user.id, cover, undefined, undefined, selectedChat?.id);
    await sendTypedMessage("event", { ...event, coverMediaId: saved.id }).catch((error: unknown) => cleanupUploadedMedia(user.id, [saved.id], error));
  };

  const shareContact = async (contactIds: string[]) => {
    await sendTypedMessage("contact", { contactIds });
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

  const shareLocation = async (mode: "current" | "live", durationMinutes: 5 | 10 | 15, spot?: { latitude: number; longitude: number }, accuracyMetres?: number | null, label?: string) => {
    if (!user || !selectedChat) throw new Error(t("Open a connected conversation before sharing your location."));
    if (isSupabaseChatMode) throw new Error(t("Location sharing is not enabled in hosted Supabase chat yet."));
    if (spot) return sendTypedMessage("location", { ...spot, ...(accuracyMetres ? { accuracy: Math.min(10000, accuracyMetres) } : {}), ...(label ? { label } : {}) } as MessagePayloadInput);
    if (!("geolocation" in navigator)) throw new Error(t("This browser does not support location sharing."));
    const position = await currentPosition().catch((error: unknown) => { throw locationError(error); });
    const { latitude, longitude, accuracy } = position.coords;
    if (mode === "current") {
      await sendTypedMessage("location", { latitude, longitude, accuracy, consent: true });
      notify(t("Current location shared with this conversation."));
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
            // One place that did not arrive: the next one goes in a few seconds. Only an ended share ends here too.
            if (!(error instanceof ApiError && [403, 404, 410].includes(error.status))) return;
            void stopLiveLocationShare().catch(() => undefined);
            notify(t("Live location sharing expired."));
          });
      }, (error) => {
        // No place for a moment (a tunnel, a lift) is not the end of it. A permission taken back is.
        if (error.code !== 1) return;
        notify(locationError(error).message);
        void stopLiveLocationShare().catch(() => undefined);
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
      notify(t("Live location sharing expired."));
    }, remaining);
    notify(t("Live location shared for up to {minutes} minutes. You can stop it at any time.", { minutes: durationMinutes }));
  };

  const votePoll = async (pollId: number, optionId: number, selected = true) => {
    if (!user) return;
    await api.votePoll(user.id, pollId, optionId, selected);
    await refresh(user.id, "core");
  };

  const rsvpEvent = async (eventId: number, response: "going" | "interested" | "not_going") => {
    if (!user) return;
    await api.rsvpEvent(user.id, eventId, response);
    await refresh(user.id, "core");
  };

  const changeChatTheme = async (theme: ChatTheme, everyone = false) => {
    if (!user || !selectedChat) throw new Error(t("Open a connected conversation before changing its theme."));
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
      await api.setChatTheme(user.id, contactId, theme, everyone);
      if (everyone) await refresh(user.id);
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
    notify(t("Chat theme saved."));
  };

  const sendConnectionRequest = async (recipientId: string) => {
    if (!user) return;
    const show = (from: DirectoryUser["status"], to: DirectoryUser["status"]) => setData((current) => current && ({
      ...current, directory: current.directory.map((person) => person.id === recipientId && person.status === from ? { ...person, status: to } : person),
    }));
    show("available", "outgoing");
    try {
      await api.sendConnectionRequest(user.id, recipientId);
      catchUp();
    } catch (error) {
      show("outgoing", "available");
      notify(error instanceof Error ? error.message : t("Could not send this connection request."));
    }
  };

  const toggleProfileFollow = async (followeeId: string, isFollowing: boolean) => {
    if (!user) return;
    // The button answers the tap at once; the server's word replaces it, or takes it back.
    // Someone this person is connected with is followed right away; anyone else is asked first.
    const asks = data?.directory.find((person) => person.id === followeeId)?.status !== "connected";
    setData((current) => current && ({
      ...current,
      following: isFollowing ? current.following.filter((relation) => relation.followeeId !== followeeId)
        : [...current.following.filter((relation) => relation.followeeId !== followeeId), { followeeId, status: asks ? "pending" as const : "accepted" as const, createdAt: new Date().toISOString() }],
      directory: asks && !isFollowing ? current.directory.map((person) => person.id === followeeId && person.status === "available" ? { ...person, status: "outgoing" as const } : person) : current.directory,
    }));
    try {
      if (isFollowing) await api.unfollowUser(user.id, followeeId);
      else if ((await api.followUser(user.id, followeeId)).status === "pending") notify(t("Follow request sent."));
    } catch (error) {
      notify(error instanceof OfflineError ? t("You are offline. Try again.") : isFollowing ? t("Could not unfollow. Try again.") : t("Could not follow. Try again."));
    }
    await refresh(user.id).catch(() => undefined);
  };

  const acceptConnectionRequest = async (requestId: number, openChatAfter = true) => {
    if (!user) return;
    const request = data?.incomingRequests.find((item) => item.id === requestId);
    try {
      await api.acceptConnectionRequest(requestId, user.id);
      await refresh(user.id);
      if (openChatAfter) setShowNewMessage(false);
      if (request && openChatAfter) {
        setSelectedId(request.senderId);
        setMobileChatOpen(true);
      }
      notify(openChatAfter ? t("Connection accepted. Chat is now open.") : t("Connection accepted. You can chat now."));
    } catch (error) {
      notify(error instanceof Error ? error.message : t("Could not accept this connection request."));
    }
  };

  const declineConnectionRequest = async (requestId: number) => {
    if (!user) return;
    try {
      await api.declineConnectionRequest(requestId, user.id);
      await refresh(user.id);
      notify(t("Connection request declined."));
    } catch (error) {
      notify(error instanceof Error ? error.message : t("Could not decline this connection request."));
    }
  };

  const startCall = (contactId: string, kind: "voice" | "video") => {
    if (isSupabaseChatMode) {
      notify(t("Voice and video calls are not enabled in hosted Supabase chat yet."));
      return;
    }
    if (!user) return;
    const contact = data?.chats.find((chat) => chat.id === contactId);
    if (!contact) {
      notify(t("This connection is no longer available."));
      return;
    }
    void callSession.startCall(contactId, contact.name, kind).catch((error: unknown) => notify(error instanceof Error ? error.message : t("Could not start this call.")));
  };

  const deleteMessage = async (messageId: number) => {
    if (!user) throw new Error(t("Sign in before deleting a message."));
    try {
      await api.deleteMessage(messageId, user.id);
      if (isSupabaseChatMode && chatChannelRef.current) {
        await chatChannelRef.current.send({
          type: "broadcast",
          event: "message-deleted",
          payload: { messageId },
        });
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : t("Could not delete this message."));
      throw error;
    }
  };
  /** Shows a change of one message (a reaction, a pin, new words) before the server has answered. */
  const patchMessage = (messageId: number, change: (message: Message) => Message) => setData((current) => {
    const chat = current?.chats.find((item) => item.messages.some((message) => message.id === messageId));
    return current && chat ? { ...current, chats: current.chats.map((item) => item === chat ? { ...chat, messages: chat.messages.map((message) => message.id === messageId ? change(message) : message) } : item) } : current;
  });
  /** Takes messages out of the open chat. They have already played their animation. */
  const deleteMessages = (everyone: number[], mineOnly: number[]) => {
    if (!user) return;
    const owner = user.id;
    dropNow("message", [...everyone, ...mineOnly], async () => {
      if (isSupabaseChatMode) for (const id of everyone) await deleteMessage(id);
      else for (let at = 0; at < everyone.length; at += 200) await api.deleteMessages(everyone.slice(at, at + 200), owner, getPrefs().deleteAnimation);
      if (mineOnly.length) await api.hideMessages(owner, mineOnly);
    }, isSupabaseChatMode ? "all" : "core", t("Could not delete. Try again."));
  };

  /** Takes a call out of the history: for both people, or on this side only. It has already played its animation. */
  const dropCall = (callId: number, everyone: boolean) => {
    if (user) dropNow("call", [callId], () => api.deleteCall(callId, user.id, everyone, getPrefs().deleteAnimation), "core", t("Could not delete this call."));
  };
  const removeCall = async (callId: number, everyone: boolean) => {
    const { go } = await removeWithUndo(`.calls-page [data-call-id="${callId}"]`, t("Call deleted"));
    if (go) dropCall(callId, everyone);
  };
  const askToRemoveCall = (call: CallEntry) => {
    const { deleteConfirm, deleteDefault } = getPrefs();
    if (deleteConfirm || deleteDefault === "ask") setCallToRemove(call);
    else void removeCall(call.id, deleteDefault === "everyone");
  };

  const clearCallHistory = async () => {
    if (!user || !(await confirmDelete(t("All calls go from your history only. The other people keep theirs.")))) return;
    const { go, restore: undoRemoval } = await removeWithUndo(".calls-page .call-row", t("Call history cleared"));
    if (!go) return;
    try {
      const result = await api.clearCallHistory(user.id);
      await refresh(user.id, "core");
      notify(t("{count} calls deleted from your history.", { count: result.deletedCalls }));
    } catch (error) {
      undoRemoval();
      notify(error instanceof Error ? error.message : t("Could not clear call history."));
    }
  };

  const publishUpdate = async (file: File | null, caption: string, audience: "all" | "close" = "all", ring?: Ring, from?: number) => {
    if (!user) throw new Error(t("Sign in before sharing an update."));
    const media = file ? await uploadWithProgress(user.id, file, ring, from) : null;
    try {
      await api.createUpdate(user.id, media?.id ?? null, caption, audience);
    } catch (error) {
      if (media) return cleanupUploadedMedia(user.id, [media.id], error);
      throw error;
    }
    await refresh(user.id, "social");
  };

  const createNote = async (text: string) => {
    if (!user) throw new Error(t("Sign in before sharing a note."));
    await api.createNote(user.id, text);
    await refresh(user.id, "social");
  };

  const deleteUpdate = async (updateId: string) => {
    if (!user) throw new Error(t("Sign in before deleting an update."));
    if (!(await confirmDelete(t("This update and its saved media will be permanently deleted.")))) return false;
    const { go } = await removeWithUndo(`[data-update-id="${updateId}"]`, t("Update deleted"));
    if (!go) return false;
    dropNow("update", [updateId], () => api.deleteUpdate(updateId, user.id), "social", t("Could not delete this story."));
    return true;
  };
  const viewUpdate = async (updateId: string) => {
    if (!user) throw new Error(t("Sign in before viewing an update."));
    await api.viewUpdate(updateId);
    await refresh(user.id, "social");
  };

  const deleteNote = async (noteId: string) => {
    if (!user) throw new Error(t("Sign in before deleting a note."));
    if (!(await confirmDelete(t("This note will be permanently deleted.")))) return;
    const { go } = await removeWithUndo(`[data-note-id="${noteId}"]`, t("Note deleted"));
    if (go) dropNow("note", [noteId], () => api.deleteNote(noteId, user.id), "social", t("Could not delete this note."));
  };

  const createFeedPost = async (kind: "post" | "reel", file: File | File[] | null, caption: string, ring?: Ring, from?: number) => {
    if (!user) throw new Error(t("Sign in before sharing a post."));
    const files = Array.isArray(file) ? file : file ? [file] : [];
    const sent = await Promise.allSettled(files.map((item) => uploadWithProgress(user.id, item, ring, from)));
    const media = sent.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
    const failed = sent.find((result) => result.status === "rejected");
    try {
      if (failed) throw failed.reason;
      await api.createFeedPost(user.id, kind, media.map((item) => item.id), caption);
    } catch (error) {
      if (media.length) return cleanupUploadedMedia(user.id, media.map((item) => item.id), error);
      throw error;
    }
    files.forEach((item, place) => keepMine(media[place].id, URL.createObjectURL(item)));
    await refresh(user.id, "social");
  };

  const loadingPosts = useRef(new Set<string>());
  /** Older posts below the ones that are loaded: everyone's, or one person's for their profile. True when there is more. */
  const loadOlderPosts = async (authorId = "") => {
    const key = authorId || "all";
    const known = data?.feed.filter((post) => post.authorId === authorId).pop();
    const place = authorId ? { before: known?.createdAt ?? new Date().toISOString(), beforeId: known?.id ?? "" } : data?.feedNext;
    if (!user || !place || loadingPosts.current.has(key)) return Boolean(place);
    loadingPosts.current.add(key);
    try {
      const { posts, next } = await api.olderPosts(user.id, place, authorId);
      setData((current) => current && withoutGone({ ...current, feed: addPosts(current.feed, posts), ...(authorId ? {} : { feedNext: next }) }));
      return Boolean(next) && (!authorId || posts.length > 0);
    } finally {
      loadingPosts.current.delete(key);
    }
  };
  /** One post that is older than what is loaded, from a link, a notice or a saved list. False when it is gone. */
  const loadPost = async (postId: string) => {
    if (!user) return false;
    const { posts } = await api.olderPosts(user.id, { postId });
    if (posts.length) setData((current) => current && withoutGone({ ...current, feed: addPosts(current.feed, posts) }));
    return posts.length > 0;
  };
  const loadHistory: Social["loadHistory"] = async (list, from) => {
    if (!user) return { ids: [], next: null };
    const { posts, next } = await api.history(user.id, list, from);
    setData((current) => current && withoutGone({ ...current, feed: addPosts(current.feed, posts) }));
    return { ids: posts.map((post) => post.id), next };
  };
  const clearHistory = async (postId = "") => {
    if (!user || (!postId && !(await confirmDelete(t("Everything you watched goes from your history. Saved and liked videos stay."), t("Clear watch history?"), t("Clear"))))) return false;
    await api.clearHistory(user.id, postId);
    return true;
  };

  const shareFeedPost = async (postId: string, contactId: string) => {
    if (!user) throw new Error(t("Sign in before sharing a post."));
    if (!data?.chats.some((chat) => chat.id === contactId)) {
      throw new Error(t("Choose an accepted connection to share this post."));
    }
    await api.sendMessage(user.id, contactId, "", "feed", { postId });
    void refresh(user.id, "core").catch(() => undefined);
  };

  /** Shows the like, save or repost at once, and takes it back when the server refuses. */
  const feedAction = async (postId: string, action: FeedTap["action"], active: boolean) => {
    if (!user) return;
    const show = (on: boolean) => setData((current) => current ? { ...current, feed: withTap(current.feed, { postId, action, on }) } : current);
    const key = `${action} ${postId}`;
    const send = () => api.feedAction(postId, user.id, action, active);
    // Quick taps on one button are sent one after another, so the last one is what stays.
    const before = feedTaps.current.get(key)?.sent;
    const tap: FeedTap = { postId, action, on: active, sent: before ? before.then(send, send) : send(), doneAt: Infinity };
    feedTaps.current.set(key, tap);
    show(active);
    try {
      await tap.sent;
      tap.doneAt = performance.now();
    } catch (error) {
      if (feedTaps.current.get(key) === tap) {
        feedTaps.current.delete(key);
        show(!active);
      }
      throw error;
    }
  };

  const loadFeedComments = async (postId: string) => {
    if (!user) throw new Error(t("Sign in before viewing comments."));
    return (await api.getFeedComments(postId, user.id)).comments;
  };

  const addFeedComment = async (postId: string, text: string, parentId: string | null = null) => {
    if (!user) throw new Error(t("Sign in before commenting."));
    const comment = await api.addFeedComment(postId, user.id, text, parentId);
    await refresh(user.id, "social");
    return comment;
  };

  const deleteFeedComment = async (postId: string, commentId: string) => {
    if (!user) throw new Error(t("Sign in first."));
    await api.deleteFeedComment(postId, commentId, user.id);
    await refresh(user.id, "social");
  };

  const deleteFeedPost = async (postId: string) => {
    if (!user || !(await confirmDelete(t("This post or reel and its saved media will be permanently deleted.")))) return;
    const { go } = await removeWithUndo(`[data-post-id="${postId}"]`, t("Post deleted"));
    if (go) dropNow("post", [postId], () => api.deleteFeedPost(postId, user.id), "all", t("Could not delete this post."));
  };

  /** The new caption shows at once; the old one comes back if the server refuses. */
  const updateFeedPost = async (postId: string, caption: string) => {
    if (!user) throw new Error(t("Sign in before editing a post."));
    const before = data?.feed.find((post) => post.id === postId)?.caption;
    const show = (text: string) => setData((current) => current ? { ...current, feed: current.feed.map((post) => post.id === postId ? { ...post, caption: text } : post) } : current);
    show(caption);
    try {
      await api.updateFeedPost(postId, user.id, caption);
    } catch (error) {
      if (before !== undefined) show(before);
      throw error;
    }
    void refresh(user.id, "social").catch(() => undefined);
  };

  const toggleNotifications = async () => {
    if (!user) return;
    if (notificationsOn) {
      setNotificationsOn(false);
      localStorage.setItem(`inchat-notifications-${user.id}`, "false");
      pushOn.current = false;
      void turnOffPush(user.id);
      return;
    }
    await turnOnNotifications();
  };

  const turnOnNotifications = async () => {
    if (!user) return;
    if (!("Notification" in window)) {
      notify(t("This browser cannot show notifications. On iPhone, add INChat to the Home Screen first."));
      return;
    }
    const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (permission !== "granted") {
      notify(t("Allow browser notifications to turn this setting on."));
      return;
    }
    setNotificationsOn(true);
    localStorage.setItem(`inchat-notifications-${user.id}`, "true");
    if (!isSupabaseChatMode) void turnOnPush(user.id).then((on) => { pushOn.current = on; }).catch(() => notify(t("Notifications will show only while INChat is open on this device.")));
  };

  const toggleTheme = () => {
    const next = !darkMode;
    setPrefs({ themeMode: next ? "dark" : "light" });
    setDarkMode(next);
    if (user) localStorage.setItem(`inchat-theme-${user.id}`, next ? "dark" : "light");
  };

  const revealTheme = (x: number, y: number) => revealThemeChange(() => flushSync(toggleTheme), x, y);

  const togglePresenceStatus = () => {
    if (!user) return;
    const next = !showPresenceStatus;
    setPrefs({ showPresence: next });
  };

  const toggleReelsAutoplay = () => {
    if (!user) return;
    const next = !reelsAutoplay;
    setPrefs({ reelsAutoplay: next });
  };

  const toggleLoopReels = () => {
    if (!user) return;
    const next = !loopReels;
    setPrefs({ loopReels: next });
  };

  const clearStorage = async () => {
    if (isSupabaseChatMode) {
      notify(t("Storage cleanup is not enabled in hosted Supabase chat yet."));
      return;
    }
    const accountId = user?.id;
    if (!accountId) return;
    if (!(await confirmDelete(t("Your message and call history will be hidden from this account. Other participants keep their copies. Your outgoing live-location shares will stop.")))) return;
    try {
      await api.clearStorage(accountId);
      await refresh(accountId);
      notify(t("Your message and call history were cleared. Connections were kept."), 5000);
    } catch (error) {
      notify(error instanceof Error ? error.message : t("That could not be cleared. Try again."));
    }
  };

  /** Back to the sign-in page, with nothing of the account left on the screen. */
  const { locked } = useLock();
  const onCall = useRef(false);
  onCall.current = Boolean(callSession.activeCall);
  useCover(Boolean(storyAuthor || creating || callSession.activeCall));
  useEffect(() => keepOpenWhile(() => onCall.current), []);
  const leaveDevice = (why = "") => {
    if (user) dropLocks(user.id);
    // Another account waiting on this device comes in instead.
    if (user && afterSignOut(user.id)) return;
    removePasscode();
    localStorage.removeItem(userStorageKey);
    deviceId.current = "";
    pushOn.current = false;
    setPrefsAccount("");
    setDraftsAccount("");
    setStickersAccount("");
    setUser(null);
    setProfileTargetId("");
    setProfileAvatarUrl("");
    setData(null);
    setSelectedId("");
    setNewDevice(null);
    setLinking("");
    setSignInProblem(why);
    setPage(startPage);
    setTrail([]);
    setCreating(null);
    setStoryAuthor(null);
    setHasNews(false);
    scrollMemory.current.clear();
  };

  const signOut = async () => {
    // Encrypted messages cannot be brought back once the last keys are gone.
    if (sealingNow()?.wouldLose() && !await confirmDelete(t("You have no recovery key. If this is your only device, your encrypted messages are lost."), t("Sign out"), t("Sign out"))) return;
    try {
      await stopLiveLocationShare();
    } catch (error) {
      notify(error instanceof Error ? error.message : t("The live location share could not be stopped."));
    }
    if (user && !isSupabaseChatMode) await turnOffPush(user.id).catch(() => undefined);
    try {
      await api.logout();
    } catch (error) {
      notify(error instanceof Error ? error.message : t("You could not be signed out. Check your connection."));
      return;
    }
    // Only this device: the others stay signed in, and Settings › Devices ends them.
    if (user) await wipeAccount(user.id).catch(() => undefined);
    await clearSession();
    leaveDevice();
  };

  const deleteAccount = async (confirmationEmail: string, proof?: string) => {
    if (!user) return;
    if (isSupabaseChatMode) {
      notify(t("Account deletion is managed in Supabase Auth for hosted chat."));
      return;
    }
    await api.deleteAccount(user.id, confirmationEmail, proof);
    await wipeAccount(user.id).catch(() => undefined);
    await clearSession();
    localStorage.removeItem(`inchat-notifications-${user.id}`);
    localStorage.removeItem(`inchat-theme-${user.id}`);
    localStorage.removeItem(`inchat-reels-autoplay-${user.id}`);
    localStorage.removeItem(`inchat-reels-loop-${user.id}`);
    const active = liveLocationRef.current;
    if (active && active.watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(active.watchId);
    if (locationExpiryTimer.current !== null) window.clearTimeout(locationExpiryTimer.current);
    locationExpiryTimer.current = null;
    setActiveLocation(null);
    leaveDevice();
  };

  /** Lights the dot on the heart when something happened since the notifications were last opened. */
  const loadNotifications = async () => {
    if (!user) return [];
    const { items } = await api.notifications(user.id);
    const seen = localStorage.getItem(seenKey(user.id)) ?? "";
    setHasNews(page !== "Notifications" && items.some((item) => item.createdAt > seen && !getPrefs().notifications.off.includes(item.type === "like" ? "likes" : item.type === "repost" ? "reposts" : item.type === "follow" ? "follows" : item.type === "accepted" ? "requests" : "comments")));
    return items;
  };
  checkNewsRef.current = () => { if (!isSupabaseChatMode) void loadNotifications().catch(() => undefined); };
  const openNotifications = async () => {
    const items = await loadNotifications();
    if (user) localStorage.setItem(seenKey(user.id), [...items.map((item) => item.createdAt), ...(data?.incomingRequests ?? []).map((request) => request.createdAt)].sort().pop() ?? new Date().toISOString());
    setHasNews(false);
    return items;
  };
  useEffect(() => { if (data) checkNewsRef.current(); }, [Boolean(data), user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [themeOffer, setThemeOffer] = useState<ThemeId | "">("");
  // A shared link such as /?post=… opens that post once the account is loaded.
  useEffect(() => {
    if (!data || linkOpened.current || isSupabaseChatMode) return;
    linkOpened.current = true;
    const asked = new URLSearchParams(window.location.search);
    // Someone invited this person: their profile comes first, with Connect on it (src/get/main.ts keeps the name).
    const inviter = window.location.search ? "" : takeInviter().toLowerCase();
    const host = inviter ? data.directory.find((item) => item.username?.toLowerCase() === inviter && item.status !== "connected") : undefined;
    if (host) { openProfile(host.id); return; }
    if (asked.has("share")) {
      window.history.replaceState(window.history.state, "", "/");
      void takeShared().then((found) => found ? setShared(found) : notify(t("Nothing came through from the other app. Try sharing again.")), () => notify(t("What was shared could not be read.")));
      return;
    }
    if (asked.get("folder")) {
      if (groupsOn) setFolderCode(asked.get("folder")!.slice(0, 40));
      window.history.replaceState(window.history.state, "", "/");
      return;
    }
    if (["chat", "call", "open", "link"].some((name) => asked.has(name))) {
      openLinkRef.current(window.location.search);
      window.history.replaceState(window.history.state, "", "/");
      return;
    }
    const offered = asked.get("theme") ?? "";
    if (isThemeId(offered)) { setThemeOffer(offered); window.history.replaceState(window.history.state, "", "/"); return; }
    const id = asked.get("post");
    const name = /^\/profile\/([^/]+)\/?$/.exec(window.location.pathname)?.[1];
    if (!id && !name) return;
    window.history.replaceState(window.history.state, "", "/");
    if (id) {
      if (data.feed.find((post) => post.id === id)?.kind === "reel") openReel(id);
      else openPosts("Post", [id], id);
    } else if (name) {
      const wanted = cleanUsername(decodeURIComponent(name));
      const person = [{ id: data.user.id, username: data.user.username }, ...data.directory].find((item) => item.username?.toLowerCase() === wanted);
      if (person) openProfile(person.id);
      else notify(t("There is no account called @{name}.", { name: wanted }));
    }
  }, [Boolean(data)]); // eslint-disable-line react-hooks/exhaustive-deps

  // Notifications open a chat, a call or a page.
  const [answering, setAnswering] = useState("");
  useEffect(() => {
    const call = callSession.activeCall;
    if (!answering || call?.id !== answering || call.status !== "incoming") return;
    setAnswering("");
    void callSession.acceptCall().catch((error: unknown) => notify(error instanceof Error ? error.message : t("Could not answer the call.")));
  }, [answering, callSession.activeCall?.id, callSession.activeCall?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const openLinkRef = useRef<(link: string) => void>(() => undefined);
  openLinkRef.current = (link) => {
    const asked = new URL(link, window.location.origin).searchParams;
    const chatId = asked.get("chat");
    const target = asked.get("open");
    if (chatId) {
      openChat(chatId);
      if (asked.get("reply") === "1") void takeReply().then((reply) => { if (reply?.chatId === chatId) sendText(chatId, reply.text, undefined, reply.id); }).catch(() => undefined);
    }
    else if (asked.get("link")) setLinking(asked.get("link")!);
    else if (asked.get("call") && asked.get("answer") === "1") setAnswering(asked.get("call")!);
    else if (target === "calls") openPage("Calls");
    else if (target === "notifications") openPage("Notifications");
    else if (target === "contacts") openPage("Contacts");
    else if (target === "messages") openPage("Chats");
    else if (target === "settings") openPage("Settings");
    else if (target === "search") openPage("Explore");
    else if (target === "create") setCreating({ mode: "post" });
    else if (target === "devices" || target === "two-step") pushPage({ page: "Settings", section: target === "devices" ? "devices" : "twoStep" });
  };
  useEffect(() => {
    // The service worker opens a link, asks which chat is on the screen, or hands over words typed in a notification.
    const onMessage = (event: MessageEvent<{ type?: string; url?: string; chatId?: string; text?: string; id?: string }>) => {
      const { type, url, chatId = "", text = "", id = "" } = event.data ?? {};
      if (type === "inchat:open" && url) openLinkRef.current(url);
      else if (type === "inchat:reading") event.ports[0]?.postMessage(!document.hidden && !isLocked() && openChatId.current === chatId);
      else if (type === "inchat:reply") {
        const known = Boolean(text && id) && chatNames.current.has(chatId);
        event.ports[0]?.postMessage(known);
        if (known) sendText(chatId, text, undefined, id);
      }
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => navigator.serviceWorker?.removeEventListener("message", onMessage);
  }, []);

  const saveProfile = async (fields: ProfileFields & { name?: string }) => {
    if (!user) return;
    if (isSupabaseChatMode) {
      localStorage.setItem(`inchat-profile-${user.id}`, JSON.stringify(fields));
      setProfileAvatarUrl(fields.avatarUrl);
      return;
    }
    const photo = fields.avatarUrl.startsWith("data:") ? (await api.uploadMedia(user.id, fileFromDataUrl(fields.avatarUrl, "profile-photo.jpg"))).id : fields.avatarUrl ? undefined : null;
    const renamed = fields.name && fields.name !== user.name ? fields.name : undefined;
    await api.saveProfile(user.id, { name: renamed, username: fields.username, bio: fields.bio, pronouns: fields.pronouns, ...(photo === undefined ? {} : { avatarMediaId: photo }) });
    if (renamed) {
      const named = { ...user, name: renamed };
      localStorage.setItem(userStorageKey, JSON.stringify(named));
      setUser(named);
    }
    localStorage.removeItem(`inchat-profile-${user.id}`);
    await refresh(user.id);
    notify(t("Profile updated."));
  };
  useEffect(() => {
    if (!data || !user || isSupabaseChatMode) return;
    setFaces([...data.directory, ...data.chats, { id: user.id, avatarUrl: data.user.avatarUrl }]);
    setProfileAvatarUrl(data.user.avatarUrl ?? "");
    rememberAccount({ ...user, username: data.user.username, avatarUrl: data.user.avatarUrl });
    // A name colour chosen before others could see it goes to the profile once.
    const chosen = getPrefs().nameColor;
    if (!data.user.nameColor && chosen !== nameColors[0]) void api.saveProfile(user.id, { nameColor: chosen }).catch(() => undefined);
    // A profile made before profiles were shared moves from this device to the account once.
    const old = localProfile(user.id);
    if (!old || data.user.avatarUrl || data.user.bio) return;
    localStorage.removeItem(`inchat-profile-${user.id}`);
    void saveProfile({ username: cleanUsername(old.username ?? ""), bio: old.bio ?? "", pronouns: old.pronouns ?? "", avatarUrl: old.avatarUrl ?? "" })
      .catch(() => localStorage.setItem(`inchat-profile-${user.id}`, JSON.stringify(old)));
  }, [data, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!authReady) return <div className="app-shell loading-shell"><section className="loading-card" role="status">{t("Checking your secure session…")}</section></div>;
  if (!user) return <div className={`app-shell${darkMode ? " theme-dark" : ""}`}>{waitingAccounts("").length > 0 && <button type="button" className="login-back-account" onClick={() => cancelAdd()}><Icon name="back" size={18} />{t("Back to {name}", { name: waitingAccounts("")[0].name })}</button>}<Suspense fallback={null}><LoginPage onLogin={handleLogin} onProvider={(provider) => signInWith(provider)} onPhone={signInByPhone} onSendCode={sendPhoneCode} onVerifyCode={verifyPhone} onResetPassword={resetPassword} onResend={resendConfirmation} passwordRecovery={passwordRecovery} onUpdatePassword={updatePassword} mfaPending={secondStep || Boolean(mfaChallenge)} mfaByApp={secondStep} onLostPhone={api.startRecovery} onVerifyMfa={verifyMfaLogin} onPasskey={enterByPasskey} onCancelMfa={cancelMfaLogin} error={signInProblem} darkMode={darkMode} onToggleTheme={revealTheme} /></Suspense></div>;
  const callScreen = callSession.activeCall && <CallOverlay
      theme={data?.chatPreferences.find((preference) => preference.contactId === callSession.activeCall?.peerId)?.theme ?? defaultChatTheme}
      darkMode={darkMode}
      viewerId={user.id}
      peerOnline={Boolean(data?.chats.find((chat) => chat.id === callSession.activeCall?.peerId)?.online)}
      peerAdmin={Boolean(data?.chats.find((chat) => chat.id === callSession.activeCall?.peerId)?.admin)}
      call={callSession.activeCall}
      presenceHidden={Boolean(data?.chats.find((chat) => chat.id === callSession.activeCall?.peerId)?.presenceHidden)}
      cameraFacing={callSession.cameraFacing}
      ownPictureStopped={callSession.ownPictureStopped}
      theirPictureStopped={callSession.theirPictureStopped}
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
      loudSpeaker={callSession.loudSpeaker}
      sinkId={callSession.sinkId}
      onToggleSpeaker={callSession.toggleSpeaker}
      rings={rings}
      onToggleRing={() => setRingChoice({ id: callSession.activeCall?.id ?? "", on: !rings })}
      onToggleNoiseSuppression={callSession.toggleNoiseSuppression}
      onToggleAudioTouchUp={callSession.toggleAudioTouchUp}
      onError={notify}
    />;
  const confirmation = deleteConfirmation && <ConfirmSheet title={deleteConfirmation.title} message={deleteConfirmation.message} action={deleteConfirmation.action ?? t("Delete")} onClose={() => setDeleteConfirmation(null)} onCancel={() => resolveDeleteConfirmation(false)} onConfirm={() => resolveDeleteConfirmation(true)} />;
  // While it is locked nothing else is on the page at all, so there is nothing to look behind.
  if (locked) return <div className={`app-shell${darkMode ? " theme-dark" : ""}`}><LockScreen onForgot={() => void signOut()} />{callScreen}{confirmation}</div>;
  if (!data && !isInitialLoading) return <div className="app-shell loading-shell">
    <main className="loading-error-main">
      <section className="loading-error-card" role="status">
        <strong>{t("INChat is taking longer than usual")}</strong>
        <p>{t("Check your connection. Your chats open here by themselves as soon as they arrive.")}</p>
        <div className="loading-error-actions">
          <button className="primary-button" type="button" onClick={() => void retryInitialLoad()}>{t("Try again")}</button>
          <button className="text-button" type="button" onClick={signOut}>{t("Sign out")}</button>
        </div>
      </section>
    </main>
  </div>;
  if (!data) return <div className={`app-shell is-authenticated so-loading${darkMode ? " theme-dark" : ""}`} aria-busy="true" aria-label={t("Loading INChat")} role="status">
    <main className="main-content"><section className="so-page so-home">
      <header className="so-bar so-home-bar"><span className="so-icon" /><h1 className="so-wordmark"><Logo height={30} />INChat</h1><span className="so-icon" /></header>
      <div className="so-stories">{Array.from({ length: 6 }, (_, index) => <div className="so-story" key={index}><span className="skeleton-block" /></div>)}</div>
      {Array.from({ length: 2 }, (_, index) => <div className="so-post" key={index}><div className="so-row is-loading"><span className="skeleton-block" /><span className="skeleton-block" /></div><span className="skeleton-block so-media" /></div>)}
    </section></main>
    <nav className="bottom-nav so-nav" aria-hidden="true">{Array.from({ length: 5 }, (_, index) => <span className="nav-item" key={index}><span className="skeleton-block" /></span>)}</nav>
  </div>;

  const account: User = { ...user, username: data.user.username, bio: data.user.bio, pronouns: data.user.pronouns, avatarUrl: data.user.avatarUrl, nameColor: data.user.nameColor, coverColor: data.user.coverColor, replyIcon: data.user.replyIcon, birthday: data.user.birthday, phone: data.user.phone };
  const people = peopleOf(data.directory);
  acceptedFollows.current = new Set(data.following.filter((relation) => relation.status === "accepted").map((relation) => relation.followeeId));
  const followState = (id: string): FollowState => id === user.id ? "self"
    : acceptedFollows.current.has(id) ? "following"
      : data.incomingRequests.some((request) => request.senderId === id) ? "incoming"
        : people.get(id)?.status === "outgoing" ? "requested" : "none";
  const social: Social = {
    user, admin: Boolean(data.user.admin), phone: data.user.phone ?? "", username: data.user.username || storedUsername(user), avatarUrl: profileAvatarUrl, people, chats: data.chats, feed: data.feed, updates: data.updates, notes: data.notes, requests: data.incomingRequests, following: data.following,
    autoplay: reelsAutoplay, loopReels, followState,
    toggleFollow: (id) => toggleProfileFollow(id, acceptedFollows.current.has(id)),
    connect: sendConnectionRequest,
    answerRequest: (id, accept) => accept ? acceptConnectionRequest(id, false) : declineConnectionRequest(id),
    openPage, openProfile, openPosts, openReel, openShared, openChat, openSearch: openSearchResults,
    feedEnd: data.feedNext?.before ?? "", loadOlderPosts, loadPost, loadHistory, clearHistory,
    openCreate: (mode, options) => { if (isSupabaseChatMode) notify(t("Sharing posts is not available in hosted Supabase chat.")); else setCreating({ mode, options }); },
    openStory: setStoryAuthor,
    react: feedAction, comment: addFeedComment, deleteComment: deleteFeedComment, loadComments: loadFeedComments, sharePost: shareFeedPost, updatePost: updateFeedPost, deletePost: deleteFeedPost,
    sendText: async (chatId, text) => { await api.sendMessage(user.id, chatId, text); await refresh(user.id); },
    publishStory: publishUpdate, viewStory: viewUpdate, deleteStory: deleteUpdate, createPost: createFeedPost, createNote, deleteNote,
    refresh: () => refresh(user.id), notify,
  };
  const profileDirectoryUser = data.directory.find((person) => person.id === profileTargetId);
  const profileChat = data.chats.find((chat) => chat.id === profileTargetId);
  const profilePost = data.feed.find((post) => post.authorId === profileTargetId);
  const profileUpdate = data.updates.find((update) => update.authorId === profileTargetId);
  const profileOwner: User = profileTargetId === user.id ? (isSupabaseChatMode ? user : account) : {
    id: profileTargetId,
    username: profileDirectoryUser?.username ?? profileChat?.username,
    bio: profileDirectoryUser?.bio ?? profileChat?.bio,
    pronouns: profileDirectoryUser?.pronouns,
    avatarUrl: profileDirectoryUser?.avatarUrl ?? profileChat?.avatarUrl,
    name: profileDirectoryUser?.name ?? profileChat?.name ?? profilePost?.authorName ?? profileUpdate?.authorName ?? t("INChat member"),
    email: "",
    createdAt: "",
  };
  const isOwnProfile = profileOwner.id === user.id;
  const navPage = goingTo ?? trail[0]?.page ?? page;
  const isMobileChat = page === "Chats" && mobileChatOpen && !pageLock;

  const [sharingBefore, sharingAfter = ""] = t("Sharing live location with {name}").split("{name}");
  const [sharedBefore, sharedAfter = ""] = t("{name} is sharing live location with you").split("{name}");
  const [untilBefore, untilAfter = ""] = t("until {time}").split("{time}");
  return <SocialProvider value={social}><PostSheets key={user.id}><div className={`app-shell is-authenticated${darkMode || page === "Reels" ? " theme-dark" : ""}${page === "Chats" ? " is-chats-page" : ""}${page === "Reels" && !pageLock ? " is-reels-page" : ""}${page === "History" ? " is-whole-page" : ""}${isMobileChat ? " is-mobile-chat" : ""}`}>
    {/* "Tap to return to the call" stands here while a call is small (CallOverlay.tsx). */}
    <div id="call-strip" className="call-strip-place" />
    <ApprovalDesk />
    {newDevice && <NewSignIn key={newDevice.id} device={newDevice} onClose={() => setNewDevice(null)} />}
    {undoToasts.map((toast, index) => <div className="undo-delete-bar is-floating" role="status" key={toast.key} style={{ "--undo-at": undoToasts.length - 1 - index } as CSSProperties}><span>{toast.label}</span><button type="button" onClick={toast.undo}>{t("Undo")} <small>{t("{count}s", { count: toast.left })}</small></button></div>)}
    {!isSupabaseChatMode && !notificationsOn && !isMobileChat && page !== "Reels" && <AskForAlerts key={`ask-${user.id}`} userId={user.id} onTurnOn={turnOnNotifications} />}
    {!isSupabaseChatMode && notificationsOn && !isMobileChat && page !== "Reels" && <GetTheApp />}
    {banner && banner.chatId !== openChatId.current && <MessageBanner key={banner.key} banner={banner} avatarUrl={hides(banner.chatId) ? undefined : data.chats.find((chat) => chat.id === banner.chatId)?.avatarUrl} onOpen={() => { setBanner(null); openLinkRef.current(`/?chat=${encodeURIComponent(banner.chatId)}`); }} onClose={() => setBanner(null)} />}
    <ProgressHost />
    {liveLocation && <div className="live-location-bar" role="status"><Icon name="location" size={17} /><span>{liveLocation.senderId === user.id ? <>{sharingBefore}<strong>{liveLocation.contactName}</strong>{sharingAfter}</> : <>{sharedBefore}<strong>{liveLocation.contactName}</strong>{sharedAfter}</>} {untilBefore}{clockTime(new Date(liveLocation.expiresAt), language)}{untilAfter}</span>{liveLocation.senderId === user.id && <button type="button" onClick={() => void stopLiveLocationShare().then(() => notify(t("Live location sharing stopped."))).catch((error: unknown) => notify(error instanceof Error ? error.message : t("Could not stop live location sharing.")))}>{t("Stop sharing")}</button>}</div>}
    <main ref={mainRef} key={screenKey} className={`main-content${slideFrom ? ` slide-from-${slideFrom}` : ""}`} onAnimationEnd={(event) => { if (event.target === event.currentTarget) setSlideFrom(""); }} onTouchStart={startPageSwipe} onTouchMove={movePageSwipe} onTouchEnd={finishPageSwipe} onTouchCancel={() => { pageSwipeStart.current = null; resetSwipe(true); }}>
      {pageLock ? <LockGate key={pageLock} item={pageKey(pageLock)} title={t("{page} is locked", { page: t({ Home: "Home", Reels: "Reels", Chats: "Messages", Explore: "Search page", Profile: "Profile", Settings: "Settings" }[pageLock]) })} asks onBack={trail.length ? goBack : undefined} onForgot={() => void signOut()} /> : <Suspense fallback={<div className="page-skeleton" aria-busy="true" aria-label={t("Loading")}><span /><span /><span /><span /></div>}>
      {page === "Home" && <HomePage hasNews={hasNews || data.incomingRequests.some((request) => request.createdAt > (localStorage.getItem(seenKey(user.id)) ?? ""))} />}
      {page === "Notifications" && <NotificationsPage load={openNotifications} onBack={goBack} deviceAlerts={notificationsOn} onToggleDeviceAlerts={() => void toggleNotifications()} />}
      {page === "Posts" && postsView && <PostsPage view={postsView} onBack={goBack} />}
      {page === "History" && <HistoryPage onBack={goBack} />}
      {page === "Chats" && (showNewMessage
        ? <NewMessageModal search={newMessageSearch} setSearch={setNewMessageSearch} onClose={() => { setShowNewMessage(false); setNewMessageSearch(""); }} onOpenProfile={openProfile} />
        : <ChatsPage user={user} onForgotLock={() => void signOut()} chats={filteredChats} calls={data.calls} selectedChat={selectedChat} selectedId={selectedId} search={search} setSearch={setSearch} mobileOpen={mobileChatOpen} pendingRequestCount={data.incomingRequests.length} chatTheme={selectedChatTheme} showPresenceStatus={showPresenceStatus} typingUserIds={typingUserIds} onTypingChange={emitTyping} onCall={(contactId, kind) => startCall(contactId, kind)} onSelect={selectChat} onBack={closeChat} onNewMessage={() => { setNewMessageSearch(""); setShowNewMessage(true); }} allChats={shownChats} listActions={{ darkMode, onToggleTheme: revealTheme, onOpenContacts: () => openPage("Contacts"), onOpenCalls: () => openPage("Calls") }} onDeleteMessages={deleteMessages} onDeleteCall={dropCall} onPatchMessage={patchMessage} onLoadOlderMessages={loadOlderMessages} onRefreshChat={refreshChat} onSend={sendMessage} onPollVote={(pollId, optionId, selected) => void votePoll(pollId, optionId, selected).catch((error: unknown) => notify(error instanceof Error ? error.message : t("Could not vote in this poll.")))} onEventRsvp={(eventId, response) => void rsvpEvent(eventId, response).catch((error: unknown) => notify(error instanceof Error ? error.message : t("Could not update your event response.")))} onShareLocation={shareLocation} onCreatePoll={createPoll} onCreateEvent={createEvent} onShareContact={shareContact} onThemeChange={changeChatTheme} onSearchExplore={openSearchResults} onOpenProfile={openProfile} />)}
      {page === "Contacts" && <ContactsPage contacts={data.chats} showPresenceStatus={showPresenceStatus} onOpenChat={(chat) => { openPage("Chats"); chooseNewMessage(chat); }} onOpenCalls={() => openPage("Calls")} onAdd={() => { openPage("Chats"); setNewMessageSearch(""); setShowNewMessage(true); }} notify={notify} onOpenProfile={openProfile} onBack={goBack} />}
      {page === "Explore" && <ExplorePage initialQuery={exploreQuery} />}
      {page === "Reels" && <ReelsPage initialPostId={reelId} onBack={trail.length ? goBack : undefined} />}
      {page === "Calls" && <CallsPage calls={data.calls} onCall={(contactId, kind) => void startCall(contactId, kind)} onDeleteCall={askToRemoveCall} onClearCallHistory={() => void clearCallHistory()} onOpenProfile={openProfile} onBack={goBack} />}
      {page === "Profile" && <ProfilePage key={profileOwner.id} user={profileOwner} isOwnProfile={isOwnProfile} connectionStatus={isOwnProfile ? "self" : profileDirectoryUser?.status ?? "available"} connectionsList={isOwnProfile ? data.directory.filter((person) => person.status === "connected") : []} directory={data.directory} darkMode={darkMode} onToggleTheme={revealTheme} onOpenProfile={openProfile} onGoBack={goBack} onOpenSettings={() => openPage("Settings")} onOpenArchive={() => { historyAt.part = "archive"; openPage("History"); }} onMessage={() => {
        if (data.chats.some((chat) => chat.id === profileOwner.id)) openChat(profileOwner.id);
        else if (followState(profileOwner.id) === "requested") notify(t("Your request is waiting. You can chat once it is accepted."));
        else void sendConnectionRequest(profileOwner.id);
      }} onSaveProfile={saveProfile} />}
      {page === "Settings" && <SettingsPage key={tabResetKey} startSection={settingsSection} onBack={trail.length ? goBack : undefined} user={account} avatarUrl={profileAvatarUrl} storage={data.storage} notificationsOn={notificationsOn} darkMode={darkMode} showPresenceStatus={showPresenceStatus} reelsAutoplay={reelsAutoplay} loopReels={loopReels} onToggleNotifications={() => void toggleNotifications()} onAllowNotifications={turnOnNotifications} onThemeMode={(mode) => {
        setPrefs({ themeMode: mode });
        if (mode === "system" || mode === "schedule") return;
        setDarkMode(mode === "dark");
        localStorage.setItem(`inchat-theme-${user.id}`, mode);
      }} onRenamed={(renamed) => { localStorage.setItem(userStorageKey, JSON.stringify(renamed)); setUser(renamed); }} onTogglePresenceStatus={togglePresenceStatus} onToggleReelsAutoplay={toggleReelsAutoplay} onToggleLoopReels={toggleLoopReels} onClearStorage={() => void clearStorage()} onSignOut={signOut} onOpenProfile={() => openProfile(user.id)} onDeleteAccount={deleteAccount} chats={data.chats} onToggleTheme={revealTheme} onChanged={() => void refreshCurrentUser()} />}
      </Suspense>}
    </main>
    <Shortcuts onPage={openPage} onNewMessage={() => { openPage("Chats"); setNewMessageSearch(""); setShowNewMessage(true); }} onStep={(by) => {
      const order = shownChats.filter((chat) => !chat.archived);
      if (!order.length) return;
      const at = order.findIndex((chat) => chat.id === selectedId);
      openChat(order[(at + by + order.length) % order.length].id);
    }} />
    {callScreen}
    <BottomNav page={navPage} onNavigate={(next) => openPage(next)} supabaseChatMode={isSupabaseChatMode} unreadCount={badgeCount ? unreadMessageCount : 0} />
    {storyAuthor && <StoryViewer key={storyAuthor} authorId={storyAuthor} onClose={() => setStoryAuthor(null)} />}
    {creating && <Suspense fallback={<div className="so-create" aria-busy="true" />}><CreatePage mode={creating.mode} options={creating.options} onClose={(shared) => {
      setCreating(null);
      if (shared === "reel") openPage("Reels");
      else if (shared) openPage("Home");
    }} /></Suspense>}
    {linking && <LinkSheet key={linking} id={linking} onClose={() => { setLinking(""); window.dispatchEvent(new Event("inchat:devices")); }} />}
    {themeOffer && <ThemeOffer id={themeOffer} night={darkMode} onClose={() => setThemeOffer("")} />}
    {folderCode && <FolderInviteSheet code={folderCode} onClose={() => setFolderCode("")} onJoined={(message) => { setFolderCode(""); notify(message, 5000); if (user) void refresh(user.id).catch(() => undefined); openPage("Chats"); }} />}
    {shared && <ShareIntoSheet shared={shared} chats={shownChats} onClose={() => setShared(null)} onPick={(chat) => {
      const files = shared.files.filter(canSend);
      const blocked = shared.files.find((file) => !canSend(file));
      if (files.length) sendFiles(chat.id, files, shared.text);
      else if (!blocked) setDraft((current) => current ? `${current} ${shared.text}` : shared.text, chat.id);
      setShared(null);
      openChat(chat.id);
      if (blocked) notify(t("Cannot send this kind of file: {name}", { name: blocked.name }));
      else if (files.length) notify(files.length === 1 ? t("Sending 1 file to {name}.", { name: chat.name }) : t("Sending {count} files to {name}.", { count: files.length, name: chat.name }));
    }} />}
    {confirmation}
    {callToRemove && <DeleteCallSheet name={callToRemove.name} onClose={() => setCallToRemove(null)} onDelete={(everyone) => void removeCall(callToRemove.id, everyone)} />}
    {toast && <div ref={aboveTheComposer} className="toast" key={toast} role="status"><span className="toast-check"><Icon name={tellsOfProblem(toast) ? "close" : "check"} size={15} /></span><span className="toast-text">{toast}</span></div>}
  </div></PostSheets></SocialProvider>;
}

export default App;
