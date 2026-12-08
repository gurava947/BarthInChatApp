import { useState } from "react";
import { Icon } from "../Icon";
import { getPrefs, setPrefs, usePrefs } from "../../utils/prefs";

// Each entry is [emoji, search words].
const categories: { id: string; icon: string; emojis: [string, string][] }[] = [
  { id: "Smileys", icon: "😀", emojis: [["😀", "grin happy"], ["😁", "beam"], ["😂", "joy laugh tears"], ["🤣", "rofl laugh"], ["😊", "blush smile"], ["😇", "angel"], ["🙂", "smile"], ["😉", "wink"], ["😍", "heart eyes love"], ["🥰", "love hearts"], ["😘", "kiss"], ["😋", "yum"], ["😜", "tongue wink"], ["🤪", "crazy"], ["🤗", "hug"], ["🤭", "oops giggle"], ["🤫", "quiet shush"], ["🤔", "think"], ["😐", "neutral"], ["🙄", "eyeroll"], ["😏", "smirk"], ["😌", "relieved"], ["😴", "sleep"], ["😷", "mask sick"], ["🤒", "fever sick"], ["🥵", "hot"], ["🥶", "cold"], ["🤯", "mind blown"], ["🥳", "party"], ["😎", "cool"], ["🤓", "nerd"], ["😕", "confused"], ["😟", "worried"], ["😮", "wow surprise"], ["😳", "flushed"], ["🥺", "please pleading"], ["😢", "cry sad"], ["😭", "sob cry"], ["😱", "scream"], ["😤", "huff"], ["😡", "angry"], ["🤬", "swear"], ["💀", "skull dead"], ["🤡", "clown"], ["👻", "ghost"], ["🤖", "robot"]] },
  { id: "People", icon: "👋", emojis: [["👋", "wave hello bye"], ["🤚", "hand"], ["✋", "stop hand"], ["👌", "ok"], ["🤏", "small"], ["✌️", "peace victory"], ["🤞", "luck fingers"], ["🤟", "love you"], ["🤘", "rock"], ["👈", "left"], ["👉", "right"], ["👆", "up"], ["👇", "down"], ["👍", "thumbs up like"], ["👎", "thumbs down"], ["✊", "fist"], ["👊", "punch"], ["👏", "clap"], ["🙌", "raise hands"], ["🤝", "handshake deal"], ["🙏", "pray thanks namaste"], ["💪", "strong muscle"], ["👀", "eyes look"], ["🧠", "brain"], ["👶", "baby"], ["🧑", "person"], ["👨‍💻", "developer"], ["👩‍🎓", "student"], ["🙋", "raise question"], ["🤷", "shrug"], ["🤦", "facepalm"], ["🏃", "run"], ["💃", "dance"], ["🕺", "dance"]] },
  { id: "Nature", icon: "🐶", emojis: [["🐶", "dog"], ["🐱", "cat"], ["🐭", "mouse"], ["🐰", "rabbit"], ["🦊", "fox"], ["🐻", "bear"], ["🐼", "panda"], ["🐯", "tiger"], ["🦁", "lion"], ["🐮", "cow"], ["🐷", "pig"], ["🐸", "frog"], ["🐵", "monkey"], ["🐔", "chicken"], ["🐧", "penguin"], ["🦋", "butterfly"], ["🐢", "turtle"], ["🐬", "dolphin"], ["🌸", "blossom flower"], ["🌹", "rose"], ["🌻", "sunflower"], ["🌳", "tree"], ["🌴", "palm"], ["🍀", "clover luck"], ["🌙", "moon night"], ["⭐", "star"], ["☀️", "sun"], ["🌈", "rainbow"], ["⛄", "snowman"], ["🔥", "fire hot"], ["💧", "water drop"], ["⚡", "lightning"]] },
  { id: "Food", icon: "🍔", emojis: [["🍎", "apple"], ["🍌", "banana"], ["🥭", "mango"], ["🍇", "grapes"], ["🍉", "watermelon"], ["🍓", "strawberry"], ["🥥", "coconut"], ["🌶️", "chilli spicy"], ["🍞", "bread"], ["🍳", "egg"], ["🍔", "burger"], ["🍕", "pizza"], ["🍟", "fries"], ["🌮", "taco"], ["🍛", "curry rice"], ["🍚", "rice"], ["🍜", "noodles"], ["🍩", "donut"], ["🍪", "cookie"], ["🎂", "cake birthday"], ["🍫", "chocolate"], ["🍦", "icecream"], ["☕", "coffee tea"], ["🥤", "drink"]] },
  { id: "Activity", icon: "⚽", emojis: [["⚽", "football"], ["🏀", "basketball"], ["🏏", "cricket"], ["🏸", "badminton"], ["🎾", "tennis"], ["🏆", "trophy win"], ["🥇", "gold medal"], ["🎮", "game"], ["🎲", "dice"], ["🎯", "target"], ["🎵", "music"], ["🎤", "sing mic"], ["🎧", "headphones"], ["🎬", "movie"], ["📷", "camera"], ["🎨", "art"], ["🎁", "gift"], ["🎉", "party tada"], ["🎊", "confetti"], ["🎈", "balloon"], ["🎄", "tree holiday"], ["🪔", "diya diwali"]] },
  { id: "Travel", icon: "🚗", emojis: [["🚗", "car"], ["🛵", "scooter bike"], ["🚲", "cycle"], ["🚌", "bus"], ["🚆", "train"], ["✈️", "flight plane"], ["🚀", "rocket"], ["🚢", "ship"], ["🏠", "home house"], ["🏢", "office"], ["🏫", "school college"], ["🏥", "hospital"], ["🛕", "temple"], ["🏖️", "beach"], ["⛰️", "mountain"], ["🗺️", "map"], ["📍", "pin location"], ["⏰", "alarm time"]] },
  { id: "Symbols", icon: "❤️", emojis: [["❤️", "red heart love"], ["🧡", "orange heart"], ["💛", "yellow heart"], ["💚", "green heart"], ["💙", "blue heart"], ["💜", "purple heart"], ["🖤", "black heart"], ["💔", "broken heart"], ["💖", "sparkle heart"], ["💯", "hundred"], ["✅", "check done yes"], ["❌", "cross no"], ["❓", "question"], ["❗", "exclamation"], ["⚠️", "warning"], ["✨", "sparkles"], ["💡", "idea"], ["📌", "pin"], ["🔔", "bell"], ["🔒", "lock"], ["💰", "money"], ["📚", "books study"], ["✏️", "pencil write"], ["📞", "phone call"]] },
];

const stickers: [string, string, string, string][] = [
  ["👋", "HELLO!", "#ffb347", "#ff6f91"],
  ["👍", "NICE", "#43cea2", "#185a9d"],
  ["😂", "HAHA", "#f7971e", "#ffd200"],
  ["❤️", "LOVE", "#ff758c", "#ff7eb3"],
  ["🎉", "YAY!", "#8e54e9", "#4776e6"],
  ["🙏", "THANKS", "#11998e", "#38ef7d"],
  ["😢", "SORRY", "#4b6cb7", "#182848"],
  ["🌙", "GOOD NIGHT", "#232526", "#414345"],
  ["☀️", "GOOD MORNING", "#f2994a", "#f2c94c"],
];

/** Draws one of INChat's own stickers on the device and returns it as an image file. */
function stickerFile([emoji, word, from, to]: [string, string, string, string]) {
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
  context.font = "800 34px sans-serif";
  context.fillText(word, 160, 252, 260);
  return new Promise<File>((resolve, reject) => canvas.toBlob((blob) => {
    if (blob) resolve(new File([blob], `sticker-${Date.now()}.png`, { type: "image/png" }));
    else reject(new Error("Could not create the sticker."));
  }, "image/png"));
}

export function EmojiPanel({ onPick, onBackspace, onSticker }: {
  onPick: (emoji: string) => void;
  onBackspace: () => void;
  onSticker?: (file: File) => void;
}) {
  const { recentEmojis } = usePrefs();
  const [tab, setTab] = useState<"Emoji" | "Stickers">("Emoji");
  const [category, setCategory] = useState("Smileys");
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const pick = (emoji: string) => {
    setPrefs({ recentEmojis: [emoji, ...getPrefs().recentEmojis.filter((item) => item !== emoji)].slice(0, 24) });
    onPick(emoji);
  };
  const shown = needle
    ? categories.flatMap((item) => item.emojis).filter(([, words]) => words.includes(needle)).map(([emoji]) => emoji)
    : category === "Recent" ? recentEmojis : (categories.find((item) => item.id === category) ?? categories[0]).emojis.map(([emoji]) => emoji);

  return <div className="emoji-panel" role="group" aria-label="Choose an emoji">
    {tab === "Emoji" && <>
      <div className="emoji-categories" role="tablist" aria-label="Emoji categories">
        {recentEmojis.length > 0 && <button type="button" role="tab" aria-label="Recent" aria-selected={category === "Recent"} onClick={() => { setCategory("Recent"); setQuery(""); }}>🕘</button>}
        {categories.map((item) => <button type="button" role="tab" key={item.id} aria-label={item.id} aria-selected={category === item.id} onClick={() => { setCategory(item.id); setQuery(""); }}>{item.icon}</button>)}
      </div>
      <input className="emoji-search" type="search" value={query} placeholder="Search emoji" aria-label="Search emoji" onChange={(event) => setQuery(event.target.value)} />
      <div className="emoji-grid">
        {shown.map((emoji) => <button type="button" key={emoji} aria-label={`Insert ${emoji}`} onClick={() => pick(emoji)}>{emoji}</button>)}
        {!shown.length && <p className="tg-empty">No emoji found.</p>}
      </div>
    </>}
    {tab === "Stickers" && onSticker && <div className="sticker-grid">
      {stickers.map((sticker) => <button type="button" key={sticker[1]} aria-label={`Send ${sticker[1]} sticker`} style={{ background: `linear-gradient(135deg, ${sticker[2]}, ${sticker[3]})` }} onClick={() => void stickerFile(sticker).then(onSticker)}><span>{sticker[0]}</span><small>{sticker[1]}</small></button>)}
    </div>}
    <div className="emoji-footer">
      <span />
      <div className="emoji-switch" role="tablist" aria-label="Emoji or stickers">
        {(["Emoji", "Stickers"] as const).filter((item) => item === "Emoji" || onSticker).map((item) => <button type="button" role="tab" key={item} aria-selected={tab === item} onClick={() => setTab(item)}>{item}</button>)}
      </div>
      <button type="button" className="icon-button" aria-label="Backspace" onClick={onBackspace}><Icon name="backspace" size={19} /></button>
    </div>
  </div>;
}
