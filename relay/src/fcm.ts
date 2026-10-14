// FCM HTTP v1 delivery for Android tickets: a data-only HIGH-priority message, so the app's background task
// decrypts `data.sealed` and posts the notification itself. Web Crypto + fetch only; the service account is a Worker secret.

const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const MAX_BYTES = 4000;
/** FCM refuses these data keys; `aps` is the same APNs-override guard the alert path has. */
const RESERVED_KEY = /^(?:from|message_type|notification|aps)$|^(?:google|gcm)/i;

export interface FcmAlert {
  alert: { title?: string; body?: string };
  threadId?: string;
  category?: string;
  data?: Record<string, unknown>;
}

export interface ServiceAccount { project_id: string; client_email: string; private_key: string }

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function parseServiceAccount(raw: string | undefined): ServiceAccount | null {
  try {
    const sa = JSON.parse(raw ?? "") as Partial<ServiceAccount> | null;
    const ok = !!sa?.project_id && typeof sa.project_id === "string" && typeof sa.client_email === "string" &&
      typeof sa.private_key === "string" && /^-----BEGIN PRIVATE KEY-----[A-Za-z0-9+/=\s]+-----END PRIVATE KEY-----\s*$/.test(sa.private_key);
    return ok ? (sa as ServiceAccount) : null;
  } catch {
    return null;
  }
}

/** The FCM HTTP v1 request body. Every `data` value is a string (FCM requires it). Throws on a value FCM cannot carry. */
export function fcmMessage(token: string, body: FcmAlert): { message: Record<string, unknown> } {
  const data: Record<string, string> = {};
  for (const [key, value] of Object.entries(body.data ?? {})) {
    if (value === null || value === undefined) continue; // the host sends `ctx: null` for a ticket with no context
    if (RESERVED_KEY.test(key) || !(typeof value === "string" || (typeof value === "number" && Number.isFinite(value)))) throw new Error("invalid data");
    data[key] = String(value);
  }
  data.title = (body.alert.title ?? "Codync").slice(0, 120);
  data.body = (body.alert.body ?? "").slice(0, 400);
  if (typeof body.threadId === "string") data.threadId = body.threadId;
  if (typeof body.category === "string") data.category = body.category;
  return { message: { token, data, android: { priority: "HIGH", ttl: "3600s" } } };
}

/** Dead registration token: 404 UNREGISTERED, or 400 INVALID_ARGUMENT that names the token. */
const GONE: Array<[status: number, ...patterns: RegExp[]]> = [
  [404, /UNREGISTERED/],
  [400, /INVALID_ARGUMENT/, /message\.token|registration token/i],
];

export function fcmTokenIsGone(status: number, body: unknown): boolean {
  const text = JSON.stringify((body as { error?: unknown } | null)?.error ?? {});
  return GONE.some(([s, ...patterns]) => s === status && patterns.every((p) => p.test(text)));
}

/** RS256 service-account assertion for Google's OAuth token endpoint. */
export async function fcmJwt(sa: ServiceAccount, now = Math.floor(Date.now() / 1000)): Promise<string> {
  const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const input = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({ iss: sa.client_email, scope: FCM_SCOPE, aud: GOOGLE_TOKEN_URL, iat: now, exp: now + 3600 })}`;
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[A-Z ]+-----|\s/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(input)));
  return `${input}.${b64url(sig)}`;
}

// Access token, cached per isolate until 60 s before expiry. The promise is cached, so a batch on a cold isolate exchanges once.
let cached: { raw: string; expires: number; token: Promise<string> } | null = null;

function accessToken(sa: ServiceAccount, raw: string, fetchFn: typeof fetch): Promise<string> {
  if (cached?.raw === raw && cached.expires - 60_000 > Date.now()) return cached.token;
  const entry = { raw, expires: Date.now() + 3600_000, token: exchange(sa, fetchFn).then(({ token, lifetime }) => {
    entry.expires = Date.now() + lifetime * 1000;
    return token;
  }) };
  cached = entry;
  entry.token.catch(() => { if (cached === entry) cached = null; });
  return entry.token;
}

async function exchange(sa: ServiceAccount, fetchFn: typeof fetch): Promise<{ token: string; lifetime: number }> {
  const res = await fetchFn(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: await fcmJwt(sa) }).toString(),
  });
  const j = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number; error?: string } | null;
  if (!res.ok || typeof j?.access_token !== "string") throw new Error(`fcm token exchange failed: ${j?.error ?? res.status}`);
  return { token: j.access_token, lifetime: Math.min(j.expires_in ?? 3600, 3600) };
}

/** Sends one alert to an FCM token. Answers with the relay's own status and JSON body (same contract as the APNs path). */
export async function sendFcm(rawServiceAccount: string | undefined, token: string, alert: FcmAlert, fetchFn: typeof fetch = fetch): Promise<{ status: number; body: Record<string, unknown> }> {
  const sa = parseServiceAccount(rawServiceAccount);
  if (!sa || !rawServiceAccount) return { status: 503, body: { error: "fcm not configured" } };
  let payload: string;
  try { payload = JSON.stringify(fcmMessage(token, alert)); }
  catch { return { status: 400, body: { error: "invalid alert" } }; }
  if (new TextEncoder().encode(payload).length > MAX_BYTES) return { status: 413, body: { error: "payload too large" } };
  try {
    const res = await fetchFn(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${await accessToken(sa, rawServiceAccount, fetchFn)}`, "Content-Type": "application/json" },
      body: payload,
    });
    if (res.ok) return { status: 200, body: { ok: true } };
    if (res.status === 401) cached = null;
    const err = (await res.json().catch(() => null)) as { error?: { status?: string } } | null;
    const gone = fcmTokenIsGone(res.status, err);
    return { status: gone ? 410 : 502, body: { error: err?.error?.status ?? `fcm ${res.status}`, gone } };
  } catch (err) {
    return { status: 502, body: { error: (err as Error).message ?? String(err), gone: false } };
  }
}
