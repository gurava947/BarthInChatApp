// Keeps a call as good as the connection allows, for as long as it lasts (see callLadder.ts for the steps).
import { firstRung, ladder, nextPlace, soundOnly, type Place } from "./callLadder";

type Sender = RTCRtpSender & { track: MediaStreamTrack };
type Encoding = RTCRtpEncodingParameters & { networkPriority?: RTCPriorityType };

async function apply(connection: RTCPeerConnection, rung: number) {
  const step = ladder[rung];
  const picture = rung !== soundOnly;
  await Promise.all(connection.getSenders().filter((sender): sender is Sender => Boolean(sender.track)).map(async (sender) => {
    try {
      const parameters = sender.getParameters() as RTCRtpSendParameters & { degradationPreference?: string };
      if (!parameters.encodings?.length) return;
      const video = sender.track.kind === "video";
      // The camera opens at 720p, which is quick and cool; it goes to full HD only once the line has shown that it can carry it.
      if (video && step.height > 720 && Math.min(sender.track.getSettings().width ?? 0, sender.track.getSettings().height ?? 0) < step.height) {
        await sender.track.applyConstraints({ width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 } }).catch(() => undefined);
      }
      const { width = 0, height = 0 } = video ? sender.track.getSettings() : {};
      const short = Math.min(width, height);
      parameters.encodings = parameters.encodings.map((encoding): Encoding => video
        ? { ...encoding, active: picture, ...(picture ? { maxBitrate: step.video } : {}), maxFramerate: step.fps, scaleResolutionDownBy: short > step.height ? short / step.height : 1, priority: "low", networkPriority: "low" }
        : { ...encoding, maxBitrate: step.audio, priority: "high", networkPriority: "high" });
      if (video) parameters.degradationPreference = "balanced";
      await sender.setParameters(parameters);
    } catch { /* this browser keeps its own rate */ }
  }));
}

type Totals = { lost: number; sent: number };
/** Reads the connection: how much of what was sent since the last look got lost, how long an answer takes, how much fits, and how many pictures came in. */
async function read(connection: RTCPeerConnection, before: Totals) {
  let lost = 0, sent = 0, rtt = 0, reported = 0, pictures = 0;
  let room: number | undefined;
  let busy = false;
  (await connection.getStats()).forEach((item: Record<string, unknown> & { type: string }) => {
    if (item.type === "outbound-rtp") {
      sent += Number(item.packetsSent ?? 0);
      if (item.kind === "video" && item.qualityLimitationReason === "cpu") busy = true;
    } else if (item.type === "inbound-rtp") {
      if (item.kind === "video") pictures += Number(item.framesReceived ?? item.framesDecoded ?? 0);
    } else if (item.type === "remote-inbound-rtp") {
      lost += Math.max(0, Number(item.packetsLost ?? 0));
      if (typeof item.fractionLost === "number") reported = Math.max(reported, item.fractionLost);
      rtt = Math.max(rtt, Number(item.roundTripTime ?? 0) * 1000);
    } else if (item.type === "candidate-pair" && (item.nominated || item.selected) && item.state === "succeeded") {
      if (typeof item.availableOutgoingBitrate === "number") room = item.availableOutgoingBitrate;
      rtt = Math.max(rtt, Number(item.currentRoundTripTime ?? 0) * 1000);
    }
  });
  const share = sent > before.sent ? Math.max(0, lost - before.lost) / (sent - before.sent) : 0;
  return { totals: { lost, sent }, pictures, reading: { loss: Math.min(1, Math.max(share, reported)), rtt, room, busy } };
}

type Care = {
  /** The highest step allowed now; asked again each time. */
  top: () => number;
  /** A call without a picture. */
  voice: boolean;
  /** This phone stopped sending its picture because the line is too weak for it, or sends it again. */
  onOwnPicture: (stopped: boolean) => void;
  /** No picture has come from the other phone for a few seconds, or it comes again. */
  onTheirPicture: (stopped: boolean) => void;
};
/** Starts looking after a connected call. Returns a function that stops it. */
export function lookAfterCall(connection: RTCPeerConnection, { top, voice, onOwnPicture, onTheirPicture }: Care) {
  let place: Place = { rung: Math.min(top(), firstRung), good: 0 };
  let totals: Totals = { lost: 0, sent: 0 };
  let over = false;
  let camera: MediaStreamTrack | null = null;
  // How long an answer took in the last half minute: the shortest is what this way always takes.
  const waits: number[] = [];
  let pictures = 0, still = 0, theirsStopped = false;
  void apply(connection, place.rung);
  const timer = window.setInterval(() => {
    void read(connection, totals).then(async (result) => {
      if (over || connection.connectionState !== "connected") return;
      totals = result.totals;
      if (result.reading.rtt > 0) waits.push(result.reading.rtt);
      if (waits.length > 15) waits.shift();
      const next = nextPlace(place, { ...result.reading, base: waits.length ? Math.min(...waits) : 0 }, top(), voice);
      const track = connection.getSenders().find((sender) => sender.track?.kind === "video")?.track ?? null;
      // Another camera was switched in: its picture has another size, so the same rung is worked out again.
      const changed = next.rung !== place.rung || track !== camera;
      if (!voice && (next.rung === soundOnly) !== (place.rung === soundOnly)) onOwnPicture(next.rung === soundOnly);
      camera = track;
      place = next;
      if (!voice) {
        still = result.pictures > pictures ? 0 : still + 1;
        pictures = result.pictures;
        if (still >= 2 !== theirsStopped) onTheirPicture(theirsStopped = still >= 2);
      }
      if (changed) await apply(connection, place.rung);
    }).catch(() => undefined);
  }, 2000);
  return () => { over = true; window.clearInterval(timer); };
}

/** Sound that survives a poor signal: every packet can carry a spare copy of the one before it, where both browsers know how. */
export function preferSturdyAudio(connection: RTCPeerConnection) {
  const codecs = typeof RTCRtpReceiver !== "undefined" ? RTCRtpReceiver.getCapabilities?.("audio")?.codecs : undefined;
  const spare = codecs?.filter((codec) => /\/red$/i.test(codec.mimeType)) ?? [];
  if (!codecs || !spare.length) return;
  for (const transceiver of connection.getTransceivers()) {
    if (transceiver.receiver.track.kind !== "audio") continue;
    try { transceiver.setCodecPreferences?.([...spare, ...codecs.filter((codec) => !spare.includes(codec))]); } catch { /* the usual order stays */ }
  }
}

/** Asks the other side for clear, repairable speech: a full voice rate, and spare data against lost packets. */
export function askForClearSound(sdp: string, rate: number) {
  return sdp.split(/(?=\r?\nm=)/).map((section) => {
    const opus = /^\r?\nm=audio/.test(section) ? /a=rtpmap:(\d+) opus\//i.exec(section)?.[1] : undefined;
    if (!opus) return section;
    return section.replace(new RegExp(`(a=fmtp:${opus} )([^\\r\\n]*)`), (_line, start: string, rest: string) => {
      const kept = rest.split(";").map((part) => part.trim()).filter((part) => part && !/^(maxaveragebitrate|useinbandfec|usedtx)=/.test(part));
      return `${start}${[...kept, `maxaveragebitrate=${rate}`, "useinbandfec=1", "usedtx=0"].join(";")}`;
    });
  }).join("");
}
