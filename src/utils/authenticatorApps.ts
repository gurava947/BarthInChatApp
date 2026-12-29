// Opening the authenticator app from the page that asks for its code. A web page can only point a phone at an app: Android
// opens it where the app lets itself be opened that way, and otherwise its page in the Play Store, which has an Open button.
export type AppLink = { name: string; link: string };

export function authenticatorApps(agent: string): AppLink[] {
  if (/android/i.test(agent)) return [["Google Authenticator", "com.google.android.apps.authenticator2"], ["Microsoft Authenticator", "com.azure.authenticator"], ["Authy", "com.authy.authy"]]
    .map(([name, id]) => ({ name, link: `intent:#Intent;package=${id};end` }));
  if (/iphone|ipad|ipod/i.test(agent)) return [{ name: "Google Authenticator", link: "googleauthenticator://" }];
  return [];
}
