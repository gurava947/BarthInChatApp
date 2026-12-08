# INChat React App

A local two-account messaging and social app built with React, TypeScript, Express, SQLite, Socket.IO, and WebRTC.

## Supabase authentication

Copy `.env.example` to `.env.local` and fill in the Supabase project URL and publishable key. Vite reads the `VITE_` values; the Express server reads `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (or falls back to the Vite names). For a hosted server, configure the non-`VITE_` values in the server's environment settings. These are public client values; never put a Supabase secret/service-role key in a `VITE_` variable or commit `.env.local`.

Sign-in and sign-up use Supabase email/password authentication and require a verified email. Settings supports TOTP authenticator setup; the API and Socket.IO verify Supabase access tokens, and media requests use a short-lived HttpOnly session cookie. The browser only receives the publishable key.

The Postgres schema, row-level access policies, private media bucket, and Realtime publication are in `supabase/migrations/20261203203000_inchat_core.sql`. Review and back up existing Supabase data before applying it in the Supabase SQL Editor. The migration creates an Auth-to-profile trigger but does not move local SQLite records or uploaded files.

### Hosted Supabase chat mode

The local demo remains the default in development. To use the hosted chat path, set `VITE_CHAT_BACKEND=supabase`; production builds select this mode unless explicitly set to `sqlite`.

Hosted mode currently supports verified Supabase accounts, people lookup, connection requests, text messages, message deletion by the sender, chat themes, read markers, chronological history paging, and Supabase Realtime message/typing updates. PostgreSQL is the source of truth; realtime events trigger a fresh ordered read so a disconnect does not lose messages. RLS restricts message rows to participants and sending to accepted connections. Private typing channels are restricted to connected participants. Accounts with a verified TOTP factor must complete MFA before accessing chat rows.

Hosted mode does not yet support calls, media uploads, social feed/story features, or deleting a whole conversation. Those features still depend on the local API and are intentionally unavailable in hosted chat mode. The local SQLite database and uploads are not migrated automatically.

For Vercel, set these build-time environment variables for Preview and Production, then redeploy (Vite puts them into the build):

```text
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your-key
```

`vite.config.ts` also accepts `VITE_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (or `..._PUBLISHABLE_KEY`) and the plain `SUPABASE_URL` / `SUPABASE_ANON_KEY` names, and passes only the URL and key to the browser. The build stops if the key is a secret (service_role) key. On Vercel the app always uses hosted Supabase chat, so `VITE_CHAT_BACKEND` is not needed there. `vercel.json` sets the Vite build, the `dist` output and caching; `.vercelignore` limits a CLI upload to the files the build needs.

In Supabase Auth, enable Email/Password. Add `http://localhost:3001/**`, `http://localhost:3002/**`, and your exact deployed Vercel URL (including any custom domain) to the redirect allow-list; use the deployed site as the production Site URL. Apply the migration before signing in to hosted chat. Never put a Supabase secret/service-role key in a `VITE_` variable. If retaining existing local data is required, migrate it separately before switching users to the hosted app.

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

## Recently added local-demo flows

- After sign-in, open the top-right **More options → Search & Explore** to search the people and latest posts currently returned by the local bootstrap response. Topic chips are derived from loaded captions; recent searches stay in that browser's local storage. This is not a full ranked or paginated Explore service.
- Open **Reels → Posts** to create a text-only thought or image post with a caption. Image posts and profile photos can be zoomed and reframed before saving; image posts also support square, portrait, and landscape crops. Animated GIF uploads keep their original framing. Video creation remains under Reels. Image uploads use the existing local API limit of 25 MB per file.
- **Updates → Text story** publishes a text-only story for 24 hours; it uses the same server-side expiry and deletion behavior as media stories. Viewing a connected user's story records a per-account seen state.

## Build

```bash
npm run build
```
