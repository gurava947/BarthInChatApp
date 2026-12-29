// Calls through our own relay (coturn, see docker-compose.yml). Its passwords expire, and are made the way coturn
// checks them with use-auth-secret: the user name is "expiry:userId" and the password is that name's HMAC-SHA1 under
// TURN_SECRET, in base64. The secret never leaves the server.
import { createHmac } from "node:crypto";

export const turnSeconds = 60 * 60;

export function turnCredential(secret, userId, now = Date.now()) {
  const username = `${Math.floor(now / 1000) + turnSeconds}:${userId}`;
  return { username, credential: createHmac("sha1", secret).update(username).digest("base64") };
}

/**
 * What one signed-in person is given for a call: STUN, TURN on 3478 over UDP and TCP, and TURN over TLS on 5349
 * for networks that block 3478. `host` is TURN_HOST; a port written in it replaces 3478.
 */
export function turnServers(host, secret, userId, now = Date.now()) {
  const name = host.replace(/:\d+$/, "");
  const plain = name === host ? `${host}:3478` : host;
  return [
    { urls: [`stun:${plain}`] },
    { urls: [`turn:${plain}?transport=udp`, `turn:${plain}?transport=tcp`, `turns:${name}:5349?transport=tcp`], ...turnCredential(secret, userId, now) },
  ];
}
