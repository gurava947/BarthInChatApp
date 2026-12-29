// My QR code: opens my profile. The page takes a colour from a palette of 42, emoji fly behind it (up to six, chosen from a grid or by search), and it can be scanned, shared or saved as a picture.
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { t } from "../../i18n";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import { Icon } from "../Icon";
import { Sheet } from "../Chats/Dialogs";
import { categories } from "../Chats/EmojiPanel";
import { initialsOf, useSocial } from "../Social/context";
import { ScanPerson } from "../Social/People";
import { mayMove, setPrefs, usePrefs } from "../../utils/prefs";
import { GradientQr } from "../Form/GradientQr";
import { deeper, onPage, qrColors, type QrLook } from "./qrPalette";

/** The emoji shown before anything is typed. */
const presets = ["❤️", "😂", "🔥", "🎉", "⭐", "🌸", "😍", "👍", "🙏", "✨", "🌈", "🎵", "☀️", "🌙", "🍀", "🦋", "💎", "⚡", "🍕", "🎈"];
export const maxFlying = 6;

/** The card as a picture. */
async function picture(link: string, name: string, username: string, look: QrLook) {
  const { from, to } = look;
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const pen = canvas.getContext("2d")!;
  const paint = (x: number, y: number, size: number, one = from, two = to) => {
    const shade = pen.createLinearGradient(x, y, x + size, y + size);
    shade.addColorStop(0, one);
    shade.addColorStop(1, two);
    return shade;
  };
  pen.fillStyle = paint(0, 0, 1350, look.page, deeper(look.page));
  pen.fillRect(0, 0, 1080, 1350);
  pen.fillStyle = "#fff";
  pen.beginPath();
  pen.roundRect(140, 190, 800, 970, 72);
  pen.fill();
  // The code, coloured by drawing it once and painting over it.
  const code = document.createElement("canvas");
  await QRCode.toCanvas(code, link, { width: 640, margin: 1, errorCorrectionLevel: "H", color: { dark: "#000000ff", light: "#00000000" } });
  const ink = code.getContext("2d")!;
  ink.globalCompositeOperation = "source-in";
  const shade = ink.createLinearGradient(0, 0, code.width, code.height);
  shade.addColorStop(0, from);
  shade.addColorStop(1, to);
  ink.fillStyle = shade;
  ink.fillRect(0, 0, code.width, code.height);
  pen.drawImage(code, 220, 260, 640, 640);
  pen.fillStyle = "#fff";
  pen.beginPath();
  pen.roundRect(470, 510, 140, 140, 40);
  pen.fill();
  pen.fillStyle = paint(482, 522, 116);
  pen.beginPath();
  pen.roundRect(482, 522, 116, 116, 32);
  pen.fill();
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.fillStyle = "#fff";
  pen.font = "800 46px system-ui, sans-serif";
  pen.fillText(initialsOf(name) || "IN", 540, 582);
  // The name and the handle sit on the white card.
  pen.fillStyle = "#14161c";
  pen.font = "700 54px system-ui, sans-serif";
  pen.fillText(name, 540, 985, 720);
  pen.fillStyle = "#5b616e";
  pen.font = "500 40px system-ui, sans-serif";
  pen.fillText(`@${username}`, 540, 1055, 720);
  pen.fillStyle = onPage(look.page);
  pen.font = "700 44px system-ui, sans-serif";
  pen.fillText("INChat", 540, 1255);
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
}

const flyingSizes = [16, 24, 34];

export function MyQrCode({ onClose }: { onClose: () => void }) {
  const { user, username, openProfile } = useSocial();
  const { qrColor, qrEmojis } = usePrefs();
  const [scanning, setScanning] = useState(false);
  const [panel, setPanel] = useState<"" | "colour" | "emoji">("");
  const [words, setWords] = useState("");
  const [toast, setToast] = useState("");
  const toastTimer = useRef(0);
  const page = useRef<HTMLDivElement>(null);
  const look = qrColors[qrColor] ?? qrColors[0];
  const link = `${window.location.origin}/profile/${encodeURIComponent(username)}`;
  const say = (text: string) => {
    window.clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = window.setTimeout(() => setToast(""), 2800);
  };
  // The whole sheet takes the colour (it fades over a quarter of a second), not only the card.
  useLayoutEffect(() => {
    const sheet = page.current?.closest<HTMLElement>(".tg-sheet");
    sheet?.style.setProperty("--qr-page", look.page);
    sheet?.style.setProperty("--qr-text", onPage(look.page));
  }, [look, scanning]);
  const save = async () => {
    const blob = await picture(link, user.name, username, look);
    if (!blob) return say(t("The picture could not be made."));
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `inchat-${username}.png`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    say(t("Saved. The QR picture is in your downloads."));
  };
  const share = async () => {
    try {
      const blob = await picture(link, user.name, username, look);
      const file = blob && new File([blob], `inchat-${username}.png`, { type: "image/png" });
      if (file && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: t("{name} on INChat", { name: user.name }), text: link }); say(t("Shared.")); }
      else if (navigator.share) { await navigator.share({ title: t("{name} on INChat", { name: user.name }), url: link }); say(t("Shared.")); }
      else { await navigator.clipboard.writeText(link); say(t("Profile link copied.")); }
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) say(t("Sharing did not work here. Use Save instead."));
    }
  };
  const flip = (emoji: string) => {
    if (qrEmojis.includes(emoji)) return setPrefs({ qrEmojis: qrEmojis.filter((item) => item !== emoji) });
    if (qrEmojis.length >= maxFlying) return say(t("Up to {max} emoji. Remove one first.", { max: maxFlying }));
    setPrefs({ qrEmojis: [...qrEmojis, emoji] });
  };
  const needle = words.trim().toLowerCase();
  const found = needle ? [...new Set(categories.flatMap((group) => group.emojis).filter(([emoji, keys]) => keys.includes(needle) || emoji === needle).map(([emoji]) => emoji))].slice(0, 60) : presets;
  const toggle = (next: "colour" | "emoji") => setPanel(panel === next ? "" : next);
  if (scanning) return <ScanPerson onOpen={(id) => { onClose(); openProfile(id); }} onClose={() => setScanning(false)} />;
  return <Sheet title={t("My QR code")} onClose={onClose} className="qr-sheet">
    <div className="qr-page" ref={page}>
      {qrEmojis.length > 0 && mayMove("stickers") && mayMove("particles") && <div className="qr-rain" key={qrEmojis.join("")} aria-hidden="true">{Array.from({ length: 18 }, (_, index) => <i key={index} style={{ left: `${(index * 37 + 5) % 96}%`, animationDelay: `${-(index * 0.93) % 6.5}s`, animationDuration: `${5 + index % 4}s`, fontSize: flyingSizes[index % 3] }}>{qrEmojis[index % qrEmojis.length]}</i>)}</div>}
      <div className="qr-stage" style={{ "--qr-from": look.from, "--qr-to": look.to } as CSSProperties}>
        <GradientQr value={link} label={t("QR code that opens @{username}", { username })} name={user.name} />
        <div className="qr-caption"><strong>{user.name}</strong><span>{t("Scan to open")} <b>@{username}</b></span></div>
      </div>
      {panel === "colour" && <div className="qr-panel" role="group" aria-label={t("Page colour")}>
        <div className="qr-colors">{qrColors.map((item, index) => <button type="button" key={item.page} aria-label={t("Colour {number}", { number: index + 1 })} aria-pressed={index === qrColor} style={{ background: item.page }} onClick={() => setPrefs({ qrColor: index })} />)}</div>
      </div>}
      {panel === "emoji" && <div className="qr-panel" role="group" aria-label={t("Flying emoji")}>
        <label className="qr-search"><Icon name="search" size={18} /><input type="search" value={words} placeholder={t("Search emoji")} aria-label={t("Search emoji")} onChange={(event) => setWords(event.target.value)} /></label>
        <div className="qr-emojis" role="group" aria-label={needle ? t("Emoji found") : t("Emoji to choose")}>
          {found.map((emoji) => <button type="button" key={emoji} aria-label={emoji} aria-pressed={qrEmojis.includes(emoji)} onClick={() => flip(emoji)}>{emoji}</button>)}
          {!found.length && <p className="qr-none">{t("No emoji matches that.")}</p>}
        </div>
        <div className="qr-chips" role="list" aria-label={t("Chosen emoji, {count} of {max}", { count: qrEmojis.length, max: maxFlying })}>
          {qrEmojis.map((emoji) => <button type="button" role="listitem" key={emoji} aria-label={t("Remove {emoji}", { emoji })} onClick={() => flip(emoji)}>{emoji}<Icon name="close" size={12} /></button>)}
          <small>{qrEmojis.length ? t("{count} of {max}", { count: qrEmojis.length, max: maxFlying }) : t("Pick up to {max}", { max: maxFlying })}</small>
          {qrEmojis.length > 0 && <button type="button" className="qr-clear" onClick={() => setPrefs({ qrEmojis: [] })}>{t("Clear")}</button>}
        </div>
      </div>}
      <div className="qr-modes" role="group" aria-label={t("Look of the page")}>
        <button type="button" aria-expanded={panel === "colour"} onClick={() => toggle("colour")}><Icon name="palette" size={19} />{t("Colour")}</button>
        <button type="button" aria-expanded={panel === "emoji"} onClick={() => toggle("emoji")}><Icon name="smile" size={19} />{t("Emoji")}</button>
      </div>
      <div className="qr-actions">
        <button type="button" onClick={() => setScanning(true)}><Icon name="scan" size={22} />{t("Scan")}</button>
        <button type="button" onClick={() => void share()}><Icon name="share" size={22} />{t("Share")}</button>
        <button type="button" onClick={() => void save()}><Icon name="download" size={22} />{t("Save")}</button>
      </div>
    </div>
    {toast && createPortal(<div className="toast qr-toast" role="status"><span className="toast-check"><Icon name="check" size={15} /></span>{toast}</div>, document.querySelector(".app-shell") ?? document.body)}
  </Sheet>;
}
