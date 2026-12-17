import { supabase } from "./supabase.js";
import { loadPhotoUrls } from "./photos.js";

// Profile pictures for people who show up beside a post or in search. Many avatars on a page ask at
// the same moment, so they are collected for a split second and asked for together in one trip.
const KEEP_MS = 10 * 60 * 1000; // a picture link is remembered this long, then asked for again
const known = new Map(); // person id -> { url, at }   (url is "" for someone with no picture to show)
const waiting = new Map(); // person id -> the avatars waiting for the answer
let timer = null;

// What is already known, or undefined if it hasn't been asked for yet
export function knownPhoto(id) {
  const k = known.get(id);
  return k && Date.now() - k.at < KEEP_MS ? k.url : undefined;
}

// Asks for one person's picture. `done` gets the link, or "" when there is nothing to show.
export function wantPhoto(id, done) {
  const k = knownPhoto(id);
  if (k !== undefined) {
    done(k);
    return;
  }
  if (!waiting.has(id)) waiting.set(id, []);
  waiting.get(id).push(done);
  if (!timer) timer = setTimeout(flush, 40);
}

async function flush() {
  timer = null;
  const batch = new Map(waiting);
  waiting.clear();
  const ids = [...batch.keys()];
  try {
    const pathOf = {};
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await supabase.rpc("photos_of", { p_ids: ids.slice(i, i + 100) });
      if (error) throw error;
      (data || []).forEach((r) => {
        if (r.photo && !String(r.photo).startsWith("data:")) pathOf[r.user_id] = r.photo;
      });
    }
    const paths = [...new Set(Object.values(pathOf))];
    const urls = paths.length ? await loadPhotoUrls(paths) : {};
    ids.forEach((id) => {
      const url = (pathOf[id] && urls[pathOf[id]]) || "";
      known.set(id, { url, at: Date.now() });
      batch.get(id).forEach((done) => done(url));
    });
  } catch {
    // No connection or a hiccup: the letter stays, and it is asked for again next time
    ids.forEach((id) => batch.get(id).forEach((done) => done("")));
  }
}