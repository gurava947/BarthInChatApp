// The noise filter of a call: fans, traffic and a room full of people are taken out of the microphone before it is sent
// (RNNoise, on this device; nothing goes to a server for it). It runs on top of the browser's own noise suppression.
// The call never depends on it: it starts with the plain microphone, and goes back to it whenever the filter cannot keep up.
import workletUrl from "@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url";
import wasmUrl from "@sapphi-red/web-noise-suppressor/rnnoise.wasm?url";
import simdUrl from "@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url";

export type QuietMic = {
  /** The microphone without the noise. */
  track: MediaStreamTrack;
  /** Another microphone was opened (a headset, the other speaker). */
  use: (mic: MediaStreamTrack) => void;
  readonly running: boolean;
  stop: () => void;
};

/** iPhones clean the microphone themselves, and stop a page's own sound work when the screen goes off. */
export const canFilter = () => typeof AudioWorkletNode !== "undefined" && typeof AudioContext !== "undefined" && !/iphone|ipad|ipod/i.test(navigator.userAgent);

/** `onChange`: it started or stopped running. `onTrouble`: this phone is too slow for it, which would be heard as gaps. */
export async function openQuietMic(mic: MediaStreamTrack, onChange: () => void, onTrouble: () => void): Promise<QuietMic> {
  // RNNoise knows this one rate only.
  const context = new AudioContext({ sampleRate: 48_000, latencyHint: "interactive" });
  try {
    const { RnnoiseWorkletNode, loadRnnoise } = await import("@sapphi-red/web-noise-suppressor");
    const [wasmBinary] = await Promise.all([loadRnnoise({ url: wasmUrl, simdUrl }), context.audioWorklet.addModule(workletUrl)]);
    const filter = new RnnoiseWorkletNode(context, { maxChannels: 1, wasmBinary });
    const out = new MediaStreamAudioDestinationNode(context, { channelCount: 1 });
    filter.connect(out);
    let source: MediaStreamAudioSourceNode | null = null;
    const use = (next: MediaStreamTrack) => {
      const before = source;
      source = context.createMediaStreamSource(new MediaStream([next]));
      source.connect(filter);
      before?.disconnect();
    };
    use(mic);
    if (context.state === "suspended") await context.resume();
    const [track] = out.stream.getAudioTracks();
    if ("contentHint" in track) track.contentHint = "speech";
    context.onstatechange = onChange;
    // The sound clock falls behind the real one when the phone cannot keep up.
    let heard = context.currentTime, at = performance.now();
    const watch = window.setInterval(() => {
      const sound = context.currentTime - heard, real = (performance.now() - at) / 1000;
      heard = context.currentTime; at = performance.now();
      if (context.state === "running" && !document.hidden && real > 1 && sound < real * 0.95) onTrouble();
    }, 3000);
    return {
      track,
      use,
      get running() { return context.state === "running"; },
      stop() {
        window.clearInterval(watch);
        context.onstatechange = null;
        source?.disconnect();
        filter.destroy();
        track.stop();
        void context.close().catch(() => undefined);
      },
    };
  } catch (error) {
    void context.close().catch(() => undefined);
    throw error;
  }
}
