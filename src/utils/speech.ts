// Writing down speech while a voice message is recorded, where the browser can (Chrome, Edge, Safari).
type Result = { isFinal: boolean; 0: { transcript: string } };
type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<Result> }) => void) | null;
  onend: (() => void) | null; onerror: ((event: { error: string }) => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};
type RecognitionMaker = new () => Recognition;
const maker = () => (window as unknown as { SpeechRecognition?: RecognitionMaker; webkitSpeechRecognition?: RecognitionMaker }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: RecognitionMaker }).webkitSpeechRecognition;
export const speechSupported = () => Boolean(maker());

/** Starts listening. `finish` stops and gives the words heard; `pause` and `resume` follow the recording. */
export function listen(lang: string) {
  const Make = maker();
  if (!Make) return null;
  const heard: string[] = [];
  let live: Recognition | null = null;
  let wanted = true;
  let ended: (() => void) | null = null;
  const begin = () => {
    const recognition = new Make();
    recognition.lang = lang;
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal && result[0].transcript.trim()) heard.push(result[0].transcript.trim());
      }
    };
    // Browsers stop after a silence; keep going while the recording does.
    recognition.onend = () => { live = null; if (wanted) begin(); else ended?.(); };
    recognition.onerror = (event) => { if (event.error === "not-allowed" || event.error === "service-not-allowed" || event.error === "audio-capture") wanted = false; };
    live = recognition;
    try { recognition.start(); } catch { live = null; }
  };
  begin();
  return {
    pause: () => { wanted = false; live?.stop(); },
    resume: () => { if (!wanted) { wanted = true; if (!live) begin(); } },
    cancel: () => { wanted = false; live?.abort(); },
    finish: () => new Promise<string>((resolve) => {
      const done = () => resolve(heard.join(" ").replace(/\s+/g, " ").trim().slice(0, 4000));
      wanted = false;
      if (!live) return done();
      const timer = window.setTimeout(done, 1500);
      ended = () => { window.clearTimeout(timer); done(); };
      live.stop();
    }),
  };
}
