// Sends a big file to a bucket in parts, several at a time. Each part goes to a link of its own. A part that fails is sent
// again on its own, a lost connection waits for the network to come back, and nothing that arrived is sent twice.

import { t } from "../i18n";

export type PartLink = { number: number; url: string };
/** What the server answers when asked which parts the bucket already has, with fresh links for the others. */
export type PartsAgain = { done: number[]; parts: PartLink[] };

/** The parts in flight at once. */
export const defaultParallel = 4;
/** How hard one part is tried before the upload gives up and leaves it for the next attempt: tries, then waits that double up to a limit. A test may shorten the waits. */
export const retryPolicy = { tries: 6, firstWaitMs: 500, longestWaitMs: 8000 };
/** How long to wait for the network to come back before giving up for now. */
const waitForNetworkMs = 10 * 60_000;

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = window.setTimeout(done, ms);
  function done() { signal?.removeEventListener("abort", stop); resolve(); }
  function stop() { window.clearTimeout(timer); reject(new DOMException(t("Cancelled."), "AbortError")); }
  if (signal?.aborted) return stop();
  signal?.addEventListener("abort", stop, { once: true });
});

/** Resolves when the browser says it is online. Rejects after `waitForNetworkMs`. */
function networkBack(signal?: AbortSignal): Promise<void> {
  if (navigator.onLine !== false) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const finish = (action: () => void) => { window.removeEventListener("online", back); signal?.removeEventListener("abort", stop); window.clearTimeout(timer); action(); };
    const back = () => finish(resolve);
    const stop = () => finish(() => reject(new DOMException(t("Cancelled."), "AbortError")));
    const timer = window.setTimeout(() => finish(() => reject(Object.assign(new Error(t("The connection did not come back.")), { retry: true }))), waitForNetworkMs);
    window.addEventListener("online", back, { once: true });
    if (signal?.aborted) return stop();
    signal?.addEventListener("abort", stop, { once: true });
  });
}

type PartError = Error & { status?: number; retry?: boolean };

/** One part, with the progress of its bytes. XMLHttpRequest, because fetch cannot report upload progress. */
function putPart(url: string, body: Blob, onBytes: (bytes: number) => void, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException(t("Cancelled."), "AbortError"));
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.upload.onprogress = (event) => onBytes(event.loaded);
    xhr.onload = () => xhr.status >= 200 && xhr.status < 300
      ? resolve()
      : reject(Object.assign(new Error(t("The storage answered {status}.", { status: xhr.status })), { status: xhr.status }) as PartError);
    xhr.onerror = () => reject(Object.assign(new Error(t("The connection dropped.")), { retry: true }) as PartError);
    xhr.ontimeout = xhr.onerror;
    xhr.onabort = () => reject(new DOMException(t("Cancelled."), "AbortError"));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

/** Whether another try may help: a dropped connection, a busy or broken storage, or a link that ran out (403). A refusal does not get better. */
const mayRetry = (error: PartError) => error.retry === true || error.status === undefined || error.status >= 500 || [403, 408, 429].includes(error.status);
/** Whether an error from `putParts` is one that time may cure, so that the same file can be sent again later and carry on. A 403 that survived its renewals is a refusal. */
export const isTemporary = (error: unknown) => error instanceof Error && error.name !== "AbortError" && mayRetry(error as PartError) && (error as PartError).status !== 403;

/**
 * Sends `file` in parts of `partBytes`. `links` are the first links; `again` asks the server which parts the bucket has and
 * for fresh links, after a failure (a link may have run out, and a part that seemed to fail may have arrived).
 * `onProgress` gets 0 to 0.99 as bytes go out. Resolves when every part is in the bucket.
 */
export async function putParts(options: {
  file: Blob;
  partBytes: number;
  links: PartLink[];
  /** Parts the bucket already holds, from an earlier try of this file. */
  done?: number[];
  again: () => Promise<PartsAgain>;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  parallel?: number;
}): Promise<void> {
  const { file, partBytes, again, onProgress } = options;
  // One signal for everything in flight: the caller's, and the first failure, which stops the other parts at once.
  const inner = new AbortController();
  const signal = inner.signal;
  const cancelled = () => new DOMException(t("Cancelled."), "AbortError");
  const onOuter = () => inner.abort();
  if (options.signal?.aborted) throw cancelled();
  options.signal?.addEventListener("abort", onOuter, { once: true });
  const count = Math.ceil(file.size / partBytes);
  const links = new Map(options.links.map((link) => [link.number, link.url]));
  const sent = new Map<number, number>();
  const finished = new Set<number>();
  const lengthOf = (number: number) => Math.min(partBytes, file.size - (number - 1) * partBytes);
  let shown = -1;
  const show = () => {
    let bytes = 0;
    for (const value of sent.values()) bytes += value;
    const fraction = Math.min(0.99, bytes / file.size);
    // The browser reports every few kilobytes; a ring needs a tenth of a percent at most.
    if (fraction !== shown && (Math.abs(fraction - shown) >= 0.001 || fraction >= 0.99 || fraction === 0)) { shown = fraction; onProgress?.(fraction); }
  };
  const markDone = (number: number) => { finished.add(number); sent.set(number, lengthOf(number)); };
  for (const number of options.done ?? []) markDone(number);
  show();

  // The parts to send, in order. Workers take the next one when they are free.
  const queue = Array.from({ length: count }, (_, index) => index + 1).filter((number) => !finished.has(number) && links.has(number));
  let renewing: Promise<void> | null = null;
  /** One question to the server at a time, however many parts failed together. */
  const renew = () => renewing ??= again()
    .then(({ done, parts }) => {
      for (const number of done) markDone(number);
      for (const part of parts) links.set(part.number, part.url);
      show();
    })
    .finally(() => { renewing = null; });

  async function worker() {
    for (;;) {
      const number = queue.shift();
      if (number === undefined) return;
      for (let attempt = 1; !finished.has(number); attempt += 1) {
        if (signal.aborted) throw cancelled();
        const start = (number - 1) * partBytes;
        try {
          await putPart(links.get(number)!, file.slice(start, start + lengthOf(number)), (bytes) => { sent.set(number, bytes); show(); }, signal);
          markDone(number);
          show();
        } catch (error) {
          sent.set(number, 0);
          show();
          if (signal.aborted || (error as Error).name === "AbortError") throw cancelled();
          if (attempt >= retryPolicy.tries || !mayRetry(error as PartError)) throw error;
          await networkBack(signal);
          await sleep(Math.min(retryPolicy.longestWaitMs, retryPolicy.firstWaitMs * 2 ** (attempt - 1)), signal);
          // The part may have arrived although the answer did not, and the link may have run out.
          await renew().catch(() => undefined);
        }
      }
    }
  }

  const workers = Math.max(1, Math.min(options.parallel ?? defaultParallel, queue.length));
  let failure: unknown = null;
  await Promise.all(Array.from({ length: workers }, () => worker().catch((error: unknown) => {
    failure ??= error;
    inner.abort();
  })));
  options.signal?.removeEventListener("abort", onOuter);
  if (failure) throw options.signal?.aborted ? cancelled() : failure;
}
