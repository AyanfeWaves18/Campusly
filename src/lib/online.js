import { useEffect, useRef, useState } from "react";

// True when the phone or computer says it has no connection at all
export const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

// Re-draws the page when the connection goes away or comes back
export function useOnline() {
  const [on, setOn] = useState(!isOffline());
  useEffect(() => {
    const up = () => setOn(true);
    const down = () => setOn(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return on;
}

// Runs a function every time the connection comes back, so a page that was waiting loads itself
export function useOnReconnect(fn) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const handler = () => ref.current();
    window.addEventListener("online", handler);
    return () => window.removeEventListener("online", handler);
  }, []);
}