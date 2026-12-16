// Where uploaded files live: a folder on this computer, a private Vercel Blob store when hosted,
// or a private S3 bucket (AWS S3, or Cloudflare R2 and others through S3_ENDPOINT).
import { copyFileSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Readable } from "node:stream";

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
    urlFor: readUrl,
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

  return {
    kind: "s3",
    /** Null when the file is not in the bucket and the old store cannot hand out a link either. */
    async urlFor(name) {
      const head = await send(urlOf(name), { method: "HEAD" });
      await drop(head);
      if (head.status === 404) return fallback?.urlFor ? fallback.urlFor(name) : null;
      if (!head.ok) throw new Error(`Stored file could not be checked (${head.status}).`);
      return readUrl(name);
    },
    async put(name, bytes, mimeType) {
      const response = await send(urlOf(name), { method: "PUT", headers: { "Content-Type": mimeType }, body: bytes });
      await drop(response);
      if (!response.ok) throw new Error(`The file could not be stored (${response.status}).`);
    },
    async copy(from, to, mimeType) {
      const response = await send(urlOf(to), { method: "PUT", headers: { "x-amz-copy-source": `/${bucket}/${keyOf(from).split("/").map(encodeURIComponent).join("/")}` } });
      const answer = await response.text();
      if (response.status === 404 && fallback?.copy) return fallback.copy(from, to, mimeType);
      if (!response.ok || answer.includes("<Error>")) throw new Error(`The file could not be copied (${response.status}).`);
    },
    remove(name) {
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
    async signUpload(_request, body, rulesFor) {
      const { pathname, contentType, size } = body ?? {};
      const rules = rulesFor(pathname);
      if (!rules.allowedContentTypes.includes(contentType) || !Number.isSafeInteger(size) || size < 1 || size > rules.maximumSizeInBytes) return null;
      const url = await link(pathname.slice("media/".length), { method: "PUT", seconds: 15 * 60, headers: { "Content-Type": contentType, "Content-Length": String(size) } });
      return { url, headers: { "Content-Type": contentType } };
    },
  };
}
