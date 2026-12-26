# INChat పని జాబితా

## ప్రస్తుత baseline — ఇప్పటికే ఉన్న implementation‌ను కాపాడాలి
- [x] **Own profile page:** top-bar profile/avatar ద్వారా Profile తెరుచుకోవాలి; account display name, email, joined date, connection count, స్వంత posts/reels/24-hour updates counts మరియు logged-in user posts/reels grid చూపాలి; data model‌లో లేని username, bio, follower counts ఊహించరాదు; bottom navigation‌లో ఆరవ item ఉండరాదు.
- [x] **Settings Reels preferences:** Notifications, Appearance, Chat presence controls అలాగే పని చేయాలి; Reels autoplay, Loop Reels per-account local preferences‌గా save అయి active playback‌కు వర్తించాలి.
- [x] **Demo account deletion:** Settings‌లో Delete account ఉండాలి; exact account email confirm చేయాలి; success‌లో selected demo account మరియు dependent records/media మాత్రమే తొలగాలి, active calls/sockets ముగియాలి, surviving accounts refresh కావాలి, local account/preferences clear అయి sign out కావాలి; failure/cancel‌లో account intact ఉండాలి. ఇది password/session లేని local demoలో accidental-deletion guard మాత్రమే, production identity verification కాదు.
- [x] **Local baseline navigation/features:** Chats, Updates, Reels, Calls, Settings navigation, responsive layout, local API/SQLite, media upload మరియు localhost startup ఉండాలి.

## Approved product scope — implementation status
- [ ] **Account lifecycle and authentication:** local demo flow‌ను కాపాడాలి; sign-up/login/logout states, account recovery/verification, active session/device management‌ను data model/provider లేకుండా secure అని చూపరాదు; production auth కోరితే real provider, persistent session security, abuse protection అవసరం.
- [ ] **Feed and posts:** photo/video/carousel support, caption, hashtag/mention, likes, comments/replies, shares, saves/collections, own-post edit/delete, feed ordering/supporting empty/loading/error states అమలుచేయాలి; persisted data లేకుండా fabricated counts చూపరాదు.
- [ ] **Stories:** 24-hour story media/text, sticker interaction, reply/reaction, audience/Close Friends controls, owner archive, Highlights అమలుచేయాలి; expiry మరియు visibility server-side enforce చేయాలి.
- [ ] **Reels:** vertical swipe/feed playback, create/upload, captions/audio metadata, playback preferences, like/comment/share/save/repost, creator/profile navigation, discovery అమలుచేయాలి; unavailable audio licenses/services‌ను simulate చేయరాదు.
- [ ] **Creation/media tools:** accessible camera/file upload, preview/crop/filter/text/sticker composition, drafts, upload progress, validation, captions/alt text మరియు media-size handling అమలుచేయాలి; supported media/limits స్పష్టంగా చూపాలి.
- [ ] **Search and Explore:** people/posts/tags/audio search, relevant results, discovery/topics, recent-search management అమలుచేయాలి; search privacy మరియు index data boundaries పాటించాలి.
- [ ] **Profiles and social graph:** profile identity/media grid, follow/private-account requests, followers/following, mutual connections మరియు block/restrict/mute states అమలుచేయాలి; authoritative counts/state persisted data నుంచే రావాలి.
- [ ] **Direct messages:** one-to-one/group inbox, text/media/feed sharing, reactions/replies/forward, stickers/GIF/polls, requests, inbox organization, read/typing states, unsend, expiring media, Notes అమలుచేయాలి; recipient authorization, expiry మరియు delete semantics server-side enforce చేయాలి.
- [ ] **Audio/video calls and history:** WebRTC call lifecycle/controls, permission-denied/offline/network feedback, missed/answered history, redial/delete/clear actions అమలుచేయాలి; test environments‌లో devices/media లేకుంటే failure state స్పష్టంగా చూపాలి.
- [ ] **Notifications and activity:** in-app activity list, categories, unread/read state, relevant deep links, per-category preferences అమలుచేయాలి; browser notifications permission ఆధారంగానే పనిచేయాలి.
- [ ] **Privacy and safety:** audience/message/comment controls, block/restrict/mute/report/hidden words, login security settings అమలుచేయాలి; identity/age model లేదా moderation service లేనిచోట UI-only guard‌ను పూర్తి protection‌గా పేర్కొనరాదు.
- [ ] **Creator/business tools:** creator/business account mode, persisted content/reach insights, contact/category fields అమలుచేయాలి; నిజమైన analytics లేకపోతే estimates‌ను actual metrics‌గా చూపరాదు.
- [ ] **Live, broadcast channels and community:** channel create/join, announcement/reaction/poll, live interaction లేదా supported equivalent అమలుచేయాలి; persistent live media, moderation, scale/infrastructure లేకుంటే unsupported/provider-required అని వెల్లడించాలి.
- [ ] **Shopping and location:** product catalog/product links, consent-first location sharing, revoke/expiry/audience controls అమలుచేయాలి; checkout, map tiles లేదా external commerce/location provider లేనప్పుడు వాటిని functional checkout/maps‌గా చూపరాదు.
- [ ] **Shared design system and accessibility:** original INChat identity; consistent light/dark tokens, reusable dialogs/menus/inputs, keyboard navigation, semantic labels/focus, reduced motion, mobile/tablet/desktop layout, safe areas మరియు horizontal-overflow-free views అమలుచేయాలి.
- [ ] **Production readiness boundary:** public deployment‌కు ముందు real authentication/session controls, authorization, content reporting/moderation, secure upload/retention, rate limits, privacy controls, migrations/backups, monitoring మరియు provider secrets అవసరం; local demo‌ను production-readyగా ప్రకటించరాదు.

## ఈ దశలో
- [x] **Feature-gap audit:** `src/`, `server.mjs`, SQLite schema, and existing routes పరిశీలించి 15 approved areas‌ను implemented/partial/missingగా గుర్తించాలి; audit 2026-11-29న పూర్తైంది. Existing user data/API contracts‌ను కాపాడుతూ implementation క్రమాన్ని నిర్ణయించాలి.


## Implementation record — 2026-11-29
- [x] **Gap audit:** reviewed 15 feature areas against source and current SQLite/API architecture; identified existing local-demo functionality, missing product areas, and provider/security blockers.
- [x] **Search & Explore initial slice:** add topbar-menu entry (no sixth bottom-nav item); search the currently loaded directory and latest post captions; filter all/people/posts; show topic chips and recent searches; clear local recent-search history; open selected items in the existing post/Reels experience. This remains a bounded local search, not a ranked/paginated recommendation engine.
- [x] **Posts creation initial slice:** Posts view can create a caption-only or image+caption post; image preview, remove-image action, caption counter/max, client 25 MB guard, publish/error state, and empty-state create button; reuses existing upload and SQLite post APIs.
- [x] **Story creation and seen state:** Updates can publish text-only stories (up to 1,000 characters); connected viewers' seen state is saved per account, with server-side 24-hour expiry and owner deletion.
- [x] **Chat history pagination:** bootstrap bounds message history to the latest 100 per conversation; connected chat history can load older messages in cursor-based pages.
- [x] **Feed pagination, posts with several photos, @mentions (2026-12-26, 1.13.0):** older posts load in pages; a post holds up to 10 photos; people named with @username get a notice. Message delete shows at once and can be undone.
- [ ] **Next code increment:** reactions and stickers on stories, photos that can be viewed once, alt text. Do not call the email-only local demo production authentication.
