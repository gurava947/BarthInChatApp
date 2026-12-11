// My QR code: opens my profile. It has colours, flying emojis, a scanner, and it can be shared or saved as a picture.
import { useState, type CSSProperties } from "react";
import QRCode from "qrcode";
import { Icon } from "../Icon";
import { Sheet } from "../Chats/Dialogs";
import { initialsOf, useSocial } from "../Social/context";
import { ScanPerson } from "../Social/People";
import { mayMove, setPrefs, usePrefs } from "../../utils/prefs";
import { GradientQr } from "./SettingsSections";

// Dark enough on white for every camera to read.
const colors = [["#d62976", "#962fbf"], ["#c2410c", "#be123c"], ["#1d4ed8", "#0e7490"], ["#047857", "#3f6212"], ["#6d28d9", "#1e40af"], ["#1f2937", "#0f172a"]] as const;
const emojis = ["", "❤️", "🎉", "🔥", "⭐", "😂", "🌸"];

/** The card as a picture. */
async function picture(link: string, name: string, username: string, [from, to]: readonly [string, string]) {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const pen = canvas.getContext("2d")!;
  const paint = (x: number, y: number, size: number) => {
    const shade = pen.createLinearGradient(x, y, x + size, y + size);
    shade.addColorStop(0, from);
    shade.addColorStop(1, to);
    return shade;
  };
  pen.fillStyle = paint(0, 0, 1200);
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
  pen.fillStyle = "#14161c";
  pen.font = "700 54px system-ui, sans-serif";
  pen.fillText(name, 540, 985, 720);
  pen.fillStyle = "#5b616e";
  pen.font = "500 40px system-ui, sans-serif";
  pen.fillText(`@${username}`, 540, 1055, 720);
  pen.fillStyle = "#fff";
  pen.font = "700 44px system-ui, sans-serif";
  pen.fillText("INChat", 540, 1255);
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
}

export function MyQrCode({ onClose }: { onClose: () => void }) {
  const { user, username, openProfile } = useSocial();
  const { qrColor, qrEmoji } = usePrefs();
  const [scanning, setScanning] = useState(false);
  const [note, setNote] = useState("");
  const pair = colors[qrColor] ?? colors[0];
  const link = `${window.location.origin}/profile/${encodeURIComponent(username)}`;
  const save = async () => {
    const blob = await picture(link, user.name, username, pair);
    if (!blob) return setNote("The picture could not be made.");
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `inchat-${username}.png`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    setNote("Saved as a picture.");
  };
  const share = async () => {
    try {
      const blob = await picture(link, user.name, username, pair);
      const file = blob && new File([blob], `inchat-${username}.png`, { type: "image/png" });
      if (file && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: `${user.name} on INChat`, text: link });
      else if (navigator.share) await navigator.share({ title: `${user.name} on INChat`, url: link });
      else { await navigator.clipboard.writeText(link); setNote("Profile link copied."); }
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) setNote("Sharing did not work here. Use Save instead.");
    }
  };
  if (scanning) return <ScanPerson onOpen={(id) => { onClose(); openProfile(id); }} onClose={() => setScanning(false)} />;
  return <Sheet title="My QR code" onClose={onClose} className="qr-sheet">
    <div className="qr-stage" style={{ "--qr-from": pair[0], "--qr-to": pair[1] } as CSSProperties}>
      {qrEmoji && mayMove("stickers") && <div className="qr-rain" key={qrEmoji} aria-hidden="true">{Array.from({ length: 14 }, (_, index) => <i key={index} style={{ left: `${(index * 37 + 5) % 96}%`, animationDelay: `${-(index * 0.93) % 6.5}s`, animationDuration: `${5 + index % 4}s`, fontSize: 16 + index % 3 * 6 }}>{qrEmoji}</i>)}</div>}
      <GradientQr value={link} label={`QR code that opens @${username}`} name={user.name} />
      <div className="qr-caption"><strong>{user.name}</strong><span>Scan to open <b>@{username}</b></span></div>
    </div>
    <div className="qr-colors" role="group" aria-label="Code colour">{colors.map(([from, to], index) => <button type="button" key={from} aria-label={`Code colour ${index + 1}`} aria-pressed={pair === colors[index]} style={{ background: `linear-gradient(135deg, ${from}, ${to})` }} onClick={() => setPrefs({ qrColor: index })} />)}</div>
    <div className="qr-emojis" role="group" aria-label="Flying emojis">{emojis.map((emoji) => <button type="button" key={emoji} aria-label={emoji ? `Flying ${emoji}` : "No flying emojis"} aria-pressed={qrEmoji === emoji} onClick={() => setPrefs({ qrEmoji: emoji })}>{emoji || "Off"}</button>)}</div>
    {note && <p className="qr-note" role="status">{note}</p>}
    <div className="qr-actions">
      <button type="button" onClick={() => setScanning(true)}><Icon name="scan" size={22} />Scan</button>
      <button type="button" onClick={() => void share()}><Icon name="share" size={22} />Share</button>
      <button type="button" onClick={() => void save()}><Icon name="download" size={22} />Save</button>
    </div>
  </Sheet>;
}
