// Vercel Queues calls this function when a scheduled message is due (see server/scheduled.mjs and vercel.json). Nobody else can:
// a function with a queue trigger has no public address.
import { Queue } from "@vercel/queue";
import app from "../server.mjs";
import { wakeAt } from "../server/scheduled.mjs";

export default new Queue().handleNodeCallback(async ({ sendAt }) => {
  app.locals.runScheduled();
  // Further away than a queue can wait: ask again for the rest.
  if (Date.parse(sendAt) > Date.now()) await wakeAt(sendAt);
}, { retry: (_error, { deliveryCount }) => deliveryCount > 8 ? { acknowledge: true } : { afterSeconds: Math.min(300, 5 * 2 ** deliveryCount) } });
