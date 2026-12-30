// Live updates between this page and the INChat server (new messages, typing, presence, calls).
// Locally that is one Socket.IO connection. Vercel functions cannot keep a socket open, so there the
// server sends updates over Supabase Realtime broadcast, on a topic only this account is told about,
// and the page sends its own events (typing, call signalling) as ordinary HTTP requests.
// App.tsx and the call hook share one connection; it closes when neither uses it any more. A break is never told to the
// person: the connection is made again (line.ts, or Socket.IO by itself), "connect" is heard once more, and the app reads
// what it missed.
import { authorizationHeaders, serverInfo } from "./api";
import { t } from "../i18n";
import { afterStartup } from "./startup";
import { openLine } from "./line";
import { keepTrying } from "../utils/keepTrying";

// Each event has its own payload shape; the handlers declare the shape they expect.
type Handler = (data?: any) => void;
export type Acknowledge = (response: any) => void;

export interface LiveConnection {
  readonly connected: boolean;
  on(event: string, handler: Handler): void;
  once(event: string, handler: Handler): void;
  emit(event: string, payload: unknown, acknowledge?: Acknowledge): void;
  /** Somebody needs it now: a pause before the next try ends. */
  hurry(): void;
  /** Removes this user's handlers; the shared connection closes once nobody uses it. */
  close(): void;
}

interface Transport {
  readonly connected: boolean;
  emit(event: string, payload: unknown, acknowledge?: Acknowledge): void;
  /** Somebody looks at INChat again after this many milliseconds, or the network is back. */
  look(away: number): void;
  close(): void;
}

class Hub {
  private handlers = new Map<string, Set<Handler>>();
  on(event: string, handler: Handler) {
    const set = this.handlers.get(event) ?? new Set<Handler>();
    set.add(handler);
    this.handlers.set(event, set);
  }
  off(event: string, handler: Handler) {
    this.handlers.get(event)?.delete(handler);
  }
  fire(event: string, data?: unknown) {
    for (const handler of [...(this.handlers.get(event) ?? [])]) handler(data);
  }
}

/** During a call the page goes on reporting in, also while live updates are interrupted: the server must not think it has gone. */
let onCall = false;
export const keepPresent = (on: boolean) => { onCall = on; };

interface Shared {
  userId: string;
  hub: Hub;
  users: number;
  transport: Transport | null;
  stopped: boolean;
  closeTimer: number;
  opening: ReturnType<typeof keepTrying>;
}
let shared: Shared | null = null;

async function accessToken() {
  return (await authorizationHeaders()).get("Authorization")?.slice("Bearer ".length) ?? "";
}

async function openSocket(userId: string, hub: Hub): Promise<Transport> {
  const { io } = await import("socket.io-client");
  const socket = io(window.location.origin, {
    query: { userId },
    // The server rejects sockets without a Supabase token; read it again on every reconnect.
    auth: (callback) => {
      void accessToken().then((token) => callback({ accessToken: token })).catch(() => callback({}));
    },
  });
  socket.on("connect", () => hub.fire("connect"));
  // A refused sign-in is the one break after which Socket.IO does not try again by itself.
  const again = keepTrying(async () => { if (!socket.active) socket.connect(); });
  socket.on("connect_error", () => { if (!socket.active) again.later(); });
  socket.onAny((event: string, data: unknown) => hub.fire(event, data));
  return {
    get connected() {
      return socket.connected;
    },
    emit(event, payload, acknowledge) {
      if (acknowledge) socket.emit(event, payload, acknowledge);
      else socket.emit(event, payload);
    },
    look: () => { if (!socket.connected) socket.connect(); },
    close: () => { again.stop(); socket.disconnect(); },
  };
}

async function openBroadcast(hub: Hub, isStopped: () => boolean): Promise<Transport> {
  const call = async <T,>(path: string, body?: unknown, keepalive = false): Promise<T> => {
    const headers = await authorizationHeaders({ "Content-Type": "application/json" });
    const response = await fetch(`/api/realtime/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      keepalive,
    });
    const result = await response.json().catch(() => ({})) as T & { error?: string };
    if (!response.ok) throw new Error(result.error ?? t("Something went wrong. Try again."));
    return result;
  };

  const { supabase } = await import("./supabase");
  const line = openLine({ client: supabase, ask: call, fire: (event, data) => hub.fire(event, data), over: isStopped, busy: () => onCall });
  const heartbeat = window.setInterval(() => {
    if (line.connected || onCall) void line.stillHere().catch(() => undefined);
  }, 20_000);
  const goOffline = () => void call("offline", {}, true).catch(() => undefined);
  const comeBack = (event: PageTransitionEvent) => {
    // The page was put away whole and taken out again: its line is from before.
    if (event.persisted) line.look(Infinity);
  };
  window.addEventListener("pagehide", goOffline);
  window.addEventListener("pageshow", comeBack);

  return {
    get connected() {
      return line.connected;
    },
    look: line.look,
    emit(event, payload, acknowledge) {
      void call<{ ack?: unknown }>("events", { event, payload }, event === "call:end")
        .then((result) => acknowledge?.(result.ack ?? {}))
        .catch((error: unknown) => acknowledge?.({ error: error instanceof Error ? error.message : t("You seem to be offline.") }));
    },
    close() {
      window.clearInterval(heartbeat);
      window.removeEventListener("pagehide", goOffline);
      window.removeEventListener("pageshow", comeBack);
      line.close();
      goOffline();
    },
  };
}

function start(userId: string): Shared {
  // The connection is made once the screen has its data, so that it does not delay it. Where that fails it is tried again.
  const opening = keepTrying(async () => {
    await afterStartup();
    const info = await serverInfo();
    const transport = info.live === "broadcast" ? await openBroadcast(state.hub, () => state.stopped) : await openSocket(userId, state.hub);
    if (state.stopped) transport.close();
    else state.transport = transport;
  });
  const state: Shared = { userId, hub: new Hub(), users: 0, transport: null, stopped: false, closeTimer: 0, opening };
  opening.now();
  return state;
}

const look = (away: number) => { shared?.opening.hurry(); shared?.transport?.look(away); };
let hiddenAt = 0;
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => {
  if (document.hidden) hiddenAt = Date.now();
  else look(hiddenAt ? Date.now() - hiddenAt : 0);
});
if (typeof window !== "undefined") window.addEventListener("online", () => look(Infinity));

function stop(state: Shared) {
  state.stopped = true;
  state.opening.stop();
  state.transport?.close();
  state.transport = null;
  if (shared === state) shared = null;
}

export function openLive(userId: string): LiveConnection {
  if (shared && shared.userId !== userId) stop(shared);
  const state = shared ?? (shared = start(userId));
  window.clearTimeout(state.closeTimer);
  state.users += 1;
  const mine: Array<[string, Handler]> = [];
  let closed = false;
  const on = (event: string, handler: Handler) => {
    if (closed) return;
    mine.push([event, handler]);
    state.hub.on(event, handler);
  };
  return {
    get connected() {
      return !closed && Boolean(state.transport?.connected);
    },
    on,
    once(event, handler) {
      const wrapper: Handler = (data) => {
        state.hub.off(event, wrapper);
        handler(data);
      };
      on(event, wrapper);
    },
    emit(event, payload, acknowledge) {
      if (!closed && state.transport) state.transport.emit(event, payload, acknowledge);
      else acknowledge?.({ error: t("No connection. Try again.") });
    },
    hurry: () => { if (!state.transport?.connected) look(0); },
    close() {
      if (closed) return;
      closed = true;
      for (const [event, handler] of mine) state.hub.off(event, handler);
      state.users -= 1;
      // Wait a moment: React may close and reopen at once (development double effects, sign-in changes).
      if (state.users === 0) state.closeTimer = window.setTimeout(() => {
        if (state.users === 0) stop(state);
      }, 0);
    },
  };
}
