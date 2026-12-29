// A fingerprint or face as the second step on a new device. The key in the test is one made in software, which can also cheat.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { after, before, test } from "node:test";
import { totpCode } from "../account.mjs";
import { startWorld } from "./helpers/e2ee.mjs";

const b64 = (value) => Buffer.from(value).toString("base64url");
const sha = (value) => createHash("sha256").update(value).digest();
let world, anna, ravi, secret, site, finger, codes;
const call = (who, method, path, body) => world.call(who, method, path, body, { Origin: site });
const on = (who, session) => ({ ...who, session });
/** A code of the app works once in half a minute, which is too slow for a test: these are backup codes. */
const code = () => codes.shift();

/** A phone's key store: makes a key for a site and signs what that site asks, once a finger was shown. */
function phone(type = "ec") {
  const { publicKey, privateKey } = type === "ec" ? generateKeyPairSync("ec", { namedCurve: "prime256v1" }) : generateKeyPairSync("rsa", { modulusLength: 2048 });
  const id = randomBytes(24);
  let count = 0;
  const client = (kind, challenge, origin) => Buffer.from(JSON.stringify({ type: kind, challenge, origin, crossOrigin: false }));
  return {
    id: b64(id),
    make({ challenge, rp }, { origin = site, flags = 0x45, rpId = rp.id } = {}) {
      const size = Buffer.alloc(2); size.writeUInt16BE(id.length);
      const data = Buffer.concat([sha(rpId), Buffer.from([flags]), Buffer.alloc(4), Buffer.alloc(16), size, id, Buffer.from("key")]);
      return { id: b64(id), clientData: b64(client("webauthn.create", challenge, origin)), authenticatorData: b64(data), publicKey: b64(publicKey.export({ type: "spki", format: "der" })), transports: ["internal", "hybrid"] };
    },
    show({ challenge, rpId }, { origin = site, flags = 0x05, kind = "webauthn.get", counter = ++count, host = rpId, spoil = false } = {}) {
      const counts = Buffer.alloc(4); counts.writeUInt32BE(counter);
      const data = Buffer.concat([sha(host), Buffer.from([flags]), counts]);
      const clientData = client(kind, challenge, origin);
      const signature = sign("sha256", Buffer.concat([data, sha(clientData)]), privateKey);
      if (spoil) signature[signature.length - 1] ^= 1;
      return { id: b64(id), clientData: b64(clientData), authenticatorData: b64(data), signature: b64(signature) };
    },
  };
}
const ask = (who) => call(who, "POST", "/two-factor/passkey/options", {});
const answer = (who, credential, more = {}) => call(who, "POST", "/two-factor/passkey/verify", { credential, ...more });
const inside = async (who) => (await call(who, "GET", `/bootstrap?userId=${who.id}`)).status === 200;

before(async () => {
  world = await startWorld({ env: { INCHAT_E2EE: "", INCHAT_LIMITS: "off" } });
  site = world.base.replace(/\/api$/, "");
  for (const name of ["anna", "ravi"]) {
    const email = `${name}@test.app`;
    const who = { email, id: (await world.call({ email }, "POST", "/login", { name, email })).body.user.id };
    if (name === "anna") anna = who; else ravi = who;
  }
  ({ body: { secret } } = await call(anna, "POST", "/two-factor/setup", { userId: anna.id }));
  ({ body: { codes } } = await call(anna, "POST", "/two-factor/enable", { userId: anna.id, code: totpCode(secret, Math.floor(Date.now() / 30_000)) }));
  assert.equal(codes.length, 10);
});
after(() => world?.stop());

test("a new device is asked for the second step, and without a kept fingerprint only for the code", async () => {
  const fresh = on(anna, "new-1");
  assert.equal(await inside(fresh), false);
  assert.deepEqual((await ask(fresh)).body, { publicKey: null });
});

test("a fingerprint is added on a device that is in, after a code of the app", async () => {
  const wish = (who, given) => call(who, "POST", "/two-factor/passkeys/options", { userId: who.id, code: given });
  assert.equal((await wish(anna, "")).status, 400);
  assert.equal((await wish(ravi, "123456")).status, 409, "two-step sign-in comes first: the code stays the other way in");
  assert.equal((await call(on(anna, "new-1"), "POST", "/two-factor/passkeys/options", { code: "000000" })).status, 403, "not from outside");
  const { status, body: { publicKey } } = await wish(anna, code());
  assert.equal(status, 200);
  assert.equal(publicKey.rp.id, "127.0.0.1");
  assert.equal(publicKey.authenticatorSelection.userVerification, "required");
  finger = phone();
  const add = (credential, name = "Pixel 8") => call(anna, "POST", "/two-factor/passkeys", { userId: anna.id, credential, name });
  assert.equal((await add(finger.make(publicKey, { origin: "https://evil.test" }))).status, 400);
  assert.equal((await add(finger.make(publicKey))).status, 400, "a question is asked once: the wrong answer used it up");
  // Another code is needed for another question.
  const again = (await wish(anna, code())).body.publicKey;
  const made = await add(finger.make(again));
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.deepEqual(made.body.passkeys.map(({ name }) => name), ["Pixel 8"]);
  assert.equal((await call(anna, "GET", "/two-factor")).body.passkeys.length, 1);
});

test("on a new device the fingerprint lets the person in, instead of the code", async () => {
  const fresh = on(anna, "new-2");
  const { body: { publicKey } } = await ask(fresh);
  assert.deepEqual([publicKey.rpId, publicKey.userVerification, publicKey.allowCredentials[0].id], ["127.0.0.1", "required", finger.id]);
  const { status, body } = await answer(fresh, finger.show(publicKey));
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(await inside(fresh), true);
  assert.equal(await inside(on(anna, "new-3")), false, "only that one");
});

test("nothing that is not the person's own fingerprint, shown now and here, gets in", async () => {
  const fresh = on(anna, "new-4");
  const next = async () => (await ask(fresh)).body.publicKey;
  const cheats = {
    "another site": { origin: "https://evil.test" }, "another site's key": { host: "evil.test" }, "no finger shown": { flags: 0x01 }, "a key being made": { kind: "webauthn.create" },
    "a changed answer": { spoil: true }, "a copy of the key that lags behind": { counter: 1 },
  };
  for (const [what, cheat] of Object.entries(cheats)) {
    assert.equal((await answer(fresh, finger.show(await next(), cheat))).status, 400, what);
    assert.equal(await inside(fresh), false, what);
  }
  assert.equal((await answer(fresh, phone().show(await next()))).status, 400, "a key nobody added");
  const once = await next();
  assert.equal((await answer(fresh, finger.show({ ...once, challenge: b64(randomBytes(32)) }))).status, 400, "a question nobody asked");
  const other = (await ask(on(anna, "new-5"))).body.publicKey;
  assert.equal((await answer(fresh, finger.show(other))).status, 400, "a question asked of another device");
  for (const broken of [undefined, {}, { id: finger.id }, { id: 5, clientData: "%%%", authenticatorData: "", signature: "" }]) assert.equal((await answer(fresh, broken)).status, 400);
  assert.equal(await inside(fresh), false);
  const good = finger.show(await next());
  assert.equal((await answer(fresh, good)).status, 200);
  assert.equal((await answer(on(anna, "new-6"), good)).status, 400, "the same answer again");
});

test("the code still works beside it, and an RSA key does too", async () => {
  const fresh = on(anna, "new-7");
  assert.equal((await call(fresh, "POST", "/two-factor/verify", { code: code() })).status, 200);
  assert.equal(await inside(fresh), true);
  const { body: { publicKey } } = await call(anna, "POST", "/two-factor/passkeys/options", { userId: anna.id, code: code() });
  const laptop = phone("rsa");
  assert.equal((await call(anna, "POST", "/two-factor/passkeys", { userId: anna.id, credential: laptop.make(publicKey), name: "Laptop" })).status, 201);
  const next = on(anna, "new-9");
  assert.equal((await answer(next, laptop.show((await ask(next)).body.publicKey))).status, 200);
});

test("one that is removed opens nothing, and turning two-step sign-in off removes them all", async () => {
  const [{ id: laptop }, { id }] = (await call(anna, "GET", "/two-factor")).body.passkeys;
  assert.equal((await call(ravi, "DELETE", `/two-factor/passkeys/${id}`, { userId: ravi.id })).status, 404);
  const fresh = on(anna, "new-8");
  const { publicKey } = (await ask(fresh)).body;
  assert.deepEqual((await call(anna, "DELETE", `/two-factor/passkeys/${id}`, { userId: anna.id })).body.passkeys.map((one) => one.id), [laptop]);
  assert.equal((await answer(fresh, finger.show(publicKey))).status, 400);
  assert.equal((await call(anna, "POST", "/two-factor/disable", { userId: anna.id, code: code() })).status, 200);
  assert.deepEqual((await call(anna, "GET", "/two-factor")).body.passkeys, []);
  assert.deepEqual((await ask(fresh)).body, { publicKey: null });
});
