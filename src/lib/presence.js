import { supabase } from "./supabase.js";
import { isLoggedIn } from "../utils/storage.js";

// How often the app says "I'm here" while it is on screen
const BEAT_MS = 45000;

// Online or offline for each person you are allowed to see: { personId: "online" | "offline" }.
// Someone who switched their status off is simply missing from the answer, so show nothing for them.
export async function fetchPresence(ids) {
  const list = [...new Set((ids || []).filter(Boolean))];
  if (!list.length) return { map: {} };
  const { data, error } = await supabase.from("online_now").select("user_id, online").in("user_id", list);
  if (error) return { map: {} };
  const map = {};
  (data || []).forEach((r) => {
    map[r.user_id] = r.online ? "online" : "offline";
  });
  return { map };
}

// Do I let people see when I'm online? (On until you switch it off.)
export async function fetchMyShowOnline() {
  const { data, error } = await supabase.rpc("my_show_online");
  if (error) return true;
  return data !== false;
}

export async function saveShowOnline(on) {
  const { error } = await supabase.rpc("set_show_online", { on_off: !!on });
  if (error) return { error: "We couldn't change that. Please try again." };
  return { ok: true };
}

// The sign-in token, kept ready so "I'm leaving" can be sent while the page is closing
let token = null;
supabase.auth.getSession().then(({ data }) => {
  token = data?.session?.access_token || null;
});
supabase.auth.onAuthStateChange((_event, session) => {
  token = session?.access_token || null;
});

// Marks you offline right now. It uses a request that the browser finishes even as the page closes.
function goOffline() {
  if (!token || !isLoggedIn()) return;
  const url = supabase.supabaseUrl || import.meta.env.VITE_SUPABASE_URL;
  const key = supabase.supabaseKey || import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return;
  try {
    fetch(`${url}/rest/v1/rpc/go_offline`, {
      method: "POST",
      keepalive: true,
      headers: { apikey: key, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: "{}",
    }).catch(() => {});
  } catch {
    // nothing more to do: the 100-second timeout covers it
  }
}

function beginBeating() {
  const beat = () => {
    if (document.visibilityState !== "visible" || !isLoggedIn()) return;
    try {
      supabase.rpc("ping_presence").then(
        () => {},
        () => {}
      );
    } catch {
      // offline: the next beat tries again
    }
  };
  // Leaving the app or the tab means offline straight away. Coming back means online straight away.
  const onVisibility = () => {
    if (document.visibilityState === "visible") beat();
    else goOffline();
  };
  beat();
  const timer = setInterval(beat, BEAT_MS);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", goOffline);
  window.addEventListener("pageshow", beat);
  window.addEventListener("focus", beat);
  window.addEventListener("online", beat);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", goOffline);
    window.removeEventListener("pageshow", beat);
    window.removeEventListener("focus", beat);
    window.removeEventListener("online", beat);
  };
}

// Tells the database "I'm in the app" every 45 seconds while the app is on screen, and again the
// moment you come back to it. Several screens can start it; there is still only one check-in loop.
// Returns a function that stops it.
let users = 0;
let stopLoop = null;
export function startPresence() {
  users += 1;
  if (users === 1) stopLoop = beginBeating();
  return () => {
    users -= 1;
    if (users === 0 && stopLoop) {
      stopLoop();
      stopLoop = null;
    }
  };
}

// Calls onChange the moment this person's status changes (they come online, or leave).
// Realtime follows the same privacy rules, so nothing arrives for someone who keeps it private.
export function subscribeToPresence(personId, onChange) {
  const channel = supabase
    .channel(`presence-${personId}-${Date.now()}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "user_presence", filter: `user_id=eq.${personId}` },
      () => onChange()
    )
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}