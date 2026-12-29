// Live updates between this page and the INChat server (new messages, typing, presence, calls).
// Locally that is one Socket.IO connection. Vercel functions cannot keep a socket open, so there the
// server sends updates over Supabase Realtime broadcast, on a topic only this account is told about,
// and the page sends its own events (typing, call signalling) as ordinary HTTP requests.
// App.tsx and the call hook share one connection; it closes when neither uses it any more.
import { authorizationHeaders, serverInfo } from "./api";
import { t } from "../i18n";
import { afterStartup } from "./startup";

// Each event has its own payload shape; the handlers declare the shape they expect.
type Handler = (data?: any) => void;
export type Acknowledge = (response: any) => void;

export interface LiveConnection {
  readonly connected: boolean;
  on(event: string, handler: Handler): void;
  once(event: string, handler: Handler): void;
  emit(event: string, payload: unknown, acknowledge?: Acknowledge): void;
  /** Removes this user's handlers; the shared connection closes once nobody uses it. */
  close(): void;
}

interface Transport {
  readonly connected: boolean;
  emit(event: string, payload: unknown, acknowledge?: Acknowledge): void;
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
      void accessToken().then((token) => callback({ accessToken: token })).catch((error: unknown) => {
        hub.fire("connect_error", error);
        callback({});
      });
    },
  });
  socket.on("connect", () => hub.fire("connect"));
  socket.on("connect_error", (error) => hub.fire("connect_error", error));
  socket.onAny((event: string, data: unknown) => hub.fire(event, data));
  return {
    get connected() {
      return socket.connected;
    },
    emit(event, payload, acknowledge) {
      if (acknowledge) socket.emit(event, payload, acknowledge);
      else socket.emit(event, payload);
    },
    close: () => socket.disconnect(),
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
    if (!response.ok) throw new Error(result.error ?? t("The live update service answered {status}.", { status: response.status }));
    return result;
  };

  const [{ supabase }, { topic: firstTopic }] = await Promise.all([import("./supabase"), call<{ topic: string }>("topic")]);
  let connected = false;
  let topic = "";
  let channel: ReturnType<typeof supabase.channel>;
  // Report in only once listening, so that nothing sent in between (such as a ringing call) is missed.
  const reportIn = async (fresh: boolean) => {
    const now = await call<{ topic?: string }>("presence", { fresh });
    if (now.topic && now.topic !== topic && !isStopped()) listen(now.topic);
  };
  const listen = (next: string) => {
    const before = channel;
    topic = next;
    connected = false;
    const mine = channel = supabase.channel(next, { config: { broadcast: { ack: false, self: false } } });
    mine.on("broadcast", { event: "inchat" }, ({ payload }) => {
      const message = payload as { event?: unknown; data?: unknown } | undefined;
      if (typeof message?.event !== "string") return;
      // A device was signed out, so this account's updates have moved to an address that device is not told.
      if (message.event === "topic:changed") void call<{ topic: string }>("topic").then((answer) => { if (answer.topic !== topic && !isStopped()) listen(answer.topic); }).catch(() => undefined);
      else hub.fire(message.event, message.data ?? undefined);
    });
    mine.subscribe((status) => {
      if (isStopped() || mine !== channel) return;
      if (status === "SUBSCRIBED") {
        void reportIn(true).then(() => {
          if (isStopped() || mine !== channel) return;
          connected = true;
          hub.fire("connect");
        }).catch((error: unknown) => hub.fire("connect_error", error));
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        connected = false;
        if (status !== "CLOSED") hub.fire("connect_error", new Error(t("Live updates were interrupted. Reconnecting…")));
      }
    });
    if (before) void supabase.removeChannel(before);
  };
  listen(firstTopic);

  const heartbeat = window.setInterval(() => {
    if (connected || onCall) void reportIn(false).catch(() => undefined);
  }, 20_000);
  const goOffline = () => void call("offline", {}, true).catch(() => undefined);
  const comeBack = (event: PageTransitionEvent) => {
    if (event.persisted && connected) void reportIn(true).catch(() => undefined);
  };
  window.addEventListener("pagehide", goOffline);
  window.addEventListener("pageshow", comeBack);

  return {
    get connected() {
      return connected;
    },
    emit(event, payload, acknowledge) {
      void call<{ ack?: unknown }>("events", { event, payload }, event === "call:end")
        .then((result) => acknowledge?.(result.ack ?? {}))
        .catch((error: unknown) => acknowledge?.({ error: error instanceof Error ? error.message : t("You seem to be offline.") }));
    },
    close() {
      connected = false;
      window.clearInterval(heartbeat);
      window.removeEventListener("pagehide", goOffline);
      window.removeEventListener("pageshow", comeBack);
      void supabase.removeChannel(channel);
      goOffline();
    },
  };
}

function start(userId: string): Shared {
  const state: Shared = { userId, hub: new Hub(), users: 0, transport: null, stopped: false, closeTimer: 0 };
  // The connection is made once the screen has its data, so that it does not delay it.
  void afterStartup()
    .then(() => serverInfo())
    .then((info) => info.live === "broadcast" ? openBroadcast(state.hub, () => state.stopped) : openSocket(userId, state.hub))
    .then((transport) => {
      if (state.stopped) transport.close();
      else state.transport = transport;
    })
    .catch((error: unknown) => {
      if (!state.stopped) state.hub.fire("connect_error", error);
    });
  return state;
}

function stop(state: Shared) {
  state.stopped = true;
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
      else acknowledge?.({ error: t("Live updates are not connected yet.") });
    },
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
