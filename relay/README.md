# Codync relay

Cloudflare Worker that holds the APNs key and the Firebase service account, and forwards pushes for codync-host.
The phone exchanges its APNs (or, on Android, FCM) token for an AES-GCM **ticket** (`POST /register`);
hosts only ever see tickets (`POST /push`). A ticket is a bearer capability: anyone holding it can ask this Worker to push
to its device. Only the Worker can decrypt the raw APNs token. Do not log tickets.

## Deploy

```bash
npm install
npx wrangler secret put APNS_TEAM_ID       # Apple Developer team ID
npx wrangler secret put APNS_KEY_ID        # an APNs Auth Key (Keys → Apple Push Notifications service),
                                           # not an App Store Connect API key — both are AuthKey_*.p8
npx wrangler secret put APNS_SIGNING_KEY   # contents of the .p8 file
openssl rand -base64 32 | npx wrangler secret put TICKET_KEY
npx wrangler secret put FCM_SERVICE_ACCOUNT   # Android only: the whole service-account JSON from
                                              # Firebase console > Project settings > Service accounts > Generate new private key
npm run deploy
```

It deploys as `codync-relay`. The iOS app points at `SharedStore.relayURL` in `CodyncKit`.
Rotating `TICKET_KEY` invalidates every ticket; phones re-register on launch.
Without `FCM_SERVICE_ACCOUNT`, `/register` still works for Android but an Android push returns `503 {"error":"fcm not configured"}`.

## Android register body

```json
POST /register
{ "platform": "android", "token": "<FCM registration token>", "kind": "alert" }
```

The token is 100 to 4096 characters of `[A-Za-z0-9_:-]`. `kind: "liveactivity"` is rejected (400): Android has no Live Activity.
The ticket comes back like an iPhone ticket, and the host sends it to `/push-batch` unchanged. For an Android ticket the Worker turns the request into a
data-only, high-priority FCM message (`title`, `body`, `threadId`, `category` and every `data` value as strings) that the app decrypts in a background task.
A dead token answers `410 {"gone":true}`, any other FCM failure `502`.

## Test

```bash
npm test        # ticket seal/open round trip, `mutableContent` → `mutable-content: 1`, FCM message/JWT/send (injected fetch, no network)
npm run typecheck
```

## Notifications and Live Activities

See the [notification design](../docs/design/push-and-live-activity.md) for event
copy, encrypted content, ActivityKit payloads, configuration and device acceptance.
The Worker handles alerts and updates/ends for activities started on the phone.
Dynamic Island shares the ActivityKit update stream. This Worker does not start
activities remotely or refresh Home Screen widgets.
