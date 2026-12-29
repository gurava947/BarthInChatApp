// Screens that most openings of the app never show: other pages, the camera, the emoji panel, a call. They are not in the
// first file the phone has to read; they come by themselves once the app is idle, so the tap that needs one finds it there.
import { createElement, lazy, Suspense, useState, type ComponentType } from "react";

const pages = new Set<() => Promise<unknown>>();
const parts = new Set<() => Promise<unknown>>();

function late<Props extends object>(load: () => Promise<ComponentType<Props>>, among: Set<() => Promise<unknown>>, own: boolean): ComponentType<Props> {
  let here: ComponentType<Props> | null = null;
  const bring = () => load().then((component) => here = component);
  among.add(bring);
  const Late = lazy(() => bring().then((component) => ({ default: component as ComponentType<object> })));
  return function Screen(props: Props) {
    // React shows an empty place for a lazy screen the first time, also when its file came long ago: it slid in empty and
    // was filled in on the way. One that is here is drawn at once; which of the two it is stays the same while it is open.
    const [Here] = useState(() => here);
    if (Here) return createElement(Here, props);
    return own ? createElement(Suspense, { fallback: null }, createElement(Late, props)) : createElement(Late, props);
  };
}

/** A sheet, a panel, a layer: nothing stands in its place until it is here. */
export const part = <Props extends object>(load: () => Promise<ComponentType<Props>>) => late(load, parts, true);
/** A whole page. The Suspense around it decides what stands there meanwhile. */
export const page = <Props extends object>(load: () => Promise<ComponentType<Props>>) => late(load, pages, false);

/** Brings them all: the pages together, then the parts one after another. One that does not arrive is asked for again when it is opened. */
export async function loadParts() {
  await Promise.all([...pages].map((load) => load().catch(() => undefined)));
  for (const load of parts) await load().catch(() => undefined);
}
