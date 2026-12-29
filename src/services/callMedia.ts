// Tells the phone that a call is going on, so that it goes on while another app is open: the phone shows it with its name,
// its own buttons (a headset, the notification) mute it and hang it up, and nothing pauses it like a song.
type Session = {
  setActionHandler: (action: string, handler: (() => void) | null) => void;
  setMicrophoneActive?: (on: boolean) => unknown;
  setCameraActive?: (on: boolean) => unknown;
};
const session = () => ("mediaSession" in navigator ? navigator.mediaSession as MediaSession & Session : null);

type Buttons = { hangUp: () => void; microphone: () => void; camera: (() => void) | null; keepPlaying: () => void; smallWindow: (() => void) | null };

/** Returns what takes it back when the call is over. */
export function showCallToPhone({ name, picture }: { name: string; picture: string }, buttons: Buttons) {
  const media = session();
  if (!media) return () => undefined;
  const actions: Record<string, (() => void) | null> = {
    hangup: buttons.hangUp, togglemicrophone: buttons.microphone, togglecamera: buttons.camera,
    // A call is never paused; the phone asks for it when another app starts to play.
    play: buttons.keepPlaying, pause: buttons.keepPlaying, stop: buttons.keepPlaying,
    // Browsers that know this open the window over other apps by themselves when INChat is left.
    enterpictureinpicture: buttons.smallWindow,
  };
  // Each browser knows only some of these, and refuses the others.
  const set = (action: string, handler: (() => void) | null) => { try { media.setActionHandler(action, handler); } catch { /* not known here */ } };
  try { media.metadata = new MediaMetadata({ title: name, artist: "INChat", artwork: picture ? [{ src: picture }] : [] }); } catch { /* shown without it */ }
  media.playbackState = "playing";
  for (const [action, handler] of Object.entries(actions)) set(action, handler);
  return () => {
    for (const action of Object.keys(actions)) set(action, null);
    media.metadata = null;
    media.playbackState = "none";
  };
}
export function showCallSwitches(microphone: boolean, camera: boolean) {
  const media = session();
  try { void media?.setMicrophoneActive?.(microphone); void media?.setCameraActive?.(camera); } catch { /* not known here */ }
}
