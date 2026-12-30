// The line over which the hosted server tells this page its news (Supabase Realtime). It breaks often on a phone: the screen
// goes dark, the network changes, another app is in front. Nobody is told; the line is made again until it is there.
import { keepTrying } from "../utils/keepTrying.ts";

interface Channel {
  on(type: "broadcast", filter: { event: string }, heard: (message: { payload?: unknown }) => void): unknown;
  subscribe(told: (status: string) => void): unknown;
}
interface Client<C extends Channel> {
  channel(topic: string, options: { config: { broadcast: { ack: boolean; self: boolean } } }): C;
  removeChannel(channel: C): Promise<unknown>;
  realtime: { connect(): void; disconnect(): Promise<unknown>; isConnecting(): boolean; getChannels(): readonly unknown[] };
}
interface Needs<C extends Channel> {
  client: Client<C>;
  /** Asks the INChat server; a no is an error. */
  ask: <T>(path: "topic" | "presence", body?: unknown) => Promise<T>;
  fire: (event: string, data?: unknown) => void;
  over: () => boolean;
  /** In a call a line that is up is left alone. */
  busy: () => boolean;
  pauses?: readonly number[];
}
/** After this long away the line may only look alive: the phone closed it without a word. */
const longAway = 30_000;

export function openLine<C extends Channel>({ client, ask, fire, over, busy, pauses }: Needs<C>) {
  /** The server knows that this page listens, and it has been told so. */
  let connected = false;
  /** The channel is open. */
  let joined = false;
  /** Counts each opening and break, so that an answer from before does not speak for now. */
  let turn = 0;
  let topic = "";
  let channel: C | undefined;
  /** It was lost, and is not on its way back yet. */
  let broken = false;
  let remaking = false;

  const find = keepTrying(async () => {
    const { topic: next } = await ask<{ topic: string }>("topic");
    if (!over() && (next !== topic || !channel)) listen(next);
  }, pauses);
  // Report in only once listening, so that nothing sent in between (such as a ringing call) is missed.
  const report = keepTrying(async () => {
    const mine = turn;
    if (!joined) return;
    const now = await ask<{ topic?: string }>("presence", { fresh: true });
    if (over() || mine !== turn) return;
    if (now.topic && now.topic !== topic) { listen(now.topic); return; }
    connected = true;
    fire("connect");
  }, pauses);
  const reopen = keepTrying(async () => { if (!joined && !over()) listen(topic); }, pauses);

  function listen(next: string) {
    const before = channel;
    topic = next;
    connected = joined = broken = false;
    turn += 1;
    const mine = channel = client.channel(next, { config: { broadcast: { ack: false, self: false } } });
    mine.on("broadcast", { event: "inchat" }, ({ payload }) => {
      const message = payload as { event?: unknown; data?: unknown } | undefined;
      if (typeof message?.event !== "string") return;
      // A device was signed out, so this account's updates have moved to an address that device is not told.
      if (message.event === "topic:changed") find.now();
      else fire(message.event, message.data ?? undefined);
    });
    mine.subscribe((status) => {
      if (over() || mine !== channel) return;
      turn += 1;
      joined = status === "SUBSCRIBED";
      broken = !joined;
      if (joined) { reopen.done(); report.now(); return; }
      connected = false;
      // After an error or a silence the library opens the channel again by itself. A closed one it leaves closed.
      if (status === "CLOSED") reopen.later();
    });
    if (before && before !== mine) void client.removeChannel(before);
  }

  /** Makes the connection anew. The channel comes back with it, and "connect" tells the app to read what it missed. */
  const remake = () => {
    if (remaking || client.realtime.isConnecting()) return;
    remaking = true;
    void client.realtime.disconnect().catch(() => undefined).then(() => {
      remaking = broken = false;
      // Another account may have opened its own channel meanwhile, on the same connection.
      if (!over() || client.realtime.getChannels().length) client.realtime.connect();
    });
  };
  find.now();
  return {
    get connected() { return connected; },
    /** Somebody looks at the app again after `away` milliseconds, or the network is back (Infinity). */
    look(away: number) {
      find.hurry();
      report.hurry();
      reopen.hurry();
      if (!channel) return;
      const fine = joined || !broken;
      if (fine && (away < longAway || (connected && busy() && away !== Infinity))) return;
      remake();
    },
    /** Says that this page is still there. */
    async stillHere() {
      const now = await ask<{ topic?: string }>("presence", { fresh: false });
      if (now.topic && now.topic !== topic && !over()) listen(now.topic);
    },
    close() {
      connected = false;
      find.stop();
      report.stop();
      reopen.stop();
      if (channel) void client.removeChannel(channel);
    },
  };
}
