// A message broker behind one small interface. It runs inside this process today. The same two calls can later be
// backed by Redis Streams (Valkey already runs in docker-compose.yml) and then by Kafka or Amazon MSK, so the code
// that publishes and subscribes does not change.
//
//   const queue = createQueue({ keepAlive });
//   const stop = queue.subscribe("push.message", async (message) => { ... });
//   queue.publish("push.message", { id: 7 });
//
// Every backend keeps these rules, so that swapping one for another is safe:
//   - publish returns at once and never throws; handlers run after it returns
//   - a handler that throws or rejects is logged and does not stop the other handlers
//   - a message is plain JSON, and each handler gets its own copy
//   - a network backend delivers at least once, so a handler must be safe to run twice
//
// Not used by a route yet: push notifications are the first place it is meant for (account.notify, server/push.mjs).
export function createQueue({ keepAlive = (promise) => promise } = {}) {
  const handlers = new Map();
  return {
    kind: "memory",
    publish(topic, message) {
      const json = JSON.stringify(message ?? null);
      const listeners = [...(handlers.get(topic) ?? [])];
      if (!listeners.length) return;
      keepAlive(Promise.resolve().then(() => Promise.all(listeners.map(async (listener) => {
        try {
          await listener(JSON.parse(json));
        } catch (error) {
          console.error(`A handler for "${topic}" failed:`, error);
        }
      }))));
    },
    /** Returns a function that stops this handler. */
    subscribe(topic, handler) {
      const set = handlers.get(topic) ?? new Set();
      set.add(handler);
      handlers.set(topic, set);
      return () => { set.delete(handler); };
    },
  };
}
