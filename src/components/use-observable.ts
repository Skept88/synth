import { useSyncExternalStore } from "react";
import type { Observable } from "../lib/observable";

/** Redraws the component whenever the observable changes. */
export function useObservable<T extends Observable>(observable: T): T {
  useSyncExternalStore(observable.subscribe, () => observable.version);
  return observable;
}
