// "Slow connection detected": shown at most once every 90 seconds, so it never nags.
let last = 0;

export function slowNotice(toast) {
  const now = Date.now();
  if (now - last < 90000) return;
  last = now;
  toast("Slow connection detected");
}

const conn = () => (typeof navigator === "undefined" ? null : navigator.connection || navigator.mozConnection || navigator.webkitConnection);

// Chrome and Android browsers tell us how fast the network is. iPhones don't, so the app also
// notices slowness itself (a feed that takes long to load, or a video that keeps buffering).
export function connectionIsSlow() {
  const c = conn();
  if (!c) return false;
  if (["slow-2g", "2g"].includes(c.effectiveType)) return true;
  return typeof c.downlink === "number" && c.downlink > 0 && c.downlink < 0.6;
}

export function watchConnection(onSlow) {
  const c = conn();
  if (!c?.addEventListener) return () => {};
  const check = () => {
    if (connectionIsSlow()) onSlow();
  };
  check();
  c.addEventListener("change", check);
  return () => c.removeEventListener("change", check);
}