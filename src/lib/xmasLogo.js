// Christmas logo.
// From 14 December to 5 January, people can dress up the Campusly logo.
// The choice is saved on this device only (in the browser). Nothing is sent to the server.
import { useEffect, useState } from "react";

// The only logos that can ever be shown. Whatever is saved in the browser
// must match one of these ids, otherwise it is ignored.
export const XMAS_LOGOS = [
  { id: "hat", name: "Santa hat", src: "/xmas-hat.svg" },
  { id: "holly", name: "Holly", src: "/xmas-holly.svg" },
  { id: "lights", name: "Lights", src: "/xmas-lights.svg" },
];

const KEY = "campusly_xmas_logo";
const CHANGED = "campusly:xmas-logo";

// 14 December to 5 January, by the clock on the person's device
export function xmasWindowOpen(now = new Date()) {
  const m = now.getMonth();
  const d = now.getDate();
  return (m === 11 && d >= 14) || (m === 0 && d <= 5);
}

// The season is named after the year it starts in (Dec 2026 and Jan 2027 are both "2026"),
// so a choice made this Christmas is not still switched on next Christmas.
function seasonOf(now) {
  return now.getMonth() === 11 ? now.getFullYear() : now.getFullYear() - 1;
}

export function currentXmasLogo(now = new Date()) {
  if (!xmasWindowOpen(now)) return null;
  let saved = "";
  try {
    saved = localStorage.getItem(KEY) || "";
  } catch {
    return null;
  }
  const [season, id] = saved.split(":");
  if (season !== String(seasonOf(now))) return null;
  return XMAS_LOGOS.find((l) => l.id === id) || null; // only a logo from the fixed list can come out
}

// id = "hat" | "holly" | "lights", or "" to go back to the normal logo
export function chooseXmasLogo(id) {
  const ok = XMAS_LOGOS.some((l) => l.id === id);
  try {
    if (ok) localStorage.setItem(KEY, `${seasonOf(new Date())}:${id}`);
    else localStorage.removeItem(KEY);
  } catch {
    // saving isn't possible here (private mode, for example): the logo just won't stick
  }
  window.dispatchEvent(new Event(CHANGED));
}

// The little icon in the browser tab
function setTabIcon(logo) {
  document.querySelectorAll('link[rel="icon"]').forEach((link) => {
    if (!link.dataset.orig) {
      link.dataset.orig = JSON.stringify({
        href: link.getAttribute("href"),
        type: link.getAttribute("type"),
        sizes: link.getAttribute("sizes"),
      });
    }
    if (logo) {
      link.setAttribute("href", logo.src);
      link.setAttribute("type", "image/svg+xml");
      link.removeAttribute("sizes");
      return;
    }
    const o = JSON.parse(link.dataset.orig);
    for (const [attr, value] of Object.entries(o)) {
      if (value === null) link.removeAttribute(attr);
      else link.setAttribute(attr, value);
    }
  });
}

// Gives back the logo that should be showing right now (or null for the normal one),
// and keeps the tab icon in step with it.
export function useXmasLogo() {
  const [logo, setLogo] = useState(() => currentXmasLogo());

  useEffect(() => {
    const sync = () => setLogo(currentXmasLogo());
    sync();
    window.addEventListener(CHANGED, sync);
    window.addEventListener("storage", sync); // another tab changed it
    return () => {
      window.removeEventListener(CHANGED, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  useEffect(() => {
    setTabIcon(logo);
  }, [logo]);

  return logo;
}