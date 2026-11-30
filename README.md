# INChat React App

A local two-account messaging and social app built with React, TypeScript, Express, SQLite, Socket.IO, and WebRTC.

## Run two local apps

```bash
npm install
npm run dev:all
```

The command starts two Vite apps and one shared local API:

- App 1: `http://localhost:3001`
- App 2: `http://localhost:3002`
- Local API and realtime connection: `http://localhost:3005`

Sign in on each app with a different email to create the two local accounts. The same email returns to its existing account. Open **Find people** to send a connection request; the recipient must accept before a chat or call is available. Requests and accepted connections are shared between both apps and persist separately from messages and call history.

Messages, call logs, profiles, connection requests, accepted connections, posts/Reels, updates, notes, chat preferences, and uploaded files persist locally in `data/inchat.sqlite` and `data/uploads/`. **Settings → Clear messages and call history** deletes conversations and calls but intentionally keeps profiles and accepted connections. To start over completely, stop the server and remove the local database and uploads yourself; this deletes local app data.

Voice and video calls use WebRTC peer-to-peer media over the local connection. Both accounts must be online, and each user must allow microphone access (and camera access for video). Calls need a modern browser that supports WebRTC and media devices; audio/video is not relayed through an external service.

The app also supports chat attachments, contacts, polls, events, one-time and consent-based expiring live location, read markers, per-chat themes, emoji selection, and sharing saved posts/reels (including playable video) directly into accepted chats. The Reels feed supports video uploads, likes, comments, reposts, saves, and sharing. Call-history entries provide audio and video call-back options; on touch screens, an edge swipe returns from an open conversation. 24-hour updates/notes, notifications, and dark mode are also available. Uploads are limited to 25 MB per file. Maps and AI-provider features are not configured; location is shown as coordinates and AI controls remain gated.

The deployment secret names shown in the provided screenshot are not currently consumed by this code: TURN settings, metrics, and Redis/Upstash integrations still need an approved provider and implementation. Do not paste secret values into chat or commit them; configure only the required values in the deployment platform's secret/environment settings after those integrations are selected. This project remains a local demo, not production-ready authentication or hosted storage.

To start only one part, use `npm run dev`, `npm run dev:secondary`, or `npm run dev:server`. The SQLite database is created empty on the first run. Desktop notifications require browser permission. The local demo login does not use passwords and is not production authentication. Public deployment requires production-grade authentication, hosting, and provider configuration. Node.js 22.5 or newer is required for the built-in SQLite module.

## Recently added local-demo flows

- After sign-in, open the top-right **More options → Search & Explore** to search the people and latest posts currently returned by the local bootstrap response. Topic chips are derived from loaded captions; recent searches stay in that browser's local storage. This is not a full ranked or paginated Explore service.
- Open **Reels → Posts** to create a text-only thought or image post with a caption. Video creation remains under Reels. Image uploads use the existing local API limit of 25 MB per file.

## Build

```bash
npm run build
```
