// Parts of a screen that most openings of the app never show: the camera, the emoji panel, a call. They are not in the
// first file the phone has to read; they come by themselves once the app is idle, so the tap that needs one finds it there.
import { lazy, Suspense, type ComponentType } from "react";

const waiting = new Set<() => Promise<unknown>>();

export function part<Props extends object>(load: () => Promise<ComponentType<Props>>): ComponentType<Props> {
  waiting.add(load);
  const Late = lazy(() => load().then((component) => ({ default: component as ComponentType<object> })));
  return function Part(props: Props) { return <Suspense fallback={null}><Late {...props} /></Suspense>; };
}

/** Brings them all, one after another. One that does not arrive is asked for again when it is opened. */
export async function loadParts() {
  for (const load of waiting) await load().catch(() => undefined);
}
