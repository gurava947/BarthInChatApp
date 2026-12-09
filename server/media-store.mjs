// Where uploaded files live: a folder on this computer, or a private Vercel Blob store when hosted.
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
