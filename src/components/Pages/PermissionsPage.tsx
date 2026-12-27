// Settings › Permissions: what the phone lets INChat do, and the way to change each.
import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { onAndroid, onHomeScreen, openPhoneSetup, pushState, type PushState } from "../../utils/push";
import { askAppForContacts, contactsSyncedAt, contactsWay, forgetContacts } from "../../utils/contacts";
import { ConfirmSheet } from "../Chats/Dialogs";
import { useSocial } from "../Social/context";
import { ContactsQuestion } from "../Social/People";
import { SettingRow } from "./SettingsSections";

const autoStartKey = "inchat-autostart-opened";

type Allowed = "on" | "off" | "blocked" | "";

const words: Record<Exclude<Allowed, "">, string> = { on: "Allowed", off: "Allow", blocked: "Blocked" };
const Mark = ({ state }: { state: Allowed }) => state ? <span className="permission-mark" data-state={state}>{t(words[state])}</span> : undefined;

export function PermissionsPage({ notificationsOn, onNotifications, onOpenNotifications }: { notificationsOn: boolean; onNotifications: () => void; onOpenNotifications: () => void }) {
  const { user, openPage } = useSocial();
  const [push, setPush] = useState<PushState | "">("");
  const [location, setLocation] = useState<Allowed>("");
  const [storage, setStorage] = useState<Allowed>("");
  const [synced, setSynced] = useState(() => contactsSyncedAt(user.id));
  const [sheet, setSheet] = useState<"" | "contacts" | "forget">("");
  const [note, setNote] = useState("");
  const inApp = onAndroid() && onHomeScreen();
  // The phone never tells whether auto start is on. Once its list has been opened from here, the row counts as done.
  const [autoStart, setAutoStart] = useState(() => { try { return localStorage.getItem(autoStartKey) === "1"; } catch { return false; } });
  const openAutoStart = () => {
    try { localStorage.setItem(autoStartKey, "1"); } catch { /* shown as open again next time */ }
    setAutoStart(true);
    openPhoneSetup("autostart");
  };

  useEffect(() => {
    let active = true;
    // Also after coming back from the phone's own settings.
    const look = () => {
      if (document.hidden) return;
      void pushState().then((state) => { if (active) setPush(state); }).catch(() => undefined);
      void navigator.permissions?.query({ name: "geolocation" }).then(({ state }) => { if (active) setLocation(state === "granted" ? "on" : state === "denied" ? "blocked" : "off"); }).catch(() => undefined);
      void navigator.storage?.persisted?.().then((kept) => { if (active) setStorage(kept ? "on" : "off"); }).catch(() => undefined);
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => { active = false; document.removeEventListener("visibilitychange", look); };
  }, [notificationsOn]);

  const askLocation = () => {
    setNote("");
    if (location === "blocked") return setNote(t("Location is blocked. Open the phone's Settings › Apps › Chrome › Permissions, allow Location, then try again."));
    if (!navigator.geolocation) return setNote(t("This browser cannot find your location."));
    navigator.geolocation.getCurrentPosition(() => setLocation("on"), (error) => {
      if (error.code === error.PERMISSION_DENIED) setLocation("blocked");
      setNote(error.code === error.PERMISSION_DENIED ? t("Location was not allowed.") : t("Your location could not be found. Check that location is on in the phone."));
    }, { timeout: 15_000 });
  };
  const askStorage = async () => {
    setNote("");
    const kept = await navigator.storage?.persist?.().catch(() => false);
    setStorage(kept ? "on" : "off");
    if (!kept) setNote(t("The phone did not agree yet. It usually does once notifications are on and INChat has been used for a while."));
  };
  const notices: Allowed = push === "denied" ? "blocked" : !push ? "" : notificationsOn && push === "on" ? "on" : "off";
  const way = contactsWay();

  return <>
    <SettingRow icon="bell" title={t("Notifications")} description={t("New messages and calls, with a sound")} trailing={<Mark state={notices} />} onClick={() => {
      setNote("");
      if (notices === "blocked") inApp ? openPhoneSetup() : setNote(t("Notifications are blocked for INChat. Allow them in your browser’s site settings, then turn this on."));
      else if (notices === "off" && !notificationsOn) onNotifications();
      else onOpenNotifications();
    }} />
    {onAndroid() && <SettingRow icon="power" title={t("Auto start and background")} description={inApp ? t("So that messages ring while INChat is closed. The phone does not tell INChat whether this is on.") : t("Needs the INChat app")} trailing={<span className="permission-mark" data-state={inApp && autoStart ? "on" : "off"}>{inApp ? t(autoStart ? "Done" : "Open") : t("Get the app")}</span>} onClick={() => { if (inApp) openAutoStart(); else window.location.href = "/get/"; }} />}
    <SettingRow icon="contacts" title={t("Contacts")} description={synced ? t("Last compared {date}", { date: new Date(synced).toLocaleDateString() }) : way ? t("Find people you know on INChat") : t("This device cannot share contacts with INChat")} trailing={way ? <Mark state={synced ? "on" : "off"} /> : <span />} onClick={way ? () => { setNote(""); if (way === "app") setSheet("contacts"); else openPage("Contacts"); } : undefined} />
    {synced > 0 && <button type="button" className="hint-link permission-forget" onClick={() => setSheet("forget")}>{t("Remove what my contacts found")}</button>}
    <SettingRow icon="location" title={t("Location")} description={t("Only when you send where you are")} trailing={<Mark state={location} />} onClick={location === "on" ? undefined : askLocation} />
    <SettingRow icon="storage" title={t("Storage")} description={t("Keeps INChat's saved photos and chats when the phone runs low on space")} trailing={<Mark state={storage} />} onClick={storage === "on" ? undefined : () => void askStorage()} />
    {note && <p className="settings-hint is-strong" role="status">{note}</p>}
    <p className="settings-hint">{t("Photos and files need no permission: you choose each one when you send it. To take a permission back, open the phone's Settings › Apps.")}</p>
    {sheet === "contacts" && <ContactsQuestion onClose={() => setSheet("")} onAgree={askAppForContacts} />}
    {sheet === "forget" && <ConfirmSheet title={t("Remove what my contacts found?")} message={t("People found through your contacts are no longer suggested to you, and you are not suggested to them. Your connections stay.")} action={t("Remove")} onClose={() => setSheet("")} onConfirm={() => void forgetContacts(user.id).then(() => { setSynced(0); setNote(t("Removed.")); }, (cause: unknown) => setNote(cause instanceof Error ? cause.message : t("That did not work.")))} />}
  </>;
}
