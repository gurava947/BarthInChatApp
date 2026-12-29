// Files in a bucket, on a server that cannot make video copies itself, as on Vercel: links that the browser may use again, small
// copies of photos, and the lighter videos that a phone brings.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { startAuth, tokenFor } from "./helpers/auth.mjs";
import { freePort } from "./helpers/port.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
let base;
const files = new Map();
const asked = [];
let bucket, auth, server, folder, me, log = "";

async function call(method, path, body, headers = {}) {
  const raw = Buffer.isBuffer(body);
  const response = await fetch(`${base}${path}`, { method, redirect: "manual", headers: { Authorization: `Bearer ${tokenFor("anil@test.app")}`, ...(!raw && body && { "Content-Type": "application/json" }), ...headers }, body: raw ? body : body && JSON.stringify(body) });
  const type = response.headers.get("content-type") ?? "";
  return { status: response.status, headers: response.headers, body: type.includes("json") ? await response.json() : Buffer.from(await response.arrayBuffer()) };
}
const upload = (type, name, bytes) => call("POST", "/media", bytes, { "Content-Type": type, "X-User-Id": me.id, "X-File-Name": name });
const soon = async (check, what) => { for (let tries = 0; !(await check()); tries += 1) { assert.ok(tries < 100, `${what}\n${log}`); await new Promise((resolve) => setTimeout(resolve, 50)); } };

before(async () => {
  bucket = createServer(async (request, response) => {
    const key = new URL(request.url, "http://bucket").pathname;
    asked.push(`${request.method} ${key}`);
    if (request.method === "PUT") { files.set(key, Buffer.concat(await request.toArray())); return response.end(); }
    if (request.method === "DELETE") { files.delete(key); response.statusCode = 204; return response.end(); }
    const file = files.get(key);
    if (!file) { response.statusCode = 404; return response.end(); }
    const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range ?? "");
    const part = range ? file.subarray(Number(range[1]), range[2] ? Number(range[2]) + 1 : undefined) : file;
    response.writeHead(range ? 206 : 200, { "Content-Length": part.length, ...(range && { "Content-Range": `bytes ${range[1]}-${Number(range[1]) + part.length - 1}/${file.length}` }) });
    response.end(request.method === "HEAD" ? undefined : part);
  });
  await new Promise((resolve) => bucket.listen(0, "127.0.0.1", resolve));
  folder = await mkdtemp(join(tmpdir(), "inchat-bucket-"));
  auth = await startAuth();
  const port = await freePort();
  base = `http://127.0.0.1:${port}/api`;
  server = spawn(process.execPath, ["server.mjs"], { cwd: root, env: { ...process.env, SUPABASE_URL: auth.url, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", INCHAT_PORT: String(port), HOST: "127.0.0.1", INCHAT_DB_PATH: join(folder, "db.sqlite"), INCHAT_UPLOAD_DIR: join(folder, "uploads"), INCHAT_HOSTED: "", DATABASE_URL: "", VERCEL: "", INCHAT_MEDIA: "", INCHAT_RENDITIONS: "off",
    S3_BUCKET: "test", S3_REGION: "auto", S3_ACCESS_KEY_ID: "key", S3_SECRET_ACCESS_KEY: "secret", S3_ENDPOINT: `http://127.0.0.1:${bucket.address().port}` } });
  for (const stream of [server.stdout, server.stderr]) stream.on("data", (part) => { log += part; });
  await soon(() => fetch(`${base}/health`).then((answer) => answer.ok, () => false), "The server did not start");
  me = (await call("POST", "/login", { name: "anil", email: "anil@test.app" })).body.user;
});
// Windows keeps the database file locked until the server has exited, so the folder goes after that.
after(async () => {
  const gone = server && server.exitCode === null ? new Promise((resolve) => server.once("exit", resolve)) : null;
  server?.kill(); auth?.close(); bucket?.close();
  await gone;
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test("a photo has small copies, made once, that go with it", async () => {
  const photo = await sharp(randomBytes(400 * 300 * 3), { raw: { width: 400, height: 300, channels: 3 } }).resize(1600, 1200).jpeg({ quality: 90 }).toBuffer();
  const { body: { media } } = await upload("image/jpeg", "photo.jpg", photo);
  const get = (query = "", headers) => call("GET", `/media/${media.id}?userId=${me.id}${query}`, undefined, headers);
  await soon(() => files.size === 3, "The copies for a chat are made right after the upload");
  for (const width of [160, 480, 1080]) {
    const copy = await get(`&w=${width}`);
    assert.equal(copy.status, 200);
    assert.equal(copy.headers.get("content-type"), "image/webp");
    assert.equal((await sharp(copy.body).metadata()).width, width);
    assert.ok(copy.body.length < photo.length * 0.7, `${width}: ${copy.body.length} of ${photo.length}`);
    assert.equal((await get(`&w=${width}`, { "If-None-Match": copy.headers.get("etag") })).status, 304, "the phone's own copy is good");
  }
  await soon(() => files.size === 4, "The face is kept too");
  assert.equal((await get()).body.length, photo.length, "the whole photo is there when it is opened");
  assert.equal((await get("&w=999")).body.length, photo.length);
  assert.equal((await get("&w=480&download=1")).body.length, photo.length);
  assert.equal((await call("DELETE", `/media/${media.id}?userId=${me.id}`)).status, 200);
  await soon(() => files.size === 0, "No copy is left behind");
});

test("a big video comes from the bucket, through a link that is asked for once, and a small one through the server", async () => {
  const video = Buffer.concat([Buffer.from("00000018667479706d703432", "hex"), randomBytes(4_300_000)]);
  const { body: { media } } = await upload("video/mp4", "reel.mp4", video);
  const get = (query = "", headers = { Range: "bytes=0-" }) => call("GET", `/media/${media.id}?userId=${me.id}${query}`, undefined, headers);
  asked.length = 0;
  const [first, second] = [await get(), await get("", { Range: "bytes=500-" })];
  assert.equal(first.status, 302);
  assert.equal(first.headers.get("cache-control"), "private, max-age=3000");
  assert.equal(first.headers.get("location"), second.headers.get("location"));
  assert.deepEqual(asked, [], "the bucket was not asked: the file was put there by this server");
  const part = await fetch(first.headers.get("location"), { headers: { Range: "bytes=500-599" } });
  assert.equal(part.status, 206);
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), video.subarray(500, 600));

  // The phone that sent it brings lighter copies; anything that is not one is refused.
  assert.equal((await (await fetch(`${base}/health`)).json()).copies, "device");
  const { body: { post } } = await call("POST", "/feed", { userId: me.id, kind: "reel", caption: "", mediaId: media.id });
  const bring = (height, body) => call("PUT", `/media/${media.id}/copy?h=${height}`, body, { "Content-Type": "application/octet-stream" });
  assert.equal((await bring(480, randomBytes(5000))).status, 415);
  assert.equal((await bring(480, Buffer.concat([video, video]))).status, 413);
  assert.equal((await bring(720, video.subarray(0, 5000))).status, 409);
  assert.deepEqual((await bring(480, video.subarray(0, 300_000))).body, { kept: true });
  assert.deepEqual((await bring(480, video.subarray(0, 300_000))).body, { kept: false });
  const picture = await sharp({ create: { width: 270, height: 480, channels: 3, background: "#456" } }).jpeg().toBuffer();
  assert.equal((await bring(0, picture)).status, 201);
  const shown = (await call("GET", `/bootstrap?userId=${me.id}`)).body.feed.find((item) => item.id === post.id).media;
  assert.deepEqual(shown.copies, [0, 480]);
  const light = await get("&h=480");
  // Small ones come through the server, which has no limit of six lines, and name their bytes so that a part is kept.
  assert.equal(light.status, 206);
  assert.equal(light.body.length, 300_000);
  const tag = light.headers.get("etag");
  assert.equal((await get("&h=480", { Range: "bytes=100-199", "If-Range": tag })).body.length, 100);
  assert.equal((await get("&h=480", { Range: "bytes=100-199", "If-Range": '"another"' })).status, 200);
  assert.deepEqual((await get("&h=0", {})).body, picture);
  assert.equal((await get("&h=240")).headers.get("cache-control"), "private, no-store", "the original in place of a missing copy is not kept as that copy");
  assert.equal((await call("DELETE", `/feed/${post.id}?userId=${me.id}`)).status, 200);
  await soon(() => files.size === 0, "No copy is left behind");
});
