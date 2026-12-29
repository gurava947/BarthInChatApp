// Words of a post or comment, with every @username and #tag in it to tap.
import { Fragment } from "react";
import { t } from "../../i18n";
import { idOfUsername } from "../../utils/faces";
import { useSocialCore } from "./context";

const parts = /((?<![\p{L}\p{N}@._])[@#][\p{L}\p{M}\p{N}._]{1,60})/gu;

export function Caption({ text, onLeave }: { text: string; /** Before another page opens, for a sheet that lies over it. */ onLeave?: () => void }) {
  const { openProfile, openSearch, notify } = useSocialCore();
  if (!/[@#]/.test(text)) return <>{text}</>;
  return <>{text.split(parts).map((part, index) => {
    if (index % 2 === 0) return <Fragment key={index}>{part}</Fragment>;
    // A full stop after a name ends the sentence.
    const word = part.replace(/\.+$/, "");
    const open = () => {
      if (word[0] === "#") { onLeave?.(); openSearch(word); return; }
      const id = idOfUsername(word.slice(1));
      if (!id) return notify(t("This person was not found."));
      onLeave?.();
      openProfile(id);
    };
    return word.length < 2 ? <Fragment key={index}>{part}</Fragment>
      : <Fragment key={index}><button type="button" className="so-word" onClick={(event) => { event.stopPropagation(); open(); }}>{word}</button>{part.slice(word.length)}</Fragment>;
  })}</>;
}

/** People whose name fits the @word being typed at the end of the text. A tap puts the username in. */
export function MentionHints({ text, onPick }: { text: string; onPick: (text: string) => void }) {
  const { people, user } = useSocialCore();
  const typed = /(?:^|\s)@([\p{L}\p{M}\p{N}._]{0,30})$/u.exec(text)?.[1].toLocaleLowerCase();
  if (typed === undefined) return null;
  const found = [...people.values()].filter((person) => person.username && person.id !== user.id && (person.username.startsWith(typed) || person.name.toLocaleLowerCase().startsWith(typed))).slice(0, 6);
  if (!found.length) return null;
  return <div className="so-chips so-mentions" role="group" aria-label={t("People to mention")}>
    {found.map((person) => <button type="button" key={person.id} onPointerDown={(event) => event.preventDefault()} onClick={() => onPick(`${text.slice(0, text.length - typed.length)}${person.username} `)}>@{person.username}</button>)}
  </div>;
}
