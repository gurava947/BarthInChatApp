// What this device keeps of encrypted chats: message contents and the library's own key store, both sealed at rest.
// The key that locks them is a WebCrypto key that no script can read out (extractable: false); it lives in the same browser
// profile, so it protects against copied files, not against someone who can already run code as this app.
import type { Keep } from "./engine";

const nameOf = (userId: string) => `inchat-keep-${userId}`;
export const machineName = (userId: string, deviceId: string) => `inchat-e2ee-${userId}-${deviceId}`;

const done = <T,>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
const finished = (transaction: IDBTransaction) => new Promise<void>((resolve, reject) => { transaction.oncomplete = () => resolve(); transaction.onerror = transaction.onabort = () => reject(transaction.error); });

type Box = { iv: Uint8Array; data: ArrayBuffer };
export type Store = Keep & { deviceId: string; machineKey: Uint8Array; close: () => void };

/** Opens the account's store on this device. Another device id means another sign-in: what the old one kept is not handed on. */
export async function openStore(userId: string, deviceId: string): Promise<Store> {
  const open = () => {
    const request = indexedDB.open(nameOf(userId), 1);
    request.onupgradeneeded = () => { request.result.createObjectStore("kept"); request.result.createObjectStore("about"); };
    return done(request);
  };
  let database = await open();
  const about = async <T,>(key: string) => await done(database.transaction("about").objectStore("about").get(key)) as T | undefined;
  const before = await about<string>("device");
  if (before !== undefined && before !== deviceId) {
    database.close();
    await wipeStore(userId);
    database = await open();
  }
  if (!await about("key")) {
    const fresh = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const transaction = database.transaction("about", "readwrite");
    // Two pages may open at once: the first one's key stays.
    const about = transaction.objectStore("about");
    const there = await done(about.count("key"));
    if (!there) { about.put(fresh, "key"); about.put(deviceId, "device"); }
    await finished(transaction);
  }
  const key = (await about<CryptoKey>("key"))!;
  const lock = async (name: string, bytes: Uint8Array): Promise<Box> => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return { iv, data: await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(name) }, key, bytes as BufferSource) };
  };
  const unlock = async (name: string, box: Box) => new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: box.iv as BufferSource, additionalData: new TextEncoder().encode(name) }, key, box.data));

  if (!await about("machine")) {
    const box = await lock("machine", crypto.getRandomValues(new Uint8Array(32)));
    const transaction = database.transaction("about", "readwrite");
    const about = transaction.objectStore("about");
    if (!await done(about.count("machine"))) about.put(box, "machine");
    await finished(transaction);
  }
  const machineKey = await unlock("machine", (await about<Box>("machine"))!);

  return {
    deviceId, machineKey,
    close: () => database.close(),
    async get<T>(keys: string[]) {
      const found = new Map<string, T>();
      if (!keys.length) return found;
      const kept = database.transaction("kept").objectStore("kept");
      const boxes = await Promise.all(keys.map((name) => done(kept.get(name)) as Promise<Box | undefined>));
      await Promise.all(boxes.map(async (box, place) => {
        if (box) found.set(keys[place], JSON.parse(new TextDecoder().decode(await unlock(keys[place], box))) as T);
      }));
      return found;
    },
    async names(prefix) {
      return await done(database.transaction("kept").objectStore("kept").getAllKeys(IDBKeyRange.bound(prefix, `${prefix}\uffff`))) as string[];
    },
    async put(entries) {
      const boxes = await Promise.all(entries.map(async ([name, value]) => [name, await lock(name, new TextEncoder().encode(JSON.stringify(value)))] as const));
      const transaction = database.transaction("kept", "readwrite");
      for (const [name, box] of boxes) transaction.objectStore("kept").put(box, name);
      await finished(transaction);
    },
    async remove(keys) {
      const transaction = database.transaction("kept", "readwrite");
      for (const name of keys) transaction.objectStore("kept").delete(name);
      await finished(transaction);
    },
  };
}

/** Deletes everything this device keeps of the account's encrypted chats. */
export async function wipeStore(userId: string) {
  const names = new Set([nameOf(userId)]);
  const all = await indexedDB.databases?.().catch(() => []) ?? [];
  for (const { name } of all) if (name?.startsWith(`inchat-e2ee-${userId}-`)) names.add(name);
  await Promise.all([...names].map((name) => new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = request.onerror = () => resolve();
    // Another page still holds it: it closes at the same news, and the browser deletes it then.
    request.onblocked = () => soon(resolve);
  })));
}
const soon = (then: () => void) => { setTimeout(then, 1500); };
