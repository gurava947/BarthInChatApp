import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { ShareIcon } from "./share/ShareIcons";
import { Icon } from "../Icon";
import { api, serverInfo, type GifResult } from "../../services/api";
import { buzz, getPrefs, mayMove, setPrefs, usePrefs } from "../../utils/prefs";
import { useLayer } from "../../utils/layers";
import { skinTones, takesTone, toneNames, withTone, withoutTone } from "../../utils/skin";
import { t } from "../../i18n";
import { addSticker, dropSticker, loadStickers, useStickers } from "../../services/stickers";
import { shortText } from "../../utils/shortText";

// Each entry is [emoji, search words].
export const categories: { id: string; icon: string; emojis: [string, string][] }[] = [
  { id: "Smileys", icon: "😀", emojis: [["😀", "grin happy"], ["😁", "beam"], ["😂", "joy laugh tears"], ["🤣", "rofl laugh"], ["😊", "blush smile"], ["😇", "angel"], ["🙂", "smile"], ["😉", "wink"], ["😍", "heart eyes love"], ["🥰", "love hearts"], ["😘", "kiss"], ["😋", "yum"], ["😜", "tongue wink"], ["🤪", "crazy"], ["🤗", "hug"], ["🤭", "oops giggle"], ["🤫", "quiet shush"], ["🤔", "think"], ["😐", "neutral"], ["🙄", "eyeroll"], ["😏", "smirk"], ["😌", "relieved"], ["😴", "sleep"], ["😷", "mask sick"], ["🤒", "fever sick"], ["🥵", "hot"], ["🥶", "cold"], ["🤯", "mind blown"], ["🥳", "party"], ["😎", "cool"], ["🤓", "nerd"], ["😕", "confused"], ["😟", "worried"], ["😮", "wow surprise"], ["😳", "flushed"], ["🥺", "please pleading"], ["😢", "cry sad"], ["😭", "sob cry"], ["😱", "scream"], ["😤", "huff"], ["😡", "angry"], ["🤬", "swear"], ["💀", "skull dead"], ["🤡", "clown"], ["👻", "ghost"], ["🤖", "robot"]] },
  { id: "People", icon: "👋", emojis: [["👋", "wave hello bye"], ["🤚", "hand"], ["✋", "stop hand"], ["👌", "ok"], ["🤏", "small"], ["✌️", "peace victory"], ["🤞", "luck fingers"], ["🤟", "love you"], ["🤘", "rock"], ["👈", "left"], ["👉", "right"], ["👆", "up"], ["👇", "down"], ["👍", "thumbs up like"], ["👎", "thumbs down"], ["✊", "fist"], ["👊", "punch"], ["👏", "clap"], ["🙌", "raise hands"], ["🤝", "handshake deal"], ["🙏", "pray thanks namaste"], ["💪", "strong muscle"], ["👀", "eyes look"], ["🧠", "brain"], ["👶", "baby"], ["🧑", "person"], ["👨‍💻", "developer"], ["👩‍🎓", "student"], ["🙋", "raise question"], ["🤷", "shrug"], ["🤦", "facepalm"], ["🏃", "run"], ["💃", "dance"], ["🕺", "dance"]] },
  { id: "Nature", icon: "🐶", emojis: [["🐶", "dog"], ["🐱", "cat"], ["🐭", "mouse"], ["🐰", "rabbit"], ["🦊", "fox"], ["🐻", "bear"], ["🐼", "panda"], ["🐯", "tiger"], ["🦁", "lion"], ["🐮", "cow"], ["🐷", "pig"], ["🐸", "frog"], ["🐵", "monkey"], ["🐔", "chicken"], ["🐧", "penguin"], ["🦋", "butterfly"], ["🐢", "turtle"], ["🐬", "dolphin"], ["🌸", "blossom flower"], ["🌹", "rose"], ["🌻", "sunflower"], ["🌳", "tree"], ["🌴", "palm"], ["🍀", "clover luck"], ["🌙", "moon night"], ["⭐", "star"], ["☀️", "sun"], ["🌈", "rainbow"], ["⛄", "snowman"], ["🔥", "fire hot"], ["💧", "water drop"], ["⚡", "lightning"]] },
  { id: "Food", icon: "🍔", emojis: [["🍎", "apple"], ["🍌", "banana"], ["🥭", "mango"], ["🍇", "grapes"], ["🍉", "watermelon"], ["🍓", "strawberry"], ["🥥", "coconut"], ["🌶️", "chilli spicy"], ["🍞", "bread"], ["🍳", "egg"], ["🍔", "burger"], ["🍕", "pizza"], ["🍟", "fries"], ["🌮", "taco"], ["🍛", "curry rice"], ["🍚", "rice"], ["🍜", "noodles"], ["🍩", "donut"], ["🍪", "cookie"], ["🎂", "cake birthday"], ["🍫", "chocolate"], ["🍦", "icecream"], ["☕", "coffee tea"], ["🥤", "drink"]] },
  { id: "Activity", icon: "⚽", emojis: [["⚽", "football"], ["🏀", "basketball"], ["🏏", "cricket"], ["🏸", "badminton"], ["🎾", "tennis"], ["🏆", "trophy win"], ["🥇", "gold medal"], ["🎮", "game"], ["🎲", "dice"], ["🎯", "target"], ["🎵", "music"], ["🎤", "sing mic"], ["🎧", "headphones"], ["🎬", "movie"], ["📷", "camera"], ["🎨", "art"], ["🎁", "gift"], ["🎉", "party tada"], ["🎊", "confetti"], ["🎈", "balloon"], ["🎄", "tree holiday"], ["🪔", "diya diwali"]] },
  { id: "Travel", icon: "🚗", emojis: [["🚗", "car"], ["🛵", "scooter bike"], ["🚲", "cycle"], ["🚌", "bus"], ["🚆", "train"], ["✈️", "flight plane"], ["🚀", "rocket"], ["🚢", "ship"], ["🏠", "home house"], ["🏢", "office"], ["🏫", "school college"], ["🏥", "hospital"], ["🛕", "temple"], ["🏖️", "beach"], ["⛰️", "mountain"], ["🗺️", "map"], ["📍", "pin location"], ["⏰", "alarm time"]] },
  { id: "Symbols", icon: "❤️", emojis: [["❤️", "red heart love"], ["🧡", "orange heart"], ["💛", "yellow heart"], ["💚", "green heart"], ["💙", "blue heart"], ["💜", "purple heart"], ["🖤", "black heart"], ["💔", "broken heart"], ["💖", "sparkle heart"], ["💯", "hundred"], ["✅", "check done yes"], ["❌", "cross no"], ["❓", "question"], ["❗", "exclamation"], ["⚠️", "warning"], ["✨", "sparkles"], ["💡", "idea"], ["📌", "pin"], ["🔔", "bell"], ["🔒", "lock"], ["💰", "money"], ["📚", "books study"], ["✏️", "pencil write"], ["📞", "phone call"]] },
];

// Emoji, word, two colours, search words, and how it moves in the chat.
const stickers = [
  ["👋", "HELLO!", "#ffb347", "#ff6f91", "hi wave bye", "wave"],
  ["👍", "NICE", "#43cea2", "#185a9d", "good like ok", "bounce"],
  ["😂", "HAHA", "#f7971e", "#ffd200", "laugh funny", "shake"],
  ["❤️", "LOVE", "#ff758c", "#ff7eb3", "heart", "beat"],
  ["🎉", "YAY!", "#8e54e9", "#4776e6", "party congratulations", "party"],
  ["🙏", "THANKS", "#11998e", "#38ef7d", "please namaste", "bounce"],
  ["😢", "SORRY", "#4b6cb7", "#182848", "sad cry", "float"],
  ["🌙", "GOOD NIGHT", "#232526", "#4b5563", "sleep", "float"],
  ["☀️", "GOOD MORNING", "#f2994a", "#f2c94c", "sun day", "spin"],
  ["🎂", "HAPPY BIRTHDAY", "#ff5f6d", "#ffc371", "cake", "party"],
  ["🔥", "SUPER", "#f12711", "#f5af19", "fire wow", "beat"],
  ["😮", "WOW", "#36d1dc", "#5b86e5", "surprise", "bounce"],
  ["☕", "TEA TIME", "#8d6e63", "#d7a86e", "coffee chai break", "float"],
  ["🚗", "ON MY WAY", "#00b09b", "#96c93d", "coming travel", "shake"],
  ["👌", "OK", "#2193b0", "#6dd5ed", "fine yes", "bounce"],
  ["🤔", "HMM…", "#757f9a", "#b5bccf", "think", "wave"],
  ["🙏", "నమస్తే", "#ff9966", "#ff5e62", "namaste namaskaram hello telugu", "wave"],
  ["👌", "సరే", "#0ba360", "#3cba92", "sare ok telugu", "bounce"],
  ["😍", "బాగుంది", "#f857a6", "#ff5858", "bagundi nice good telugu", "beat"],
  ["🍛", "తిన్నావా?", "#e96443", "#904e95", "tinnava eat food lunch dinner telugu", "bounce"],
  ["🛵", "వస్తున్నా", "#02aab0", "#00cdac", "vastunna coming way telugu", "shake"],
  ["🥰", "మిస్ యూ", "#c471ed", "#f64f59", "miss you telugu", "float"],
  ["🌅", "శుభోదయం", "#f7b733", "#fc4a1a", "subhodayam good morning telugu", "float"],
  ["🌛", "శుభరాత్రి", "#141e30", "#243b55", "subharatri good night telugu", "float"],
  ["👏", "శభాష్", "#fc466b", "#3f5efb", "sabash well done telugu", "party"],
  ["😴", "నిద్రొస్తోంది", "#5f72bd", "#9b23ea", "nidra sleepy telugu", "float"],
  ["📞", "కాల్ చెయ్", "#1d976c", "#56ab2f", "call me phone telugu", "shake"],
  ["😡", "కోపం", "#cb2d3e", "#ef473a", "kopam angry telugu", "shake"],
  ["🥺", "ప్లీజ్", "#7f7fd5", "#86a8e7", "please sorry telugu", "float"],
  ["🎊", "శుభాకాంక్షలు", "#da22ff", "#9733ee", "subhakankshalu wishes congratulations telugu", "party"],
  ["🥳", "CONGRATS", "#ff512f", "#dd2476", "congratulations party win", "party"],
  ["🥺", "MISS YOU", "#614385", "#516395", "sad away", "float"],
  ["🫶", "THANK YOU", "#ff6a88", "#ff99ac", "thanks heart hands", "beat"],
  ["🍀", "GOOD LUCK", "#1e9600", "#a8c93d", "best wishes exam", "bounce"],
  ["💪", "YOU CAN DO IT", "#e65c00", "#f9d423", "strong support exam", "beat"],
  ["😎", "COOL", "#1f4037", "#4fb58c", "style sunglasses", "bounce"],
  ["🤯", "NO WAY", "#833ab4", "#fd1d1d", "mind blown shock", "shake"],
  ["🙈", "OOPS", "#b79891", "#94716b", "shy mistake", "wave"],
  ["💤", "SLEEPY", "#2c3e50", "#4ca1af", "sleep night", "float"],
  ["🍕", "HUNGRY", "#d38312", "#a83279", "food eat pizza", "spin"],
  ["🏏", "MATCH TIME", "#1a7f5a", "#6fb98f", "cricket game play", "spin"],
  ["💻", "BUSY", "#373b44", "#4286f4", "work office later", "bounce"],
  ["🎁", "FOR YOU", "#d4145a", "#fbb03b", "gift present surprise", "party"],
  ["💯", "TRUE", "#b31217", "#e52d27", "hundred agree right", "beat"],
] as const;
type Sticker = (typeof stickers)[number];
/** Cuts a photo into a sticker with a white edge. */
async function makeSticker(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const size = 300;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ink = canvas.getContext("2d")!;
  const side = Math.min(bitmap.width, bitmap.height);
  ink.fillStyle = "#fff";
  ink.beginPath();
  ink.roundRect(2, 2, size - 4, size - 4, 74);
  ink.fill();
  ink.beginPath();
  ink.roundRect(13, 13, size - 26, size - 26, 64);
  ink.clip();
  ink.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 13, 13, size - 26, size - 26);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(new File([blob], "sticker-bounce-own.webp", { type: blob.type })) : reject(new Error(t("Could not create the sticker."))), "image/webp", 0.85));
}
const fileFrom = async (url: string, name: string) => {
  const blob = await (await fetch(url)).blob();
  return new File([blob], name, { type: blob.type });
};

/** Draws one of INChat's own stickers on the device and returns it as an image file. */
function stickerFile([emoji, word, from, to, , move]: Sticker) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 320;
  const context = canvas.getContext("2d")!;
  const gradient = context.createLinearGradient(0, 0, 320, 320);
  gradient.addColorStop(0, from);
  gradient.addColorStop(1, to);
  context.fillStyle = gradient;
  context.beginPath();
  context.arc(160, 160, 156, 0, Math.PI * 2);
  context.fill();
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = "150px sans-serif";
  context.fillText(emoji, 160, 135);
  context.fillStyle = "#fff";
  const lines = word.length > 9 && word.includes(" ") ? [word.slice(0, word.lastIndexOf(" ")), word.slice(word.lastIndexOf(" ") + 1)] : [word];
  context.font = `800 ${lines.length > 1 ? 27 : 34}px sans-serif`;
  lines.forEach((line, index) => context.fillText(line, 160, (lines.length > 1 ? 237 : 252) + index * 30, 220));
  return new Promise<File>((resolve, reject) => canvas.toBlob((blob) => {
    if (blob) resolve(new File([blob], `sticker-${move}-${Date.now()}.png`, { type: "image/png" }));
    else reject(new Error(t("Could not create the sticker.")));
  }, "image/png"));
}

export function EmojiPanel({ onPick, onBackspace, onSticker, gifs = [] }: {
  onPick: (emoji: string) => void;
  onBackspace: () => void;
  /** Sends a sticker or a GIF. */
  onSticker?: (file: File) => void;
  /** GIFs already seen in chats, ready to send again. */
  gifs?: { url: string; name: string }[];
}) {
  const { recentEmojis, emojiTones } = usePrefs();
  const [tab, setTab] = useState<"Emoji" | "GIF" | "Stickers">("Emoji");
  const [category, setCategory] = useState("Smileys");
  const [query, setQuery] = useState("");
  const mine = useStickers();
  const [removing, setRemoving] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => { if (tab === "Stickers") loadStickers(); }, [tab]);
  const gifInput = useRef<HTMLInputElement>(null);
  // Online GIFs, when the server has GIF search set up. Without it the GIF tab holds only this device's GIFs.
  const [online, setOnline] = useState(false);
  const [web, setWeb] = useState<{ list: GifResult[]; next: number | null; state: "loading" | "done" | "error"; note: string }>({ list: [], next: null, state: "loading", note: "" });
  useEffect(() => {
    let live = true;
    void serverInfo().then((info) => { if (live) setOnline(info.gifs); }, () => undefined);
    return () => { live = false; };
  }, []);
  const photoInput = useRef<HTMLInputElement>(null);
  const needle = query.trim().toLowerCase();
  const pick = (emoji: string) => {
    setPrefs({ recentEmojis: [emoji, ...getPrefs().recentEmojis.filter((item) => item !== emoji)].slice(0, 24) });
    onPick(emoji);
  };

  // Skin tones: a long press (or a right click) on a hand or a person opens the six choices above it.
  const [toneMenu, setToneMenu] = useState<{ base: string; left: number; top: number } | null>(null);
  const press = useRef({ timer: 0, x: 0, y: 0, opened: false });
  const openTones = (emoji: string, button: HTMLElement) => {
    const base = withoutTone(emoji);
    if (!takesTone(base)) return;
    const box = button.getBoundingClientRect();
    const width = 6 * 42 + 16;
    const above = box.top >= 62;
    setToneMenu({ base, left: Math.round(Math.min(Math.max(8, box.left + box.width / 2 - width / 2), window.innerWidth - width - 8)), top: Math.round(above ? box.top - 56 : box.bottom + 6) });
    buzz(10);
  };
  const startPress = (emoji: string, event: ReactPointerEvent<HTMLButtonElement>) => {
    window.clearTimeout(press.current.timer);
    press.current.opened = false;
    if (!takesTone(emoji) || (event.pointerType === "mouse" && event.button !== 0)) return;
    const button = event.currentTarget;
    press.current.x = event.clientX;
    press.current.y = event.clientY;
    press.current.timer = window.setTimeout(() => {
      press.current.opened = true;
      openTones(emoji, button);
      // The click that comes with letting go must not also send the emoji; the mark is cleared soon after.
      window.addEventListener("pointerup", () => window.setTimeout(() => { press.current.opened = false; }, 350), { once: true });
    }, 450);
  };
  const movePress = (event: ReactPointerEvent) => {
    if (Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 10) window.clearTimeout(press.current.timer);
  };
  const endPress = () => window.clearTimeout(press.current.timer);
  const chooseTone = (base: string, tone: string) => {
    const next = { ...getPrefs().emojiTones };
    if (tone) next[base] = tone; else delete next[base];
    setPrefs({ emojiTones: next });
    setToneMenu(null);
    pick(withTone(base, tone));
  };
  useLayer(() => setToneMenu(null), toneMenu !== null);
  useEffect(() => {
    if (!toneMenu) return;
    const away = (event: Event) => { if (!(event.target instanceof Element && event.target.closest(".tone-menu"))) setToneMenu(null); };
    const close = () => setToneMenu(null);
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("pointerdown", away, true); window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [toneMenu]);
  useEffect(() => () => window.clearTimeout(press.current.timer), []);
  const [making, setMaking] = useState(false);
  const make = (file: File) => {
    setMaking(true);
    setProblem("");
    makeSticker(file).catch(() => { throw new Error(t("That photo could not be used.")); }).then(addSticker)
      .catch((cause: unknown) => setProblem(cause instanceof Error ? shortText(cause.message) : t("That photo could not be used."))).finally(() => setMaking(false));
  };
  const remove = (id: string) => void dropSticker(id).catch(() => setProblem(t("Could not delete. Try again.")));
  const shown = needle
    ? categories.flatMap((item) => item.emojis).filter(([, words]) => words.includes(needle)).map(([emoji]) => emoji)
    : category === "Recent" ? recentEmojis : (categories.find((item) => item.id === category) ?? categories[0]).emojis.map(([emoji]) => emoji);
  const found = stickers.filter(([, word, , , words]) => !needle || `${word.toLowerCase()} ${words}`.includes(needle));
  const foundGifs = gifs.filter((gif) => !needle || gif.name.toLowerCase().includes(needle));
  const webWords = tab === "GIF" && online ? needle : null;
  useEffect(() => {
    if (webWords === null) return;
    let live = true;
    setWeb((now) => ({ ...now, state: "loading", note: "" }));
    // Nothing typed shows what is popular right away; typing waits for a pause.
    const timer = window.setTimeout(() => {
      api.searchGifs(webWords).then((page) => { if (live) setWeb({ list: page.gifs, next: page.next, state: "done", note: "" }); })
        .catch((cause: unknown) => { if (live) setWeb({ list: [], next: null, state: "error", note: cause instanceof Error ? cause.message : t("GIFs could not be loaded.") }); });
    }, webWords ? 350 : 0);
    return () => { live = false; window.clearTimeout(timer); };
  }, [webWords]);
  const moreGifs = () => {
    if (web.next === null) return;
    const words = needle;
    setWeb((now) => ({ ...now, state: "loading" }));
    api.searchGifs(words, web.next).then((page) => setWeb((now) => ({ list: [...now.list, ...page.gifs.filter((gif) => !now.list.some((old) => old.id === gif.id))], next: page.next, state: "done", note: "" })))
      .catch((cause: unknown) => setWeb((now) => ({ ...now, state: "error", note: cause instanceof Error ? cause.message : t("GIFs could not be loaded.") })));
  };
  // Where moving things are switched off, the pictures stand still until one is sent. GIFs stand still when stickers or GIFs may not move.
  const moving = mayMove("stickers") && mayMove("gifs");

  return <div className="chat-tray emoji-panel" role="group" aria-label={t("Emoji, GIFs and stickers")}>
    <input className="emoji-search" type="search" value={query} placeholder={tab === "Emoji" ? t("Search emoji") : tab === "GIF" ? (online ? t("Search GIFs") : t("Search your GIFs")) : t("Search stickers")} aria-label={tab === "Emoji" ? t("Search emoji") : tab === "GIF" ? t("Search GIFs") : t("Search stickers")} onChange={(event) => setQuery(event.target.value)} />
    {tab === "Emoji" && <>
      {!needle && <div className="emoji-categories" role="tablist" aria-label={t("Emoji categories")}>
        {recentEmojis.length > 0 && <button type="button" role="tab" aria-label={t("Recent")} aria-selected={category === "Recent"} onClick={() => setCategory("Recent")}>🕘</button>}
        {categories.map((item) => <button type="button" role="tab" key={item.id} aria-label={t(item.id)} aria-selected={category === item.id} onClick={() => setCategory(item.id)}>{item.icon}</button>)}
      </div>}
      <div className="emoji-grid">
        {shown.map((emoji) => {
          // The tone chosen for this emoji before; what is in Recent is shown as it was sent.
          const out = category === "Recent" && !needle ? emoji : withTone(emoji, emojiTones[withoutTone(emoji)] ?? "");
          const toned = takesTone(out);
          return <button type="button" key={emoji} aria-label={t("Insert {emoji}", { emoji: out })} aria-haspopup={toned ? "menu" : undefined}
            onPointerDown={(event) => startPress(out, event)} onPointerMove={movePress} onPointerUp={endPress} onPointerLeave={endPress} onPointerCancel={endPress}
            onContextMenu={(event) => { if (!toned) return; event.preventDefault(); endPress(); openTones(out, event.currentTarget); }}
            onClick={() => { if (press.current.opened) { press.current.opened = false; return; } pick(out); }}>{out}</button>;
        })}
        {!shown.length && <p className="tg-empty">{t("No emoji found.")}</p>}
      </div>
      {toneMenu && createPortal(<div className="tone-menu" role="menu" aria-label={t("Skin tone")} style={{ left: toneMenu.left, top: toneMenu.top }} onClick={(event) => event.stopPropagation()}>
        {["", ...skinTones].map((tone) => <button type="button" role="menuitemradio" key={tone || "plain"} aria-checked={(emojiTones[toneMenu.base] ?? "") === tone} aria-label={t(toneNames[tone])} onClick={() => chooseTone(toneMenu.base, tone)}>{withTone(toneMenu.base, tone)}</button>)}
      </div>, document.querySelector(".app-shell") ?? document.body)}
    </>}
    {tab === "GIF" && onSticker && <div className="gif-grid">
      <button type="button" className="gif-add" onClick={() => gifInput.current?.click()}><Icon name="plus" size={26} />{t("From this device")}</button>
      {foundGifs.map((gif) => <button type="button" key={gif.url} aria-label={t("Send {name}", { name: gif.name })} onClick={() => void fileFrom(gif.url, gif.name).then(onSticker).catch(() => setProblem(t("That GIF could not be opened.")))}><img src={gif.url} alt="" loading="lazy" /></button>)}
      {online && web.list.map((gif) => <button type="button" key={gif.id} className="gif-web" aria-label={t("Send GIF: {title}", { title: gif.title || "GIF" })} onClick={() => void fileFrom(gif.file, `giphy-${gif.id}.gif`).then(onSticker).catch(() => setProblem(t("That GIF could not be opened.")))}><img src={moving ? gif.preview : gif.still} alt="" loading="lazy" width={gif.width} height={gif.height} /></button>)}
      {online && web.next !== null && web.state !== "loading" && <button type="button" className="gif-more" onClick={moreGifs}>{t("More GIFs")}</button>}
      {online && web.state === "loading" && <p className="tg-empty" role="status">{t("Looking for GIFs…")}</p>}
      {online && web.state === "error" && <p className="tg-empty" role="alert">{web.note}</p>}
      {online && web.state === "done" && !web.list.length && <p className="tg-empty">{needle ? t("No GIFs found.") : t("No GIFs to show.")}</p>}
    </div>}
    {tab === "GIF" && onSticker && online && <small className="gif-credit">Powered by GIPHY</small>}
    {tab === "Stickers" && onSticker && <div className="sticker-grid">
      {!needle && <button type="button" className="sticker-add" aria-label={t("Make a sticker from a photo")} aria-busy={making} disabled={making} onClick={() => photoInput.current?.click()}><ShareIcon name="sticker" size={26} /><small>{t("Make one")}</small></button>}
      {!needle && mine.map((sticker) => <button type="button" key={sticker.id} className="sticker-mine" aria-label={removing ? t("Remove this sticker") : t("Send your sticker")} onClick={() => removing ? remove(sticker.id) : void fileFrom(sticker.url, `sticker-bounce-${Date.now()}.webp`).then(onSticker).catch(() => setProblem(t("You are offline. Check your connection and try again.")))}><img src={sticker.url} alt="" />{removing && <i><Icon name="close" size={14} /></i>}</button>)}
      {found.map((sticker) => <button type="button" key={sticker[1]} aria-label={t("Send {name} sticker", { name: sticker[1] })} style={{ background: `linear-gradient(135deg, ${sticker[2]}, ${sticker[3]})` }} onClick={() => void stickerFile(sticker).then(onSticker)}><span>{sticker[0]}</span><small>{sticker[1]}</small></button>)}
    </div>}
    {problem && <p className="share-error" role="alert">{problem}</p>}
    <input ref={gifInput} type="file" accept="image/gif" hidden aria-label={t("Choose a GIF")} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) onSticker?.(file); }} />
    <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label={t("Choose a photo for a sticker")} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) make(file); }} />
    <div className="emoji-footer">
      {tab === "Stickers" && mine.length > 0 ? <button type="button" className="icon-button" aria-label={removing ? t("Finish removing stickers") : t("Remove your stickers")} aria-pressed={removing} onClick={() => setRemoving(!removing)}><Icon name={removing ? "check" : "edit"} size={18} /></button> : <span />}
      <div className="emoji-switch" role="tablist" aria-label={t("Emoji, GIFs or stickers")}>
        {(["Emoji", "GIF", "Stickers"] as const).filter((item) => item === "Emoji" || onSticker).map((item) => <button type="button" role="tab" key={item} aria-selected={tab === item} onClick={() => { setTab(item); setQuery(""); }}>{t(item)}</button>)}
      </div>
      <button type="button" className="icon-button" aria-label={t("Backspace")} onClick={onBackspace}><Icon name="backspace" size={19} /></button>
    </div>
  </div>;
}
