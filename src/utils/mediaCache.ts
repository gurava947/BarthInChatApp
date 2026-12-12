// Photos and voice messages kept on this device by the service worker, up to the size chosen in Data and storage.
export const mediaCacheName = "inchat-media";
export const mediaLimits = [0, 100, 500, 1000, 5000] as const;
export type MediaLimit = typeof mediaLimits[number];

/** Tells the service worker the limit in megabytes (0: keep nothing) and trims what is kept to fit. */
export async function applyMediaLimit(megabytes: number) {
  if (!("caches" in window)) return;
  const bytes = Math.max(0, megabytes) * 1024 * 1024;
  await (await caches.open("inchat-state")).put("/media-limit", new Response(String(bytes)));
  if (!bytes) { await caches.delete(mediaCacheName); return; }
  const cache = await caches.open(mediaCacheName);
  const keys = await cache.keys();
  const sizes = await Promise.all(keys.map(async (key) => Number((await cache.match(key))?.headers.get("x-inchat-size") ?? 0)));
  let total = sizes.reduce((sum, size) => sum + size, 0);
  for (let index = 0; index < keys.length && total > bytes; index += 1) {
    await cache.delete(keys[index]);
    total -= sizes[index];
  }
}

/** Bytes and files kept now. */
export async function mediaCacheUse() {
  if (!("caches" in window) || !(await caches.has(mediaCacheName))) return { bytes: 0, files: 0 };
  const cache = await caches.open(mediaCacheName);
  const keys = await cache.keys();
  const sizes = await Promise.all(keys.map(async (key) => Number((await cache.match(key))?.headers.get("x-inchat-size") ?? 0)));
  return { bytes: sizes.reduce((sum, size) => sum + size, 0), files: keys.length };
}

/** Nothing of an account's files stays after it signs out. */
export const forgetMedia = () => "caches" in window ? caches.delete(mediaCacheName).then(() => undefined, () => undefined) : Promise.resolve();
