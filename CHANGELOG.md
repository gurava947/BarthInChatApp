# INChat version log

Newest first. Each version number matches the one shown at the bottom of Settings.

## 1.42.0 (2027-01-01)

The admin calls, and is called.

- In a chat that the admin opened, voice and video calls go both ways without a request being accepted. The calls stand in the list of both.
- The ringing screen and the notification say "Admin" at the name.
- Whoever set Calls to "Nobody", put the admin on the list of people who may not call, or blocked the admin is not rung. The hint in Settings, Privacy says that the admin can call.
- An account that is stopped is not rung.
- The admin has no part in calls of other people, and a test holds to that.

## 1.41.0 (2027-01-01)

One account runs INChat.

- The account whose email is in the server setting `INCHAT_ADMIN_EMAIL` has a page of its own, Settings, Admin. The server decides on every request who that is; for everyone else the page and its addresses do not exist. Without the setting there is no admin.
- The page counts people, posts and reels, lists the accounts by name, and shows what was reported. Reports were kept before, but nobody could read them.
- A post or reel that breaks the rules is taken away there, or from its own menu. One of a private account goes only when someone who sees it has reported it.
- An account can be stopped and let in again. It is signed out everywhere, nothing of it is deleted, and its sign-in page says why.
- The admin writes to anyone without a request being accepted. The other person sees the mark "Admin", can answer, delete the chat or block it. Such a chat takes no calls and opens no stories, notes or posts of a private account.
- The admin has no way into the chats of other people. Nothing in the page reads a message, and encrypted ones cannot be read by the server.

## 1.40.0 (2026-12-30)

Lists and pages come up sooner, and chosen chats stand apart.

- Chats that are chosen in the list stand 3 px apart, above and below. They touched each other before.
- The list of chats goes on behind the hanging bottom bar and fades out there. It ended in a hard line above the bar.
- The list draws what fills the screen first and the rest a moment later. A chat opens with its last 24 messages, and up to 80 are made ready above them while nothing moves, so that scrolling up finds them there. Before, 50 were drawn at once and 40 more in the middle of a scroll.
- The tabs of a profile that are not shown are not laid out.
- Whenever anything on the page changed its state, the browser looked at the style of the whole page again. One rule that matched a part of a class name was the cause; it names its classes now, and a test holds to that. Such a change took 6 ms on a computer and takes none now.
- Measured with 71 chats and 420 messages in a browser on a computer, the longest single frame, the middle of two runs: going back to Chats 20.5 to 9.5 ms, a profile 15.6 to 7 ms, scrolling up in a chat 18.2 to 11.9 ms, Settings 10.5 to 6.5 ms. Opening a chat stayed at about 15 ms.

## 1.39.0 (2026-12-30)

Single chats and pages have a lock of their own.

- A chat is locked from its menu, More, Lock chat. Home, Reels, Messages, Search, Profile and Settings are locked in Settings, Privacy and security, Chat and page locks.
- They open with the fingerprint or face of the device, a number of four or six digits, or a password. The number or password works always. One opens all of them, each by itself.
- What is locked is not drawn before it opens. The words of a locked chat stand neither in the list, nor in the search, nor in a notification or the banner at the top, and nobody is told that a message was read while only the lock shows.
- Everything shuts again when INChat is left. Choosing a photo and a call are not leaving. A voice message plays on, and its chat is covered meanwhile.
- After five wrong tries the next one waits, longer each time. Forgotten: sign out from the locked screen and sign in again; that removes the locks. Only a hash of the number or password is kept, on this device.
- The passcode for the whole app works as before.

## 1.38.0 (2026-12-30)

Films, reels and sounds behave like in an app, and nothing on the screen is there to be copied.

- A reel or post sent in a chat shows as a picture with its author. A tap opens it in Reels or Posts and plays it; Back returns to the same place in the chat. One that was deleted says so.
- INChat has its own film player, in chats and in the preview before sending: a tap plays and pauses, two taps on a side skip ten seconds, a line to any moment, the time, sound and full screen. The buttons rest after three seconds and wear the theme's accent. The browser's own player is used nowhere any more.
- When INChat is left, every film stops at once: reels, stories, chats, the create page. Reels and stories go on when it is back. A voice message goes on in the background, with its buttons on the lock screen and in the notification. Only one thing is heard at a time. Calls are not touched.
- A finger draws the place along the wave of a voice message.
- Words, names, icons, the logo, photos and videos are not selected, copied, dragged or saved by the browser, and a long press opens no browser menu. Where a person writes, everything works as before; Copy in the message menu and the copy buttons for codes and links stay.
- The sound button of an incoming call turns the ringing off and on again, as often as wanted. It could be pressed only once.
- The last row of every list stands above the bottom bar, and rows fade out before they reach it. The search box of "Find people" stands on a ground of its own.
- The hanging bottom bar has its edge and shadow without glass too, also during a call. The word "none" in a list of shadows had taken all of them away.

## 1.37.0 (2026-12-30)

Groups are out of INChat for now.

- New group, group chats, group settings, folder invite links and every setting and help text about groups are gone from the app. The + in Chats opens "find people" at once.
- The server makes no groups, takes no messages for them and tells nobody about them. It no longer reads their messages for the chat list either.
- Nothing was deleted. One setting, INCHAT_GROUPS=1 for the build and the server, brings groups back with everything that was in them.
- Saved Messages, which is kept the same way, works as before. An account that is deleted still leaves its hidden groups properly.

## 1.36.0 (2026-12-30)

What goes wrong behind the screens stays there.

- The red bar at the top is gone. A lost connection, a read that failed, a read mark or a live place that did not arrive are not told any more: INChat tries again by itself, after 1, 2, 4 and up to 30 seconds, and at once when the network is back.
- The live connection repairs itself. When the app is looked at again after the screen was off or another app was in front, a lost line is made anew at once, and what was said meanwhile is read. A first try that failed was never repeated before; now it is. While the line is away, an open app still asks for new messages every 15 seconds.
- INChat opened during a break shows its resting picture and opens by itself. Only after twenty seconds without anything does it say, calmly, that it is taking longer, with "Try again".
- A call started while the connection is just coming back waits for it, up to 15 seconds, instead of failing at the first no.
- A live location goes on when one place did not arrive or could not be found for a moment. It ended there before.
- What a person has to know stays, in calm colours instead of red: a message that was not sent, a wrong password or code, a file that is too big, a permission that is missing, something they pressed that did not work. A changed security code keeps its warning. Technical words (Supabase, Realtime, tokens) never reach the screen.

## 1.35.0 (2026-12-30)

The lock at the top of a chat turns encryption on and off.

- An open lock: one tap turns encryption on, without a page in between. The lock closes and the gold mark shows in the chat.
- A closed lock: a tap opens a small box with the switch and the way to the security code. Turning it off is still asked once, because the server can read what is sent from then on.
- Somebody in the chat has not opened INChat with encryption yet: the tap asks for their keys once more, and the box says that it turns on by itself once they open INChat. On a device that is not approved yet, the box leads to approving it.
- In a group that somebody turned off, the owner turns it on again; the others are told so.
- The open lock no longer shows as a cut piece of its name. The icon font had changed in 1.30.0 under its old address, so phones went on with the old one. Its address now comes from what is in it, and a test holds to that.

## 1.34.1 (2026-12-30)

Encryption takes little room in a chat.

- A chat says "End-to-end encryption on" once, in one small gold mark: under its name, or in the place where it turned encrypted. The wide "Messages before this point are not end-to-end encrypted" and the second label are gone. A tap on the mark opens the security code.
- The security code page says when some messages went without encryption, in one small line. A chat that is off shows no mark, only the open lock at the top.
- The switch for encryption is a small gold one with a lock on it, and the whole row turns it. Icon, words and switch stand inside their box: before, they touched its edges.
- The code stands on a plain card with a thin line, without the grey ground and the purple shadow. The two buttons under it fill the row, and the digits stay inside the card on a narrow phone.
- In a group's list of codes the faces are round again.

## 1.34.0 (2026-12-30)

A fingerprint or face in the place of the code on a new phone.

- Settings › Privacy and security › Two-step sign-in › Add this device keeps the phone's fingerprint or face for signing in. It asks for a code of the authenticator app first. On a new phone with the same Google or Apple account, INChat asks for the finger or face after the password, and the code is there beside it.
- It is a passkey (WebAuthn): the phone signs a question that is asked once, for this site and this sign-in only. The fingerprint never leaves the phone. Removing it, or turning two-step sign-in off, ends it, and the other devices are told when one is added.
- Where the code is asked, "Open my authenticator app" leads to Google Authenticator, Microsoft Authenticator or Authy, and "Paste the code" takes the copied digits and signs in. A web page cannot open every Android app by itself: where it cannot, the app's page in the Play Store opens, with an Open button.

## 1.33.0 (2026-12-30)

Admins in groups, with the rights the owner chooses for each.

- The owner of a group makes any number of people admins: Group info, tap the person, Admin. Each admin has rights of their own: change the name, add people, remove people, delete messages of others, change what members may do. An admin makes no admins and does not take out the owner or another admin.
- What members may do: write messages, send photos and files, add people, each for everyone or for admins only. Where only admins write, the writing box says so; where only they send files, the camera, the microphone, stickers and the file part of the attach tray are not offered to the others.
- The server holds to it for every way in: messages, forwards, live places, scheduled messages, answers from a notification and edits.
- When the owner leaves, an admin becomes the owner. Before, it was the first person by name.
- A folder link brings people only into groups where the one who made the link may add people. Before, any member could let people in that way.
- There are no group calls.

## 1.32.0 (2026-12-30)

Encryption for each chat, off and on.

- Every chat is encrypted by itself as before: as soon as everyone in it has opened a new INChat on an approved device, also in the middle of a chat that began without it.
- The lock at the top of a chat now has a switch. Between two people either can turn encryption off or on again; in a group its owner can. It is on until somebody turns it off, and it does not turn itself on again after that.
- Turning it off asks first and says what it means: from then on the server can read what is sent. Everybody in the chat sees who turned it off or on. What was sent before stays encrypted, and what was sent in between stays readable after it is on again.
- A phone believes that a chat was turned off only when it finds the sealed message of the person who did it, never on the server's word alone.
- The line about a changed chat theme is said in Telugu too.

## 1.31.0 (2026-12-30)

Emoji that move, stickers on every device, and a delete that leaves nothing behind.

- Big emoji move, each in its own way: a heart beats, a hand waves, a laugh shakes. A tap plays it once more. One emoji alone is larger than two or three, and a family, a skin tone and a flag count as one.
- 28 new stickers, 14 of them in Telugu.
- Stickers made from photos belong to the account: every device shows the same ones, up to 60. The ones made before move there by themselves from the device they were on.
- Clear chat takes the calls too. Between two people it can clear both sides: everything both of them wrote, their files and their calls leave the server for good.
- Between two people "Also delete for" is there for the other person's messages as well. For those it is off until it is ticked, or until Settings says "Delete for everyone". In a group only the writer deletes for everyone.
- The other side sees the animation the person who deleted chose, and messages deleted together go together.
- What each side has deleted for itself is not kept on the server any more: the message, its files and a shared place go.
- A device that was away asks, when INChat is opened there, which of the encrypted messages it keeps were deleted meanwhile, and forgets them.
- The download page lets more of its wallpaper through.

## 1.30.0 (2026-12-30)

One notification for each message, with answers in it, and screens that open without a stumble.

- A message brings one notification. On a phone it is the phone's own; INChat's own banner shows only where notifications are not allowed. Nothing rings for the chat that is being read.
- The notification has the sender's photo, Reply and Mark as read. Reply sends without opening INChat. In an encrypted chat it shows only who wrote; if INChat is closed, the reply opens it with the words already in it, because only the phone can encrypt them. A button in a notification works for 24 hours, for that one chat, and only while the device is signed in.
- The download page has one of the chat wallpapers behind it, another one each time, bright by day and dark by night.
- Settings has three rows fewer. The call options stand in Close friends and lists. Chat folders are made in Chats: from the menu at the top, from + after the folder tabs, or from Add to folder. The page of drafts is gone; what is typed in a chat and left there is still kept.
- The bar about encryption is gone. A small lock in the top bar says it: closed on an encrypted chat, open on one that is not encrypted yet, with why behind a tap.
- The security code shows who it is between and whether it was checked, and has its full height from the first moment.
- Settings, History and the other pages slid in empty the first time and were filled in on the way, also when their files had been fetched long before. Now they are drawn before they move. Sheets and bars are not blurred while they move; the glass comes back when they rest.

## 1.29.0 (2026-12-30)

One place for History, fewer rows in Settings, and permissions that are asked for inside the app.

- Reels show the sound button alone at the top right. The clock that lay on top of it is gone, from Search too: History opens from Settings.
- Sound that was turned on once is on again for reels the next time INChat is opened. Where the browser gives no sound before the first tap, the reel starts silently, the button says so, and that tap brings the sound. The videos in the feed start silent, as before.
- On a keyboard, volume up turns the sound of a reel on, and the mute key turns it off and on again. Phones do not tell a page about the buttons on their side.
- History is a row among the others in Settings. On a phone it takes the whole screen, with its name in small letters and no arrow: a swipe from the left edge, the phone's Back or Escape leaves it.
- The archive of stories is a part of History, and the button on the profile leads there. The HD part is gone.
- In Saved items the collections stand in a column at the side. A tap shows what is in one, beside it, also when it was saved long ago; they are made and deleted there too.
- Hidden words, Stories archive and Saved collections have no row in Settings any more. Words that were hidden before stay hidden.
- "Deleting messages" is gone from Settings. Its four choices are in Chat settings: the animation under Motion and touch, the others under Other.
- "Allow" in Permissions asks on the spot. INChat put on the home screen from Chrome was taken for the Android app, and every question went to the download page. Contacts are now chosen in the phone's own list; the auto start list opens only from the Android app, and without it the row says so.

## 1.28.0 (2026-12-30)

A History page, a simpler small call, and calls that do not slow the app down.

- History, from the clock in Reels and in Search and from Settings: Watched, Saved items (with their collections), Liked, Most liked, HD, Interested and Not interested. What was watched is kept with the account (the last 2,000) and seen by nobody else; one or all of it can be taken out. It takes the place of the page of saved posts.
- The call screen has one button that makes it small. A small video call shows the picture and nothing else until it is tapped, and stays below the green strip. The words "Playing in picture-in-picture", back to front, are gone.
- A voice call made small is a thin strip at the top with the name, the time, the microphone and the red button. There is no card to drag any more.
- During a call the glass turns solid and the wallpaper stands still. In a recording from a phone the blur kept the screen at about 60 frames a second; without it there were 85.
- "Interested" and "Not interested" go on working after 500 choices: the oldest make room.

## 1.27.0 (2026-12-30)

Calls that stay connected, sound better, and can be made small.

- A video call made small is an upright window from the first ring on. Two fingers make it larger or smaller, one finger moves it, and a tap brings its buttons for three seconds. It shrinks from the whole screen and grows back to it.
- While a call is small, a green strip at the top of every page says how the call stands. A tap on it goes back to the call.
- When the network is lost or changes, both phones look for a new way at once and go on for two minutes (it was one phone, for 45 seconds). A call whose first message was lost on the way is tried again after eight seconds.
- On mobile data a call may go up to 1080p too; how good the signal is decides. "Use less data" was on for everyone on mobile data and held calls at 240p; now it is off until somebody chooses it.
- On a line too weak for the smallest picture, the picture stops and the voice goes on, and the picture comes back by itself. A relay far away does not hold the quality down any more.
- Less noise: a second noise filter (RNNoise) works on the phone itself, and voice calls start at the ear, not on the loudspeaker. The "Noise suppression" switch turns both filters off and on.
- The phone is told about the call, so it goes on while another app is open, and a headset's buttons mute it and hang it up. A headset that is switched off in the middle of a call does not silence it.

## 1.26.1 (2026-12-29)

- Your own profile has no top bar any more. Create, your username, day and night, and the menu lie on the cover, which reaches the top of the page, as on other people's profiles.

## 1.26.0 (2026-12-29)

Faces in chats, calls that can be deleted for both, and deletes that look the same on both sides.

- A chat shows the photo of the person who wrote, on both sides. A tap on a photo opens that person's profile.
- What somebody deletes for everyone turns to dust on the other phone too, in the way that person chose in Settings.
- Audio and video calls can be deleted, in the chat (tap the call) and on the Calls page, for yourself or for both.
- A chat with disappearing messages has a small clock by the name in place of a line of words. A tap on it changes the time.
- End-to-end encryption turns on as soon as a chat is opened, without waiting for a first message or for anyone's yes. Both people need to have opened INChat once.
- Connect, Requested and Accept: the word changes inside the button, and nothing beside it moves.
- From a screen recording: the chat list has no blank band, calls are bubbles, menus are never cut off, and a chat no longer jumps while it is read again.

## 1.25.0 (2026-12-29)

Telugu, sending without a connection, and a faster app.

- The whole app speaks Telugu when the device or Settings asks for it: chats, calls, settings, sign-in, create, reels and every pop-up.
- Files wait on the device until sent. A reload or a lost connection loses nothing, and a file being sent says how much of it has gone.
- INChat opens without a connection with what the device kept. A search without a connection says you are offline.
- Ticks say sent, delivered and read. Calls can reach the relay over TLS on port 5349.
- Fewer restyles and requests: chat screens, the sign-in library and transitions load and move faster.
- Disappearing messages leave an open chat when their time is up, and their files are removed.
- Security: presence and profile news go only to people who share a chat, sign-in limits are counted in the database, stored files are encrypted (AES-256).

## 1.24.0 (2026-12-28)

Voice and video calls.

- The small call window: a tap opens the whole call, a second finger may be put down anywhere to resize it, the corner is easier to grab, and what is in the window grows with it.
- A button switches between the loudspeaker and the normal speaker (or a headset), where the browser can. The last choice is kept. "Mute call audio" is now in the call settings.
- The caller hears it ring. An incoming call has a ringtone of its own, and a button that mutes the ringing without declining.
- Android app 1.7: the phone's own ringtone rings until the call is answered, also while INChat is open. The notice has a Mute button.
- Up to full HD (1080p) on Wi-Fi, when both the line and the phone carry it; 720p on mobile data. The back camera opens in the same quality as the front one.
- A call no longer ends because another tab or device of the same account closed, or because a page missed a few check-ins. A lost connection has 45 seconds to come back.
- Smoother: no blur over the video, and the sound no longer breaks off when the call is made small.

## 1.23.1 (2026-12-28)

Problems found by going through the whole app. No page or feature goes away.

- A block now also covers posts, comments, stories, notes and notifications: neither side sees the other's.
- New: a comment can be deleted by its writer and by the owner of the post.
- Clearing call history clears your own only. The other person keeps theirs.
- A private account's post that is shared into a chat opens only for people its author lets in.
- New: Group info in a group's menu. The owner renames the group, adds people and takes them out. Newcomers see what is written after they join.
- "Clear history" and "read everything" also cover groups. A forwarded message that opens a chat counts as unread.
- A place shared live in a group moves for everyone in it.
- The chat list and Calls show the time of your phone, not of the server.
- Scheduled messages: when Vercel refuses the first kind of wake-up call ("follow", not open to this project), the server asks for the other kind ("pin"). Before, they waited until somebody opened INChat.
- When someone comes online or signs in, open pages read only who is online, not all chats and posts again.
- One account can no longer send hundreds of messages, comments or requests at once. An empty request gets a proper answer.
- Chats, posts, stories, reels and notifications are in Telugu too.
- Tests run on every pull request (.github/workflows/tests.yml).

## 1.23.0 (2026-12-27)

Speed and movement. Pages, names and features stay as they are. Some of it is speed work from 1.22.0, which was taken back; nothing else of that version is in here.

- Less to load at the start: parts of the app (codes, statuses, photos, QR, Telugu words) load when they are used, and unused code and styles are gone.
- Chats open from the device first, and are read once at the start instead of twice.
- Like, comment and connect answer at once. Only the video that shows the most plays. Long lists of saved posts are drawn a few at a time.
- Page swipes and sheets follow the speed of the finger: a short flick is enough, and turning back cancels it.
- Ringing, dialling, the stars wallpaper and the light on a found message move without drawing the screen again.
- New: High contrast in the theme settings. It also follows the phone's own contrast setting.
- New: Settings › Power saving › Speed on this device shows what INChat measured there. The numbers stay on the device.

## 1.19.1 (2026-12-27)

- Opening INChat shows only the logo on a white page, on the web and in the Android app (1.6). The village film is gone.

## 1.19.0 (2026-12-27)

End-to-end encryption, behind the server setting `INCHAT_E2EE=1`. It is off by default, and with it off nothing changes. How it works and what is checked: `docs/e2ee.md`.

- One-to-one chats, groups and Saved Messages are encrypted from the first message after everyone in them has opened this version. Only the people in the chat can read them; INChat's server cannot. Older messages stay as they were, with a line that says so.
- Everything in such a chat is covered: text, replies, edits, forwards, polls, events, places, contacts, shared posts, voice messages with their words, photos, videos, files, view once, reactions, pins, scheduled messages and the setup of calls.
- Notifications of these chats say only who wrote. Search and the chat list read messages on the device.
- A new device is approved from another one by comparing seven pictures, or with the recovery key.
- Settings › Privacy and security › Encrypted chats makes a recovery key. A new password does not bring messages back.
- Each chat has a security code to compare or scan. When a contact's code changes, nothing is sent until you accept it.
- Signing out takes the keys, messages, drafts and kept files off the device, and warns first when there is no recovery key.
- An away message is written by the server, so it is marked "Automatic reply, not end-to-end encrypted".
- For everyone: pages run no inline scripts and no scripts from elsewhere (Content Security Policy).

## 1.18.1 (2026-12-27)

- Smoother: tapping a tab answers at once while its page is still being drawn, and pages slide in without fading.
- Smoother: Explore and profiles draw their photos a screenful at a time, and the Chats tab shows its list before it prepares the chat behind it.
- Smoother: the opening film gives the phone's video decoder back as soon as INChat is open.
- Fixed: swiping to the right to change pages did nothing on the chat list, in Reels and on your own profile.
- Fixed: rows that scroll sideways, such as stories and filters, could catch a finger that was scrolling the page up or down.
- The download page says the right size of the Android app.

## 1.18.0 (2026-12-27)

- Opening INChat: a short film like a page of a school storybook. A village rises with huts, palms, fields and a stream, soldiers walk along the hill, villagers look up, and one shape in the sky turns from a drop into a line, a lens, a camera, a shield and a play button, until ribbons wind around it and it is the logo. The first time in the installed app the story is shown to its end (five seconds). After that the logo moves above the village only until the app is ready. The Android app shows the same film while Chrome starts. Drawn by `tools/opening`.
- Android app 1.2. Fixed: after the recent apps were cleared, tapping INChat showed nothing for many seconds, or for good. It asks Chrome again after 8 seconds, and after 15 seconds opens INChat as a page in Chrome.
- Fixed: Settings › Permissions › Auto start led back to the permission page again and again. It opens the phone's own auto start list now, and then says Done.
- Fixed: "Open INChat" on the permission page could close the app instead of opening INChat.
- The auto start step says to turn on Chrome as well, because INChat opens and gets its messages through it.

## 1.17.0 (2026-12-27)

- The download page (`/get/`) is new, in the colours of INChat, with switches for Telugu or English and for light or dark. It says why Android shows a warning, what the app asks for and what happens to contacts. Once the app is on the phone the page offers to open it instead of downloading again, where the browser can tell.
- Fixed: tapping a notification brought the download page to the front when it was still open in the browser. That page is never used for notifications now, and on phones with the app a notification opens the app and not a browser tab.
- Fixed: with the download page in front, a new message made no notification.
- Settings › Permissions shows notifications, auto start, contacts, location and storage in one place, with the state of each.
- Find people from my contacts reads the whole address book in the Android app (1.1, `ContactsActivity`), after asking. The contacts are compared and not kept; who was found is kept (`contact_matches`), so that both are suggested to each other. It can be removed in Settings › Permissions. The rules Find me by phone number and by email still decide who can be found.
- Contacts asks for a phone number when the profile has none, and lists people you may know.
- Invite friends sends a link to the download page with the sender's username; whoever installs INChat sees that profile first.

## 1.16.0 (2026-12-27)

- An Android app: `/get/` downloads it (`public/inchat.apk`), and phones with Android are offered it on a card and in Settings. It opens INChat full screen through Chrome, and shows its notifications itself: messages ring with INChat's own tone and pop up on the screen, calls use the phone's ringtone (`android/`, `NoticeService`).
- The app's first page asks for what phones want before a closed app may ring: notifications, no battery limit, auto start. Settings › Notifications opens it again, also to change the tone.
- Mute everything for 1 hour, 8 hours, 1 day or until it is turned on (`notifications.pausedUntil`). Calls still ring.
- The message that slides in at the top has the look of INChat: a larger face, two lines of text, the time it has left, and it can be pushed away.
- The app is built by GitHub (`.github/workflows/android.yml`) and signed outside it. `public/.well-known/assetlinks.json` names the key.

## 1.15.0 (2026-12-27)

- INChat asks once, on a card at the top, whether this device may show notifications. Until now they stayed off unless someone found the switch in Settings, so messages came in silence. "Not now" asks again after a week.
- A message that comes while another page of INChat is open shows at the top with the sender and the words; a tap opens the chat.
- The message sound is two clear notes, louder than before. It also plays on phones that kept the page silent: every touch makes sure sound is allowed.
- With INChat closed or in the background, the phone plays its own notification sound. Message sound off in Settings makes those notifications silent too (`silent`).
- Fixed: on Android, a notification made by the page itself failed. It goes through the service worker now.
- Starting a live location sends a notification like any other message. Notifications of a chat go away once it is read.

## 1.14.0 (2026-12-27)

- Schedule a message: hold Send, or tap the clock beside it, and choose the day and time on wheels. "1 scheduled message" stands above the writing box; a tap on it shows what waits, to send now, move or delete. The server sends it, so INChat can be closed (`scheduled_messages`, `/api/scheduled`).
- On Vercel a delayed message of Vercel Queues wakes `api/scheduled-send.mjs` at that time. If that fails, the next page that checks in sends it. A claim on each message keeps it from going out twice.
- View-once photos: the "1" button while looking over photos. The other person opens the photo one time, with a pass that works for a minute; the chat never holds its address or caption, it cannot be forwarded, and the file is deleted once everyone has opened it (`media_files.view_once`, `once_views`).
- Fixed: the Connect button showed a dot and pushed its ring out of the button. The ring turns in the middle now.
- Fixed: faces in "Add audio" were stretched into ovals.
- Create: templates fill the page in a grid and are not shown twice, the camera tools stand on dark circles, the chosen mode is marked, and the camera says that it is starting.

## 1.13.3 (2026-12-26)

- Fixed: reels, videos and voice messages waited up to 20 seconds after a page with many videos (Search, a profile). Every video of the grid held a line to the server, and since 1.12.0 all of them were read from the bucket, which gives a browser six. Now a grid reads two at a time, each only until its first picture, and lets go when it leaves the screen.
- Videos up to 4 MB come through INChat's own server again, as before 1.12.0.

## 1.13.2 (2026-12-26)

- Fixed the rest of the same fault: the wrong answer for a file was also marked to be kept for a year, so the browser itself held on to it after the service worker let go. The app's files have a new folder (`/app/`), are checked with the server, and are never marked for a year again. The service worker keeps them on the phone as before.
- The repair at the start asks the server for every file again. If INChat still does not open, the screen says which file it was and what came for it.

## 1.13.1 (2026-12-26)

- Fixed: INChat could stop opening on a phone after a new version. A file of another version was answered with the page itself, and the service worker kept that page under the name of a script. Missing files now answer 404, a page is never kept as a script, and what was kept wrongly is thrown away.
- When a file cannot be loaded at the start, the page clears what it kept and opens once more by itself. After that, or after 15 seconds, it shows "Try again" in place of a white screen.
- A phone that still runs an older version goes to the new one when it opens a page that the old version no longer has.

## 1.13.0 (2026-12-26)

- The feed goes on: older posts and reels come in pages of 40 on the way down, and a profile shows all posts of its person. A post from a notice, a link or a list opens even when it is an old one.
- Home draws six posts at first and more on the way down. Before, a hundred were drawn each time it opened.
- A post can have up to 10 photos to swipe through (`post_media`). They share one shape, and each has its own crop.
- @username and #tag in posts and comments can be tapped. Typing @ shows people to choose from. Someone who is named gets a notice (`post_mentions`), under Comments in the notification settings.

## 1.12.0 (2026-12-26)

- Several photos in one message fill one shape without gaps, and nothing moves while they load.
- Photos come in the size they are shown in: about a sixth of the bytes in a chat. The whole photo loads when it is opened.
- Three photos of one message go up at the same time. A photo or video that was sent from this phone is shown from it, not loaded back.
- On a server without ffmpeg (Vercel) the phone that sends a video also makes its 480p and 240p copies and its picture, after the upload. So the quality follows the network there too.
- Fixed: on Vercel a video that stopped to load was started again as the same big file, and every video was loaded again after five minutes. Copies are asked for only where they exist.
- A video that plays comes straight from the bucket. The bucket is no longer asked before each part, and parts that were loaded once are used again.
- No bright scroll bar at the edge of a chat on phones.
- Pushing to main also deploys to AWS when the three secrets are there; without them that step is skipped.

## 1.11.0 (2026-12-26)

- Deleting shows its animation and nothing else. The ring with 100% is gone from messages, chats, stories, notes, posts, reels, themes, profiles and captions. The item leaves at once and the server is told behind the scenes; if the server refuses, it comes back with one short line.
- The ring is for reels and story videos on their way up only. One ring runs from start to finish (filter, shrinking, upload, saving), never falls back, and 100% means the reel is there.
- Photos, files and voice messages on their way have a band of light over them and a small cross, not a ring. A sent message rises out of the writing box with the same movement that makes room for it.
- Chats draw only the messages near the screen, and a message is drawn again only when it changes itself. Typing no longer draws the whole app. Older messages load as the top gets near, and stay when a new one arrives.
- A new message fetches the last 20 messages of each chat, not 100.
- Follows, reactions, pins, edits, captions and shared reels show at the tap. The share sheet closes at once and sends to everyone chosen at the same time.
- Reels hold three videos at most, the one on the screen and its neighbours. Grids show still pictures in place of videos.
- Video quality follows the measured speed, the phone and data saving: 240p, 480p or 720p. A video that keeps stopping goes on in a lighter copy from the same moment. On slow networks a video is shrunk to 480p before it goes up. The copies are made by the AWS server.
- Calls look at the connection every two seconds and move between six steps of quality. Sound comes first, and can repair lost packets. A short gap in the network no longer ends a call: a new path is looked for during 25 seconds.
- The small call window follows the finger with no redrawing, grows and shrinks between two fingers up to the width of the screen, and glides to the nearer side.
- Day and night change as one fade. Nothing on the page changes colour by itself meanwhile.
- Pop-ups are one short sentence, two lines at most, and show a cross when something did not work.
- Movements use only what the graphics chip does by itself, so they run at the rate of the screen (90, 120, 165 Hz) where the browser allows it. A phone that falls behind gets a page without blur and soft shadows.
- A setting opens at its top, and going back returns to the same place in the list.
- `npm test`: 14 tests, also run before a deploy to AWS.

## 1.10.2 (2026-12-17)

- Videos from a phone upload faster. A video of 6 MB or more is shrunk to 720p on the phone before it goes up: a 30 second clip from a phone camera drops from about 45 MB to about 10 MB. When the phone cannot shrink a video, the original goes up as before.
- The progress ring on an upload says "Preparing video" while the video is shrunk, then "Uploading" with a percentage.
- Big files can go to storage in parts, several at a time. After a lost connection, a second try of the same file sends only the parts that are missing. This turns on when the storage allows it; until then a file goes up in one piece, as before.
- Settings > My account > Personal channel: a name (40 characters) and a link for your channel, blog or page. Your profile shows them as one row that opens inside INChat. People who cannot see your bio do not see it.
- Settings > My account > Chat automation: an away message that INChat sends for you, always, in daily hours or in a period you choose. It works when no INChat page is open. Each person who writes gets one reply in 24 hours, and a reply never starts another reply.

## 1.10.1 (2026-12-17)

- A photo or video can be marked 18+ from its message menu (the sender only). Everyone else sees it blurred under a cover until they tap it. The switch "Show 18+ content" in Chat settings shows such files at once.
- Power saving has 13 parts in 4 folding groups, each group with a count: stickers, GIFs, messages, chat backgrounds, delete effects, particles, hidden media shimmer, screens, smooth transitions, glass, liquid glass, autoplay videos and animations in calls. Round videos in chats and videos in the feed follow the Autoplay videos part.
- Chat folders have an emoji, shown on the folder tab and in the list. The switch "Show folder tags" puts the folder names on each chat row, up to 2 and a +N.
- Data and storage > Storage usage: a ring with one arc for each kind of file this device keeps (photos, stickers and emoji, profile photos, voice messages, videos, other files, app files) and a Clear cache button that shows the size and keeps the page itself. Storage by chat lists the files of each chat under Chats, Media and Files, with a Clear button per chat. The server names the chat, story or profile of each cached file and only answers for files the person may see (`POST /api/storage/places`).
- Data and storage > Remove from the cache: Private chats, Groups and Posts and stories keep files for Never, 2 days, 1 week, 1 month or 3 months (the defaults are Never, 1 month and 2 days). The rules run when a choice changes and a few seconds after INChat opens. They are kept on this device, not on the account.
- Data and storage > Data usage: tabs All, Mobile, Wi-Fi and Roaming, a ring and rows by kind of data, bytes sent and received, Reset statistics and the switch "I am roaming" (a browser cannot tell roaming). The counts come from the browser's resource timings, from request bodies and from reports of the service worker.
- Data and storage > Auto-download media: three groups, mobile data, Wi-Fi and roaming. Each sets a size limit for photos, videos, and files with voice messages: Off, 1, 5, 20, 100 MB or any size. A "now" tag marks the network in use. A file over the limit waits behind a tap. "Reset auto-download settings" asks first. Roaming is a switch on this device because a browser cannot detect it.
- Save to gallery has switches for Private chats and Groups: a received photo or video downloads once to the device when it is opened.
- Privacy > Auto-delete messages: Off, 24 hours, 7 days or 90 days. A new chat starts with that timer on both sides when the chat request is accepted.

## 1.10.0 (2026-12-17)

- The first screen opens much faster on the AWS site. Sign-in to the chat list took 11.8 s and takes 2.7 s. Opening INChat again took 15.0 s and takes 1.2 s. Measured with the database 94 ms away, as the AWS server in Sydney is from Neon in Singapore.
- Why it was slow: the server asked the database one question at a time, about 40 for the first screen, and every other request waited behind each answer. The whole account is now read in 3 rounds (`/api/bootstrap` 6.0 s to 0.39 s). A profile page, the notifications, settings, devices, sign-in and opening a photo take 2 to 6 questions, not 7 to 20.
- Scrolling up in a long chat loads 100 older messages in 1.2 s. It took 39.6 s, and the whole server stood still meanwhile.
- The health, devices, settings, calls-relay and notification requests wait until the first screen shows. A change in chats or calls reloads only chats and calls. A change in posts, stories or notes reloads only the feed side. Anything unclear still reloads everything.
- A slow or busy sign-in service no longer shows "session invalid" to someone with a good sign-in. The server asks Supabase again once, then answers 503 with Retry-After. Only a token that Supabase refuses gets 401.
- Every API answer carries a Server-Timing header with the database time and the number of statements. `INCHAT_DB_TRACE=1` prints each statement.
- Chat settings > Chat wallpaper has a Design tile. Choose a pattern or plain colour over 1 to 4 colours, watch the chat change, Reset, or Turn the colours.
- My account > Profile look > All colours and icons has 16 colours (8 are gradients), the avatar ring takes the colour, and one icon or a pack of four can sit on the profile. Chat settings > Name colour > More colours and icons has 21 colours (7 are two-tone), a preview, and reply icon packs.
- Themes: a theme of your own takes a Day, Dim, Night or Pale base look. A sample chat sits under the themes grid. Built-in themes have Edit colours (saved as a copy) and Share theme. Normal asks before it resets, and Chat settings has a Reset chat settings row.
- The switch "Open external links within the app" opens links in a sheet. The server reads the site's headers first (`GET /api/link-check`, 30 a minute per person). Private addresses, redirects into them and sites that forbid framing open in a new tab instead.

## 1.9.0 (2026-12-16)

- My QR code has 42 colours in a palette (Colour button). The pick tints the whole page, with a fade of a quarter of a second, and the code is drawn in a darker shade of it so every camera can read it on the white card. Pastel picks get dark writing.
- Up to six emoji can fly behind the QR page (Emoji button): choose from 20 ready ones or search by name, see them in a tray, tap one to remove it. They fall behind the card across the whole page. A single emoji saved by an earlier version is kept as the first. Moving stickers switched off in Power saving still stops them.
- Saving or sharing the QR picture shows a toast ("Saved. The QR picture is in your downloads.").
- Settings no longer lose a change when INChat is closed or reloaded within half a second of it. The change is also kept on the device until the account has it, it goes out the moment the page is hidden or closed, and a settings copy from the server that is older than the change made here no longer replaces it.

## 1.8.5 (2026-12-16)

- Microsoft and phone-number sign-in are hidden on the sign-in and create-account pages. Their code stays. To show one again, change `false` to `true` for `showMicrosoftLogin` or `showPhoneLogin` in `src/services/auth.ts`, or build with `VITE_SHOW_MICROSOFT_LOGIN=1` or `VITE_SHOW_PHONE_LOGIN=1`. Google, email and the QR sign-in from a phone are unchanged.
- The cards under "Complete your profile" have a cross. It closes that card, and the whole box goes when every card is closed or finished. A finished card shows a green tick. Settings › My account › Show setup tips brings the closed cards back.
- The language switch on the sign-in page can be read at night. The chosen button was white on white; the other one is also darker by day now.
- A message you drag stays at its place, faded, until you drop it or cancel the drag.
- Hold an emoji that shows a hand or a person (right-click on a computer) to choose one of six skin tones. INChat remembers the tone for that emoji. The tone names are in Telugu, and Help has two new answers.

## 1.8.4 (2026-12-16)

- A photo, reel or video no longer fails now and then with "INChat could not do that right now" when the storage had closed a connection the server was about to reuse. The server now repeats that one request on a new connection. Seen on the AWS server while it waited for the database.

## 1.8.3 (2026-12-16)

- Photos, reels and other sends on the AWS server no longer fail now and then with a 502. Node closed idle connections after 5 seconds while Caddy reuses them for 2 minutes, and a POST that arrived on one of them was dropped. Node now keeps them open for 125 seconds.
- The Vercel site stores files in the same S3 bucket as the AWS site, because the Vercel Blob transfer limit is used up. Set S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY in the Vercel project.

## 1.8.2 (2026-12-15)

- Phone sign-up works: phone accounts get a profile row without an email.
- A server failure during sign-up shows "Your account could not be made right now" in place of "No internet connection".

## 1.8.1 (15 December 2026)

### Added
- Sign up and sign in with a phone number. The sign-in page has a Phone choice beside Email, with the country code (+91 first). INChat texts a six-digit code, typed into the same six boxes used for two-step codes, and Send again waits 30 seconds. The Supabase project needs the Phone provider and an SMS provider switched on. Until then the page says phone sign-in is not ready and email, Google and Microsoft keep working.

### Changed
- The phone number goes on the profile when the account is made. The privacy rules for the number stay as they were: Find me by phone number and who sees the number.
- A phone account is kept under an internal address ending in phone.invalid. People never see it, and search by email never finds it. Settings shows the number, and leaves out the password card and two-step sign-in for these accounts.
- A text that the SMS provider could not send is reported as that, not as a lost connection.

## 1.8.0 (15 December 2026)

### Added
- Files can live in a private S3 bucket (AWS S3, or Cloudflare R2 and other S3 services) instead of Vercel Blob. Set S3_BUCKET, S3_REGION (or S3_ENDPOINT), S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY. Files that are only in Vercel Blob keep opening. Without these settings nothing changes.
- A kit to run INChat on one AWS server: Dockerfile, docker-compose.yml (the app, Postgres, Valkey, coturn and Caddy for HTTPS), a GitHub Actions deploy that starts by hand, a nightly backup script, and two guides in docs/ (DEPLOY-AWS.md in Telugu, ARCHITECTURE-AWS.md).
- Calls can use a relay of your own: GET /api/turn gives passwords that expire when TURN_HOST and TURN_SECRET are set. Without them calls use the same servers as before.
- server/queue.mjs, a message queue with one in-process version, for Redis Streams or Kafka later. No route uses it yet.

### Changed
- /api/health says "media":"s3" when files are in a bucket.

## 1.7.0 (14 December 2026)

### Added
- GIF search in the emoji and sticker panel, with trending GIFs, a More button and a "Powered by GIPHY" credit. The server needs a GIPHY_KEY. The key stays on the server and never reaches the browser. Without a key the online GIF part is hidden and your own GIFs stay as they were.

### Fixed
- Chat settings › Vibration now covers every buzz in the app. Eleven buzzes (swipe to reply, voice recording, Reels, the code scanner, the passcode pad, pull to refresh and others) ignored it.
- The swipe buttons on the chat list say "Mark read" and "Add to folder", as the sample in Settings does.

## 1.6.0 (14 December 2026)

### Added
- Up to three accounts on one device. Settings lists them with Add account, and one tap switches without a password.
- Telugu for INChat's own words (Settings › Language), and a Help page (Settings › Help) with questions in both languages and a button that copies the app details.
- Voice messages are written down as text while you record, in Chrome and Edge. The words travel with the voice message.
- Settings › Data and storage › Keep photos and voice messages: none, 100 MB, 500 MB, 1 GB or 5 GB on this device. The oldest go first when it is full.
- Chat folders can be shared by a link. People who open it choose which of its groups to join. Single chats are never shared.
- Search › Find people from my contacts, on phones that let a page pick contacts. Privacy › Find me by phone number sets who can be found this way.
- Files up to 100 MB can be sent.

### Changed
- The card with a spinner that showed while something uploaded, deleted or saved is gone. A small ring with its percentage takes its place. It sits in the middle of the screen, or in the middle of the video the wait is about.
- The ring shows the bytes that arrived for an upload and counts "2 of 5" when several chats or messages are deleted. Other waits climb to 90% and jump to 100% when they finish.
- The ring wears the theme colour and the Glass style. It stays still when Power saving is on or Screens and dialogs is switched off.

## 1.5.0 (12 December 2026)

### Added
- Each chat keeps its own unsent text. The chat list shows it as a Draft, and Settings › Drafts deletes one or all.
- Settings › Calls › Use less data: never, on mobile data, or always. Calls then send smaller video and ask the other side to send less.
- Ring for calls in Settings › Devices now works: a device switched off does not ring and gets no call notification.
- Settings › Stickers and emoji: large emoji, moving stickers, double tap reaction, recent emoji and your own stickers.
- INChat shows in the phone's Share menu once installed. Shared photos, files and text go to the chat you choose.
- Four app icon shortcuts: New message, Search people, New post and Calls.
- Your name colour is seen by others, in group chats and in quotes of your messages.
- My account › Profile look: profile background colour, a reply icon behind quotes of your messages, birthday and phone number. Birthday and phone follow your privacy rules.

## 1.4.1 (11 December 2026)

- Call buttons show only icons. The name of a button still shows when the mouse rests on it, and screen readers still read it.

## 1.4.0 (11 December 2026)

### Added
- Voice and video calls wear the chat's theme and wallpaper, and the Normal, Glass or Liquid Glass style chosen in Settings.
- Soft rings in the theme's colour while a call is dialing.

## 1.3.0 (11 December 2026)

### Added
- Delete effects drawn from the message's own picture: dust, glass, paper and bubble. They follow the screen's speed.
- Screens slide in and out on phones, and messages glide when one arrives or leaves.
- Power saving options: choose what may move, and start by itself on low battery.
- A storage ring in Data and storage, a button that clears files kept on the device, and separate switches for photos and videos.
- Send photos in HD by default.
- A wheel to choose what swiping a chat does, with a live example.
- My QR code opens your profile. It has six colours, flying emojis, a scanner, and it can be shared or saved as a picture.
- Chat folders can hold all people, all groups or unread chats, keep single chats out, and have an icon and a colour.

### Fixed
- The time no longer covers the "Load photo" button.
- Taps and swipes work while a screen is still sliding.
- Effects become lighter by themselves on a slow phone.

## 1.2.0 (11 December 2026)

### Added
- Chat themes cover the whole chat: header, wallpaper, bubbles, message box, menus and dialogs.
- Moving backgrounds that change colour when a message is sent.
- Wallpaper gallery with scenes, patterns, gradients, your own photo or your own colour, plus Blur and Motion.
- Your own theme from a colour picker or a hex code, which you can share with a code.
- Drag a message onto a chat to forward it, onto the message box to reply, or onto the bin to delete it. Several messages move together.
- Drag pinned chats and folder tabs into a new order, or drag a chat into a folder.
- Swipe a message right to reply or left to forward. Slide down the circles to choose several.
- Pinch or double tap to zoom a photo, pull it down to close.
- Choose the double-tap reaction. Hold a chat's photo to preview the chat.
- Password card in Settings with the current and the new password. Accounts made with Google or Microsoft can add one.

### Fixed
- A new password signs out every other device at once.
- Google and Microsoft sign-in open the account that already has the same email.
- No outline or coloured square when something is clicked, tapped or focused. The Tab key still shows a ring.
- White corners around photos and at the bottom of the theme dialog.
- About 950 unused or overridden style settings removed. The style sheets are 10% smaller.

## 1.1.0 (11 December 2026)

- Other people's email addresses are never sent to the app. Only the @username is shown.
- One look for dialogs, buttons, inputs and switches, with glass styles.
- Simpler login page, ready for Google and Microsoft sign-in.
- Two-step setup in four steps, device list with remote sign-out, and sign-in with a QR code.
- Passcode lock, and privacy rules checked on the server.
- People search with a connect button, mutual friends and a QR scanner.

## 1.0.0 (10 December 2026)

- First version: chats, groups, calls, posts, reels, stories, themes and push notifications.
