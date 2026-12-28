// Files on their way, kept on this device until the server has their message, so that reloading or closing INChat in the
// middle of an upload loses nothing. IndexedDB keeps the files themselves; its failing never stops a send.
import type { Message } from "../types";

export type PendingUpload = {
  clientId: string;
  account: string;
  chatId: string;
  text: string;
  createdAt: string;
  replyTo?: NonNullable<Message["replyTo"]>;
  once?: boolean;
  transcript?: string;
  files: File[];
  /** The id of each file that has arrived, by its place. */
  uploaded: (string | undefined)[];
  /** Why it stopped, when only "Try again" sends it. */
  error?: string;
};

const store = "waiting";
let database: Promise<IDBDatabase> | null = null;
function opened() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("inchat-uploads", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(store, { keyPath: "clientId" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  database.catch(() => { database = null; });
  return database;
}
async function ask<T>(mode: IDBTransactionMode, run: (uploads: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const transaction = (await opened()).transaction(store, mode);
  return new Promise<T>((resolve, reject) => {
    const request = run(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

export const keepUpload = (upload: PendingUpload) => ask("readwrite", (uploads) => uploads.put(upload)).then(() => undefined, () => undefined);
export const dropUpload = (clientId: string) => ask("readwrite", (uploads) => uploads.delete(clientId)).then(() => undefined, () => undefined);
/** Whether it still waits: another tab may have sent it meanwhile. True when that cannot be told. */
export const stillWaiting = (clientId: string) => ask("readonly", (uploads) => uploads.count(clientId)).then((found) => found > 0, () => true);
/** What an account still has to send, oldest first. */
export const uploadsOf = (account: string) => ask("readonly", (uploads) => uploads.getAll() as IDBRequest<PendingUpload[]>)
  .then((all) => all.filter((upload) => upload.account === account).sort((one, other) => one.createdAt.localeCompare(other.createdAt)), () => [] as PendingUpload[]);
export const forgetUploads = (account: string) => uploadsOf(account).then((all) => Promise.all(all.map((upload) => dropUpload(upload.clientId))).then(() => undefined));
