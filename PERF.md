# INChat performance

Phase 1 ran on branch `perf/full-optimization`, base `668ccac` (1.24.0). Phases 2 to 5 run on `perf/full-optimization-2`, base `2fe997d` (release/1.25).

| Phase | State |
|---|---|
| 1 Audit and baseline | done |
| 2 Remove unused code | done |
| 3 Speed | done |
| 4 Animation | done |
| 5 Verify | not started |

## How the baseline was measured

- Production build of `668ccac`, served by `server.mjs` on localhost. No network delay.
- Headless Chrome 159 with Playwright and DevTools Protocol. Phone 390x844 at 2x, touch, Android user agent.
- 6x CPU throttle for targets, no throttle for work per frame. Medians of 3 runs, 5 for the keyboard.
- "First time" values are single samples, except chat open (5).
- Test data: 30 chats, one with 305 messages, 30 posts, 20 reels (6 s, 720x1280, 1.2 MB).
- E2EE off (`INCHAT_E2EE` unset). Rate limits and server video copies off.
- Host: i5-11400H. Busy 27% median, 52% at the 90th percentile, 96% in the chat menu sample. Compare Phase 5 with this base on the same host, back to back.
- FPS is measured only while the screen moves, one trace per gesture.
- Scripts: `D:/BarthApp-perf-work` (`measure.cjs`, `fps.cjs`, `attribute.cjs`, `leak.cjs`). Outside the repo.
- The test data and accounts were deleted after Phase 1. Rebuild them with `servers.cjs` (auth and app server), `seed.cjs <dir>` (data), `stills.cjs <dir>` (reel pictures), `bump.cjs` (marks chats read) and `explore2.cjs` (saves the test session).

**Not measured:** a real phone, a real network, a software keyboard (the viewport was resized from 844 to 520 px), 120 Hz (headless draws at 60 Hz), E2EE on.

## Baseline

### Movement, 6x throttle. Goal: 55+ FPS, no task over 50 ms

| Action | FPS | Longest task |
|---|---|---|
| Chat scroll, 305 messages | 54.5 | 62 ms |
| Feed scroll | 50 | 71 ms |
| Reel swipe | 50.5 | 81 ms |
| Page swipe | 52 | 71 ms (Home to Reels), 210 ms (Search to Profile) |
| Comments sheet open | 48 | 46 ms (243 ms the first time) |
| Attach tray open | not measured | 113 ms |
| Chat open slide | 30.5 | 294 ms first, 125 ms again |

### Work per frame, no throttle. Goal: under 8 ms

| Action | 95th percentile | Worst frame |
|---|---|---|
| Chat scroll | 3.9 ms | 10.6 ms |
| Feed scroll | 6.3 ms | 18.9 ms |
| Reel swipe | 3.3 ms | 15.6 ms |
| Page swipe, Home to Reels | 13.1 ms | 20.1 ms |
| Comments sheet, attach tray, chat menu | 2.2, 7, 6.6 ms | 7.2, 7.7, 6.6 ms |
| Chat open | 15.4 ms | 55 ms (longest task) |

### Tap to visible response, 6x throttle. Goal: under 100 ms

Time runs until the result is on screen. For tabs, the first repaint after the tap came after 64 to 392 ms.

| Action | Time | First time |
|---|---|---|
| Send text, 55 / 305 messages | 180 / 240 ms | |
| Incoming text on screen, 55 / 305 messages | 323 / 404 ms | |
| Open chat | 140 ms | 148 ms |
| Back to the list | 302 ms | |
| Comments sheet | 126 ms | 443 ms |
| Attach tray | 181 ms | 231 ms |
| Chat options menu | 70 ms | 102 ms |
| Like | 104 ms (81 to 213) | |
| Tab to Reels | 250 ms | 782 ms |
| Tab to Chats | 391 ms | 2008 ms (1171 ms task) |
| Tab to Search | 616 ms | 353 ms |
| Tab to Profile | 406 ms | 1092 ms |
| Tab to Home | 247 ms | 215 ms |

### Typing, keyboard and idle, 6x throttle

| Measure | Value |
|---|---|
| Main thread per key, 55 / 305 messages | 62 / 105 ms |
| Keyboard open on the 305-message chat | 401 ms task, 375 ms of it layout |
| Keyboard close | 413 ms task, 388 ms of it layout |
| Idle Home, with / without the moving logo | 287 / 11 ms busy per second |
| Idle Chats, with / without the moving logo | 333 / 15 ms busy per second |

### First load. Goal: initial JS 30% smaller

| Measure | Signed in | Signed out |
|---|---|---|
| JS files before the first screen | 21 | 21 |
| JS raw / gzip | 820 / 257 KB | 822 / 258 KB |
| CSS raw / gzip (one file) | 347 / 67 KB | 347 / 67 KB |
| First screen / first paint | 1389 / 692 ms | 1164 / 756 ms |
| Longest task | 172 ms | 243 ms |

- Goal for Phase 3: 180 KB gzip of JS or less before the first screen.
- Within 6 s the signed-in app fetches 49 JS files (1232 KB raw, 394 KB gzip).
- Biggest first-load chunks, raw / gzip: `index` 357 / 114 KB, `supabase` 220 / 56 KB, `react-dom` 133 / 42 KB, `api` 36 / 12 KB, `prefs` 28 / 12 KB.

### Memory, 3 rounds of 10 chats and 20 reels. Goal: stable

| After forced GC | Start | Round 1 | Round 2 | Round 3 |
|---|---|---|---|---|
| JS heap | 4.9 MB | 6.9 MB | 7.1 MB | 7.3 MB |
| DOM nodes | 1384 | 1412 | 1412 | 1412 |
| Event listeners | 448 | 448 | 448 | 448 |

Stable after round 1. Playwright `waitForSelector` handles keep old pages alive and fake a leak. The scripts use `locator.waitFor`.

### Requests per action

- One sent text: 10 requests (1 send, 3 mark-read, 3 notification reads, 3 chat refetches of 60 KB).
- One incoming text: 2 chat refetches of 60 KB.

## Top causes of lag, ranked by measured cost

The order weighs each cost against how often it happens. Costs are 6x throttle. Lines come from DevTools traces, CPU profiles and invalidation tracking. Trace milliseconds are inflated by the tracing, so only the costs below are quoted.

| # | Cause | Where | Measured cost |
|---|---|---|---|
| 1 | Bar heights are read, then written to a CSS variable, so the whole list or chat is restyled again. Chat open does 5 restyles of 460 to 650 elements. | `utils/useBars.ts:20-23` (`ChatSidebar.tsx:415`, `ConversationPanel.tsx:180`), `ConversationPanel.tsx:184` | First Chats tab: 1171 ms task (includes the first layout), 2008 ms to show. Chat open: 294 ms task, 30.5 FPS slide (`utils/screens.ts:15` holds the old screen). Back: 302 ms |
| 2 | The logo SVG animates without end and redraws the screen. | `public/brand/mark.svg`, `components/Brand/Logo.tsx:3` (`HomePage.tsx:53`, `ChatSidebar.tsx:448`, `App.tsx:2133`) | Idle: 287 ms (Home) and 333 ms (Chats) busy per second, against 11 and 15 without it |
| 3 | Every tab switch destroys the page and builds the next one. Search and Profile also decode videos for tiles. | `App.tsx:2190` (`key={screenKey}`), `components/Social/VideoStill.tsx:25` | Content after 247 to 616 ms. First Profile: 1092 ms |
| 4 | A height media query flips when the keyboard opens. Chrome invalidates fonts and lays out every message again. Crossing 700 px alone triggers it. With the 3 height queries removed in a test, layout fell from 340-460 ms to 6-10 ms. | `theme/login.css:111` (700 px), `theme/secure.css:173` (640 px) | Keyboard open: 401 ms task. Close: 413 ms |
| 5 | A sent text shows only after the server answers and the chats are read again. | `App.tsx:1379`, `App.tsx:1385` | 180 ms (55 messages), 240 ms (305) on localhost |
| 6 | Each key re-renders the conversation panel, which rebuilds the props of every row. The box is also measured per key. | `ConversationPanel.tsx:146`, `:914`, `:251` | 62 ms (55 messages) and 105 ms (305) per key |
| 7 | The chat screen, sheets, calls and the Supabase client load before the first screen. | `App.tsx:6`, `:12`, `:63`, `services/supabase.ts:1`. Idle preload `App.tsx:38-43` | 257 KB gzip JS, first screen 1389 ms |
| 8 | Each message triggers repeated chat refetches and mark-read calls. | `App.tsx:770`, `App.tsx:1123` | 10 requests per send, 2 x 60 KB per incoming text |
| 9 | Reels force layout on open and on every scroll event. | `components/Pages/ReelsPage.tsx:311`, `:317` | Swipe: 81 ms longest task, 50.5 FPS |
| 10 | The dialog focus trap forces layout when a sheet opens. It is the largest app function in the comments trace. | `App.tsx:345` | Comments: 126 ms, 443 ms the first time |

Smaller: the feed scroll handler reads `scrollTop` per event (`components/Pages/HomePage.tsx:41`, feed 71 ms task). The first touch creates an `AudioContext` inside the tap (`utils/prefs.ts:506`).

Server side: bootstrap is 125 KB (15 KB gzip), 40 ms median on SQLite. No query change is needed for the causes above.

## Needs the owner's yes (Phases 2 to 4)

**New packages.** None needed to start. `package.json` has no animation library and no list virtualization library.
- List virtualization (for example `@tanstack/react-virtual`): ask only if CSS `content-visibility` misses the targets on chat, feed, comments and search.
- Animation library: not needed. CSS and the Web Animations API (`utils/screens.ts:27`) cover Phase 4.
- Smaller sign-in library: replacing `@supabase/supabase-js` with `@supabase/auth-js` changes `package.json`. It applies only if production does not use Supabase chat mode. Loading the current library later needs no approval.

**Database schema changes.** None for the causes above.

**Visible design changes.**
1. Logo: `public/brand/mark.svg`, `logo.svg`, `logo-night.svg` animate without end. Stopping it, or playing it once, changes what people see.
2. Delete effect: Phase 4 asks for a fade. People now pick dust, slide, shatter, crumple, pop or none (`utils/prefs.ts:155`). Keep the choices unless told otherwise.

**Already done.** Encryption and decryption run in a Web Worker (`src/e2ee/worker.ts`). The flag `INCHAT_E2EE` is off by default.

**No approval needed, Phase 4.** 10 CSS rules animate width, height or top: `features.css:47,53,571,660`, `social.css:483`, `theme/kit.css:105`, `login.css:13`, `settings.css:128`, `share.css:164`, `surface.css:46`.

## Phase 2: unused code

Proof tools are outside the repo, in `D:/BarthApp-perf-work/tools`:
- `graph.cjs` follows every static `import`, dynamic `import()`, `new URL(..., import.meta.url)` (the Web Worker) and CSS `@import` from `src/main.tsx`.
- `deadexports.cjs` lists exports that no file in `src`, `tests`, `server`, `api` or `scripts` names.
- `deadcss.cjs` lists CSS selectors whose class is written by no `.ts`, `.tsx`, `.js`, `.mjs` or `.html` file.

Removed:
- `src/components/Pages/index.ts`: a barrel file that nothing imported. Every page loads through its own `import()` in `App.tsx`.
- Types `WallpaperThemeOption` (`data/chatThemes.ts`) and `MediaLimit` (`utils/mediaCache.ts`): named by no file.
- 9 copies of `initials()` and 2 copies of `clock()`: now one each in `utils/initials.ts`. `Social/context.tsx` still exports `initialsOf` as the same function.

Checked and kept:
- Packages: all 16 dependencies and 8 dev dependencies are imported by `src`, `server`, `api`, `tests` or a script. `fake-indexeddb` is used by `tests/helpers/page-host.mjs`, `concurrently` by `npm run dev:all`.
- CSS: 0 dead selectors. The 87 selectors that name no class literally (`.is-pdf`, `.moves-wave`, `.crop-box .is-tl` and others) get their class from a template such as `` `is-${kind}` ``. No `@keyframes` is unused.
- `console.error` in `AppErrorBoundary.tsx` and `main.tsx`, `console.warn` in `services/api.ts:288`: these report failures, so they stay. No `console.log` is left in `src`.
- `public/manus-routes.json`: no file names it. A host may read it by its name, so it stays.

## Phase 3: speed

Each change names the cause it answers (numbers from the table of causes above). Phase 5 measures them.

| Cause | Change | Where |
|---|---|---|
| 1 | A bar height is written to its CSS variable only when it is new. The resize callback runs only when a height changed. | `utils/useBars.ts` |
| 2 | The logo animations play once (`1 forwards` in place of `infinite`). Service worker cache `inchat-shell-v16`, so phones fetch the new files. | `public/brand/*.svg`, `public/service-worker.js` |
| 4 | The 3 rules that depend on screen height moved to `theme/short.css`, a small sheet of their own in the same layer. `--keyboard` and `has-keyboard` are written only when they change. | `theme/short.css`, `main.tsx`, `utils/keyboard.ts` |
| 5, 8 | Text already went through the outbox and showed at once. After a send the chats are read again only if the live copy has not come within 1.5 s. A chat with nothing unread is not marked read again. The live note about this device's own read changes the count here and reads nothing. Read notes no longer reload notifications. | `App.tsx`, `utils/outbox.ts` |
| 6 | The message rows are kept in `useMemo`, so a key press does not rebuild 50 to 300 rows. The writing box measures itself without first shrinking when the text only grew. | `Chats/ConversationPanel.tsx` |
| 7 | The chat screens (`ChatsPage`, `NewMessageModal`, about 137 KB raw) load on first visit and at idle. Signed out, the sign-in library loads at idle after the sign-in page, because no session can exist. | `App.tsx` |
| 9 | Reels: an `IntersectionObserver` picks the playing reel, in place of a scroll handler that read `scrollTop` and `clientHeight` per event. Only the next reel loads ahead (`preload="none"` for the one before). A reel pauses while the tab is hidden and goes on after. | `Pages/ReelsPage.tsx` |
| 10 | The dialog focus trap focuses with `preventScroll`, so opening a sheet does not lay out the page. | `App.tsx` |
| small | The first touch asks for the `AudioContext` 250 ms later, outside the tap. | `utils/prefs.ts` |
| images | A feed photo carries the width and height its sender measured, so its space is kept before it loads. | `Social/PostCard.tsx` |

Kept as they were:
- Chat, feed and reels lists were already windowed: 50 chat rows at first and more near the top, 8 posts at a time, a video only for the reel on screen and its neighbours. No list package was added.
- Encryption stays in `src/e2ee/worker.ts`. No change touches it.
- Signed in, the sign-in library still loads before the first screen: the session and the two-step check (`startMfaChallenge`) need it before the account is read. Changing that order changes security checks, so it stays.
- Listeners, timers and sockets: every `addEventListener` and `setInterval` in `components`, `hooks` and `App.tsx` has its remove or clear.

## Phase 4: animation

- One motion file: `src/theme/motion.css` (CSS: `--motion-fast` 150 ms, `--motion` 220 ms, `--motion-slow` 300 ms, `--ease`, `--ease-out`, `--glide`, `--spring`) and `src/utils/motion.ts` (the same for scripts, with `move()` and `growFrom()`). `screens.ts` and `dust.ts` take their time and easing from it. No animation library: CSS and the Web Animations API.
- `prefers-reduced-motion`: `polish.css` already stops every animation and transition; `mayMove()` (used by `motion.ts`, `screens.ts`, `dust.ts`) is false then too.
- Only transform and opacity: the 9 transitions of width, height or top are now `transform` or `scale`: recording levels and voice waves (`scaleY`), switch press (`scale`), camera shutter (`scale`), storage meter and poll bars (`scaleX`), desktop rail highlight (`translateY`). The sign-in logo no longer animates its height.
- 150 to 300 ms: sheets slide and pop in 300 ms (was 420 ms), chat open and close slide in 300 ms (was 340 ms), the bars above in 150 to 300 ms.
- Received message: a soft fade with an 8 px rise, 220 ms (was a 24 px jump with a scale).
- Press feedback: anything that can be pressed dims to 72% at once on touch (`:where(...):active`, lowest layer, so the app's own press styles still win).
- Photo: it grows out of the tapped thumbnail into the viewer (`growFrom`, 300 ms), in place of a pop.
- Logo: plays once (Phase 3).

Already there and kept: the page follows the finger (`App.tsx` page swipe); sheets drag down to close (`Dialogs.tsx`); a sent text shows at once from the outbox with its rise; deleted rows play the effect chosen in Settings (dust, slide, shatter, crumple, pop or none, `utils/prefs.ts:155`) and the rows around glide into the gap with transforms (`dust.ts glide`); no spinner on send, receive or delete (a small clock shows only after 0.7 s).

Not changed:
- The chat open and back slide is a View Transition. It cannot be stopped halfway; a swipe that starts during it waits for its 300 ms. Making it follow the finger needs the chat and the list both drawn during the move, which is a new layout for phones.
- The reel progress line still grows from 2 to 4 px in height on press. A scale would stretch the round knob into an oval.

## Checklist

`B` marks an item with a baseline number above. Phase 5 tests every box.

### App shell
- [ ] B First load, signed in
- [ ] B First load, signed out
- [ ] B Bottom bar: Home, Reels, Chats, Search, Profile
- [ ] B Page swipe between pages
- [ ] Back button and browser history
- [ ] Splash screen to first screen
- [ ] Notification permission card
- [ ] B Screens left idle (logo animation)
- [ ] B Memory after 10 chats and 20 reels

### Sign-in and security
- [ ] Sign in (email and password)
- [ ] Sign up
- [ ] Phone number code
- [ ] Google and Microsoft sign-in
- [ ] Forgot password, reset, recovery
- [ ] Two-step code, trust this device, lost phone
- [ ] QR sign-in from another device
- [ ] Passcode lock screen
- [ ] Recovery key, approve this device

### Home
- [ ] B Feed scroll
- [ ] Stories row and story viewer (reply, react)
- [ ] Notes
- [ ] B Like
- [ ] Double-tap like, save, share, post menu, feed video
- [ ] B Comments sheet
- [ ] Share and Send to sheets
- [ ] Notifications page
- [ ] Posts page
- [ ] Discover people

### Reels
- [ ] B Open Reels
- [ ] B Swipe to next and previous reel
- [ ] Pause, mute, double-tap like
- [ ] Like, comment, share, save, follow

### Chats list
- [ ] List scroll
- [ ] Search chats
- [ ] Notes row, message requests
- [ ] Folders, folder swipe and folder menu
- [ ] Row swipe, long press, peek
- [ ] New contact, New group, New message
- [ ] Contacts page
- [ ] Archive, Saved Messages

### Chat screen
- [ ] B Open chat (first and repeat)
- [ ] B Back to the list
- [ ] B Scroll a 300-message history
- [ ] Load older messages
- [ ] B Send text
- [ ] B Receive text
- [ ] B Typing
- [ ] B Keyboard open and close (emulated)
- [ ] B Chat options menu (mute, add to list, export, send contact, disappearing)
- [ ] B Attach tray
- [ ] Gallery, camera, location, contact, document, audio, poll, event
- [ ] Media review and photo editor
- [ ] Emoji and sticker panel
- [ ] Voice record and playback
- [ ] Photo viewer, video, view-once photo
- [ ] Delete for me, delete for everyone
- [ ] React, reply, swipe to reply, forward, copy, edit, pin, report
- [ ] Select several, schedule a message
- [ ] Search in chat
- [ ] Chat theme sheet
- [ ] Group info, add people, poll votes
- [ ] Media, links and documents
- [ ] Security code

### Calls
- [ ] Calls page
- [ ] Incoming call
- [ ] Outgoing call
- [ ] Connected call (mute, speaker, video, add people)
- [ ] Minimised call

### Search
- [ ] B Open Search
- [ ] Grid scroll
- [ ] Search input and results
- [ ] Open a post or reel from the grid

### Profile
- [ ] B Open Profile
- [ ] Grid tabs, highlights
- [ ] Edit profile
- [ ] Share profile, My QR code
- [ ] Followers and following
- [ ] Day and night toggle

### Create
- [ ] Post, story, reel, templates
- [ ] Add audio
- [ ] Upload with progress ring

### Settings
- [ ] Settings list
- [ ] Account
- [ ] Notifications
- [ ] Permissions
- [ ] Privacy and encryption
- [ ] Two-step sign-in
- [ ] Passcode
- [ ] Blocked users
- [ ] Data
- [ ] Power saving
- [ ] Storage
- [ ] Data usage
- [ ] Auto-download
- [ ] Appearance: themes, wallpaper, theme studio, colours
- [ ] Deleting messages
- [ ] Lists
- [ ] Hidden words
- [ ] Story archive
- [ ] Collections
- [ ] Folders
- [ ] Devices: link a device, QR scanner
- [ ] Calls
- [ ] Drafts
- [ ] Stickers
- [ ] Language
- [ ] Help

### Other sheets
- [ ] Folder invite, shared-into (Android share), theme offer
- [ ] New sign-in notice, link a device
- [ ] New poll, new event, send location
- [ ] Save to, new collection, add to folder, add to list
- [ ] Delete account, keyboard shortcuts
