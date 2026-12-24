// src/hooks/useLocalStorage.ts
import { useRef, useState } from "react";

/**
 * Works exactly like useState, but persists the value to localStorage.
 * The key is the localStorage key string.
 */
export function useLocalStorage<T>(key: string, initialValue: T) {
  const [storedValue, setStoredValue] = useState<T>(() => {
    try {
      const item = localStorage.getItem(key);
      // Parse stored JSON, or return initialValue if nothing stored yet
      return item !== null ? (JSON.parse(item) as T) : initialValue;
    } catch {
      return initialValue;
    }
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
      console.warn(`useLocalStorage: could not save key "${key}"`);
    }
  };

  return [storedValue, setValue] as const;
}