import { usePrefs } from "../../utils/prefs";
import { t } from "../../i18n";
import { Fragment, useState } from "react";
import { Icon } from "../Icon";
import { Sheet } from "./Dialogs";
import { WebLink } from "./WebLink";
import { bigEmoji as emojiOf, moveOf, playAgain } from "../../utils/bigEmoji";

// Links, or phone numbers of 10 to 15 digits with optional spaces and dashes.
const pattern = /(https?:\/\/[^\s<>"']+|\+?\d(?:[ -]?\d){9,14})/g;
export function MessageText({ text, sealed = false }: { text: string; /** From an encrypted chat: its links are not shown to the server. */ sealed?: boolean }) {
  const [phone, setPhone] = useState("");
  const { bigEmoji } = usePrefs();
  const big = bigEmoji ? emojiOf(text) : null;
  if (big) return <p className={`is-big-emoji is-${big.length}`}>{big.map((emoji, place) => <span key={place} className={`emoji-move moves-${moveOf(emoji)}`} onClick={playAgain}>{emoji}</span>)}</p>;
  const parts = text.split(pattern);
  const dial = phone.replace(/[ -]/g, "");
  return <>
    <p>{parts.map((part, index) => index % 2 === 0
      ? <Fragment key={index}>{part}</Fragment>
      : part.startsWith("http")
        ? <WebLink key={index} href={part} sealed={sealed}>{part}</WebLink>
        : <button type="button" key={index} className="phone-link" onClick={(event) => { event.stopPropagation(); setPhone(part); }}>{part}</button>)}</p>
    {phone && <Sheet title={phone} onClose={() => setPhone("")}>
      <a className="tg-row" href={`sms:${dial}`} onClick={() => setPhone("")}><Icon name="chat" size={18} /><span>{t("Send message (SMS)")}</span></a>
      <a className="tg-row" href={`tel:${dial}`} onClick={() => setPhone("")}><Icon name="call" size={18} /><span>{t("Call")}</span></a>
      <button type="button" className="tg-row" onClick={() => { void navigator.clipboard?.writeText(phone); setPhone(""); }}><Icon name="copy" size={18} /><span>{t("Copy number")}</span></button>
    </Sheet>}
  </>;
}
