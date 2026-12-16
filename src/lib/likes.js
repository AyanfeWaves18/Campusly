import { supabase } from "./supabase.js";

const toId = (x) => (typeof x === "string" ? x : Object.values(x || {})[0]);

// The ids of people you have liked
export async function fetchMyLikes() {
  const { data, error } = await supabase.from("likes").select("liked_id");
  if (error) return { error: "We couldn't load your likes.", ids: [] };
  return { ids: (data || []).map((r) => r.liked_id) };
}

// Likes someone. The database answers whether it is now a match.
export async function likePerson(id) {
  const { data, error } = await supabase.rpc("like_person", { target: id });
  if (error) return { error: "We couldn't save your like. Please try again." };
  return { match: data === true };
}

export async function unlikePerson(id) {
  const { error } = await supabase.rpc("unlike_person", { target: id });
  if (error) return { error: "We couldn't remove your like. Please try again." };
  return { ok: true };
}

// One entry per person whose like is being saved right now
const inFlight = new Map();

// Saves a like or unlike without making the screen wait. The heart is changed on screen first, then
// this sends it. Quick taps on the same person are kept in order: while one request is on its way,
// only the newest choice is remembered, and it is sent after. Taps on different people don't wait for
// each other. `before` is what the database holds now (liked or not).
// Answers { liked, match? } when it worked. On a failure it answers { error, liked }, where `liked` is
// what the database really has, so the screen can go back to it. An older tap that a newer one
// replaced answers { superseded: true } and should do nothing.
export function saveLike(id, want, before) {
  let s = inFlight.get(id);
  if (s) {
    s.waiting.forEach((done) => done({ superseded: true }));
    s.waiting = [];
  } else {
    s = { sent: !!before, want, waiting: [], match: false };
    inFlight.set(id, s);
  }
  s.want = want;
  return new Promise((resolve) => {
    s.waiting.push(resolve);
    if (!s.running) run(id, s);
  });
}

async function run(id, s) {
  s.running = true;
  let failure = "";
  while (s.want !== s.sent) {
    const target = s.want;
    const res = target ? await likePerson(id) : await unlikePerson(id);
    if (res.error) {
      failure = res.error;
      break;
    }
    s.sent = target;
    s.match = target ? res.match === true : false;
  }
  inFlight.delete(id);
  const answer = failure ? { error: failure, liked: s.sent } : { liked: s.sent, match: s.match };
  s.waiting.forEach((done) => done(answer));
  s.waiting = [];
  s.running = false;
}

// The ids of people you have matched with (you liked them and they liked you)
export async function fetchMyMatchIds() {
  const { data, error } = await supabase.rpc("my_matches");
  if (error) return { error: "We couldn't load your matches.", ids: [] };
  return { ids: (data || []).map(toId) };
}

// People who liked you and are waiting for your answer: { person_id, liked_at, msg_count, last_msg }
export async function fetchLikedMe() {
  const { data, error } = await supabase.rpc("liked_me");
  if (error) return { error: "We couldn't load the people who liked you.", rows: [] };
  return { rows: data || [] };
}