import { useRef } from "react";

type Functions = Record<string, (...args: never[]) => unknown>;
/** Functions that never change identity but always run their newest version, so memoized rows can take them as props. */
export function useStable<T extends Functions>(functions: T): T {
  const live = useRef(functions);
  live.current = functions;
  const stable = useRef<T | null>(null);
  stable.current ??= Object.fromEntries(Object.keys(functions).map((name) => [name, (...args: never[]) => live.current[name](...args)])) as T;
  return stable.current;
}
