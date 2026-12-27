import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";

/** Reads a push the way the browser it was meant for does (RFC 8291). */
export function openPush(body, browser, secret) {
  const serverKey = body.subarray(21, 21 + body[20]);
  const shared = Buffer.from(hkdfSync("sha256", browser.computeSecret(serverKey), secret, Buffer.concat([Buffer.from("WebPush: info\0"), browser.getPublicKey(), serverKey]), 32));
  const part = (info, size) => Buffer.from(hkdfSync("sha256", shared, body.subarray(0, 16), info, size));
  const cipher = createDecipheriv("aes-128-gcm", part("Content-Encoding: aes128gcm\0", 16), part("Content-Encoding: nonce\0", 12));
  const sealed = body.subarray(21 + body[20]);
  cipher.setAuthTag(sealed.subarray(-16));
  const text = Buffer.concat([cipher.update(sealed.subarray(0, -16)), cipher.final()]);
  return JSON.parse(text.subarray(0, text.lastIndexOf(2)).toString());
}
/** A browser that takes pushes: what it hands to the server, and how it opens one. */
export function pushBrowser(endpoint) {
  const browser = createECDH("prime256v1");
  browser.generateKeys();
  const secret = randomBytes(16);
  return { subscription: { endpoint, keys: { p256dh: browser.getPublicKey("base64url"), auth: secret.toString("base64url") } }, open: (body) => openPush(body, browser, secret) };
}
