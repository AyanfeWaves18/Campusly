import { getUser, isLoggedIn, save } from "./storage.js";

// The screens inside the app that a fresh launch should leave behind
const INNER = /^\/(user\/|matches|notifications|messages|chat\/|group\/|events|profile|settings)/;

// Runs once, before the app draws anything.
//  - A fresh launch (the app was closed, not just left for another app) opens on Feed, Campuses, My campus.
//  - Going to another app and coming back keeps you exactly where you were.
//  - Tapping a notification still opens the page it was about (the service worker adds ?from=push).
// The browser keeps a small note for as long as the app stays open, and forgets it when the app is closed.
export function openOnFeed() {
  const url = new URL(window.location.href);
  const fromPush = url.searchParams.get("from") === "push";
  if (fromPush) {
    url.searchParams.delete("from");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }

  let alreadyOpen = false;
  try {
    alreadyOpen = window.sessionStorage.getItem("cs_open") === "1";
    window.sessionStorage.setItem("cs_open", "1");
  } catch {
    return; // no way to tell a fresh launch from a return, so leave things as they are
  }
  if (alreadyOpen || fromPush) return;
  if (!isLoggedIn() || !getUser()?.id) return; // not logged in, so the normal log in screens apply

  save("feed_tab", "campuses");
  save("feed_scope", "campus");
  if (INNER.test(url.pathname)) window.history.replaceState(null, "", "/feed");
}