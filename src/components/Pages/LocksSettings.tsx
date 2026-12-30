import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { fingerReady, staysOpen } from "../../utils/lock";
import { addLockFinger, chatKey, dropLocks, lockedPages, lockItem, openItem, pageKey, removeLockFinger, unlockItem, useLocks, type LockedPage } from "../../utils/locks";
import { MiniFace } from "../Avatar/MiniFace";
import { ConfirmSheet } from "../Chats/Dialogs";
import { Icon } from "../Icon";
import { Demo } from "../Security/Demo";
import { LockAsk, LockSetup } from "../Security/Locks";
import { ToggleRow } from "./SettingsSections";
import type { Chat, IconName } from "../../types";

const pages: Record<LockedPage, { icon: IconName; title: string }> = {
  Home: { icon: "updates", title: "Home" }, Reels: { icon: "movie", title: "Reels" }, Chats: { icon: "chat", title: "Messages" },
  Explore: { icon: "search", title: "Search" }, Profile: { icon: "user", title: "Profile" }, Settings: { icon: "settings", title: "Settings" },
};

/** Settings › Chat and page locks, on this device only. Once there is a number or password, it opens this page too. */
export function LocksSettings({ name, chats }: { name: string; chats: Chat[] }) {
  const locks = useLocks();
  const [passed, setPassed] = useState(!locks.on);
  const [setup, setSetup] = useState<(() => void) | null>(null);
  const [reader, setReader] = useState(false);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { void fingerReady().then(setReader); }, []);
  // INChat was left: this page asks again, like everything that is locked.
  useEffect(() => {
    const leave = () => { if (document.hidden && locks.on && staysOpen() !== "picking") setPassed(false); };
    document.addEventListener("visibilitychange", leave);
    return () => document.removeEventListener("visibilitychange", leave);
  }, [locks.on]);
  if (locks.on && !passed) return <div className="lock-gate is-inside"><div className="lock-gate-body">
    <span className="lock-gate-mark" aria-hidden="true"><Icon name="lock" size={30} /></span>
    <LockAsk title={locks.kind === "pin" ? t("Enter your number") : t("Enter your password")} asks onPass={() => setPassed(true)} />
  </div></div>;
  const withCode = (work: () => void) => { if (locks.on) work(); else setSetup(() => work); };
  const lockPage = (page: LockedPage) => {
    const item = pageKey(page);
    if (locks.items.has(item)) unlockItem(item);
    // The page this stands on stays open until INChat is left.
    else withCode(() => { lockItem(item); if (page === "Settings") openItem(item); });
  };
  const locked = chats.filter((chat) => locks.items.has(chatKey(chat.id)));
  const useFinger = async () => {
    setError("");
    if (locks.finger) { removeLockFinger(); return; }
    await addLockFinger(name).catch(() => setError(t("Your device did not add it. Check that a screen lock with fingerprint or face is set up, then try again.")));
  };
  return <>
    <div className={`secure-hero${locks.items.size ? " is-on" : ""}`}>
      <Demo kind="lock" />
      <strong>{locks.items.size ? t("{count} locked", { count: locks.items.size }) : t("Nothing is locked")}</strong>
      <p>{t("Lock a single chat, or a page of INChat. It opens with your fingerprint or face, a number or a password, and shuts again when you leave INChat.")}</p>
    </div>
    <h2 className="settings-subheading">{t("Pages")}</h2>
    {lockedPages.map((page) => <ToggleRow key={page} icon={pages[page].icon} title={t(pages[page].title)} description={page === "Chats" ? t("The list and every chat") : ""} checked={locks.items.has(pageKey(page))} onClick={() => lockPage(page)} />)}
    <h2 className="settings-subheading">{t("Chats")}</h2>
    {locked.map((chat) => <div className="tg-row lock-row" key={chat.id}><MiniFace id={chat.id} initials={chat.initials} className="tg-mini-avatar" /><span>{chat.name}</span><button type="button" className="soft-button" onClick={() => unlockItem(chatKey(chat.id))}>{t("Remove lock")}</button></div>)}
    <p className="settings-hint">{t("To lock a chat, open it and choose More, then Lock chat. Its words then show neither in the list, nor in search, nor in notifications.")}</p>
    {locks.on && <>
      <h2 className="settings-subheading">{t("What opens them")}</h2>
      {(reader || locks.finger) && <ToggleRow icon="fingerprint" title={t("Fingerprint or face")} description={t("Your device asks for the one it has")} checked={locks.finger} onClick={() => void useFinger()} />}
      <button type="button" className="tg-row" onClick={() => setSetup(() => () => undefined)}><Icon name="dialpad" size={20} /><span>{t("Change the number or password")}</span></button>
      <button type="button" className="tg-row is-danger" onClick={() => setEnding(true)}><Icon name="clear" size={20} /><span>{t("Remove all locks")}</span></button>
      <p className="settings-hint">{t("Forgot it? Sign out from the locked screen and sign in again: that removes the locks. The number or password stays on this device and is never sent anywhere.")}</p>
    </>}
    {error && <p className="feed-error" role="alert">{error}</p>}
    {setup && <LockSetup name={name} onClose={() => setSetup(null)} onDone={() => { setPassed(true); setup(); setSetup(null); }} />}
    {ending && <ConfirmSheet icon="lock" title={t("Remove all locks?")} message={t("Every chat and page opens again without asking.")} action={t("Remove")} onClose={() => setEnding(false)} onConfirm={() => { dropLocks(); setEnding(false); }} />}
  </>;
}
