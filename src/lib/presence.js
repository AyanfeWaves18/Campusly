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
  beat();
  const timer = setInterval(beat, BEAT_MS);
  document.addEventListener("visibilitychange", beat);
  window.addEventListener("focus", beat);
  window.addEventListener("online", beat);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", beat);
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