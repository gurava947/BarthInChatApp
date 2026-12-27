// The encryption library runs here, away from scrolling and typing. The page asks (sealed.ts), and this answers.
// Two pages of one browser are one device: only one of them may use its key store. The others hand their questions over to it.
import { Engine, SealError, type Json, type Status } from "./engine";
import { machineName, openStore, type Store } from "./store";

type Answer = { value?: unknown; error?: { code: string; users?: string[] } };
export type ToWorker =
  | { kind: "open"; userId: string; deviceId: string }
  | { kind: "ask"; id: number; call: string; args: unknown[] }
  | ({ kind: "net"; id: number } & Answer)
  | { kind: "close" };
export type FromWorker =
  | ({ kind: "answer"; id: number } & Answer)
  | { kind: "net"; id: number; method: string; path: string; body?: unknown }
  | { kind: "news"; what: "status" | "keys"; status: Status }
  | { kind: "wiped" };
type Between = { ask: string; from: string; call: string; args: unknown[] } | ({ to: string; ask: string } & Answer) | { news: "status" | "keys"; status: Status } | { wiped: true };

const post = (message: FromWorker, move: Transferable[] = []) => (self as unknown as Worker).postMessage(message, move);
const calls = ["status", "passkeys", "addPasskey", "usePasskey", "sync", "startOver", "askApproval", "acceptApproval", "confirmApproval", "refuseApproval", "acceptMembers", "newMembers", "canSeal", "seal", "keepSent", "open", "openKept", "openOnce", "forget", "forgetMessages", "forgetRoom", "sealFile", "openFile", "codeOf", "verify", "acceptIdentity", "changedPeople", "createRecovery", "useRecovery"] as const;
type Call = typeof calls[number];
/** What works from the kept messages alone. */
const quick = new Set<string>(["openKept"]);

const here = crypto.randomUUID();
let store: Promise<Store> | null = null;
let engine: Engine | null = null;
let ready: Promise<unknown> | null = null;
let leads = false;
/** The key store or the library could not be opened here, such as in a browser without storage. */
let broken = false;
let channel: BroadcastChannel | null = null;
let lastNet = 0;
const nets = new Map<number, (answer: Answer) => void>();
const handed = new Map<string, (answer: Answer) => void>();

const net = <T,>(method: "GET" | "POST" | "PUT", path: string, body?: unknown) => new Promise<T>((resolve, reject) => {
  const id = ++lastNet;
  nets.set(id, ({ value, error }) => { nets.delete(id); if (error) reject(new SealError(error.code)); else resolve(value as T); });
  post({ kind: "net", id, method, path, body });
});
const news = (what: "status" | "keys") => {
  const status = engine!.status();
  post({ kind: "news", what, status });
  channel?.postMessage({ news: what, status } satisfies Between);
};
const codeOf = (cause: unknown): Answer => ({ error: cause instanceof SealError ? { code: cause.code, users: cause.users } : { code: "failed" } });

async function run(call: string, args: unknown[]): Promise<Answer> {
  try {
    if (!(calls as readonly string[]).includes(call)) return { error: { code: "failed" } };
    await store;
    if (!quick.has(call)) {
      if (broken) return { error: { code: "failed" } };
      if (!leads) return await handOver(call, args);
      await ready;
    }
    return { value: await (engine![call as Call] as (...input: unknown[]) => unknown)(...args) };
  } catch (cause) { return codeOf(cause); }
}
const handOver = (call: string, args: unknown[]) => new Promise<Answer>((resolve) => {
  const ask = crypto.randomUUID();
  const timer = setTimeout(() => { handed.delete(ask); resolve({ error: { code: "offline" } }); }, 20_000);
  handed.set(ask, (answer) => { clearTimeout(timer); handed.delete(ask); resolve(answer); });
  channel!.postMessage({ ask, from: here, call, args } satisfies Between);
});

function open(userId: string, deviceId: string) {
  channel = new BroadcastChannel(`inchat-e2ee-${userId}`);
  channel.onmessage = async ({ data }: MessageEvent<Between>) => {
    if ("wiped" in data) { post({ kind: "wiped" }); return; }
    if ("news" in data) { post({ kind: "news", what: data.news, status: data.status }); return; }
    if ("to" in data) { if (data.to === here) handed.get(data.ask)?.(data); return; }
    if (leads) channel!.postMessage({ to: data.from, ask: data.ask, ...await run(data.call, data.args) } satisfies Between);
  };
  store = openStore(userId, deviceId);
  void store.then((kept) => { engine = new Engine(net, kept, news); }).catch(() => undefined);
  void navigator.locks.request(`inchat-e2ee-${userId}`, async () => {
    const kept = await store!;
    leads = true;
    const start = () => engine!.start(userId, deviceId, { name: machineName(userId, deviceId), key: kept.machineKey });
    ready = start();
    // The key store is open even if the server could not be reached; the next sync goes on from there.
    await ready.then(() => news("status"), (cause) => {
      if ((cause as SealError).code === "offline") ready = Promise.resolve();
      else fail();
    });
    // The lock is held as long as this page lives.
    await new Promise(() => undefined);
  }).catch(fail);
}
function fail() {
  broken = true;
  post({ kind: "news", what: "status", status: { state: "broken", backup: false, canRecover: false, passkey: false, approvals: [], rooms: [] } });
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  if (data.kind === "open") open(data.userId, data.deviceId);
  else if (data.kind === "net") nets.get(data.id)?.(data);
  else if (data.kind === "close") { channel?.postMessage({ wiped: true } satisfies Between); engine?.close(); (await store?.catch(() => null))?.close(); self.close(); }
  else {
    const answer = await run(data.call, data.args);
    const bytes = answer.value instanceof Uint8Array ? answer.value : (answer.value as Json | undefined)?.bytes;
    post({ kind: "answer", id: data.id, ...answer }, bytes instanceof Uint8Array ? [bytes.buffer as ArrayBuffer] : []);
  }
};
