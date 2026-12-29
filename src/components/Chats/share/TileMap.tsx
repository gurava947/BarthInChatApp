import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { t } from "../../../i18n";
import { Icon } from "../../Icon";

export type Spot = { latitude: number; longitude: number };
const tile = 256;
const toX = (longitude: number, zoom: number) => ((longitude + 180) / 360) * 2 ** zoom * tile;
const toY = (latitude: number, zoom: number) => {
  const sin = Math.sin(Math.max(-85, Math.min(85, latitude)) * Math.PI / 180);
  return (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * 2 ** zoom * tile;
};
const fromXY = (x: number, y: number, zoom: number): Spot => {
  const size = 2 ** zoom * tile;
  return { longitude: ((((x / size) * 360) % 360) + 360) % 360 - 180, latitude: Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180 / Math.PI };
};

/** A street map with a pin in the middle. With onMove it can be dragged and zoomed, and the pin picks the place. */
export function TileMap({ spot, zoom: startZoom = 16, onMove, pin, me }: { spot: Spot; zoom?: number; onMove?: (spot: Spot) => void; pin?: JSX.Element | null; me?: Spot | null }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(startZoom);
  const [shift, setShift] = useState({ x: 0, y: 0 });
  const [failed, setFailed] = useState(false);
  const points = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ gap: number; zoom: number } | null>(null);
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => setSize({ w: box.clientWidth, h: box.clientHeight });
    const watcher = new ResizeObserver(measure);
    watcher.observe(box);
    measure();
    return () => watcher.disconnect();
  }, []);

  const cx = toX(spot.longitude, zoom) - shift.x;
  const cy = toY(spot.latitude, zoom) - shift.y;
  const zoomTo = (next: number) => setZoom(Math.max(3, Math.min(18, next)));
  const tiles: { key: string; src: string; style: CSSProperties }[] = [];
  if (size.w) {
    const left = cx - size.w / 2;
    const top = cy - size.h / 2;
    const count = 2 ** zoom;
    for (let x = Math.floor(left / tile); x <= Math.floor((left + size.w) / tile); x += 1) {
      for (let y = Math.floor(top / tile); y <= Math.floor((top + size.h) / tile); y += 1) {
        if (y < 0 || y >= count) continue;
        tiles.push({ key: `${zoom}/${x}/${y}`, src: `https://tile.openstreetmap.org/${zoom}/${((x % count) + count) % count}/${y}.png`, style: { left: Math.round(x * tile - left), top: Math.round(y * tile - top) } });
      }
    }
  }
  const drag = onMove ? {
    onPointerDown: (event: ReactPointerEvent) => {
      if ((event.target as Element).closest("button, a")) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      points.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      pinch.current = null;
    },
    onPointerMove: (event: ReactPointerEvent) => {
      const was = points.current.get(event.pointerId);
      if (!was) return;
      points.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (points.current.size === 1) { setShift((now) => ({ x: now.x + event.clientX - was.x, y: now.y + event.clientY - was.y })); return; }
      const [one, two] = [...points.current.values()];
      const gap = Math.hypot(one.x - two.x, one.y - two.y);
      pinch.current ??= { gap, zoom };
      const step = Math.round(Math.log2(gap / pinch.current.gap));
      if (pinch.current.zoom + step !== zoom) zoomTo(pinch.current.zoom + step);
    },
    onPointerUp: (event: ReactPointerEvent) => {
      points.current.delete(event.pointerId);
      if (points.current.size || (!shift.x && !shift.y)) return;
      const next = fromXY(cx, cy, zoom);
      setShift({ x: 0, y: 0 });
      onMove(next);
    },
    onWheel: (event: React.WheelEvent) => zoomTo(zoom + (event.deltaY < 0 ? 1 : -1)),
  } : {};
  const meAt = me && size.w ? { left: toX(me.longitude, zoom) - cx + size.w / 2, top: toY(me.latitude, zoom) - cy + size.h / 2 } : null;

  return <div ref={boxRef} className={`tile-map${onMove ? " is-live" : ""}${failed ? " has-failed" : ""}`} {...drag} onPointerCancel={(event) => { points.current.delete(event.pointerId); }}>
    <div className="tile-map-tiles" aria-hidden="true">{tiles.map((item) => <img key={item.key} src={item.src} alt="" width={tile} height={tile} draggable={false} referrerPolicy="strict-origin-when-cross-origin" style={item.style} onError={() => setFailed(true)} onLoad={() => setFailed(false)} />)}</div>
    {meAt && <i className="tile-map-me" style={meAt} aria-hidden="true" />}
    <span className="tile-map-pin" aria-hidden="true">{pin ?? <Icon name="location" size={26} />}</span>
    {onMove && <div className="tile-map-zoom">
      <button type="button" aria-label={t("Zoom in")} onClick={() => zoomTo(zoom + 1)}><Icon name="plus" size={20} /></button>
      <button type="button" aria-label={t("Zoom out")} onClick={() => zoomTo(zoom - 1)}><i /></button>
    </div>}
    <small className="tile-map-credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer noopener" onClick={(event) => event.stopPropagation()}>OpenStreetMap</a></small>
  </div>;
}

export const mapLink = ({ latitude, longitude }: Spot) => `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`;
