# INChat app-wide social UI redesign

## Goal
Restyle the complete INChat interface around the familiar, media-first interaction patterns of a modern social app, inspired by Instagram, while preserving the INChat name, iconography, stored data, and existing feature behavior. Use original INChat branding rather than Instagram logos or wordmarks.

## Implementation approach
- Establish a consistent light/dark visual system: crisp white/light surfaces, near-black text, fine neutral dividers, rounded profile/story media, and a restrained coral–violet accent gradient for social emphasis.
- Rework shared navigation and page chrome so the application feels like one coherent social product across desktop and mobile. Keep touch targets clear, keyboard focus visible, and safe-area insets respected.
- Reframe **Chats** as a polished direct-message inbox, **Updates** as a story/status tray, and **Reels** as an immersive vertical short-video experience. Restyle **Calls** and **Settings** to use the same components, spacing, typography, and interaction states.
- Preserve all current app capabilities and data paths, including connections, messages, calls, uploads, comments, likes, saves, reposts, sharing, notifications, themes, and settings. Do not remove or silently disable existing actions.
- Keep the responsive presentation useful on narrow phones, tablets, and desktop; avoid horizontal overflow and protect fixed navigation from safe-area/device edges.

## Design direction
- **Movement:** contemporary photo-first social publishing UI with a polished mobile-native rhythm.
- **Core principles:** media leads; navigation remains predictable; controls are discoverable; visual density adapts to screen size.
- **Color philosophy:** neutral surfaces keep content prominent; INChat's social accent uses a warm coral-to-violet gradient without reproducing Instagram's logo or branded assets.
- **Layout paradigm:** mobile-first feed with a compact persistent bottom bar; wider screens use a centered feed and stable side/inbox regions where appropriate.
- **Signature elements:** subtle gradient story rings; edge-aligned media actions; clean creator identity rows.
- **Interaction philosophy:** one-tap primary actions, familiar feed gestures, explicit active/disabled states, readable labels, and accessible focus treatment.
- **Animation:** restrained transitions for selection, modal entry, and heart feedback; honor reduced-motion preferences.
- **Typography:** existing Roboto system, with strong compact headings and clear body/metadata hierarchy.
- **Brand essence:** INChat is a warm, direct place to share moments and stay connected; personality: social, clear, welcoming.
- **Brand voice:** concise, friendly labels. Examples: “Share a moment”, “Your conversations, closer”.
- **Wordmark & logo:** retain the existing INChat “IN” mark and wordmark; do not use Instagram's logo or name as app branding.
- **Signature brand color:** coral-violet gradient accent, balanced with neutral surfaces.

## Main project areas
- `src/App.tsx`: app shell, page selection, shared top and bottom navigation.
- `src/components/Layout/`: topbar and persistent navigation.
- `src/components/Chats/`: inbox, chat list, conversation, composer, sheets, and chat themes.
- `src/components/Pages/`: login, updates, reels, calls, and settings page content.
- `src/index.css` and `src/components/Pages/Features.css`: global tokens, responsive layout rules, and feature-specific component styling.
- `src/data/` and `src/services/`: preserve existing data semantics and API behavior; visual work should not change storage contracts.

## Confirmed continuation: self-profile and account controls
- Add a self-profile page reachable from a profile/avatar action in the top bar, without adding a sixth bottom-navigation item. Show the account's actual display name, email, creation date, connection count, post/reel/update counts, and a grid of that user's existing posts and reels. Do not invent follower counts or username/bio fields absent from the data model.
- Preserve existing Settings controls (notifications, appearance, chat presence). Add per-account **Reels autoplay** and **Loop Reels** switches, persist each in localStorage, and apply them to active Reel video playback.
- Add **Delete account** in Settings. Require typing the account's exact email in a clear confirmation dialog before enabling final deletion. The backend must delete only the selected demo account and its dependent rows; terminate its active calls/sockets, notify surviving connected accounts, remove its owned media files, and avoid deleting media owned by surviving users. On success clear local account/preferences and sign out; on cancel/error keep the account intact.
- Existing login is a local demo identity (display name/email, no password/session). The typed-email dialog is an accidental-deletion safeguard, not production-grade identity verification. Keep this limitation explicit; do not present the flow as secure for a public production account system.


## Approved full product scope
The approved scope is a broad Instagram-inspired social application, implemented under original INChat branding. Reuse existing functionality first, retain data/API contracts, and clearly distinguish demo-only behavior from production-ready capabilities. Do not copy Instagram's protected wordmark, logo, proprietary artwork, or exact branded assets.

### Required feature areas
1. Account lifecycle and sign-in: account creation, local sign-in/out, recovery/verification and sessions where supported; retain the current local-demo limitation unless a real identity provider is configured.
2. Feed and posts: photo/video/carousel posts, captions, hashtags/mentions, likes, comments/replies, shares, saves/collections, editing/deletion, and feed views.
3. Stories: 24-hour photo/video/text, interactive stickers, reactions/replies, Close Friends audience, archive and Highlights.
4. Reels: immersive vertical feed, create/upload, playback controls, audio/captions, comments, likes, shares, saves, reposts, creator identity and discovery.
5. Creation tools: upload/camera, crop/filter/text/sticker composition, drafts, preview, accessibility labels/captions, progress and file constraints.
6. Search and Explore: people/content/hashtag/audio lookup, relevant discovery, topics, trends and history.
7. Profiles and social graph: profile identity, media grids, follow/request states, followers/following, mutual connections, block/restrict/mute.
8. Direct messages: individual/group threads, text/media, shareable feed content, reactions/replies/forward, sticker/GIF/poll affordances, requests, inbox categories, read/typing states, unsend, expiring media and Notes.
9. Calls: audio/video, call-state controls, permissions, error handling and persistent history/redial.
10. Activity: notification list, unread indicators, event categories and user preferences.
11. Privacy and safety: audiences, message/comment controls, hidden words, report/block/restrict, login security and age-appropriate controls where an identity/age model exists.
12. Creator/business: professional profiles, insights and business actions only where measurable persisted data supports them.
13. Live/community: broadcast channels and live interactions; clearly mark provider-dependent or unsupported functions rather than simulate them as real.
14. Shopping/location: product discovery/links and consent-first location sharing; do not claim checkout or maps availability without provider setup.
15. Shared design system: original INChat tokens, accessible reusable controls, light/dark mode, responsive phone/tablet/desktop layouts, keyboard/touch states and empty/loading/error feedback.

### Delivery sequence
- Phase A: audit current implementation and data model; protect existing demo capabilities.
- Phase B: complete local core social experience with usable feed/discovery/profile flows, story interactions and privacy controls that can be supported by current backend.
- Phase C: close DM, notifications, account preferences and responsive/accessibility gaps.
- Phase D: add creator metrics and community/commerce/location integrations only where real data/providers and safety controls are available.
- Phase E: configure production-grade authentication, moderation, durable media, privacy/security controls, observability and deployment before any public production claim.

### Architecture and limitations
The codebase is a React 18 + TypeScript + Vite frontend with an Express/Socket.IO server, SQLite persistence and local media uploads. `src/App.tsx` owns navigation and state coordination; `src/components/Pages/` owns full-page features; `src/components/Chats/` owns the inbox and conversations; `src/services/api.ts` maps client requests; `server.mjs` owns persistence and realtime events; `src/types/` defines persisted/client contracts; `src/index.css` and page CSS implement design. Node 22's built-in SQLite is required. The supplied login is a local demo identity and no password/session authentication is present. Maps, external AI providers, payments, ads, commerce checkout and large-scale live-streaming infrastructure are not configured. Preserve this disclosure and do not invent production-grade security or integrations.


## Audit findings and current progress
The source audit covered all 15 approved categories. Implemented foundations include local demo identity, one-to-one connections/chats, media upload, posts/Reels, 24-hour media updates/Notes, WebRTC calls, chat themes, local settings, and consent-based location sharing. Important gaps include no verified login/session authorization, no dedicated Explore/activity center, no group messaging, limited story interactions, unpaginated loaded datasets, and no channel/live-broadcast/business/commerce system. Calls have no configured ICE servers, so network reachability is not production-reliable. Production deployment remains out of scope until identity, access control, durable storage, moderation and provider requirements are resolved.

Initial code increment completed: `ExplorePage` is exposed from the topbar menu (the five-item bottom navigation remains unchanged) and searches current bootstrap people/posts, local recent terms and caption hashtags; selecting a result reuses the existing post/Reels viewer. `ReelsPage` now provides a caption-only or image-caption post composer with local preview, size/type guard, publish/error feedback and a create action in the empty state. Both use current local APIs and SQLite data model; no provider-dependent behavior is simulated. Build currently passes with TypeScript and Vite.

Next priority is to add remaining core features as validated vertical slices, first improving story creation and feed/message data access. Provider-dependent commerce, maps, push notifications, AI media and livestream capabilities stay clearly disclosed until selected and configured.
