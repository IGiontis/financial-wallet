import { useRef, useState } from "react";

/** What this device keeps under `key`; undefined when nothing, or nothing readable, is there. */
export function readStored(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** `useState`, kept in localStorage under `key`. */
export function useLocalStorage<T>(key: string, initialValue: T) {
  const [storedValue, setStoredValue] = useState<T>(() => {
    const kept = readStored(key);
    return kept === undefined ? initialValue : (kept as T);
  });

  // The last value given, drawn or not: a second change in the same tap builds on the first.
  const latest = useRef(storedValue);

  const setValue = (value: T | ((prev: T) => T)) => {
    try {
      // Allow functional updates just like useState
      const valueToStore = value instanceof Function ? value(latest.current) : value;
      latest.current = valueToStore;
      setStoredValue(valueToStore);
      localStorage.setItem(key, JSON.stringify(valueToStore));
    } catch {
      // A full or blocked store: it holds until the page closes.
    }
  };

  return [storedValue, setValue] as const;
}
