// Campusly service worker: keeps only the app's own files, never private data. Also shows notifications.
const CACHE = "campusly-shell-v2";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// The page that opens the app, kept under one name. Every address inside Campusly is this same page.
const SHELL = "/__shell";
const WAIT_MS = 4000; // a slow connection waits this long before the saved copy is used

function withTimeout(req, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("slow")), ms);
    fetch(req).then(
      (res) => {
        clearTimeout(timer);
        resolve(res);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

// Opening the app: the newest page when there is a connection, the saved one when there isn't
async function openApp(req) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(SHELL);
  // The very first visit has nothing saved yet, so it just waits for the network and saves the page
  if (!saved) {
    const res = await fetch(req);
    if (res.ok && !res.redirected) cache.put(SHELL, res.clone());
    return res;
  }
  if (!self.navigator.onLine) return saved;
  try {
    const res = await withTimeout(req, WAIT_MS);
    if (res.ok && !res.redirected) cache.put(SHELL, res.clone());
    return res;
  } catch (err) {
    return saved;
  }
}

// The app's code files have a new name every time they change, so a saved copy is always right
async function codeFile(req) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(req);
  if (saved) return saved;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

// Icons and similar files: the newest when there is a connection, the saved one when there isn't
async function otherFile(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const saved = await cache.match(req);
    if (saved) return saved;
    throw err;
  }
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Only our own files. Never Supabase, Google, photos, voice notes, or anything private.
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    e.respondWith(openApp(req));
  } else if (url.pathname.startsWith("/assets/")) {
    e.respondWith(codeFile(req));
  } else if (/\.(js|css|png|svg|ico|woff2?|json|webp|jpg|jpeg)$/.test(url.pathname)) {
    e.respondWith(otherFile(req));
  }
});

// A notification arrives from the server
self.addEventListener("push", (e) => {
  let data = {};
  try {
    data = e.data ? e.data.json() : {};
  } catch (err) {
    data = { title: "Campusly", body: e.data ? e.data.text() : "" };
  }

  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      // If the app is open and on screen, it already shows the news itself
      if (!data.force && wins.some((w) => w.visibilityState === "visible")) return;
      return self.registration.showNotification(data.title || "Campusly", {
        body: data.body || "",
        tag: data.tag || undefined,
        icon: "/favicon-192.png",
        badge: "/favicon-192.png",
        data: { url: data.url || "/feed" },
      });
    })
  );
});

// Tapping a notification opens Campusly at the right page
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const raw = e.notification.data && e.notification.data.url;
  // Only pages inside Campusly, never another website
  const path = typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/feed";
  // ?from=push tells the app this is a notification tap, so it doesn't send you to Feed instead
  const link = new URL(path, self.location.origin);
  link.searchParams.set("from", "push");
  const target = link.href;

  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (wins) => {
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin) {
          await w.focus();
          if ("navigate" in w) {
            try {
              await w.navigate(target);
            } catch (err) {
              // If it can't move, it stays where it is
            }
          }
          return;
        }
      }
      return self.clients.openWindow(target);
    })
  );
});