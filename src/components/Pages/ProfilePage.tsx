import { labels } from "../../i18n/labels";
import { birthdayText } from "./ProfileLook";
import { ChannelLink } from "./PersonalChannel";
import { coverVars, iconList, readCover } from "../../utils/looks";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type TouchEvent as ReactTouchEvent } from "react";
import { Avatar } from "../Avatar";
import { Icon } from "../Icon";
import type { DirectoryUser, FeedPost, ProfileInfo, User } from "../../types";
import { getImageCropGeometry } from "../../utils/cropImage";
import type { ImageCropSettings } from "../../utils/cropImage";
import { cleanUsername, handle } from "../../utils/username";
import { ProfileOptions } from "./ProfileOptions";
import { GradientQr } from "../Form/GradientQr";
import { TryAgain } from "./SettingsSections";
import { ThemeToggle } from "../Layout/ThemeToggle";
import { Glyph, type GlyphName } from "../Social/Glyph";
import { Face, FaceButton, FollowButton, useSocial } from "../Social/context";
import { groupStories } from "../Social/Stories";
import { PullToRefresh } from "../Social/usePull";
import { Sheet } from "../Chats/Dialogs";
import { PostGrid } from "./ExplorePage";
import { MoreBelow } from "../Social/MoreBelow";
import { api, ApiError } from "../../services/api";
import { setPrefs, usePrefs, type SetupTip } from "../../utils/prefs";
import { t } from "../../i18n";
import { photoCopy } from "../../utils/speed";

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

type ProfileFields = { name: string; username: string; pronouns: string; bio: string; avatarUrl: string };
type ProfileModal = "edit" | "share" | "discover" | "followers" | "following" | null;
type ProfileTab = "posts" | "reels" | "reposts" | "people";

function readProfile(user: User): ProfileFields {
  // The server's copy is the one everybody sees.
  if (user.username !== undefined) return { name: user.name, username: user.username || cleanUsername(user.name), pronouns: user.pronouns ?? "", bio: user.bio ?? "", avatarUrl: user.avatarUrl ?? "" };
  try {
    const stored = JSON.parse(localStorage.getItem(`inchat-profile-${user.id}`) ?? "null") as Partial<ProfileFields> | null;
    return { name: stored?.name || user.name, username: cleanUsername(stored?.username ?? "") || cleanUsername(user.name), pronouns: stored?.pronouns || "", bio: stored?.bio || "", avatarUrl: stored?.avatarUrl || "" };
  } catch {
    return { name: user.name, username: cleanUsername(user.name), pronouns: "", bio: "", avatarUrl: "" };
  }
}

const shareTargets = [
  { id: "whatsapp", label: "WhatsApp", icon: "chat", buildUrl: (url: string, text: string) => `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}` },
  { id: "telegram", label: "Telegram", icon: "send", buildUrl: (url: string, text: string) => `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}` },
  { id: "facebook", label: "Facebook", icon: "share", buildUrl: (url: string) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}` },
  { id: "linkedin", label: "LinkedIn", icon: "link", buildUrl: (url: string) => `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}` },
  { id: "x", label: "X", icon: "share", buildUrl: (url: string, text: string) => `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}` },
] as const;

export function ProfilePage({ user, isOwnProfile, connectionStatus, connectionsList, directory, darkMode, onToggleTheme, onOpenProfile, onGoBack, onOpenSettings, onOpenArchive, onMessage, onSaveProfile }: {
  user: User;
  isOwnProfile: boolean;
  connectionStatus: DirectoryUser["status"] | "self";
  connectionsList: DirectoryUser[];
  directory: DirectoryUser[];
  darkMode: boolean;
  onToggleTheme: (x: number, y: number) => void;
  onOpenProfile: (userId: string) => void;
  onGoBack: () => void;
  onOpenSettings: () => void;
  onOpenArchive: () => void;
  onMessage: () => void;
  onSaveProfile: (fields: ProfileFields) => Promise<void>;
}) {
  const { user: viewer, feedEnd, loadOlderPosts, feed, updates, notes, people, followState, openPosts, openReel, openCreate, openStory, refresh, notify } = useSocial();
  const [modal, setModal] = useState<ProfileModal>(null);
  const [tab, setTab] = useState<ProfileTab>("posts");
  const [info, setInfo] = useState<ProfileInfo | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [hiddenSuggestions, setHiddenSuggestions] = useState<string[]>([]);
  const [noteShown, setNoteShown] = useState(false);
  const { hiddenTips } = usePrefs();
  const root = useRef<HTMLElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const panels = useRef<(HTMLDivElement | null)[]>([]);
  const swipe = useRef<{ x: number; y: number; axis: "" | "x" | "y"; dx: number } | null>(null);
  const [fields, setFields] = useState<ProfileFields>(() => readProfile(user));
  const [photoDraft, setPhotoDraft] = useState("");
  const [photoDimensions, setPhotoDimensions] = useState<{ width: number; height: number } | null>(null);
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffset, setCropOffset] = useState({ x: 0, y: 0 });
  const cropDrag = useRef<{ startX: number; startY: number; cropX: number; cropY: number; panX: number; panY: number } | null>(null);
  const [profileSaveError, setProfileSaveError] = useState("");
  const [usernameError, setUsernameError] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const myPosts = feed.filter((post) => post.authorId === user.id);
  // This person's posts from before the ones that everyone's feed holds.
  const [older, setOlder] = useState(true);
  useEffect(() => setOlder(true), [user.id]);
  const moreOfThem = feedEnd && older ? <MoreBelow near="60% 0px" onNear={() => void loadOlderPosts(user.id).then(setOlder, () => setOlder(false))} /> : null;
  const posts = myPosts.filter((post) => post.kind === "post");
  const reels = myPosts.filter((post) => post.kind === "reel");
  const state = followState(user.id);
  const locked = !isOwnProfile && (people.get(user.id)?.private ?? false);
  const look = { ...user, ...(isOwnProfile ? {} : people.get(user.id) ?? {}) };
  // The profile's colour or gradient, and its icons when the owner asked for them.
  const cover = readCover(look.coverColor);
  const coverIcons = iconList(cover.icons);
  const reposts = (info?.repostedIds ?? feed.filter((post) => isOwnProfile && post.reposted).map((post) => post.id)).flatMap((id) => feed.filter((post) => post.id === id));
  const stories = groupStories(updates, viewer.id).find((group) => group.authorId === user.id);
  const note = notes.find((item) => item.authorId === user.id);
  const [infoProblem, setInfoProblem] = useState("");
  const loadInfo = () => api.profileInfo(user.id, viewer.id).then((found) => { setInfo(found); setInfoProblem(""); })
    .catch((cause: unknown) => setInfoProblem(cause instanceof Error ? cause.message : "This profile did not load."));
  const statsKey = `${user.id}:${state}:${myPosts.length}`;
  useEffect(() => { void loadInfo(); }, [statsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // On a phone a swipe from the edge or the phone's own Back leaves; on a computer the cross or Escape. Open sheets close first (layers.ts).
  const leave = useRef(onGoBack);
  leave.current = onGoBack;
  useEffect(() => {
    if (isOwnProfile) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !(event.target instanceof HTMLElement && event.target.closest("input, textarea"))) leave.current?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOwnProfile]);
  // Once the big button has scrolled away, a small one shows in the corner.
  useEffect(() => {
    const page = root.current?.closest<HTMLElement>(".main-content");
    if (!page) return;
    const onScroll = () => setScrolled(page.scrollTop > 220);
    page.addEventListener("scroll", onScroll, { passive: true });
    return () => page.removeEventListener("scroll", onScroll);
  }, []);
  const profileUrl = `${window.location.origin}/profile/${encodeURIComponent(fields.username)}`;
  const photoCropPreviewStyle = photoDimensions
    ? getImageCropGeometry(photoDimensions.width, photoDimensions.height, { aspect: "square", zoom: cropZoom, ...cropOffset }).previewStyle
    : { display: "none" };

  useEffect(() => {
    if (modal !== "edit") setFields(readProfile(user));
  }, [user.id, user.name, user.username, user.bio, user.pronouns, user.avatarUrl]); // eslint-disable-line react-hooks/exhaustive-deps


  const cropPhoto = (source: string, zoom: number, x: number, y: number) => new Promise<string>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const settings: ImageCropSettings = { aspect: "square", zoom, x, y };
      const geometry = getImageCropGeometry(image.naturalWidth, image.naturalHeight, settings);
      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 512;
      const context = canvas.getContext("2d");
      if (!context) { reject(new Error("Profile photo cropping is unavailable in this browser.")); return; }
      context.drawImage(image, geometry.sourceX, geometry.sourceY, geometry.cropWidth, geometry.cropHeight, 0, 0, 512, 512);
      try { resolve(canvas.toDataURL("image/jpeg", .9)); }
      catch { reject(new Error("The selected profile photo could not be cropped.")); }
    };
    image.onerror = () => reject(new Error("The selected profile photo could not be decoded."));
    image.src = source;
  });
  const saveProfile = async () => {
    setProfileSaveError("");
    setUsernameError("");
    try {
      const avatarUrl = photoDraft ? await cropPhoto(photoDraft, cropZoom, cropOffset.x, cropOffset.y) : fields.avatarUrl;
      const next = { ...fields, name: fields.name.trim() || user.name, username: cleanUsername(fields.username) || cleanUsername(user.name), avatarUrl };
      setSavingProfile(true);
      await onSaveProfile(next);
      setFields(next);
      setPhotoDraft("");
      setModal(null);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not save your profile.";
      if (cause instanceof ApiError && cause.field === "username") setUsernameError(message);
      else setProfileSaveError(message);
    } finally {
      setSavingProfile(false);
    }
  };
  const beginCropDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!photoDimensions) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const geometry = getImageCropGeometry(photoDimensions.width, photoDimensions.height, { aspect: "square", zoom: cropZoom, ...cropOffset });
    cropDrag.current = {
      startX: event.clientX,
      startY: event.clientY,
      cropX: cropOffset.x,
      cropY: cropOffset.y,
      panX: (photoDimensions.width - geometry.cropWidth) * event.currentTarget.clientWidth / geometry.cropWidth / 2,
      panY: (photoDimensions.height - geometry.cropHeight) * event.currentTarget.clientHeight / geometry.cropHeight / 2,
    };
  };
  const updateCropDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = cropDrag.current;
    if (!drag) return;
    setCropOffset({
      x: Math.max(-1, Math.min(1, drag.cropX - (event.clientX - drag.startX) / Math.max(1, drag.panX))),
      y: Math.max(-1, Math.min(1, drag.cropY - (event.clientY - drag.startY) / Math.max(1, drag.panY))),
    });
  };
  const finishCropDrag = () => { cropDrag.current = null; };
  const selectPhoto = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setProfileSaveError("Choose a JPG, PNG or WebP photo."); return; }
    if (file.size > 8 * 1024 * 1024) { setProfileSaveError("This photo is over 8 MB. Choose a smaller one."); return; }
    const reader = new FileReader();
    reader.onload = () => { setPhotoDraft(typeof reader.result === "string" ? reader.result : ""); setPhotoDimensions(null); setCropZoom(1); setCropOffset({ x: 0, y: 0 }); setProfileSaveError(""); };
    reader.readAsDataURL(file);
  };
  const copyProfile = async () => {
    try { await navigator.clipboard.writeText(profileUrl); notify("Profile link copied."); }
    catch { notify(profileUrl); }
  };
  const shareProfile = async () => {
    if (!navigator.share) { await copyProfile(); return; }
    try { await navigator.share({ title: `${fields.name} on INChat`, text: `View ${fields.name}'s INChat profile`, url: profileUrl }); }
    catch { /* User cancelled the native share sheet. */ }
  };
  const tabs: { id: ProfileTab; label: string; glyph: GlyphName }[] = [
    { id: "posts", label: "Posts", glyph: "grid" }, { id: "reels", label: "Reels", glyph: "reels" }, { id: "reposts", label: "Reposts", glyph: "repost" },
    ...(isOwnProfile ? [{ id: "people" as const, label: "Connections", glyph: "person" as const }] : []),
  ];
  const place = Math.max(0, tabs.findIndex((item) => item.id === tab));
  const shift = (dx: number, animate: boolean) => {
    if (!track.current) return;
    track.current.style.transition = animate ? "transform .26s cubic-bezier(.2, .8, .2, 1)" : "none";
    track.current.style.transform = `translate3d(calc(${-place * 100}% + ${dx}px), 0, 0)`;
    track.current.classList.toggle("is-dragging", !animate);
  };
  useEffect(() => { shift(0, true); }, [place]); // eslint-disable-line react-hooks/exhaustive-deps
  const onTouchStart = (event: ReactTouchEvent) => {
    const target = event.target;
    swipe.current = event.touches.length === 1 && event.touches[0].clientX > 28 && !(target instanceof Element && target.closest("input, textarea")) ? { x: event.touches[0].clientX, y: event.touches[0].clientY, axis: "", dx: 0 } : null;
  };
  const onTouchMove = (event: ReactTouchEvent) => {
    const from = swipe.current;
    if (!from) return;
    const dx = event.touches[0].clientX - from.x;
    const dy = event.touches[0].clientY - from.y;
    if (!from.axis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      from.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y";
    }
    if (from.axis !== "x") return;
    const atEdge = (dx > 0 && place === 0) || (dx < 0 && place === tabs.length - 1);
    from.dx = dx;
    // From the first tab of one's own profile a swipe to the right goes to the next page of INChat (App.tsx).
    if (isOwnProfile && place === 0 && dx > 0) return shift(0, false);
    shift(atEdge ? dx * 0.2 : dx, false);
  };
  const onTouchEnd = () => {
    const from = swipe.current;
    swipe.current = null;
    if (!from || from.axis !== "x") return;
    const to = Math.abs(from.dx) > 60 ? Math.max(0, Math.min(tabs.length - 1, place + (from.dx < 0 ? 1 : -1))) : place;
    if (to === place) shift(0, true);
    else setTab(tabs[to].id);
  };
  const open = (post: FeedPost, list: FeedPost[]) => {
    if (post.kind === "reel") openReel(post.id);
    else openPosts(tab === "reposts" ? "Reposts" : "Posts", list.filter((item) => item.kind === "post").map((item) => item.id), post.id);
  };
  const grid = (list: FeedPost[], of: typeof tab) => <PostGrid posts={list} label={`${fields.name}'s ${of}`} paused={of !== tab} onOpen={(post) => open(post, list)} />;
  const empty = (glyph: GlyphName, title: string, text: string, action?: ReactNode) => <div className="so-empty"><span><Glyph name={glyph} size={34} /></span><strong>{title}</strong>{text && <p>{text}</p>}{action}</div>;
  const suggestions = directory.filter((person) => person.id !== user.id && followState(person.id) === "none" && !hiddenSuggestions.includes(person.id))
    .sort((a, b) => Number(Boolean(b.contact)) - Number(Boolean(a.contact))).slice(0, 12);
  const cards: { id: SetupTip; glyph: GlyphName; title: string; text: string; action: string; done: boolean; run: () => void }[] = [
    { id: "bio", glyph: "comment", title: "Add bio", text: "Tell your circle a little about yourself.", action: "Add bio", done: Boolean(fields.bio), run: () => setModal("edit") },
    { id: "find", glyph: "users", title: "Find your people", text: "Connect with people you know.", action: "Find people", done: (info?.followingCount ?? 0) > 0, run: () => setModal("discover") },
    { id: "photo", glyph: "person", title: "Add profile photo", text: "Choose a photo that looks like you.", action: "Add photo", done: Boolean(fields.avatarUrl), run: () => setModal("edit") },
    { id: "post", glyph: "gallery", title: "Share your first post", text: "Add a photo or a thought.", action: "Create", done: myPosts.length > 0, run: () => openCreate("post") },
  ];
  const doneCount = cards.filter((card) => card.done).length;
  // A card closed with its cross stays away until Settings › My account › Show setup tips is turned on. The whole box goes
  // when every card is either done or closed.
  const tips = cards.filter((card) => !hiddenTips.includes(card.id));
  const showTips = isOwnProfile && tips.some((card) => !card.done);
  const suggestionRow = suggestions.length > 0 && <section className="so-suggestions" aria-label="Suggested for you">
    <div className="so-section-head"><strong>Suggested for you</strong><button type="button" onClick={() => setModal("discover")}>See all</button></div>
    <div>{suggestions.map((person) => <article key={person.id}>
      <button type="button" className="so-icon" aria-label={`Hide ${person.name}`} onClick={() => setHiddenSuggestions((current) => [...current, person.id])}><Glyph name="close" size={14} /></button>
      <FaceButton id={person.id} name={person.name} size={78} /><strong>{person.name}</strong><small>{handle(person)}</small><FollowButton id={person.id} name={person.name} />
    </article>)}</div>
  </section>;
  const photo = (size: number) => fields.avatarUrl ? <span className="so-face" style={{ width: size, height: size }}><img src={photoCopy(fields.avatarUrl, size)} alt="" /></span> : <Face id={user.id} name={fields.name} size={size} />;

  return <section className={`so-page so-profile profile-page${isOwnProfile ? "" : " profile-readonly"}`} ref={root} aria-label={isOwnProfile ? "Your profile" : `${fields.name}'s profile`}>
    {/* No bar: the page fills the screen, and its few buttons lie over the top right corner. */}
    <div className={`so-profile-corner${scrolled ? " is-scrolled" : ""}`}>
      {isOwnProfile
        ? <><button type="button" className="so-icon" aria-label="Create" onClick={() => openCreate("post")}><Glyph name="plus" size={24} /></button><ThemeToggle darkMode={darkMode} onToggle={onToggleTheme} /><button type="button" className="so-icon" aria-label="Settings" onClick={onOpenSettings}><Glyph name="bars" size={24} /></button></>
        : <>{scrolled && state !== "following" && <FollowButton id={user.id} name={fields.name} className="is-small" />}<ProfileOptions viewerId={viewer.id} personId={user.id} name={fields.name} profileUrl={profileUrl} connected={connectionStatus === "connected"} username={fields.username} onShowQr={() => setModal("share")} onShare={() => void shareProfile()} />
          <button type="button" className="so-icon so-profile-close" aria-label="Close profile" title="Close (Esc)" onClick={onGoBack}><Glyph name="close" size={20} /></button></>}
    </div>
    <PullToRefresh onRefresh={async () => { await Promise.all([refresh(), loadInfo()]); }} />
    <div className={`so-profile-top${cover.colour ? " has-cover" : ""}`} style={cover.colour ? coverVars(look.coverColor) : undefined}>
      {coverIcons.length > 0 && <span className="cover-icons" aria-hidden="true">{coverIcons.map((icon, at) => <i key={at}>{icon}</i>)}</span>}
      <div className="so-profile-photo">
        {note && <button type="button" className="so-note-bubble" aria-label="Read the note" onClick={() => setNoteShown(true)}>{note.text}</button>}
        <button type="button" className={`so-ring${stories ? stories.items.every((item) => item.viewed) && !isOwnProfile ? " is-seen" : "" : " is-empty"}`} aria-label={stories ? "View story" : isOwnProfile ? "Edit profile photo" : `${fields.name}'s photo`} onClick={() => { if (stories) openStory(user.id); else if (isOwnProfile) setModal("edit"); }}>{photo(80)}</button>
        {isOwnProfile && <button type="button" className="so-story-add" aria-label="Create a story" onClick={() => openCreate("story")}><Glyph name="plus" size={14} /></button>}
      </div>
      <div className="so-profile-numbers">
        <strong>{fields.name}<small>{(info?.private ?? false) && <Glyph name="lock" size={13} />}@{fields.username.replace(/^@/, "")}{fields.pronouns && ` · ${fields.pronouns}`}</small></strong>
        <div aria-label="Activity totals">
          <button type="button" onClick={() => root.current?.querySelector(".so-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" })}><b>{info?.posts ?? myPosts.length}</b>posts</button>
          <button type="button" disabled={!info?.visible} onClick={() => setModal("followers")}><b>{info?.followerCount ?? "–"}</b>{labels.circle}</button>
          <button type="button" disabled={!info?.visible} onClick={() => setModal("following")}><b>{info?.followingCount ?? "–"}</b>{labels.connected}</button>
        </div>
      </div>
    </div>
    {fields.bio && <p className="so-bio">{fields.bio}</p>}
    {(look.birthday || look.phone) && <p className="profile-facts so-bio">
      {look.birthday && <span><Icon name="cake" size={15} />{birthdayText(look.birthday)}</span>}
      {look.phone && <a href={`tel:${look.phone.replace(/[^\d+]/g, "")}`}><span><Icon name="phone" size={15} />{look.phone}</span></a>}
    </p>}
    {infoProblem && !info && <TryAgain problem={infoProblem} onAgain={() => { setInfoProblem(""); void loadInfo(); }} />}
    <ChannelLink title={info?.channelTitle} url={info?.channelUrl} />
    <div className="so-profile-actions">
      {isOwnProfile
        ? <><button type="button" onClick={() => setModal("edit")}>Edit profile</button><button type="button" onClick={() => setModal("share")}>Share profile</button></>
        : <><FollowButton id={user.id} name={fields.name} /><button type="button" onClick={onMessage}>Message</button></>}
      <button type="button" className="is-square" aria-label="Find people" onClick={() => setModal("discover")}><Glyph name="addUser" size={18} /></button>
    </div>
    {locked ? <>
      <div className="so-private"><span><Glyph name="lock" size={22} /></span><div><strong>This account is private</strong><p>Connect to see their photos and videos.</p></div></div>
      {suggestionRow}
    </> : <>
      {(isOwnProfile || stories) && <div className="so-highlights" aria-label="Highlights">
        {stories && <div className="so-story"><button type="button" className="so-ring" aria-label="Open story highlights" onClick={() => openStory(user.id)}><Face id={user.id} name={fields.name} size={58} /></button><small>Stories</small></div>}
        {isOwnProfile && <div className="so-story"><button type="button" className="so-ring is-empty is-outline" aria-label="Stories archive" onClick={onOpenArchive}><span><Glyph name="archive" size={24} /></span></button><small>Archive</small></div>}
        {isOwnProfile && <div className="so-story"><button type="button" className="so-ring is-empty is-outline" aria-label="New highlight" onClick={() => openCreate("story")}><span><Glyph name="plus" size={26} /></span></button><small>New</small></div>}
      </div>}
      <div className="so-tabs" role="tablist" aria-label="Profile content" style={{ ["--place" as string]: place, ["--tabs" as string]: tabs.length }}>{tabs.map((item) => <button type="button" role="tab" key={item.id} aria-label={item.label} aria-selected={tab === item.id} onClick={() => setTab(item.id)}><Glyph name={item.glyph} filled={tab === item.id && (item.id === "reels" || item.id === "people")} /></button>)}</div>
      <div className="so-pager" data-at={place} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}>
        <div className="so-track" ref={track}>
          {tabs.map((item, index) => <div className={`so-panel${item.id === tab ? " is-active" : ""}`} role="tabpanel" aria-label={item.label} aria-hidden={item.id !== tab} key={item.id} ref={(element) => { panels.current[index] = element; }}>
            {item.id === "posts" && (myPosts.length ? <>{grid(myPosts, "posts")}{moreOfThem}</> : moreOfThem ? moreOfThem : isOwnProfile
              ? empty("gallery", "Create your first post", "Share your point of view.", <button type="button" className="so-primary" onClick={() => openCreate("post")}>Create</button>)
              : empty("gallery", "No posts yet", ""))}
            {item.id === "reels" && (reels.length ? grid(reels, "reels") : empty("reels", isOwnProfile ? "Create your first reel" : "No reels yet", isOwnProfile ? "Share a short video." : "", isOwnProfile ? <button type="button" className="so-primary" onClick={() => openCreate("reel")}>Create</button> : undefined))}
            {item.id === "reposts" && (reposts.length ? grid(reposts, "reposts") : empty("repost", "No reposts yet", isOwnProfile ? "Posts and reels you repost show here." : ""))}
            {item.id === "people" && (connectionsList.length ? connectionsList.map((person) => <div className="so-row" key={person.id}><FaceButton id={person.id} name={person.name} size={46} /><button type="button" className="so-row-main" onClick={() => onOpenProfile(person.id)}><span><strong>{person.name}</strong><small>{handle(person)}</small></span></button><FollowButton id={person.id} name={person.name} /></div>)
              : empty("users", "No connections yet", "Find people and connect to see them here.", <button type="button" className="so-primary" onClick={() => setModal("discover")}>Find people</button>))}
          </div>)}
        </div>
      </div>
      {showTips && <section className="so-complete" aria-label="Complete your profile">
        <strong>Complete your profile</strong><small><b>{doneCount} of {cards.length}</b> complete</small>
        <div>{[...tips].sort((first, second) => Number(first.done) - Number(second.done)).map((card) => <article key={card.id} className={card.done ? "is-done" : undefined} data-tip={card.id}>
          <button type="button" className="so-icon" aria-label={t("Hide “{title}”", { title: card.title })} onClick={() => setPrefs({ hiddenTips: [...hiddenTips, card.id] })}><Glyph name="close" size={14} /></button>
          <span><Glyph name={card.done ? "check" : card.glyph} size={28} /></span><strong>{card.title}</strong><p>{card.text}</p><button type="button" className={card.done ? "is-done" : ""} onClick={card.run}>{card.done ? "Done" : card.action}</button></article>)}</div>
      </section>}
      {!isOwnProfile && state === "none" && suggestionRow}
    </>}

    {noteShown && note && <Sheet title={isOwnProfile ? "Your note" : `${fields.name}'s note`} onClose={() => setNoteShown(false)} className="so-sheet"><p className="so-note-full">{note.text}</p></Sheet>}
    {(modal === "followers" || modal === "following") && <Sheet title={modal === "followers" ? labels.circle : labels.connected} onClose={() => setModal(null)} className="so-sheet so-people-sheet">
      {(info?.[modal] ?? []).map((person) => <div className="so-row" key={person.id}><FaceButton id={person.id} name={person.name} size={44} onClick={() => { setModal(null); onOpenProfile(person.id); }} /><button type="button" className="so-row-main" onClick={() => { setModal(null); onOpenProfile(person.id); }}><span><strong>{person.name}</strong></span></button><FollowButton id={person.id} name={person.name} /></div>)}
      {!(info?.[modal] ?? []).length && <p className="so-hint">{modal === "followers" ? t("Nobody in this circle yet.") : t("Not connected with anyone yet.")}</p>}
    </Sheet>}
    {modal === "discover" && <Sheet title="Discover people" onClose={() => setModal(null)} className="so-sheet so-people-sheet">
      {directory.filter((person) => person.id !== user.id).map((person) => <div className="so-row" key={person.id}><FaceButton id={person.id} name={person.name} size={44} onClick={() => { setModal(null); onOpenProfile(person.id); }} /><button type="button" className="so-row-main" onClick={() => { setModal(null); onOpenProfile(person.id); }}><span><strong>{person.name}</strong><small>{handle(person)}</small></span></button><FollowButton id={person.id} name={person.name} /></div>)}
      {!directory.length && <p className="so-hint">More people will appear here when they join INChat.</p>}
    </Sheet>}

    {modal === "edit" && !savingProfile && <Sheet title="Edit profile" onClose={() => setModal(null)} className="edit-profile-sheet">
      <form className="sheet-form" onSubmit={(event) => { event.preventDefault(); void saveProfile(); }}>
        <label className="profile-photo-picker"><span className="edit-photo-preview"><Avatar id={user.id} initials={initials(fields.name)} imageUrl={photoDraft || fields.avatarUrl} className="profile-page-avatar" /><strong>{photoDraft ? "Crop selected photo" : "Add profile photo"}</strong><small>JPG, PNG or WebP · up to 8 MB</small></span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { selectPhoto(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} /></label>
        {photoDraft && <div className="profile-crop-editor no-drag">
          <div className="profile-crop-window" onPointerDown={beginCropDrag} onPointerMove={updateCropDrag} onPointerUp={finishCropDrag} onPointerCancel={finishCropDrag}>
            <img src={photoDraft} alt="Crop preview" draggable={false} onLoad={(event) => setPhotoDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} style={photoCropPreviewStyle} />
          </div>
          <label>Crop zoom<input type="range" min="1" max="2.5" step="0.05" value={cropZoom} onChange={(event) => setCropZoom(Number(event.target.value))} /></label>
          <label>Horizontal framing<input type="range" min="-1" max="1" step="0.01" value={cropOffset.x} onChange={(event) => setCropOffset((current) => ({ ...current, x: Number(event.target.value) }))} /></label>
          <label>Vertical framing<input type="range" min="-1" max="1" step="0.01" value={cropOffset.y} onChange={(event) => setCropOffset((current) => ({ ...current, y: Number(event.target.value) }))} /></label>
          <small>Drag the square preview or use the framing controls.</small>
        </div>}
        {profileSaveError && <p className="feed-error" role="alert">{profileSaveError}</p>}
        <label>Name<input value={fields.name} onChange={(event) => setFields({ ...fields, name: event.target.value })} maxLength={60} required /></label>
        <label>Username<input value={fields.username} aria-invalid={Boolean(usernameError)} onChange={(event) => { setUsernameError(""); setFields({ ...fields, username: event.target.value }); }} maxLength={30} />{usernameError && <small className="field-error" role="alert">{usernameError}</small>}</label>
        <label>Pronouns<input value={fields.pronouns} onChange={(event) => setFields({ ...fields, pronouns: event.target.value })} maxLength={30} placeholder="Add your pronouns" /></label>
        <label>Bio<textarea value={fields.bio} onChange={(event) => setFields({ ...fields, bio: event.target.value })} maxLength={150} rows={3} placeholder="Tell people a little about you" /></label>
        <div className="tg-sheet-actions"><button type="button" onClick={() => setModal(null)}>Cancel</button><button className="is-primary" type="submit" disabled={savingProfile}>Save</button></div>
      </form>
    </Sheet>}
    {modal === "share" && <Sheet title="Share profile" onClose={() => setModal(null)} className="share-profile-sheet">
      <div className="share-qr-wrap"><GradientQr value={profileUrl} label={`Scannable QR code for ${fields.name}'s profile`} name={fields.name} /><span className="qr-caption-line">Scan to view <b>@{fields.username}</b></span></div>
      <div className="share-social-grid" aria-label="Share profile on social media">{shareTargets.map((target) => <a className={`share-social-button share-social-${target.id}`} href={target.buildUrl(profileUrl, `View ${fields.name}'s INChat profile`)} target="_blank" rel="noreferrer" key={target.id}><Icon name={target.icon} size={18} /><span>{target.label}</span></a>)}</div>
      <div className="tg-sheet-actions"><button type="button" onClick={() => setModal("discover")}>Find people</button><button type="button" className="is-primary" onClick={() => void shareProfile()}>Share profile</button></div>
    </Sheet>}
  </section>;
}
