# InChat - Real-Time Messaging App

A messaging app with chats, groups, media, voice notes, stories, and voice and video calls.

**[Open the live app](https://barth-in-chat-app.vercel.app/)** | [More projects by Guravaiah Kukka](https://guravaportfolio.vercel.app/)

- One-to-one and group chats, media sharing, stories, and voice and video calls over WebRTC.
- An Express.js API on PostgreSQL with private media storage and live updates through Supabase Realtime.
- Two-step sign-in and a list of signed-in devices.

**Built with:** React.js, TypeScript, Node.js, Express.js, PostgreSQL, Supabase, WebRTC, Socket.IO

A local two-account messaging and social app built with React, TypeScript, Express, SQLite, Socket.IO, and WebRTC.

## Supabase authentication

Copy `.env.example` to `.env.local` and fill in the Supabase project URL and publishable key. Vite reads the `VITE_` values; the Express server reads `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (or falls back to the Vite names). For a hosted server, configure the non-`VITE_` values in the server's environment settings. These are public client values; never put a Supabase secret/service-role key in a `VITE_` variable or commit `.env.local`.

Sign-in and sign-up use Supabase email/password authentication and require a verified email. Settings supports TOTP authenticator setup; the API and Socket.IO verify Supabase access tokens, and media requests use a short-lived HttpOnly session cookie. The browser only receives the publishable key.

The Postgres schema, row-level access policies, private media bucket, and Realtime publication are in `supabase/migrations/20261203203000_inchat_core.sql`. Review and back up existing Supabase data before applying it in the Supabase SQL Editor. The migration creates an Auth-to-profile trigger but does not move local SQLite records or uploaded files.

## Deploying on Vercel (all features)

On Vercel the same Express server (`server.mjs`) runs as one function, `api/index.mjs`, for every `/api` request, and Vercel serves the built web app. A function keeps no files, memory or open sockets between requests, so the server switches three things when `VERCEL` is set (or `INCHAT_HOSTED=1` locally):

| Local server | On Vercel |
| --- | --- |
| SQLite file in `data/` | Postgres (Neon), schema `inchat` (`inchat_preview` for Preview deployments). `server/pg.mjs` translates the SQLite queries. |
| Uploads in `data/uploads` | Private Vercel Blob store. Files over 4 MB go from the browser straight to Blob and are checked by `/api/media/complete`; files can be up to 100 MB; downloads over 4 MB use a signed link that expires within the hour. |
| Socket.IO | The server publishes through Supabase Realtime broadcast, on a secret topic per account. The page sends typing and call events to `/api/realtime/events` and reports in every 20 seconds. Calls and online state are stored in the database. |

Environment variables for the Vercel project (Production and Preview):

```text
NEXT_PUBLIC_SUPABASE_URL               public; also built into the web app
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY   public; also built into the web app
DATABASE_URL, DATABASE_URL_UNPOOLED    added by connecting the Neon database (the server uses the unpooled one)
BLOB_STORE_ID, BLOB_WEBHOOK_PUBLIC_KEY added by connecting the private Blob store (the function signs in with Vercel OIDC)
INCHAT_REALTIME_SECRET                 random secret; each account's private broadcast topic is derived from it
INCHAT_ADMIN_EMAIL                     optional; the account that signs in with this email runs the app (Settings, Admin). It never gets into other people's chats
INCHAT_HEALTH_TOKEN                    random secret; /api/health with header x-health-token also tests Blob and Realtime
GIPHY_KEY                              optional; a GIPHY API key turns on GIF search in the chat's GIF tab. It stays on the server (/api/gifs); without it the GIF tab holds only GIFs from the device
```

`vite.config.ts` also accepts the `VITE_` and plain `SUPABASE_` names, passes only the URL and key to the browser, and stops the build if the key is a secret (service_role) key. `vercel.json` sets the build, the `sin1` region (next to the database and Blob store), the `/api` rewrite and caching. `.vercelignore` limits a CLI upload to the files the build and the function need, so `data/` and `.env` files are never uploaded.

After a deploy, `curl https://<your-domain>/api/health` should answer `{"status":"ok","live":"broadcast","uploads":"direct","database":true}`.

In Supabase Auth, enable Email/Password. Add `http://localhost:3001/**`, `http://localhost:3002/**` and the deployed URL (and any custom domain) to the redirect allow-list, and use the deployed site as the Site URL. For real users, set up custom SMTP in Supabase: the built-in email sender allows only a few sign-up and reset emails per hour. Calls connect directly between browsers; on some mobile networks that needs a TURN server, which is not set up yet.

### Supabase-only chat mode (optional)

`VITE_CHAT_BACKEND=supabase` builds an older mode that reads and writes Supabase tables directly, without the Node API (`supabase/migrations/20261203203000_inchat_core.sql`). It has text chats, connection requests, themes and read markers only: no calls, media, feed or stories. Every other build, including Vercel, uses the full API.

## Run two local apps

```bash
npm install
npm run dev:all
```

The command starts two Vite apps and one shared local API:

- App 1: `http://localhost:3001`
- App 2: `http://localhost:3002`
- Local API and realtime connection: `http://localhost:3005`

Sign in on each app with a different verified Supabase email. The local API creates or reuses its app profile for that authenticated address. Open **Find people** to send a connection request; the recipient must accept before a chat or call is available. Requests and accepted connections are shared between both apps and persist separately from messages and call history.

Messages, call logs, profiles, connection requests, accepted connections, posts/Reels, updates, notes, chat preferences, and uploaded files persist locally in `data/inchat.sqlite` and `data/uploads/`. **Settings → Clear my message and call history** hides history from the signed-in account while retaining copies visible to other participants; it keeps profiles and accepted connections. To start over completely, stop the server and remove the local database and uploads yourself; this deletes local app data.

Voice and video calls use WebRTC peer-to-peer media over the local connection. Both accounts must be online, and each user must allow microphone access (and camera access for video). Calls need a modern browser that supports WebRTC and media devices; audio/video is not relayed through an external service.

The app also supports chat attachments, contacts, polls, events, one-time and consent-based expiring live location, read markers, per-chat themes, emoji selection, and sharing saved posts/reels (including playable video) directly into accepted chats. The Reels feed supports video uploads, likes, comments, reposts, saves, and sharing. Call-history entries provide audio and video call-back options; on touch screens, an edge swipe returns from an open conversation. 24-hour updates/notes, notifications, and dark mode are also available. Uploads are limited to 25 MB per file. Maps and AI-provider features are not configured; location is shown as coordinates and AI controls remain gated.

The web app includes an installable PWA manifest and a service worker that caches the app shell and static build assets after they are visited. Chat, calls, uploads, and account data still require the local API to be online; the service worker deliberately does not cache API or Socket.IO responses.
Chat bootstrap loads at most the latest 100 visible messages per conversation; use **Load older messages** at the top of a chat to page through earlier history.

The deployment secret names shown in the provided screenshot are not currently consumed by this code: TURN settings, metrics, and Redis/Upstash integrations still need an approved provider and implementation. Do not paste secret values into chat or commit them; configure only the required values in the deployment platform's secret/environment settings after those integrations are selected. This project remains a local demo, not production-ready authentication or hosted storage.

To start only one part, use `npm run dev`, `npm run dev:secondary`, or `npm run dev:server`. The SQLite database is created empty on the first run. Desktop notifications require browser permission. Public deployment still requires a persistent production data backend and provider configuration. Node.js 22.5 or newer is required for the built-in SQLite module.

## Files in an S3 bucket

By default files go to a folder (local) or Vercel Blob (hosted). Set these names, on the server only, and new files go to a private S3 bucket instead. Files that are only in the old store keep opening, and deleting a file removes it from both.

- `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`
- `S3_REGION` for AWS S3, such as `ap-south-1`
- `S3_ENDPOINT` only for another S3 service, such as Cloudflare R2 (`https://<account>.r2.cloudflarestorage.com`). With it, `S3_REGION` can stay empty.

The bucket stays private. Browsers upload big files straight to it with a link that lasts 15 minutes, and read them through links that expire, so the bucket needs this CORS rule (AWS: bucket > Permissions > Cross-origin resource sharing; Cloudflare: bucket > Settings > CORS policy). Add your own address to `AllowedOrigins`, and `http://localhost:3001` to try it on this computer:

```json
[
  {
    "AllowedOrigins": ["https://barth-in-chat-app.vercel.app", "http://localhost:5173"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["Content-Type", "x-amz-server-side-encryption"],
    "ExposeHeaders": [],
    "MaxAgeSeconds": 3000
  }
]
```

`/api/health` shows `"media":"s3"` when the bucket is in use. To run all of INChat on one AWS server, see `docs/DEPLOY-AWS.md` (Telugu) and `docs/ARCHITECTURE-AWS.md`.

## Recently added local-demo flows

- After sign-in, open the top-right **More options → Search & Explore** to search the people and latest posts currently returned by the local bootstrap response. Topic chips are derived from loaded captions; recent searches stay in that browser's local storage. This is not a full ranked or paginated Explore service.
- Open **Reels → Posts** to create a text-only thought or image post with a caption. Image posts and profile photos can be zoomed and reframed before saving; image posts also support square, portrait, and landscape crops. Animated GIF uploads keep their original framing. Video creation remains under Reels. Image uploads use the existing local API limit of 25 MB per file.
- **Updates → Text story** publishes a text-only story for 24 hours; it uses the same server-side expiry and deletion behavior as media stories. Viewing a connected user's story records a per-account seen state.

## Tests

`npm test` runs in a few seconds: the parts that only calculate (`tests/unit.test.ts`) and the real server on an empty database with a stand-in for Supabase sign-in (`tests/server.test.mjs`). With `TEST_DATABASE_URL=postgres://...` the server tests run on Postgres, the way the hosted server does. The video test needs ffmpeg and is skipped without it.

## Smaller copies of photos and videos

Photos: the app asks for the width it shows (`?w=160` for a face, `480` for a tile, `1080` for one photo in a chat), and the server makes that copy once with sharp and keeps it in the store (`server/photos.mjs`). The whole photo is loaded when it is opened. This works on Vercel and on AWS. `/api/health?photos=1` shows `"photos":true` when the server can make them.

Videos: 480p and 240p copies and one still picture, asked for with `?h=480`, `240` and `0`. The app only asks for copies that exist (`copies` of a file). Who makes them:

- A server with ffmpeg (the AWS image) makes them itself, 720p too, for older videos as well (`server/renditions.mjs`). `INCHAT_RENDITIONS=off` turns it off.
- On Vercel (`"copies":"device"` in `/api/health`) the phone that sent the video makes them after the upload, a few seconds later, behind the scenes (`src/services/lighterCopies.ts`). Videos from before keep only their original.

A video that plays is loaded straight from the bucket through a link that the browser may use again for 50 minutes.

## Build

```bash
npm run build
```
