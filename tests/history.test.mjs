// The History page: what was watched, saved, liked, liked most, HD, and marked as interesting or not.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startWorld } from "./helpers/e2ee.mjs";

let world, anil, bhavya;
const call = (who, method, path, body, headers) => world.call(who, method, path, body, headers);
async function person(name) {
  const email = `${name}@test.app`;
  const { body } = await call({ email }, "POST", "/login", { name, email });
  return { id: body.user.id, name, email };
}
let films = 0;
async function publish(who, caption, { width = 0, height = 0, kind = "reel", type = "video/mp4" } = {}) {
  const start = type === "video/mp4" ? "00000018667479706d703432" : "ffd8ffe000104a46494600010100";
  const { body: { media } } = await call(who, "POST", "/media", Buffer.concat([Buffer.from(start, "hex"), Buffer.from(`film ${films += 1}`)]), { "Content-Type": type, "X-User-Id": who.id, "X-File-Name": type === "video/mp4" ? "a.mp4" : "a.jpg", ...(width && { "X-Media-Width": String(width), "X-Media-Height": String(height) }) });
  const { status, body } = await call(who, "POST", "/feed", { userId: who.id, kind, caption, mediaId: media.id });
  assert.equal(status, 201, JSON.stringify(body));
  return body.post.id;
}
const history = async (who, list, from = 0) => {
  const { status, body } = await call(who, "GET", `/history?userId=${who.id}&list=${list}&from=${from}`);
  assert.equal(status, 200, JSON.stringify(body));
  return body;
};
const captions = async (who, list) => (await history(who, list)).posts.map((post) => post.caption);
const watch = (who, ...postIds) => call(who, "POST", "/history", { userId: who.id, postIds });
const tap = (who, id, action, on = true) => call(who, on ? "POST" : "DELETE", `/feed/${id}/${action}${on ? "" : `?userId=${who.id}`}`, on ? { userId: who.id } : undefined);

before(async () => {
  world = await startWorld({ env: { INCHAT_E2EE: "" } });
  [anil, bhavya] = [await person("Anil"), await person("Bhavya")];
});
after(() => world?.stop());

test("each part of the history shows its own videos, the latest first", async () => {
  const small = await publish(bhavya, "small", { width: 360, height: 640 });
  const sharp = await publish(bhavya, "sharp", { width: 1080, height: 1920 });
  const wide = await publish(bhavya, "wide", { width: 1280, height: 720 });
  const photo = await publish(bhavya, "photo", { width: 2000, height: 3000, kind: "post", type: "image/jpeg" });

  assert.equal((await watch(anil, small, sharp)).status, 200);
  await new Promise((resolve) => setTimeout(resolve, 5));
  await watch(anil, small);
  assert.deepEqual(await captions(anil, "watched"), ["small", "sharp"], "watched again: it is the latest again, and there once");
  assert.deepEqual(await captions(bhavya, "watched"), [], "nobody sees what another person watched");

  await tap(anil, sharp, "save");
  await new Promise((resolve) => setTimeout(resolve, 5));
  await tap(anil, photo, "save");
  assert.deepEqual(await captions(anil, "saved"), ["photo", "sharp"], "everything that was saved, photos too");

  await tap(anil, wide, "like"); await tap(bhavya, wide, "like"); await tap(bhavya, small, "like"); await tap(anil, photo, "like");
  assert.deepEqual(await captions(anil, "liked"), ["wide"], "the videos this person liked");
  assert.deepEqual(await captions(anil, "top"), ["wide", "small"], "most hearts first, and none without a heart");
  assert.deepEqual(await captions(anil, "hd"), ["wide", "sharp"], "720 lines or more, whichever way it is held");

  await call(anil, "PUT", "/settings", { userId: anil.id, extras: { interested: [small, wide], notInterested: [sharp] } });
  assert.deepEqual(await captions(anil, "interested"), ["wide", "small"]);
  assert.deepEqual(await captions(anil, "notInterested"), ["sharp"]);
  assert.equal((await call(anil, "GET", `/history?userId=${anil.id}&list=everything`)).status, 400);
});

test("a long history comes in pages, and can be cleared", async () => {
  const ids = [];
  // Several people: one person may not post this many at once.
  const makers = [anil, await person("Chandu"), await person("Divya"), await person("Esha")];
  for (let at = 0; at < 65; at += 1) {
    const { status, body } = await call(makers[at % 4], "POST", "/feed", { userId: makers[at % 4].id, kind: "post", caption: `post ${at}` });
    assert.equal(status, 201, JSON.stringify(body));
    ids.push(body.post.id);
  }
  for (let at = 0; at < 65; at += 30) await watch(bhavya, ...ids.slice(at, at + 30));
  const first = await history(bhavya, "watched");
  assert.equal(first.posts.length, 60);
  const second = await history(bhavya, "watched", first.next);
  assert.equal(second.next, null);
  assert.equal(new Set([...first.posts, ...second.posts].map((post) => post.id)).size, 65);
  assert.equal((await call(bhavya, "DELETE", `/history?userId=${bhavya.id}&postId=${ids[0]}`)).status, 200);
  assert.equal((await history(bhavya, "watched", 60)).posts.length, 4, "one taken out");
  await call(bhavya, "DELETE", `/history?userId=${bhavya.id}`);
  assert.deepEqual(await captions(bhavya, "watched"), []);
});

test("a blocked person's videos are in nobody's history", async () => {
  const theirs = await publish(bhavya, "to be hidden", { width: 720, height: 1280 });
  await watch(anil, theirs);
  await tap(anil, theirs, "save");
  await call(anil, "PUT", `/blocks/${bhavya.id}`, { userId: anil.id, blocked: true });
  for (const list of ["watched", "saved", "hd"]) assert.ok(!(await captions(anil, list)).includes("to be hidden"), list);
  await call(anil, "PUT", `/blocks/${bhavya.id}`, { userId: anil.id, blocked: false });
  assert.ok((await captions(anil, "watched")).includes("to be hidden"));
});
