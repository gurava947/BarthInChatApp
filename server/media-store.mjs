// Where uploaded files live: a folder on this computer, a private Vercel Blob store when hosted,
// or a private S3 bucket (AWS S3, or Cloudflare R2 and others through S3_ENDPOINT).
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Readable } from "node:stream";

/** Bytes in one part of a multipart upload to a bucket. S3 needs at least 5 MiB for every part but the last, and a small part lets a 10 MB reel go up as two parts at once. */
export const partBytes = 5 * 1024 * 1024;
/** The size of each part of a file of this many bytes: partBytes each, and what is left in the last one. */
export const partSizes = (size) => Array.from({ length: Math.ceil(size / partBytes) }, (_, index) => Math.min(partBytes, size - index * partBytes));

export function createDiskStore(directory) {
  return {
    kind: "disk",
    async put(name, bytes) {
      mkdirSync(directory, { recursive: true });
      writeFileSync(resolve(directory, name), bytes, { flag: "wx" });
    },
    async copy(from, to) {
      copyFileSync(resolve(directory, from), resolve(directory, to));
    },
    remove(name) {
      try {
        unlinkSync(resolve(directory, name));
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    },
    /** Null when the file is gone. */
    async open(name) {
      try {
        const body = readFileSync(resolve(directory, name));
        return { status: 200, headers: { "Content-Length": body.length }, body };
      } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
      }
    },
  };
}

export async function createBlobStore({ keepAlive }) {
  const blob = await import("@vercel/blob");
  const { handleUploadPresigned } = await import("@vercel/blob/client");
  const pathOf = (name) => `media/${name}`;
  const hour = 60 * 60_000;
  let readToken = null;

  async function readUrl(name) {
    if (!readToken || readToken.validUntil - Date.now() < 5 * 60_000) {
      readToken = await blob.issueSignedToken({ operations: ["get"], validUntil: Date.now() + hour });
    }
    return (await blob.presignUrl(readToken, { operation: "get", pathname: pathOf(name), access: "private" })).presignedUrl;
  }
  const read = async (name, range) => fetch(await readUrl(name), { headers: { "Accept-Encoding": "identity", ...(range ? { Range: range } : {}) } });

  return {
    kind: "blob",
    /** A link a browser can use without a key, and for how many seconds it is sure to work. */
    async urlFor(name) {
      const url = await readUrl(name);
      return { url, seconds: Math.max(0, Math.floor((readToken.validUntil - Date.now()) / 1000) - 60) };
    },
    async put(name, bytes, mimeType) {
      await blob.put(pathOf(name), bytes, { access: "private", contentType: mimeType, addRandomSuffix: false });
    },
    async copy(from, to, mimeType) {
      await blob.copy(pathOf(from), pathOf(to), { access: "private", contentType: mimeType, addRandomSuffix: false });
    },
    remove(name) {
      keepAlive(blob.del(pathOf(name)).catch((error) => console.warn(`Could not remove stored file ${name}:`, error)));
    },
    // Range requests are passed on so that video and audio can seek (iPhones require it).
    async open(name, range) {
      const upstream = await read(name, range);
      if (upstream.status === 404) return null;
      if (!upstream.ok && upstream.status !== 416) throw new Error(`Stored file could not be read (${upstream.status}).`);
      const headers = { "Accept-Ranges": "bytes" };
      for (const name of ["content-length", "content-range"]) {
        const value = upstream.headers.get(name);
        if (value) headers[name] = value;
      }
      return { status: upstream.status, headers, body: upstream.body ? Readable.fromWeb(upstream.body) : Buffer.alloc(0) };
    },
    /** Size and first bytes of a file the browser uploaded itself, or null if it never arrived. */
    async inspect(name) {
      let info;
      try {
        info = await blob.head(pathOf(name));
      } catch (error) {
        if (error instanceof blob.BlobNotFoundError) return null;
        throw error;
      }
      const start = await read(name, "bytes=0-31");
      return { size: info.size, start: Buffer.from(await start.arrayBuffer()) };
    },
    // A function request is limited to 4.5 MB, so larger files go from the browser straight to Blob.
    signUpload(request, body, rulesFor) {
      return handleUploadPresigned({
        body,
        request,
        getSignedToken: async (pathname) => {
          const rules = { ...rulesFor(pathname), validUntil: Date.now() + 10 * 60_000 };
          return {
            token: await blob.issueSignedToken({ pathname, operations: ["put"], ...rules }),
            urlOptions: { ...rules, addRandomSuffix: false },
          };
        },
      });
    },
  };
}

/**
 * A private S3 bucket. With no endpoint it is AWS S3 in `region`; with an endpoint it is any S3-compatible
 * service (Cloudflare R2, MinIO). This server reads and writes with its own key, and browsers only get links
 * that expire. A file that is not in the bucket is looked for in `fallback`, the store used before,
 * so files uploaded earlier keep working.
 */
export async function createS3Store({ bucket, region, accessKeyId, secretAccessKey, endpoint, keepAlive, fallback = null }) {
  const { AwsClient } = await import("aws4fetch");
  const aws = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: region || "auto", retries: 2 });
  // Path style for a custom endpoint; AWS gets the bucket in the host name, as it asks.
  const origin = endpoint ? `${new URL(endpoint).origin}/${bucket}` : `https://${bucket}.s3.${region}.amazonaws.com`;
  const keyOf = (name) => `media/${name}`;
  const urlOf = (name) => `${origin}/${keyOf(name).split("/").map(encodeURIComponent).join("/")}`;
  const hour = 60 * 60_000;
  // No spaces: a link keeps its characters exactly as they were signed.
  const keepForever = "private,max-age=604800,immutable";
  // AWS is asked to encrypt what it keeps (AES-256). Other S3 services, such as R2, may refuse the header.
  const onAws = !endpoint || new URL(endpoint).hostname.endsWith(".amazonaws.com");
  const encrypted = onAws ? { "x-amz-server-side-encryption": "AES256" } : {};
  // A browser may send that header only where the bucket's CORS rule names it, and a rule from before does not: the upload
  // would be refused. So the bucket is asked first, as the browser would ask. AWS encrypts the file either way.
  const corsAnswers = new Map();
  async function browserMayEncrypt(url, origin) {
    if (!onAws || !origin) return false;
    const known = corsAnswers.get(origin);
    if (known && known.until > Date.now()) return known.allowed;
    const answer = await fetch(url, { method: "OPTIONS", headers: { Origin: origin, "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "content-type,x-amz-server-side-encryption" } }).catch(() => null);
    const allowed = Boolean(answer?.ok);
    if (corsAnswers.size > 100) corsAnswers.clear();
    // A no is asked about again soon, so that a changed rule is noticed.
    corsAnswers.set(origin, { allowed, until: Date.now() + (allowed ? 60 : 5) * 60_000 });
    return allowed;
  }

  // A connection that S3 closed while it sat idle in the pool (likely while this server was held up by the database,
  // or a function was frozen) fails the first request that picks it up with "other side closed". Nothing was
  // answered, so the same request goes out once more on a new connection. Every request here is safe to repeat.
  const connectionLost = (error) => ["UND_ERR_SOCKET", "ECONNRESET", "EPIPE"].includes(error?.cause?.code ?? error?.code);
  const send = async (url, init) => {
    try { return await aws.fetch(url, init); }
    catch (error) {
      if (!connectionLost(error)) throw error;
      return aws.fetch(url, init);
    }
  };

  /**
   * A link a browser can use without any key. "steady" links are signed at the start of the hour, so a file
   * gets the same link for the whole hour and the browser can reuse the copy it already downloaded.
   */
  async function link(name, { method = "GET", seconds, query = {}, headers, steady = false }) {
    const url = new URL(urlOf(name));
    url.searchParams.set("X-Amz-Expires", String(seconds));
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    const datetime = steady ? new Date(Math.floor(Date.now() / hour) * hour).toISOString().replace(/[:-]|\.\d{3}/g, "") : undefined;
    return (await aws.sign(url.toString(), { method, headers, aws: { signQuery: true, allHeaders: Boolean(headers), datetime } })).url.toString();
  }
  const readUrl = (name) => link(name, { seconds: 2 * 3600, steady: true, query: { "response-cache-control": keepForever } });
  const read = (name, range) => send(urlOf(name), { headers: range ? { Range: range } : {} });
  const drop = (response) => response.body?.cancel().catch(() => {});
  /** Files that are surely in the bucket: a file there never moves, and one that is deleted is forgotten. */
  const here = new Set();
  const remember = (name) => { if (here.size > 20_000) here.clear(); here.add(name); };

  return {
    kind: "s3",
    /**
     * { url, seconds }: a link and how long it is sure to work. A steady link is signed for two hours at the start of the hour,
     * so there is always one hour left. Null when the file is not in the bucket and the old store cannot hand out a link either.
     * The bucket is asked once for each file whether it is there: asking every time cost a trip to it before each video.
     */
    async urlFor(name) {
      if (!here.has(name)) {
        const head = await send(urlOf(name), { method: "HEAD" });
        await drop(head);
        if (head.status === 404) return fallback?.urlFor ? fallback.urlFor(name) : null;
        if (!head.ok) throw new Error(`Stored file could not be checked (${head.status}).`);
        remember(name);
      }
      return { url: await readUrl(name), seconds: 3000 };
    },
    async put(name, bytes, mimeType) {
      const response = await send(urlOf(name), { method: "PUT", headers: { "Content-Type": mimeType, ...encrypted }, body: bytes });
      await drop(response);
      if (!response.ok) throw new Error(`The file could not be stored (${response.status}).`);
      remember(name);
    },
    async copy(from, to, mimeType) {
      const response = await send(urlOf(to), { method: "PUT", headers: { "x-amz-copy-source": `/${bucket}/${keyOf(from).split("/").map(encodeURIComponent).join("/")}`, ...encrypted } });
      const answer = await response.text();
      if (response.status === 404 && fallback?.copy) return fallback.copy(from, to, mimeType);
      if (!response.ok || answer.includes("<Error>")) throw new Error(`The file could not be copied (${response.status}).`);
    },
    remove(name) {
      here.delete(name);
      keepAlive(send(urlOf(name), { method: "DELETE" })
        .then(async (response) => {
          await drop(response);
          if (!response.ok && response.status !== 404) console.warn(`Could not remove stored file ${name} (${response.status}).`);
        })
        .catch((error) => console.warn(`Could not remove stored file ${name}:`, error)));
      // A file from before the bucket is removed from the old store too.
      try { fallback?.remove(name); } catch (error) { console.warn(`Could not remove old stored file ${name}:`, error); }
    },
    // Range requests are passed on so that video and audio can seek (iPhones require it).
    async open(name, range) {
      const upstream = await read(name, range);
      if (upstream.status === 404) {
        await drop(upstream);
        return fallback ? fallback.open(name, range) : null;
      }
      if (!upstream.ok && upstream.status !== 416) {
        await drop(upstream);
        throw new Error(`Stored file could not be read (${upstream.status}).`);
      }
      const headers = { "Accept-Ranges": "bytes" };
      for (const header of ["content-length", "content-range"]) {
        const value = upstream.headers.get(header);
        if (value) headers[header] = value;
      }
      return { status: upstream.status, headers, body: upstream.body ? Readable.fromWeb(upstream.body) : Buffer.alloc(0) };
    },
    /** Size and first bytes of a file the browser uploaded itself, or null if it never arrived. */
    async inspect(name) {
      const head = await send(urlOf(name), { method: "HEAD" });
      await drop(head);
      if (head.status === 404) return null;
      if (!head.ok) throw new Error(`Stored file could not be checked (${head.status}).`);
      const start = await read(name, "bytes=0-31");
      return { size: Number(head.headers.get("content-length")), start: Buffer.from(await start.arrayBuffer()) };
    },
    // A function request is limited to 4.5 MB, so larger files go from the browser straight to the bucket:
    // one PUT to a link that works for this file, this type and this size only, for fifteen minutes.
    async signUpload(request, body, rulesFor) {
      const { pathname, contentType, size } = body ?? {};
      const rules = rulesFor(pathname);
      if (!rules.allowedContentTypes.includes(contentType) || !Number.isSafeInteger(size) || size < 1 || size > rules.maximumSizeInBytes) return null;
      const name = pathname.slice("media/".length);
      // Every header that is signed here has to be sent by the browser, exactly as it is.
      const headers = { "Content-Type": contentType, ...(await browserMayEncrypt(urlOf(name), request.get?.("origin")) ? encrypted : {}) };
      const url = await link(name, { method: "PUT", seconds: 15 * 60, headers: { ...headers, "Content-Length": String(size) } });
      return { url, headers };
    },

    // A big file goes up in parts, several at a time, and a part that fails is sent again on its own. The browser puts each
    // part to a link of its own. This server opens, lists and closes the upload with its key, so the browser never has to
    // read the ETag of a part, and the bucket's CORS rule needs nothing added.
    partBytes,
    async startMultipart(name, contentType) {
      const response = await send(`${urlOf(name)}?uploads`, { method: "POST", headers: { "Content-Type": contentType, ...encrypted } });
      const answer = await response.text();
      const uploadId = /<UploadId>([^<]+)<\/UploadId>/.exec(answer)?.[1];
      if (!response.ok || !uploadId) throw new Error(`The upload could not be opened (${response.status}).`);
      return uploadId;
    },
    /** One link for each part number: it works for that part of this upload, with exactly that many bytes, for fifteen minutes. */
    partLinks(name, uploadId, size, numbers) {
      const sizes = partSizes(size);
      return Promise.all(numbers.map(async (number) => ({
        number,
        url: await link(name, { method: "PUT", seconds: 15 * 60, query: { partNumber: String(number), uploadId }, headers: { "Content-Length": String(sizes[number - 1]) } }),
      })));
    },
    /** What the bucket holds for an open upload, as [{ number, size, etag }] in order, or null when there is no such upload. */
    async listParts(name, uploadId) {
      const parts = [];
      let marker = 0;
      for (let page = 0; page < 20; page += 1) {
        const url = new URL(urlOf(name));
        url.searchParams.set("uploadId", uploadId);
        if (marker) url.searchParams.set("part-number-marker", String(marker));
        const response = await send(url.toString());
        const answer = await response.text();
        if (response.status === 404) return null;
        if (!response.ok) throw new Error(`The parts could not be listed (${response.status}).`);
        for (const [, block] of answer.matchAll(/<Part>([\s\S]*?)<\/Part>/g)) {
          parts.push({ number: Number(/<PartNumber>(\d+)</.exec(block)?.[1]), etag: /<ETag>([^<]+)</.exec(block)?.[1] ?? "", size: Number(/<Size>(\d+)</.exec(block)?.[1]) });
        }
        const next = /<NextPartNumberMarker>(\d+)</.exec(answer)?.[1];
        if (!/<IsTruncated>true</.test(answer) || !next) break;
        marker = Number(next);
      }
      return parts.sort((first, second) => first.number - second.number);
    },
    async completeMultipart(name, uploadId, parts) {
      const url = new URL(urlOf(name));
      url.searchParams.set("uploadId", uploadId);
      const body = `<CompleteMultipartUpload>${parts.map(({ number, etag }) => `<Part><PartNumber>${number}</PartNumber><ETag>${etag}</ETag></Part>`).join("")}</CompleteMultipartUpload>`;
      const response = await send(url.toString(), { method: "POST", headers: { "Content-Type": "application/xml" }, body });
      const answer = await response.text();
      // S3 can answer 200 and still report an error in the body.
      if (!response.ok || answer.includes("<Error>")) throw new Error(`The upload could not be finished (${response.status}).`);
    },
    async abortMultipart(name, uploadId) {
      const url = new URL(urlOf(name));
      url.searchParams.set("uploadId", uploadId);
      const response = await send(url.toString(), { method: "DELETE" });
      await drop(response);
      // An upload that is gone already is as good as cancelled.
      if (!response.ok && response.status !== 404) throw new Error(`The upload could not be cancelled (${response.status}).`);
    },
    /**
     * Whether this key may run uploads in parts: open one, list its parts, cancel it. A policy that only allows
     * s3:GetObject, s3:PutObject and s3:DeleteObject fails the last two. { ok: true }, or { ok: false, reason }.
     */
    async probeMultipart() {
      const name = `probe/${randomUUID()}`;
      let uploadId = "";
      try {
        uploadId = await this.startMultipart(name, "application/octet-stream");
        if (!(await this.listParts(name, uploadId))) throw new Error("The upload that was just opened is not there.");
        await this.abortMultipart(name, uploadId);
        return { ok: true };
      } catch (error) {
        // Leave nothing open when only the last step failed.
        if (uploadId) await this.abortMultipart(name, uploadId).catch(() => undefined);
        return { ok: false, reason: error instanceof Error ? error.message : String(error) };
      }
    },
  };
}
