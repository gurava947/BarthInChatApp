// Everything that touches the crypto library (docs/e2ee.md). It runs in a Web Worker (worker.ts) and, in the tests, in Node.
// It is handed three things: `net` to talk to INChat's server, `kv` to keep things on the device (sealed at rest, store.ts),
// and `onChange` to say that something is new. Nothing in this file writes to the console, and errors carry no message text.
import {
  Attachment, BackupDecryptionKey, CollectStrategy, DecryptedToDeviceEvent, DecryptionSettings, DeviceId, DeviceLists, EncryptedAttachment, EncryptionAlgorithm, EncryptionSettings,
  HistoryVisibility, MegolmDecryptionError, OlmMachine, OtherUserIdentity, OwnUserIdentity, RequestType, RoomId, StoreHandle, TrustRequirement, UserId,
  VerificationMethod, initAsync, type Sas, type VerificationRequest,
} from "@matrix-org/matrix-sdk-crypto-wasm";

export type Json = Record<string, unknown>;
export type Sealed = { algorithm: string; ciphertext: string; session_id: string };
/** What the device keeps for itself. The store seals every value before it is written. */
export interface Keep {
  get<T>(keys: string[]): Promise<Map<string, T>>;
  names(prefix: string): Promise<string[]>;
  put(entries: [string, unknown][]): Promise<void>;
  remove(keys: string[]): Promise<void>;
}
export type Net = <T = Json>(method: "GET" | "POST" | "PUT", path: string, body?: unknown) => Promise<T>;
export type Inside = Json & { mid: string; rev: number; at: number };
export type NoteItem = { by: string; sealed: Sealed };
export type OpenItem = { id: number; room: string; by: string; sealed?: Sealed; notes?: NoteItem[] };
/**
 * waiting: the key has not come (yet). changed: it does not fit its seal, its sender or what was here before.
 * replayed: a copy of another message. untrusted: written by a device that the sender's account has not signed.
 */
export type Problem = "waiting" | "changed" | "replayed" | "untrusted";
export type Opened = { id: number; content?: Inside; problem?: Problem; /** Comes from the backup, and its sender's device can no longer be checked. */ unproven?: boolean; notes: { by: string; content: Json }[]; notesRefused: number; /** Their keys have not come yet. */ notesWaiting?: number };
export type Approval = { id: string; mine: boolean; device: string; phase: "asked" | "waiting" | "compare" | "confirmed" | "done" | "cancelled"; emoji?: { symbol: string; name: string }[] };
export type Status = {
  /** starting; approve: this device needs a yes; ready; replaced: the account got a new identity elsewhere. */
  state: "starting" | "approve" | "ready" | "replaced" | "broken";
  backup: boolean;
  /** The account has a backup, so a recovery key exists. */
  canRecover: boolean;
  /** A passkey opens that backup too. */
  passkey: boolean;
  approvals: Approval[];
  /** Chats that this device knows to be encrypted, whatever the server says. */
  rooms: string[];
};

export class SealError extends Error {
  code: string;
  users: string[];
  constructor(code: string, users: string[] = []) { super(code); this.code = code; this.users = users; }
}

const domain = ":inchat";
export const matrixId = (userId: string) => `@${userId}${domain}`;
export const accountId = (id: string) => id.startsWith("@") && id.endsWith(domain) ? id.slice(1, -domain.length) : "";
export const roomOf = (me: string, chatId: string, isGroup: boolean) => isGroup ? chatId : [me, chatId].sort().join(".");
const inRoom = (room: string) => new RoomId(`!${room}${domain}`);
const roomsType = "inchat.rooms";
const messageType = "inchat.message";
const noteType = "inchat.note";
const backupSecret = "m.megolm_backup.v1";
const rotateAfterMessages = 100n;
const rotateAfterMicroseconds = 7n * 86_400n * 1_000_000n;
const now = () => Date.now();

const toBase64 = (bytes: Uint8Array) => { let text = ""; for (const byte of bytes) text += String.fromCharCode(byte); return btoa(text); };
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));

// ---------- The recovery key: 32 random bytes and two that catch a typing mistake, in letters that are hard to mix up ----------
const letters = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const digest = async (bytes: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
export async function writeRecoveryKey(secret: Uint8Array) {
  const bytes = [...secret, ...(await digest(secret)).slice(0, 2)];
  let bits = 0; let held = 0; let text = "";
  for (const byte of bytes) {
    held = (held << 8) | byte; bits += 8;
    while (bits >= 5) { bits -= 5; text += letters[(held >> bits) & 31]; held &= (1 << bits) - 1; }
  }
  if (bits) text += letters[(held << (5 - bits)) & 31];
  return text.match(/.{1,5}/g)!.join(" ");
}
export async function readRecoveryKey(text: string): Promise<Uint8Array> {
  const plain = text.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  let bits = 0; let held = 0; const bytes: number[] = [];
  for (const letter of plain) {
    const value = letters.indexOf(letter);
    if (value < 0) throw new SealError("wrong-key");
    held = (held << 5) | value; bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((held >> bits) & 255); held &= (1 << bits) - 1; }
  }
  const secret = Uint8Array.from(bytes.slice(0, 32));
  const check = await digest(secret);
  if (bytes.length !== 34 || check[0] !== bytes[32] || check[1] !== bytes[33]) throw new SealError("wrong-key");
  return secret;
}
/** The key that locks the account's secrets, made from the recovery key or a passkey's secret by the browser (HKDF, AES-GCM). */
async function lockKey(secret: Uint8Array, salt: Uint8Array, userId: string, kind: "recovery" | "passkey") {
  const base = await crypto.subtle.importKey("raw", secret as BufferSource, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: new TextEncoder().encode(`INChat ${kind} 1 ${userId}`) }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

type Record1 = { room: string; c: string; content: Inside; by: string; unproven?: boolean };
type SyncAnswer = { events: { id: number; event: Json & { type: string; user?: string } }[]; more: boolean; counts: Record<string, number>; unusedFallback: string[]; identity: boolean; uploaded: boolean; backup: boolean; passkey?: boolean };
type Locked = { iv: string; salt: string; data: string };
type Backup = { version: string; auth: { public_key: string }; locked: Locked & { passkeys?: (Locked & { id: string })[] } };
type Asked = { request: VerificationRequest; sas?: Sas; mine: boolean; accepted: boolean; confirmed: boolean };

export class Engine {
  private machine!: OlmMachine;
  private userId = "";
  private deviceId = "";
  private net: Net;
  private kv: Keep;
  private onChange: (what: "status" | "keys") => void;
  private queue: Promise<unknown> = Promise.resolve();
  private asked = new Map<string, Asked>();
  private rooms = new Set<string>();
  private imported = new Set<string>();
  private seen = { identity: false, backup: false, passkey: false };
  private state: Status["state"] = "starting";
  private backupOn = false;
  private offered: string | null = null;
  private closed = false;

  constructor(net: Net, kv: Keep, onChange: (what: "status" | "keys") => void = () => undefined) { this.net = net; this.kv = kv; this.onChange = onChange; }

  /** One thing at a time wherever the order of requests matters. */
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  async start(userId: string, deviceId: string, store?: { name: string; key: Uint8Array }) {
    await initAsync();
    this.userId = userId;
    this.deviceId = deviceId;
    const handle = store ? await StoreHandle.openWithKey(store.name, store.key) : await StoreHandle.open(null, null);
    this.machine = await OlmMachine.initFromStore(new UserId(matrixId(userId)), new DeviceId(deviceId), handle);
    await this.dropOld();
    this.machine.registerRoomKeyUpdatedCallback(async () => this.onChange("keys"));
    this.machine.registerReceiveSecretCallback(async (name, value) => { if (name === backupSecret) this.offered = value; });
    this.rooms = new Set((await this.kv.names("r:")).map((name) => name.slice(2)));
    this.imported = new Set((await this.kv.names("i:")).map((name) => name.slice(2)));
    await this.sync();
    return this.status();
  }
  close() { this.closed = true; this.machine?.close(); }

  status(): Status {
    return { state: this.state, backup: this.backupOn, canRecover: this.seen.backup, passkey: this.seen.backup && this.seen.passkey, approvals: [...this.asked].map(([id, item]) => this.approvalView(id, item)), rooms: [...this.rooms] };
  }

  // ---------- Talking to the server ----------
  private async send(request: { id?: string; type?: RequestType; body: string; event_type?: string; version?: string }) {
    const body = JSON.parse(request.body) as Json;
    let answer: unknown = {};
    if (request.type === RequestType.KeysUpload) answer = await this.net("POST", "/keys/upload", body);
    else if (request.type === RequestType.KeysQuery) answer = await this.net("POST", "/keys/query", body);
    else if (request.type === RequestType.KeysClaim) answer = await this.net("POST", "/keys/claim", body);
    else if (request.type === RequestType.SignatureUpload) answer = await this.net("POST", "/signatures", body);
    else if (request.type === RequestType.ToDevice) answer = await this.net("POST", "/to-device", { type: request.event_type, messages: body.messages });
    else if (request.type === RequestType.KeysBackup) answer = await this.net("PUT", `/backup/keys?version=${encodeURIComponent(request.version ?? "")}`, body);
    else return;
    if (request.id && request.type !== undefined) await this.machine.markRequestAsSent(request.id, request.type, JSON.stringify(answer));
  }
  private async pump() {
    for (let turn = 0; turn < 10; turn += 1) {
      const waiting = await this.machine.outgoingRequests();
      if (!waiting.length) return;
      for (const request of waiting) await this.send(request as never);
    }
  }
  private async readKeysOf(users: string[]) {
    await this.machine.updateTrackedUsers(users.map((id) => new UserId(matrixId(id))));
    await this.send(this.machine.queryKeysForUsers(users.map((id) => new UserId(matrixId(id)))) as never);
  }

  sync() { return this.serial(() => this.syncNow()); }
  private async syncNow() {
    if (this.closed) return;
    const before = JSON.stringify(this.status());
    let ack: number[] = [];
    for (let turn = 0; turn < 50; turn += 1) {
      const answer = await this.net<SyncAnswer>("POST", "/sync", { ack });
      this.seen = { identity: answer.identity, backup: answer.backup, passkey: answer.passkey === true };
      const changed = [...new Set(answer.events.filter(({ event }) => event.type === "inchat.keys_changed" && event.user).map(({ event }) => event.user!))];
      // Whoever writes to this device must be known to it, so that their message can be checked against their keys.
      const writers = [...new Set(answer.events.map(({ event }) => event.sender).filter((id): id is string => typeof id === "string"))];
      if (changed.length) await this.machine.receiveSyncChanges("[]", new DeviceLists(changed.map((id) => new UserId(id))), new Map(Object.entries(answer.counts)), new Set(answer.unusedFallback));
      if (writers.length) await this.machine.updateTrackedUsers(writers.map((id) => new UserId(id)));
      if (changed.length || writers.length) await this.pump();
      const come = await this.machine.receiveSyncChanges(
        JSON.stringify(answer.events.map(({ event }) => event).filter((event) => event.type.startsWith("m."))),
        new DeviceLists(), new Map(Object.entries(answer.counts)), new Set(answer.unusedFallback), new DecryptionSettings(TrustRequirement.CrossSigned));
      for (const one of come) if (one instanceof DecryptedToDeviceEvent && one.encryptionInfo.isSenderVerified()) { await this.learnRooms(one.rawEvent); await this.learnForwarded(one.rawEvent); }
      ack = answer.events.map(({ id }) => id);
      await this.pump();
      if (!answer.more && !ack.length) break;
    }
    await this.settle();
    await this.stepApprovals();
    await this.pump();
    if (this.state === "ready") { await this.backUp(); await this.tellRooms(); }
    if (JSON.stringify(this.status()) !== before) this.onChange("status");
  }

  /** The account's other devices learn which chats are encrypted from this one, so that the server cannot hide it from them. */
  private async tellRooms() {
    const devices = (await this.machine.getUserDevices(this.myId)).devices().filter((device) => device.deviceId.toString() !== this.deviceId && device.isCrossSignedByOwner());
    const told = await this.kv.get<number>(devices.map((device) => `t:${device.deviceId}`));
    const behind = devices.filter((device) => (told.get(`t:${device.deviceId}`) ?? 0) < this.rooms.size);
    if (!behind.length) return;
    const claim = await this.machine.getMissingSessions([this.myId]);
    if (claim) await this.send(claim as never);
    for (const device of behind) {
      const id = device.deviceId.toString();
      // A device that cannot be reached now is told at a later sync.
      const content = await device.encryptToDeviceEvent(roomsType, { rooms: [...this.rooms] }, CollectStrategy.identityBasedStrategy()).catch(() => null);
      if (!content) continue;
      await this.net("POST", "/to-device", { type: "m.room.encrypted", messages: { [matrixId(this.userId)]: { [id]: JSON.parse(content) as Json } } });
      await this.kv.put([[`t:${id}`, this.rooms.size]]);
    }
  }
  /** An approved device of this account hands older keys on. They no longer prove who made them, like the ones from the backup. */
  private async learnForwarded(raw: string) {
    const event = JSON.parse(raw) as { type: string; sender: string; content: { session_id?: unknown } };
    const id = event.content.session_id;
    if (event.type !== "m.forwarded_room_key" || event.sender !== matrixId(this.userId) || typeof id !== "string") return;
    this.imported.add(id);
    await this.kv.put([[`i:${id}`, 1]]);
  }
  private async learnRooms(raw: string) {
    const event = JSON.parse(raw) as { type: string; sender: string; content: { rooms?: unknown } };
    if (event.type !== roomsType || event.sender !== matrixId(this.userId) || !Array.isArray(event.content.rooms)) return;
    for (const room of event.content.rooms) if (typeof room === "string") await this.markSealed(room);
  }

  private get myId() { return new UserId(matrixId(this.userId)); }
  private async ownIdentity() { return await this.machine.getIdentity(this.myId) as OwnUserIdentity | undefined; }
  /** Where this device stands: whether the account's identity exists, and whether it has signed this device. */
  private async settle() {
    if (!this.seen.identity) {
      const held = await this.machine.crossSigningStatus();
      // The keys are here but the server says the account has none: it is not believed, and nothing new is made over them.
      if (held.hasMaster) { this.state = "replaced"; return; }
      await this.makeIdentity(false);
    } else if (!await this.ownIdentity()) await this.readKeysOf([this.userId]);
    const identity = await this.ownIdentity();
    const trusted = Boolean(identity?.isVerified()) && await identity!.trustsOurOwnDevice();
    if (trusted) this.state = "ready";
    else this.state = identity?.hasVerificationViolation() ? "replaced" : "approve";
    if (trusted) await this.takeBackupKey();
  }
  private async makeIdentity(reset: boolean) {
    await this.pump();
    const fresh = await this.machine.resetCrossSigning();
    await this.net("POST", "/identity", { ...JSON.parse(fresh.uploadSigningKeysRequest.body) as Json, reset });
    await this.send(await fresh.commit() as never);
    this.seen.identity = true;
    await this.readKeysOf([this.userId]);
  }
  /** Starts over with a new identity: what is sealed for the old one stays closed, and contacts are told. */
  startOver() {
    return this.serial(async () => {
      await this.machine.disableBackup();
      this.backupOn = false;
      await this.makeIdentity(true);
      await this.settle();
      this.onChange("status");
    });
  }

  // ---------- Letting a new device in ----------
  /** The new device asks the account's other devices. */
  askApproval() {
    return this.serial(async () => {
      await this.readKeysOf([this.userId]);
      const identity = await this.ownIdentity();
      if (!identity) throw new SealError("no-identity");
      for (const [id, item] of this.asked) if (item.mine) { const stop = item.request.cancel(); if (stop) await this.send(stop as never); this.asked.delete(id); }
      const [request, outgoing] = await identity.requestVerification([VerificationMethod.SasV1]);
      await this.send(outgoing as never);
      this.asked.set(request.flowId, { request, mine: true, accepted: true, confirmed: false });
      this.onChange("status");
    });
  }
  /** The other device says "yes, that is me"; the pictures follow. */
  acceptApproval(id: string) {
    return this.serial(async () => {
      const item = this.asked.get(id);
      const answer = item?.request.acceptWithMethods([VerificationMethod.SasV1]);
      if (!item || !answer) throw new SealError("approval-gone");
      item.accepted = true;
      await this.send(answer as never);
      this.onChange("status");
    });
  }
  /** Both screens show the same pictures. */
  confirmApproval(id: string) {
    return this.serial(async () => {
      const item = this.asked.get(id);
      if (!item?.sas) throw new SealError("approval-gone");
      item.confirmed = true;
      for (const request of await item.sas.confirm()) await this.send(request as never);
      await this.pump();
      await this.settle();
      this.onChange("status");
    });
  }
  refuseApproval(id: string) {
    return this.serial(async () => {
      const item = this.asked.get(id);
      const stop = item?.sas && !item.sas.isDone() ? item.sas.cancelWithCode("m.mismatched_sas") : item?.request.cancel();
      if (stop) await this.send(stop as never);
      this.asked.delete(id);
      this.onChange("status");
    });
  }
  private approvalView(id: string, item: Asked): Approval {
    const { request, sas, mine } = item;
    const emoji = sas?.canBePresented() ? sas.emoji()?.map((one) => ({ symbol: one.symbol, name: one.description })) : undefined;
    const phase = request.isCancelled() || sas?.isCancelled() ? "cancelled" : request.isDone() || sas?.isDone() ? "done" : emoji ? item.confirmed ? "confirmed" : "compare" : item.accepted ? "waiting" : "asked";
    return { id, mine, device: request.otherDeviceId?.toString() ?? "", phase, ...(emoji ? { emoji } : {}) };
  }
  private async stepApprovals() {
    for (const request of this.machine.getVerificationRequests(this.myId)) {
      if (!this.asked.has(request.flowId) && !request.weStarted() && !request.isCancelled() && !request.isDone() && this.state === "ready") {
        this.asked.set(request.flowId, { request, mine: false, accepted: false, confirmed: false });
      }
    }
    for (const [id, item] of this.asked) {
      if (item.request.isCancelled() || item.request.timedOut()) { this.asked.delete(id); continue; }
      if (item.mine && !item.sas && item.request.isReady()) {
        const begun = await item.request.startSas();
        if (begun) { item.sas = begun[0]; await this.send(begun[1] as never); }
      } else if (!item.sas) {
        const sas = item.request.getVerification() as Sas | undefined;
        const answer = sas?.accept();
        if (sas) item.sas = sas;
        if (answer) await this.send(answer as never);
      }
      if (item.request.isDone() || item.sas?.isDone()) this.asked.delete(id);
    }
  }

  // ---------- Sealing ----------
  private async identityOf(userId: string) { return await this.machine.getIdentity(new UserId(matrixId(userId))) as OtherUserIdentity | undefined; }
  /** Everyone who can read the next message, checked: who has no keys, whose identity changed, who is new in the group. */
  private async checkPeople(room: string, others: string[], isGroup: boolean) {
    const all = [this.userId, ...others];
    await this.machine.updateTrackedUsers(all.map((id) => new UserId(matrixId(id))));
    await this.pump();
    const changed: string[] = [];
    const without: string[] = [];
    for (const id of others) {
      const identity = await this.identityOf(id);
      if (!identity) { without.push(id); continue; }
      if (identity.hasVerificationViolation() || identity.identityNeedsUserApproval()) { changed.push(id); continue; }
      const devices = (await this.machine.getUserDevices(new UserId(matrixId(id)))).devices();
      if (!devices.some((device) => device.isCrossSignedByOwner())) without.push(id);
    }
    if (changed.length) throw new SealError("identity-changed", changed);
    if (others.length && without.length === others.length) throw new SealError("no-devices", without);
    if (isGroup) {
      const pinned = (await this.kv.get<string[]>([`g:${room}`])).get(`g:${room}`);
      const added = pinned ? others.filter((id) => !pinned.includes(id)) : [];
      if (added.length) throw new SealError("new-members", added);
      if (!pinned || pinned.some((id) => !others.includes(id))) await this.kv.put([[`g:${room}`, others]]);
    }
  }
  /** The person has seen who is new in the group and lets them read from here on. */
  acceptMembers(room: string, others: string[]) { return this.kv.put([[`g:${room}`, others]]); }

  async newMembers(room: string, others: string[]) {
    const pinned = (await this.kv.get<string[]>([`g:${room}`])).get(`g:${room}`);
    return pinned ? others.filter((id) => !pinned.includes(id)) : [];
  }

  /** Whether everyone in a chat has signed keys, so that it can become encrypted. */
  canSeal(others: string[]) {
    return this.serial(async () => {
      if (this.state !== "ready") return false;
      await this.machine.updateTrackedUsers(others.map((id) => new UserId(matrixId(id))));
      await this.pump();
      for (const id of others) {
        const identity = await this.identityOf(id);
        const devices = identity ? (await this.machine.getUserDevices(new UserId(matrixId(id)))).devices() : [];
        if (!devices.some((device) => device.isCrossSignedByOwner())) return false;
      }
      return true;
    });
  }
  async markSealed(room: string) {
    if (this.rooms.has(room)) return;
    this.rooms.add(room);
    await this.kv.put([[`r:${room}`, 1]]);
  }

  /** Seals one thing for everyone in the room. It throws rather than send to a device or person that was not checked. */
  seal(room: string, others: string[], isGroup: boolean, content: Json, type = messageType): Promise<Sealed> {
    return this.serial(async () => {
      if (this.state !== "ready") throw new SealError(this.state === "replaced" ? "replaced" : this.state === "starting" ? "offline" : "not-approved");
      await this.markSealed(room);
      await this.checkPeople(room, others, isGroup);
      const people = () => [this.userId, ...others].map((id) => new UserId(matrixId(id)));
      const claim = await this.machine.getMissingSessions(people());
      if (claim) await this.send(claim as never);
      const settings = new EncryptionSettings();
      settings.algorithm = EncryptionAlgorithm.MegolmV1AesSha2;
      settings.historyVisibility = HistoryVisibility.Joined;
      settings.rotationPeriod = rotateAfterMicroseconds;
      settings.rotationPeriodMessages = rotateAfterMessages;
      settings.sharingStrategy = CollectStrategy.identityBasedStrategy();
      for (const request of await this.machine.shareRoomKey(inRoom(room), people(), settings)) await this.send(request as never);
      const sealed = JSON.parse(await this.machine.encryptRoomEvent(inRoom(room), type, JSON.stringify({ ...content, v: 1 }))) as Sealed;
      return { algorithm: sealed.algorithm, ciphertext: sealed.ciphertext, session_id: sealed.session_id };
    });
  }
  /** Keeps what this device has just sent, so that it need not be opened again and a copy of it is noticed. */
  async keepSent(room: string, id: number, sealed: Sealed, content: Inside) {
    await this.kv.put([[`m:${id}`, { room, c: sealed.ciphertext, content, by: this.userId } satisfies Record1], [`s:${content.mid}`, id], ...(typeof content.ttl === "number" && content.ttl > 0 ? [[`x:${id}`, content.at + content.ttl * 1000] as [string, unknown]] : [])]);
  }

  // ---------- Opening ----------
  private async unseal(room: string, by: string, sealed: Sealed, type: string): Promise<{ content: Json; unproven: boolean }> {
    const event = JSON.stringify({ type: "m.room.encrypted", event_id: "$event", room_id: `!${room}${domain}`, sender: matrixId(by), origin_server_ts: now(), content: sealed });
    let answer; let unproven = false;
    try {
      answer = await this.machine.decryptRoomEvent(event, inRoom(room), new DecryptionSettings(TrustRequirement.CrossSigned));
    } catch (cause) {
      // A key that came from the backup or from another device of this account has lost the proof of who made it when that device is gone. It is opened and marked.
      const code = cause instanceof MegolmDecryptionError ? cause.code : -1;
      if (code !== 3 || !this.imported.has(sealed.session_id)) throw cause;
      answer = await this.machine.decryptRoomEvent(event, inRoom(room), new DecryptionSettings(TrustRequirement.Untrusted));
      unproven = true;
    }
    if (accountId(answer.sender.toString()) !== by) throw new SealError("changed");
    const opened = JSON.parse(answer.event) as { type: string; content: Json };
    if (opened.type !== type) throw new SealError("changed");
    return { content: opened.content, unproven };
  }
  private problemOf(cause: unknown): Problem {
    if (!(cause instanceof MegolmDecryptionError)) return "changed";
    if (cause.code === 0 || cause.code === 1) return "waiting";
    return cause.code === 3 || cause.code === 4 || cause.code === 5 || cause.code === 7 ? "untrusted" : "changed";
  }

  /** Tries again once with the sender's keys read afresh, when they were not known yet. */
  private async unsealChecked(room: string, by: string, sealed: Sealed, type: string, asked: Set<string>) {
    try { return await this.unseal(room, by, sealed, type); } catch (cause) {
      if (this.problemOf(cause) !== "untrusted" || asked.has(by)) throw cause;
      asked.add(by);
      await this.serial(() => this.readKeysOf([by]));
      return this.unseal(room, by, sealed, type);
    }
  }

  /** Disappearing messages go from the device too, when their time has come. */
  private async dropOld() {
    const names = await this.kv.names("x:");
    const ends = await this.kv.get<number>(names);
    const over = names.filter((name) => (ends.get(name) ?? 0) <= now());
    if (over.length) await this.kv.remove(over.flatMap((name) => [name, `m:${name.slice(2)}`]));
  }
  /** What this device has opened before, without the library: quick, and also possible offline or before a new device is approved. */
  async openKept(items: OpenItem[]): Promise<Opened[]> {
    const kept = await this.kv.get<Record1>(items.flatMap((item) => [`m:${item.id}`, ...(item.notes ?? []).map((note) => `n:${item.id}:${note.by}`)]));
    return items.map((item) => {
      const before = kept.get(`m:${item.id}`);
      const fits = item.sealed && before?.c === item.sealed.ciphertext && before.by === item.by;
      return {
        id: item.id, notesRefused: 0, ...(fits ? { content: before.content, unproven: before.unproven } : item.sealed ? { problem: "waiting" as const } : {}),
        notes: (item.notes ?? []).flatMap((note) => { const known = kept.get(`n:${item.id}:${note.by}`); return known?.c === note.sealed.ciphertext ? [{ by: note.by, content: known.content }] : []; }),
      };
    });
  }
  /** Opens a page of messages. What was opened before comes from the device; what does not fit it is refused. */
  async open(items: OpenItem[]): Promise<Opened[]> {
    const names = items.flatMap((item) => [`m:${item.id}`, ...(item.notes ?? []).map((note) => `n:${item.id}:${note.by}`)]);
    const kept = await this.kv.get<Record1>(names);
    const fresh: [string, unknown][] = [];
    const mids = new Map<string, number>();
    const asked = new Set<string>();
    const answers: Opened[] = [];
    for (const item of [...items].sort((a, b) => a.id - b.id)) {
      const answer: Opened = { id: item.id, notes: [], notesRefused: 0 };
      answers.push(answer);
      if (item.sealed) {
        await this.markSealed(item.room);
        const before = kept.get(`m:${item.id}`);
        if (before?.c === item.sealed.ciphertext && before.by === item.by) { answer.content = before.content; answer.unproven = before.unproven; }
        else try {
          const { content, unproven } = await this.unsealChecked(item.room, item.by, item.sealed, messageType, asked);
          const inside = content as Inside;
          if (typeof inside.mid !== "string" || !Number.isSafeInteger(inside.rev)) throw new SealError("changed");
          // The same message may only move forward: an older text of it, or another message in its place, is refused.
          if (before && (before.by !== item.by || before.content.mid !== inside.mid || before.content.rev >= inside.rev)) throw new SealError("changed");
          const first = mids.get(inside.mid) ?? (await this.kv.get<number>([`s:${inside.mid}`])).get(`s:${inside.mid}`);
          if (first !== undefined && first !== item.id) { answer.problem = "replayed"; continue; }
          mids.set(inside.mid, item.id);
          answer.content = inside;
          if (unproven) answer.unproven = true;
          fresh.push([`m:${item.id}`, { room: item.room, c: item.sealed.ciphertext, content: inside, by: item.by, ...(unproven ? { unproven } : {}) } satisfies Record1], [`s:${inside.mid}`, item.id]);
          if (typeof inside.ttl === "number" && inside.ttl > 0) fresh.push([`x:${item.id}`, inside.at + inside.ttl * 1000]);
        } catch (cause) {
          answer.problem = this.problemOf(cause);
          // What was read before stays readable, with the warning beside it.
          if (before) answer.content = before.content;
        }
      }
      for (const note of item.notes ?? []) {
        const name = `n:${item.id}:${note.by}`;
        const before = kept.get(name);
        if (before?.c === note.sealed.ciphertext) { answer.notes.push({ by: note.by, content: before.content }); continue; }
        try {
          const { content } = await this.unsealChecked(item.room, note.by, note.sealed, noteType, asked);
          const target = answer.content?.mid ?? `id:${item.id}`;
          if (content.target !== target || (before && before.content.rev >= Number(content.rev))) throw new SealError("changed");
          answer.notes.push({ by: note.by, content });
          fresh.push([name, { room: item.room, c: note.sealed.ciphertext, content: content as Inside, by: note.by } satisfies Record1]);
        } catch (cause) {
          if (before) answer.notes.push({ by: note.by, content: before.content });
          if (this.problemOf(cause) !== "waiting") answer.notesRefused += 1;
          else answer.notesWaiting = (answer.notesWaiting ?? 0) + 1;
        }
      }
    }
    if (fresh.length) await this.kv.put(fresh);
    return answers;
  }
  /** Opens something that is not kept, such as the setup of a call. */
  async openOnce(room: string, by: string, sealed: Sealed, type: string) { return (await this.unsealChecked(room, by, sealed, type, new Set())).content; }
  /** Takes the readable words of a message off the device (a view-once photo, a place that has run out). */
  async forget(id: number, change: Json) {
    const before = (await this.kv.get<Record1>([`m:${id}`])).get(`m:${id}`);
    if (before) await this.kv.put([[`m:${id}`, { ...before, content: { ...before.content, ...change } }]]);
  }
  async forgetMessages(ids: number[]) {
    const notes = await Promise.all(ids.map((id) => this.kv.names(`n:${id}:`)));
    await this.kv.remove(ids.flatMap((id, place) => [`m:${id}`, `x:${id}`, ...notes[place]]));
  }
  /** Everything this device kept of one chat. */
  async forgetRoom(room: string) {
    const names = [...await this.kv.names("m:"), ...await this.kv.names("n:")];
    const kept = await this.kv.get<Record1>(names);
    await this.kv.remove(names.filter((name) => kept.get(name)?.room === room).flatMap((name) => name.startsWith("m:") ? [name, `x:${name.slice(2)}`] : [name]));
  }

  // ---------- Files ----------
  sealFile(bytes: Uint8Array) {
    const sealed = Attachment.encrypt(bytes);
    return { bytes: sealed.encryptedData, key: sealed.mediaEncryptionInfo! };
  }
  openFile(bytes: Uint8Array, key: string) { return Attachment.decrypt(new EncryptedAttachment(bytes, key)); }

  // ---------- Who is who ----------
  /** Both accounts' identity keys, for the security code. */
  codeOf(userId: string) {
    return this.serial(async () => {
      await this.readKeysOf([userId]);
      const [mine, theirs] = [await this.ownIdentity(), await this.identityOf(userId)];
      if (!mine || !theirs) throw new SealError("no-devices", [userId]);
      const keyIn = (json: string) => Object.values((JSON.parse(json) as { keys: Record<string, string> }).keys)[0];
      const lines = [[this.userId, keyIn(mine.masterKey)], [userId, keyIn(theirs.masterKey)]].sort(([a], [b]) => a < b ? -1 : 1).map(([id, key]) => `${id} ${key}`);
      const print = new Uint8Array(await crypto.subtle.digest("SHA-512", new TextEncoder().encode(`INChat security code 1\n${lines.join("\n")}`)));
      // Twelve groups of five digits, each from five bytes of their own.
      const digits = Array.from({ length: 12 }, (_, at) => String(print.subarray(at * 5, at * 5 + 5).reduce((sum, byte) => (sum * 256 + byte) % 100_000, 0)).padStart(5, "0"));
      return { digits, qr: `inchat-code:1:${toBase64(print)}`, verified: theirs.isVerified(), changed: theirs.hasVerificationViolation() || theirs.identityNeedsUserApproval() };
    });
  }
  /** The codes were compared and are the same: this account signs the other one. */
  verify(userId: string) {
    return this.serial(async () => {
      const identity = await this.identityOf(userId);
      if (!identity) throw new SealError("no-devices", [userId]);
      await this.send(await identity.verify() as never);
      await this.readKeysOf([userId]);
    });
  }
  /** Goes on with a contact whose identity changed, without having compared the code. */
  acceptIdentity(userId: string) {
    return this.serial(async () => {
      const identity = await this.identityOf(userId);
      if (!identity) throw new SealError("no-devices", [userId]);
      if (identity.hasVerificationViolation() || identity.wasPreviouslyVerified()) await identity.withdrawVerification();
      await identity.pinCurrentMasterKey();
    });
  }
  /** The contacts among these whose identity is not the one known here. */
  changedPeople(userIds: string[]) {
    return this.serial(async () => {
      const changed: string[] = [];
      for (const id of userIds) {
        const identity = await this.identityOf(id);
        if (identity?.hasVerificationViolation() || identity?.identityNeedsUserApproval()) changed.push(id);
      }
      return changed;
    });
  }

  // ---------- Backup and recovery ----------
  /** Makes a new recovery key and locks the account's secrets with it. The key is returned once and kept nowhere. */
  createRecovery(): Promise<string> {
    return this.serial(async () => {
      if (this.state !== "ready") throw new SealError("not-approved");
      const secret = crypto.getRandomValues(new Uint8Array(32));
      const version = crypto.randomUUID();
      const key = BackupDecryptionKey.createRandomKey();
      const locked = await this.lockSecrets(key, secret, "recovery", version);
      await this.machine.disableBackup();
      const publicKey = key.megolmV1PublicKey.publicKeyBase64;
      await this.net("PUT", "/backup", { version, auth: { public_key: publicKey }, locked });
      await this.machine.saveBackupDecryptionKey(key, version);
      await this.machine.enableBackupV1(publicKey, version);
      this.backupOn = true;
      this.seen.backup = true;
      this.seen.passkey = false;
      await this.shareBackupKey();
      await this.backUp();
      this.onChange("status");
      return writeRecoveryKey(secret);
    });
  }
  /** Tells this account's other signed devices the key of the backup, sealed for each of them. */
  private async shareBackupKey() {
    const claim = await this.machine.getMissingSessions([this.myId]);
    if (claim) await this.send(claim as never);
    try {
      const requests = await this.machine.pushSecretToVerifiedDevices(backupSecret) as unknown;
      for (const request of Array.isArray(requests) ? requests : requests ? [requests] : []) await this.send(request as never);
    } catch { /* No other device: there is nobody to tell. */ }
  }
  private async backUp() {
    if (!this.backupOn) return;
    for (let turn = 0; turn < 100; turn += 1) {
      const request = await this.machine.backupRoomKeys();
      if (!request) return;
      try { await this.send(request as never); } catch { this.backupOn = false; return; } // replaced from another device: its key comes on its own
    }
  }
  /** Uses the backup when this device holds its key, and asks the other devices for the key when not. */
  private async takeBackupKey() {
    if (!this.seen.backup) return;
    const { backup } = await this.net<{ backup: Backup | null }>("GET", "/backup");
    if (!backup) return;
    const held = await this.machine.getBackupKeys();
    const fits = (key: BackupDecryptionKey) => key.megolmV1PublicKey.publicKeyBase64 === backup.auth.public_key;
    if (held.decryptionKey && fits(held.decryptionKey)) {
      if (!await this.machine.isBackupEnabled()) await this.machine.enableBackupV1(backup.auth.public_key, backup.version);
      this.backupOn = true;
      return;
    }
    this.backupOn = false;
    const offered = this.offered ?? [...await this.machine.getSecretsFromInbox(backupSecret)][0];
    // The key must fit the backup: a backup that the server swapped is never written to.
    const key = offered ? BackupDecryptionKey.fromBase64(offered) : undefined;
    if (!key || !fits(key)) { await this.machine.requestMissingSecretsIfNeeded(); return; }
    this.offered = null;
    await this.machine.saveBackupDecryptionKey(key, backup.version);
    await this.machine.deleteSecretsFromInbox(backupSecret);
    await this.machine.enableBackupV1(backup.auth.public_key, backup.version);
    this.backupOn = true;
    await this.fetchBackup(BackupDecryptionKey.fromBase64(offered!), backup.version);
  }
  private async fetchBackup(key: BackupDecryptionKey, version: string) {
    let after = "";
    for (;;) {
      const page = await this.net<{ keys: { roomId: string; sessionId: string; session: { session_data: { ephemeral: string; mac: string; ciphertext: string } } }[]; next: string | null }>("GET", `/backup/keys?version=${encodeURIComponent(version)}&after=${encodeURIComponent(after)}`);
      const byRoom = new Map<string, Map<string, unknown>>();
      for (const { roomId, sessionId, session } of page.keys) {
        try {
          const opened = JSON.parse(key.decryptV1(session.session_data.ephemeral, session.session_data.mac, session.session_data.ciphertext)) as Json;
          byRoom.set(roomId, (byRoom.get(roomId) ?? new Map()).set(sessionId, opened));
        } catch { /* One that does not open is left out. */ }
      }
      if (byRoom.size) {
        await this.machine.importBackedUpRoomKeys(new Map([...byRoom].map(([id, sessions]) => [new RoomId(id), sessions])), () => undefined, version);
        const ids = [...byRoom.values()].flatMap((sessions) => [...sessions.keys()]);
        for (const id of ids) this.imported.add(id);
        await this.kv.put(ids.map((id) => [`i:${id}`, 1]));
        for (const id of byRoom.keys()) await this.markSealed(id.slice(1, -domain.length));
      }
      if (!page.next) break;
      after = page.next;
    }
    this.onChange("keys");
  }
  private async lockSecrets(key: BackupDecryptionKey, secret: Uint8Array, kind: "recovery" | "passkey", bound: string): Promise<Locked> {
    const bundle = await this.machine.exportSecretsBundle();
    const plain = new TextEncoder().encode(JSON.stringify({ master: bundle.masterKey, self: bundle.selfSigningKey, user: bundle.userSigningKey, backup: key.toBase64() }));
    const salt = crypto.getRandomValues(new Uint8Array(32));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(bound) }, await lockKey(secret, salt, this.userId, kind), plain));
    return { iv: toBase64(iv), salt: toBase64(salt), data: toBase64(data) };
  }
  /** The passkeys that open the backup, by their ids. */
  async passkeys() {
    const { backup } = await this.net<{ backup: Backup | null }>("GET", "/backup");
    return (backup?.locked.passkeys ?? []).map((one) => one.id);
  }
  /** Locks the account's secrets once more, with what a passkey gave on this device. The recovery key stays as it is. */
  addPasskey(id: string, secret: Uint8Array) {
    return this.serial(async () => {
      if (this.state !== "ready") throw new SealError("not-approved");
      const { backup } = await this.net<{ backup: Backup | null }>("GET", "/backup");
      const key = (await this.machine.getBackupKeys()).decryptionKey;
      if (!backup || !key || key.megolmV1PublicKey.publicKeyBase64 !== backup.auth.public_key) throw new SealError("no-backup");
      await this.net("PUT", "/backup/passkey", { version: backup.version, passkey: { id, ...await this.lockSecrets(key, secret, "passkey", `${backup.version} ${id}`) } });
      this.seen.passkey = true;
      this.onChange("status");
    });
  }
  /** The same way in as with the recovery key, with the passkey in its place. */
  usePasskey(id: string, secret: Uint8Array) {
    return this.enterWith("passkey", secret, id);
  }
  /** A device without any other to ask: the recovery key opens the account's secrets, signs this device and brings the keys back. */
  useRecovery(text: string) {
    return readRecoveryKey(text).then((secret) => this.enterWith("recovery", secret));
  }
  private enterWith(kind: "recovery" | "passkey", secret: Uint8Array, id = "") {
    return this.serial(async () => {
      const { backup } = await this.net<{ backup: Backup | null }>("GET", "/backup");
      const locked = kind === "recovery" ? backup?.locked : backup?.locked.passkeys?.find((one) => one.id === id);
      if (!backup || !locked) throw new SealError("no-backup");
      const bound = kind === "recovery" ? backup.version : `${backup.version} ${id}`;
      let bundle: { master: string; self: string; user: string; backup: string };
      try {
        const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(locked.iv) as BufferSource, additionalData: new TextEncoder().encode(bound) }, await lockKey(secret, fromBase64(locked.salt), this.userId, kind), fromBase64(locked.data) as BufferSource);
        bundle = JSON.parse(new TextDecoder().decode(plain)) as typeof bundle;
      } catch { throw new SealError(kind === "recovery" ? "wrong-key" : "no-passkey"); }
      await this.readKeysOf([this.userId]);
      // The identity the server shows must be the one these secrets belong to.
      const held = await this.machine.importCrossSigningKeys(bundle.master, bundle.self, bundle.user).catch(() => null);
      if (!held?.hasMaster || !held.hasSelfSigning) throw new SealError("replaced");
      const identity = await this.ownIdentity();
      if (!identity?.isVerified()) await this.send(await identity!.verify() as never);
      const device = await this.machine.getDevice(this.myId, this.machine.deviceId);
      await this.send(await device!.verify() as never);
      await this.readKeysOf([this.userId]);
      await this.settle();
      const key = BackupDecryptionKey.fromBase64(bundle.backup);
      if (key.megolmV1PublicKey.publicKeyBase64 !== backup.auth.public_key) throw new SealError("replaced");
      await this.machine.saveBackupDecryptionKey(key, backup.version);
      await this.machine.enableBackupV1(backup.auth.public_key, backup.version);
      this.backupOn = true;
      await this.fetchBackup(BackupDecryptionKey.fromBase64(bundle.backup), backup.version);
      this.onChange("status");
    });
  }
}

/** Keeps things in memory only: for the tests. */
export function memoryKeep(): Keep {
  const all = new Map<string, string>();
  return {
    async get<T>(keys: string[]) { return new Map(keys.filter((key) => all.has(key)).map((key) => [key, JSON.parse(all.get(key)!) as T])); },
    async names(prefix) { return [...all.keys()].filter((key) => key.startsWith(prefix)); },
    async put(entries) { for (const [key, value] of entries) all.set(key, JSON.stringify(value)); },
    async remove(keys) { for (const key of keys) all.delete(key); },
  };
}
