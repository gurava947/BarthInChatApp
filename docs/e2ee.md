# End-to-end encryption in INChat

Only the people in a chat can read it. The server, the database, the hosting company and the app's owner cannot.
The switch is the server setting `INCHAT_E2EE=1`. It is off by default. A chat that has been encrypted stays encrypted even when the switch goes off again, until somebody in it turns it off.

An item is ticked only after its test passes.

## How it works
- Library: `@matrix-org/matrix-sdk-crypto-wasm` 19.3.1 (OlmMachine), in a Web Worker that is loaded when it is needed. `src/e2ee/engine.ts` is the only file that touches it.
- Every chat is a "room" of the library. A message is one encrypted event; its kind, text, reply, forward mark and file keys are inside it.
- Nobody has to agree to it. A chat turns encrypted by itself when it is opened and everyone in it has keys, before a first message. Keys are made when someone opens INChat, so a chat with a person who has not opened it since encryption came waits for that.
- Encryption can be turned off and on again for one chat, from the lock at its top: by either of two people, and in a group by its owner. It is on until then, and it never turns itself on again after that. Turning it off is a sealed message ("switch") in the chat; everybody sees who did it. The other devices believe that message, not the server: without it, or with an old one said again, they go on sealing and do not show plain messages. A chat keeps its turns as "marks" (`src/e2ee/marks.ts`): the numbers of the messages after which it was encrypted, plain, encrypted again. Messages sealed before stay sealed, with their reactions.
- `server/e2ee.mjs` keeps public keys, passes encrypted device messages on, and remembers which chats are encrypted.
- Reactions, votes, answers to events and pins are one encrypted note for each person and message, so the server does not learn which of these it is.

## Library and foundation
- [x] Library fits, pinned to an exact version, runs in a Web Worker on demand
- [x] Switch off by default; with it off nothing changes
- [x] Database changes only add tables and columns

## Strength rules
- [x] Private keys, recovery keys and decrypted text never reach the server, logs, analytics or crash reports
- [x] No admin, support or debug way to read messages; no copy of a key for the owner
- [x] An encrypted chat stays encrypted until a person in it turns it off (`tests/switch.test.mjs`); the server refuses plain messages; the app never falls back; old apps see "Update INChat"
- [x] Each account's identity signs its devices; nothing is sent to an unsigned device; a new device needs approval or the recovery key
- [x] A contact's changed identity stops sending until it is accepted
- [x] Group keys change on leaving, on device removal, and at least every 100 messages or 7 days
- [x] The recovery key is long, random and made on the device
- [x] The key store is encrypted on the device; signing out wipes keys, messages, drafts and cached media
- [x] Strict Content Security Policy: no inline and no third-party scripts
- [ ] The server keeps only what delivery needs (not fully met, see Limits)

## Phase 1: one-to-one text
- [x] Keys for each signed-in device, tied to `sign_ins` and QR-linked devices; ending a device removes its keys
- [x] Routes to upload, query and claim public keys and to pass on device messages
- [x] Text
- [x] Replies (with the quoted words)
- [x] Edits
- [x] Forwards: opened and sealed again on the sender's device
- [x] Polls and votes
- [x] Events and answers; reminders without the event's name on the server
- [x] Places and live places
- [x] Contacts
- [x] Transcripts of voice messages
- [x] Reactions, pins, 18+ marks
- [x] Shared posts
- [ ] Notifications say only "New message from <name>" (push, service worker, banner in the page) (the push is tested; the banner is not)
- [x] Live events (`data:changed`) carry no text or summary
- [x] Chat search and chat list previews are made on the device
- [ ] Link checks and link previews are not asked of the server (written, no test)
- [x] `supabaseChat.ts` is off when encryption is on

## Phase 2: groups and saved messages
Groups are out of INChat since 1.37.0 (server setting and build setting `INCHAT_GROUPS=1` brings them back, with what was in them). What follows about groups holds when they are on.
- [x] Groups use the library's group sessions
- [x] New members cannot read older messages; a new member must be accepted before anything is sent to them
- [x] Saved Messages

## Phase 3: media, calls, scheduled, away
- [ ] Files, their names and types are sealed before upload; smaller copies and thumbnails are made on the device (sealing is tested, and a sealed photo was seen on both sides; the size of the smaller copies and videos are not checked)
- [x] View-once photos
- [x] Event covers
- [x] Call setup goes through the encrypted channel
- [x] Scheduled messages are stored sealed; changed devices or members ask the sender to send again
- [x] Away messages are labelled "Automatic reply, not end-to-end encrypted"

## Phase 4: recovery and trust
- [x] Encrypted key backup that only the recovery key opens
- [ ] Security code screen for each chat, with QR compare (the codes are tested and the screen was seen; scanning with a camera is not checked)
- [x] Notice when a contact's keys change, as soon as the open chat hears of it
- [x] The lock in the top bar of a chat: open, one tap turns encryption on, or says who has to open INChat first; closed, it opens a small box with the switch and the security code
- [x] One gold mark in each encrypted chat, "End-to-end encryption on": at its start, or where it turned encrypted. The page of the security code says when some messages went without encryption
- [x] "End-to-end encrypted" label only where every message type is covered

## Tests
Node runs the app's own code on whole devices against a real server: `tests/e2ee.test.mjs`, `tests/app.test.mjs`, `tests/app-groups.test.mjs`. There is no browser in them; `tests/browser/look.mjs` opens the screens in one. They also passed on Postgres 16 (`INCHAT_TEST_DATABASE_URL`), except the four that need a file store, which that setup does not have.
- [x] A unique phrase in every message type is not in the database, logs, push payloads or network requests
- [x] Dishonest server: swapped key, hidden device, changed message, replay, plain message in an encrypted chat
- [x] Two accounts with two devices each: send, edit, forward, offline, out of order
- [x] Group join and leave, device removal, sign-out wipe, reinstall with and without the recovery key
- [x] All tests that were there before still pass
- [ ] Typing and scrolling are no slower (measured in a browser at phone size on a computer: 16.7 ms in the middle for both, one frame, and 20 to 21 ms at worst for scrolling; not compared with the version before, nor measured on a phone)
- [x] New text in English and Telugu; CHANGELOG.md
- [ ] Screens looked at in a browser (`tests/browser/look.mjs`). Seen: chat, label, old-messages line, photo, security code, approving a device, recovery key, starting over, changed code, someone new in a group, the sign-out warning, Telugu settings. Not seen: video, calls, view once, scheduled, the message banner

## Limits: what is still not encrypted or not fully met
- While a chat is turned off, the server can read what is sent in it. A dishonest server could keep the news that it was turned on again from the other person for a while; that person's messages would go plain until a sealed message arrives there.
- The server sees who writes to whom and when, sizes, that files are attached, who is in a group and its name, read receipts, typing, and the time set for disappearing messages. "Only what delivery needs" is therefore not fully met.
- INChat is a web app: the server also delivers its code. A server that sent changed code could read chats. The Content Security Policy stops scripts from elsewhere, not from INChat's own server.
- The first contact is trusted until the security codes are compared. Before a chat is encrypted for the first time, the server could say that someone has no keys, and the chat would stay plain, without the label.
- Away messages are written by the server and are plain. They are marked.
- Messages from before encryption, calls' own records (who, when, how long), stories, posts, Reels and profiles are not encrypted by this work.
- A shared post is a post on the server: opening its picture tells the server which one. Choosing a place on the map, and tapping a map open, asks OpenStreetMap.
- The key store is locked with a key that scripts cannot read out, but whoever controls the browser profile can use the app as its owner.
- Messages opened with keys from the backup, or from another device of the same account, are marked "Restored with your keys": their sender cannot be proven again.
- A message that someone else deleted while this device was away stays in its encrypted store until INChat is opened there again; then the device asks the server which of its messages are gone (the newest 500 at every start, all of them once a day).
- Stickers made from photos are kept with the account like a profile photo, not encrypted. What is sent into an encrypted chat is sealed as every file is.
- Someone new in a group sees "Waiting for this message" in place of older messages, although those never open for them.
- Reminders of encrypted events come only while INChat is open.
- `style-src 'unsafe-inline'` and pictures from any https address are still allowed by the Content Security Policy.
