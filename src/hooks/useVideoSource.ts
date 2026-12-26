// The source of one playing video. It starts in the copy that fits the network now; when it keeps stopping to load, it goes
// on from the same moment in a lighter one.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { heightNow, videoCopy, videoStalled } from "../utils/speed";
import { lighter, type VideoHeight } from "../utils/videoChoice";

/** How long a stop may last before a lighter copy is taken. */
const patience = 1300;

export function useVideoSource(video: RefObject<HTMLVideoElement | null>, url: string, near: boolean) {
  const [height, setHeight] = useState<VideoHeight>(heightNow);
  const goOn = useRef<{ at: number; playing: boolean } | null>(null);
  const timer = useRef(0);
  // One that has not started yet follows the network until it does.
  useEffect(() => {
    const player = video.current;
    if (near && (!player || player.currentTime === 0)) setHeight(heightNow());
  }, [near, video]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const calm = useCallback(() => window.clearTimeout(timer.current), []);
  const onWaiting = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const player = video.current;
      if (!player || player.readyState >= 3 || player.paused) return;
      setHeight((current) => {
        const less = lighter(current);
        // No lighter copy: loading the same file again from the start would only take longer.
        if (!less || videoCopy(url, less) === videoCopy(url, current)) return current;
        goOn.current = { at: player.currentTime, playing: !player.paused };
        videoStalled(less);
        return less;
      });
    }, patience);
  }, [url, video]);
  /** Call when the new copy knows its length: it takes up where the other one stopped. */
  const onReady = useCallback(() => {
    const player = video.current;
    const place = goOn.current;
    goOn.current = null;
    if (!player || !place) return;
    if (place.at > 0.2) player.currentTime = place.at;
    if (place.playing) void player.play().catch(() => undefined);
  }, [video]);
  return { src: videoCopy(url, height), onWaiting, onPlaying: calm, onReady };
}
