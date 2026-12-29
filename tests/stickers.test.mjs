// The stickers a person made: kept with the account, on every device, and seen by nobody else.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startWorld } from "./helpers/e2ee.mjs";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let world, anil, bhavya;
const call = (who, method, path, body, headers) => world.call(who, method, path, body, headers);
const upload = async (who, name = "sticker.png", type = "image/png", bytes = png) => (await call(who, "POST", "/media", bytes, { "Content-Type": type, "X-User-Id": who.id, "X-File-Name": name })).body.media.id;
const keep = (who, mediaId) => call(who, "POST", "/stickers", { userId: who.id, mediaId });
const mine = async (who) => (await call(who, "GET", `/stickers?userId=${who.id}`)).body.stickers.map((one) => one.id);
async function person(name) {
  const email = `${name}@test.app`;
  return { id: (await call({ email }, "POST", "/login", { name, email })).body.user.id, name, email };
}
before(async () => {
  world = await startWorld({ env: { INCHAT_E2EE: "" } });
  [anil, bhavya] = [await person("anil"), await person("bhavya")];
  await world.connect(anil, bhavya);
});
after(() => world?.stop());

test("a sticker made on one phone is there on the person's other devices, and nobody else's", async () => {
  const [one, two] = [await upload(anil), await upload(anil)];
  assert.equal((await keep(anil, one)).status, 201);
  assert.equal((await keep(anil, two)).status, 201);
  assert.equal((await keep(anil, two)).status, 201, "twice is once");
  assert.deepEqual(await mine({ ...anil, session: "another-phone" }), [two, one], "the newest first");
  assert.deepEqual(await mine(bhavya), []);
  assert.equal((await keep(bhavya, one)).status, 404, "not a file of somebody else");
  assert.equal((await call(bhavya, "GET", `/media/${one}?userId=${bhavya.id}`)).status, 403);
  assert.equal((await call(anil, "DELETE", `/media/${one}?userId=${anil.id}`, { userId: anil.id })).status, 409, "a kept sticker is in use");
});

test("a sticker that is removed leaves the server", async () => {
  const [newest] = await mine(anil);
  assert.equal((await call(bhavya, "DELETE", `/stickers/${newest}?userId=${bhavya.id}`)).status, 404);
  assert.equal((await call(anil, "DELETE", `/stickers/${newest}?userId=${anil.id}`)).status, 200);
  assert.ok(!(await mine(anil)).includes(newest));
  assert.equal((await call(anil, "GET", `/media/${newest}?userId=${anil.id}`)).status, 404);
});

test("only pictures, and no more than sixty", async () => {
  assert.equal((await keep(anil, await upload(anil, "a.txt", "text/plain", Buffer.from("hello")))).status, 400);
  while ((await mine(anil)).length < 60) assert.equal((await keep(anil, await upload(anil))).status, 201);
  assert.equal((await keep(anil, await upload(anil))).status, 409);
});
