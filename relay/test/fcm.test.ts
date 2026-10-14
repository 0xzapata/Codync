// Android path: register, FCM message shape, service-account JWT, token cache, error mapping, batch routing. No network.
import assert from "node:assert/strict";
import worker, { sealTicket, openTicket, latestTicketIndices, pushBatch, push } from "../src/index.ts";
import { fcmMessage, fcmJwt, fcmTokenIsGone } from "../src/fcm.ts";

const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const pair = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...pkcs8)).match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----\n`;
const sa = { project_id: "codync-test", client_email: "relay@codync-test.iam.gserviceaccount.com", private_key: pem };
const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
const env = { TICKET_KEY: key, FCM_SERVICE_ACCOUNT: JSON.stringify(sa) } as any;

const fcmToken = "dQw4w9WgXcQ:APA91b" + "Hx_-".repeat(40);
assert.ok(fcmToken.length >= 100);
const register = (body: unknown, e = env) => worker.fetch(new Request("https://relay.test/register", { method: "POST", body: JSON.stringify(body) }), e);

// ---- register ----
const ok = await register({ platform: "android", token: fcmToken, kind: "alert" });
assert.equal(ok.status, 200);
const { ticket } = await ok.json() as { ticket: string };
assert.deepEqual(await openTicket(env, ticket), { t: fcmToken, k: "alert", p: "android" });
for (const bad of [
  { platform: "android", token: "short", kind: "alert" },
  { platform: "android", token: "a".repeat(99), kind: "alert" },
  { platform: "android", token: "a".repeat(4097), kind: "alert" },
  { platform: "android", token: "a".repeat(120) + "!", kind: "alert" },
  { platform: "android", token: "ab".repeat(60) + " ", kind: "alert" },
  { platform: "android", token: fcmToken, kind: "liveactivity" },
  { platform: "android", token: fcmToken },
  { platform: "windows", token: fcmToken, kind: "alert" },
  { platform: "android", kind: "alert" },
]) assert.equal((await register(bad)).status, 400, JSON.stringify(bad).slice(0, 60));
assert.equal((await register({ token: "ab".repeat(32), env: "sandbox", kind: "alert" })).status, 200);
assert.equal((await register({ token: fcmToken, env: "sandbox", kind: "alert" })).status, 400);
console.log("android register tests ok");

// ---- tickets keep the platform; an old ticket without `p` is APNs ----
const apnsTicket = await sealTicket(env, { t: "ab".repeat(32), e: "sandbox", k: "alert" });
assert.equal((await openTicket(env, apnsTicket))?.p, undefined);
const calls: string[] = [];
const spy = (async (url: string) => { calls.push(String(url)); throw new Error("network"); }) as unknown as typeof fetch;
const alertBody = { alert: { title: "Codync", body: "Needs you" }, threadId: "c:b", category: "needsInput", mutableContent: true, data: { botId: "b", computerId: "c", ctx: "x" } };
// No APNS_* secrets in this env: the APNs path fails inside `client()` (502), and neither FCM nor the network is touched.
const viaApns = await push(new Request("https://relay.test/push", { method: "POST", body: JSON.stringify({ ticket: apnsTicket, ...alertBody }) }), env, spy);
assert.equal(viaApns.status, 502);
assert.deepEqual(calls, []);
console.log("ticket platform routing tests ok");

// ---- fcmMessage ----
const msg = fcmMessage(fcmToken, { ...alertBody, data: { ...alertBody.data, n: 7, sealed: "s".repeat(10) } }).message as any;
assert.equal(msg.token, fcmToken);
assert.equal("notification" in msg, false);
assert.deepEqual(msg.android, { priority: "HIGH", ttl: "3600s" });
assert.deepEqual(msg.data, { botId: "b", computerId: "c", ctx: "x", n: "7", sealed: "s".repeat(10), title: "Codync", body: "Needs you", threadId: "c:b", category: "needsInput" });
assert.ok(Object.values(msg.data).every((v) => typeof v === "string"));
assert.deepEqual((fcmMessage(fcmToken, { alert: {}, data: { ctx: null, botId: "b" } }).message as any).data, { botId: "b", title: "Codync", body: "" });
const bare = fcmMessage(fcmToken, { alert: {} }).message as any;
assert.deepEqual(bare.data, { title: "Codync", body: "" });
const long = fcmMessage(fcmToken, { alert: { title: "t".repeat(500), body: "b".repeat(900) } }).message as any;
assert.equal(long.data.title.length, 120);
assert.equal(long.data.body.length, 400);
for (const data of [{ aps: "x" }, { nested: { a: 1 } }, { list: ["a"] }, { flag: true }, { notification: "x" }, { from: "x" }, { google_x: "x" }, { n: NaN }]) {
  assert.throws(() => fcmMessage(fcmToken, { alert: {}, data }), /invalid data/, JSON.stringify(data));
}
console.log("fcmMessage tests ok");

// ---- fcmTokenIsGone (table) ----
const bodyOf = (status: string, message: string) => ({ error: { code: 0, status, message } });
for (const [status, body, gone] of [
  [404, bodyOf("NOT_FOUND", "Requested entity was not found."), false],
  [404, { error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }, true],
  [400, bodyOf("INVALID_ARGUMENT", "The registration token is not a valid FCM registration token"), true],
  [400, { error: { status: "INVALID_ARGUMENT", details: [{ fieldViolations: [{ field: "message.token" }] }] } }, true],
  [400, bodyOf("INVALID_ARGUMENT", "Android message is too big"), false],
  [500, bodyOf("INTERNAL", "boom"), false],
  [404, null, false],
] as Array<[number, unknown, boolean]>) assert.equal(fcmTokenIsGone(status, body), gone, `${status} ${JSON.stringify(body)}`);
console.log("fcmTokenIsGone tests ok");

// ---- JWT ----
const now = 1_790_000_000;
const jwt = await fcmJwt(sa, now);
const [h, c, s] = jwt.split(".");
const dec = (p: string) => JSON.parse(new TextDecoder().decode(fromB64url(p)));
assert.deepEqual(dec(h), { alg: "RS256", typ: "JWT" });
assert.deepEqual(dec(c), { iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
assert.ok(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", pair.publicKey, fromB64url(s), new TextEncoder().encode(`${h}.${c}`)));
assert.equal(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", pair.publicKey, fromB64url(s), new TextEncoder().encode(`${h}.${c}x`)), false);
console.log("fcm jwt tests ok");

// ---- push through an injected fetch ----
let exchanges = 0;
let sends: Array<{ url: string; auth: string | null; body: any }> = [];
let fcmReply: () => Response = () => Response.json({ name: "projects/codync-test/messages/1" });
let tokenExpiresIn = 3600;
const fake = (async (url: string, init: RequestInit) => {
  if (url === "https://oauth2.googleapis.com/token") {
    exchanges++;
    const form = new URLSearchParams(String(init.body));
    assert.equal(form.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
    assert.equal(form.get("assertion")!.split(".").length, 3);
    return Response.json({ access_token: `at-${exchanges}`, expires_in: tokenExpiresIn, token_type: "Bearer" });
  }
  sends.push({ url, auth: new Headers(init.headers).get("Authorization"), body: JSON.parse(String(init.body)) });
  return fcmReply();
}) as unknown as typeof fetch;
const send = (e = env, body: unknown = { ticket, ...alertBody }) =>
  push(new Request("https://relay.test/push", { method: "POST", body: JSON.stringify(body) }), e, fake);

assert.equal((await send()).status, 200);
assert.equal((await send()).status, 200);
assert.equal(exchanges, 1, "token exchange is cached across pushes");
assert.equal(sends.length, 2);
assert.equal(sends[0].url, "https://fcm.googleapis.com/v1/projects/codync-test/messages:send");
assert.equal(sends[0].auth, "Bearer at-1");
assert.equal(sends[0].body.message.token, fcmToken);
assert.equal(sends[0].body.message.data.category, "needsInput");

// Concurrent pushes (one batch) share one exchange.
const realNow = Date.now;
Date.now = () => realNow() + 3541_000; // 59 s before expiry
exchanges = 0;
await Promise.all([send(), send(), send()]);
assert.equal(exchanges, 1);
assert.equal(sends.at(-1)!.auth, "Bearer at-1");
Date.now = realNow;

fcmReply = () => Response.json({ error: { code: 404, status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }, { status: 404 });
const gone = await send();
assert.equal(gone.status, 410);
assert.deepEqual(await gone.json(), { error: "NOT_FOUND", gone: true });
fcmReply = () => Response.json({ error: { code: 500, status: "INTERNAL", message: "boom" } }, { status: 500 });
const failed = await send();
assert.equal(failed.status, 502);
assert.equal(((await failed.json()) as any).gone, false);
fcmReply = () => new Response("not json", { status: 503 });
assert.equal((await send()).status, 502);

// A 401 drops the cached token; the next push exchanges again.
exchanges = 0;
fcmReply = () => Response.json({ error: { code: 401, status: "UNAUTHENTICATED" } }, { status: 401 });
assert.equal((await send()).status, 502);
fcmReply = () => Response.json({});
assert.equal((await send()).status, 200);
assert.equal(exchanges, 1);

// A failed exchange is not cached.
const sa2 = { ...sa, project_id: "codync-two" };
const env2 = { ...env, FCM_SERVICE_ACCOUNT: JSON.stringify(sa2) };
tokenExpiresIn = 3600;
const denied = (async () => Response.json({ error: "invalid_grant" }, { status: 400 })) as unknown as typeof fetch;
const r = await push(new Request("https://relay.test/push", { method: "POST", body: JSON.stringify({ ticket, ...alertBody }) }), env2, denied);
assert.equal(r.status, 502);
assert.equal((await send(env2)).status, 200);
assert.equal(sends.at(-1)!.url, "https://fcm.googleapis.com/v1/projects/codync-two/messages:send");

// Not configured / malformed: 503, nothing is sent; register still works.
sends = [];
for (const FCM_SERVICE_ACCOUNT of [undefined, "", "{", JSON.stringify({ ...sa, private_key: "nope" }), JSON.stringify({ client_email: sa.client_email })]) {
  const e = { ...env, FCM_SERVICE_ACCOUNT };
  const res = await send(e);
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: "fcm not configured" });
  assert.equal((await register({ platform: "android", token: fcmToken, kind: "alert" }, e)).status, 200);
}
assert.equal(sends.length, 0);

// Validation shared with APNs; oversize is 413.
assert.equal((await send(env, { ticket, alert: { title: 1 } })).status, 400);
assert.equal((await send(env, { ticket, ...alertBody, data: { aps: {} } })).status, 400);
assert.equal((await send(env, { ticket, ...alertBody, data: { nested: {} } })).status, 400);
assert.equal((await send(env, { ticket, ...alertBody, data: { sealed: "x".repeat(4000) } })).status, 413);
assert.equal((await send(env, { ticket, ...alertBody, data: { sealed: "x".repeat(3000) } })).status, 200);
assert.equal(sends.length, 1);
console.log("android push tests ok");

// ---- batch: dedupe keys include the platform; APNs and Android both deliver ----
assert.deepEqual([...latestTicketIndices([
  { t: fcmToken, k: "alert", p: "android" },
  { t: fcmToken, k: "alert", p: "android" },
  { t: fcmToken.toLowerCase(), k: "alert", p: "android" },
  { t: "ab", e: "sandbox", k: "alert" },
])], [1, 2, 3]);
const apnsHex = "ab".repeat(32);
const colliding = await sealTicket(env, { t: apnsHex, k: "alert", p: "android" });
assert.deepEqual([...latestTicketIndices([await openTicket(env, apnsTicket), await openTicket(env, colliding)])], [0, 1]);

sends = [];
const delivered: string[] = [];
const newer = await sealTicket(env, { t: fcmToken, k: "alert", p: "android" });
const res = await pushBatch(new Request("https://relay.test/push-batch", {
  method: "POST", body: JSON.stringify({ notifications: [
    { ticket: apnsTicket, ...alertBody },
    { ticket, ...alertBody },
    { ticket: newer, ...alertBody },
  ] }),
}), env, async (req) => {
  const n = await req.json() as { ticket: string };
  const t = await openTicket(env, n.ticket);
  if (t?.p === "android") return push(new Request(req.url, { method: "POST", body: JSON.stringify(n) }), env, fake);
  delivered.push("apns");
  return Response.json({ ok: true });
});
assert.deepEqual(delivered, ["apns"]);
assert.equal(sends.length, 1);
assert.deepEqual(await res.json(), { results: [
  { index: 0, status: 200 }, { index: 1, status: 200, superseded: true }, { index: 2, status: 200 },
] });
console.log("android batch tests ok");
