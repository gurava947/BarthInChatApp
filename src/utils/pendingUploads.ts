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

const name = "inchat-uploads";
const store = "waiting";
let database: Promise<IDBDatabase> | null = null;
function opened() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(store, { keyPath: "clientId" });
    request.onsuccess = () => {
      // Another tab is signing out and removes it: let go.
      request.result.onversionchange = () => { request.result.close(); database = null; };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
  database.catch(() => { database = null; });
  return database;
}
/** Only keeping a file makes the database. Reading or removing where there is none must not leave an empty one behind. */
const absent = async () => !database && Boolean(indexedDB.databases) && !(await indexedDB.databases()).some((one) => one.name === name);
async function ask<T>(mode: IDBTransactionMode, run: (uploads: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const transaction = (await opened()).transaction(store, mode);
  return new Promise<T>((resolve, reject) => {
    const request = run(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

export const keepUpload = (upload: PendingUpload) => ask("readwrite", (uploads) => uploads.put(upload)).then(() => undefined, () => undefined);
export const dropUpload = async (clientId: string) => {
  if (await absent().catch(() => false)) return;
  await ask("readwrite", (uploads) => uploads.delete(clientId)).catch(() => undefined);
};
/** Whether it still waits: another tab may have sent it meanwhile. True when that cannot be told. */
export const stillWaiting = async (clientId: string) => !await absent().catch(() => false)
  && ask("readonly", (uploads) => uploads.count(clientId)).then((found) => found > 0, () => true);
/** What an account still has to send, oldest first. */
export const uploadsOf = async (account: string) => await absent().catch(() => false) ? [] : ask("readonly", (uploads) => uploads.getAll() as IDBRequest<PendingUpload[]>)
  .then((all) => all.filter((upload) => upload.account === account).sort((one, other) => one.createdAt.localeCompare(other.createdAt)), () => [] as PendingUpload[]);
/** Signing out: the account's files leave. With nothing of anyone else left, the database leaves too. */
export async function forgetUploads(account: string) {
  if (await absent().catch(() => false)) return;
  await Promise.all((await uploadsOf(account)).map((upload) => dropUpload(upload.clientId)));
  if (await ask("readonly", (uploads) => uploads.count()).catch(() => 1)) return;
  (await database?.catch(() => null))?.close();
  database = null;
  await new Promise<void>((resolve) => { const request = indexedDB.deleteDatabase(name); request.onsuccess = request.onerror = request.onblocked = () => resolve(); });
}
