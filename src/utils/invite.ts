// Inviting friends: the link opens the page that installs INChat, and remembers who sent it.
import { t } from "../i18n";

const key = "inchat-invited-by"; // Written by the install page (src/get/main.ts).

export const inviteLink = (username = "") => `${window.location.origin}/get/${username ? `?by=${encodeURIComponent(username.replace(/^@/, ""))}` : ""}`;

/** Opens the phone's share sheet, or copies the link where there is none. */
export async function inviteFriends(username: string | undefined, notify: (message: string) => void) {
  const link = inviteLink(username);
  try {
    if (navigator.share) return await navigator.share({ title: "INChat", text: t("Chat with me on INChat"), url: link });
    await navigator.clipboard.writeText(link);
    notify(t("Invite link copied."));
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "AbortError")) notify(t("Share this link: {link}", { link }));
  }
}

/** The username of whoever invited this person, given once. */
export function takeInviter() {
  const username = localStorage.getItem(key) ?? "";
  if (username) localStorage.removeItem(key);
  return username;
}
