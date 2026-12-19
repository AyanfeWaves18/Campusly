import { supabase } from "./supabase.js";
import { postUrl } from "./posts.js";

// The first year that has a replay. Nothing shows before this.
export const FIRST_REPLAY_YEAR = 2027;
// From this day of December the replay is there, and it stays until the end of January
export const REPLAY_STARTS_DAY = 14;

// Which year's replay should people see right now? null = none.
export function replayYear(now = new Date()) {
  const m = now.getMonth(); // 0 = January
  const y = now.getFullYear();
  let year = null;
  if (m === 11 && now.getDate() >= REPLAY_STARTS_DAY) year = y;
  else if (m === 0) year = y - 1;
  return year !== null && year >= FIRST_REPLAY_YEAR ? year : null;
}

// Every year whose replay can be opened (newest first). From 2027, once 14 December has come.
export function replayYears(now = new Date()) {
  const latest = now.getMonth() === 11 && now.getDate() >= REPLAY_STARTS_DAY ? now.getFullYear() : now.getFullYear() - 1;
  const out = [];
  for (let y = latest; y >= FIRST_REPLAY_YEAR; y--) out.push(y);
  return out;
}

export async function fetchReplay(year) {
  const { data, error } = await supabase.rpc("year_replay", { p_year: year });
  if (error || !data) return { error: "We couldn't load your replay. Check your connection and try again." };
  return { stats: data };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const n = (x) => Number(x) || 0;
const fmt = (x) => n(x).toLocaleString("en");
const pl = (x, one, many) => `${fmt(x)} ${n(x) === 1 ? one : many || one + "s"}`;

// Badges: one per family, the highest one reached
export function achievements(s) {
  const out = [];
  const joined = s.joined_at ? new Date(s.joined_at).getFullYear() : null;
  if (joined !== null && joined <= 2026) out.push({ id: "founding", icon: "ti-rocket", title: "Founding member", text: "You were here in Campusly's very first year." });
  if (n(s.matches) >= 5) out.push({ id: "matches", icon: "ti-heart-handshake", title: "Matchmaker", text: `${pl(s.matches, "match", "matches")} this year.` });
  else if (n(s.matches) >= 1) out.push({ id: "matches", icon: "ti-heart-handshake", title: "First spark", text: "You made a match." });
  if (n(s.likes_received) >= 100) out.push({ id: "likes", icon: "ti-star", title: "Campus star", text: `${fmt(s.likes_received)} likes came your way.` });
  else if (n(s.likes_received) >= 20) out.push({ id: "likes", icon: "ti-flame", title: "Campus crush", text: `${fmt(s.likes_received)} likes came your way.` });
  if (n(s.messages_sent) >= 1000) out.push({ id: "msgs", icon: "ti-messages", title: "Chatterbox", text: `${fmt(s.messages_sent)} messages sent.` });
  else if (n(s.messages_sent) >= 100) out.push({ id: "msgs", icon: "ti-message-circle", title: "Conversation starter", text: `${fmt(s.messages_sent)} messages sent.` });
  if (n(s.voice_notes) >= 10) out.push({ id: "voice", icon: "ti-microphone", title: "Voice of the campus", text: `${pl(s.voice_notes, "voice note")} sent.` });
  if (n(s.post_likes) >= 50) out.push({ id: "posts", icon: "ti-sparkles", title: "Crowd favourite", text: `${fmt(s.post_likes)} likes on your posts.` });
  else if (n(s.posts) >= 1) out.push({ id: "posts", icon: "ti-camera", title: "Creator", text: `${pl(s.posts, "post")} shared.` });
  if (n(s.comments_written) >= 20) out.push({ id: "comments", icon: "ti-message-2", title: "Always has something to say", text: `${pl(s.comments_written, "comment")} written.` });
  if (n(s.events_went) >= 3) out.push({ id: "events", icon: "ti-calendar-event", title: "Event regular", text: `${pl(s.events_went, "event")} attended.` });
  return out;
}

// The cards of the story, only for things that actually happened
export function buildSlides(s, name) {
  const year = n(s.year);
  const slides = [];
  const quiet = !["likes_received", "likes_sent", "matches", "messages_sent", "group_messages", "posts", "comments_written", "events_went"].some((k) => n(s[k]) > 0);

  slides.push({
    id: "intro", tone: 1, icon: "ti-confetti",
    small: name ? `${name}, here's` : "Here's",
    big: `Your ${year}`,
    line: quiet ? `It was a quiet year on Campusly. ${year + 1} is yours.` : "on Campusly",
  });

  if (n(s.likes_received) > 0) {
    slides.push({
      id: "likes", tone: 2, icon: "ti-heart",
      small: "People noticed you", big: fmt(s.likes_received),
      line: n(s.likes_received) === 1 ? "like came your way" : "likes came your way",
      sub: n(s.likes_sent) > 0 ? `You sent ${pl(s.likes_sent, "like")} yourself.` : "",
    });
  } else if (n(s.likes_sent) > 0) {
    slides.push({
      id: "likes", tone: 2, icon: "ti-heart",
      small: "You made the first move", big: fmt(s.likes_sent),
      line: n(s.likes_sent) === 1 ? "like sent" : "likes sent", sub: "",
    });
  }

  if (n(s.matches) > 0) {
    slides.push({
      id: "matches", tone: 3, icon: "ti-heart-handshake",
      small: "You clicked with", big: fmt(s.matches),
      line: n(s.matches) === 1 ? "person who liked you back" : "people who liked you back", sub: "",
    });
  }

  if (n(s.messages_sent) > 0 || n(s.group_messages) > 0) {
    const bits = [];
    if (n(s.people_messaged) > 0) bits.push(`To ${pl(s.people_messaged, "person", "people")}.`);
    const extras = [];
    if (n(s.voice_notes) > 0) extras.push(pl(s.voice_notes, "voice note"));
    if (n(s.media_sent) > 0) extras.push(pl(s.media_sent, "photo or video", "photos and videos"));
    if (n(s.group_messages) > 0) extras.push(`${pl(s.group_messages, "message")} in group chats`);
    const sub = [
      bits.join(""),
      s.busiest_month ? `Busiest month: ${MONTHS[n(s.busiest_month) - 1]}.` : "",
      extras.length ? `Plus ${extras.join(", ")}.` : "",
    ].filter(Boolean).join(" ");
    slides.push({
      id: "msgs", tone: 4, icon: "ti-message-circle",
      small: "You kept the chats going", big: fmt(n(s.messages_sent) || n(s.group_messages)),
      line: n(s.messages_sent) > 0 ? (n(s.messages_sent) === 1 ? "message sent" : "messages sent") : (n(s.group_messages) === 1 ? "group message" : "group messages"),
      sub,
    });
  }

  if (n(s.posts) > 0) {
    slides.push({
      id: "posts", tone: 5, icon: "ti-camera",
      small: "You shared", big: fmt(s.posts), line: n(s.posts) === 1 ? "post" : "posts",
      sub: n(s.post_likes) + n(s.post_comments_received) > 0
        ? `They got ${pl(s.post_likes, "like")} and ${pl(s.post_comments_received, "comment")}.`
        : "",
    });
  }

  if (s.top_post && s.top_post.path && n(s.top_post.likes) > 0) {
    slides.push({
      id: "top", tone: 6, icon: "ti-trophy",
      small: "Your most liked post", big: `${fmt(s.top_post.likes)} ${n(s.top_post.likes) === 1 ? "like" : "likes"}`, line: "",
      sub: "",
      media: { kind: s.top_post.kind === "video" ? "video" : "image", url: postUrl(s.top_post.path) },
    });
  }

  if (n(s.comments_written) > 0) {
    slides.push({
      id: "comments", tone: 2, icon: "ti-message-2",
      small: "You joined the conversation", big: fmt(s.comments_written),
      line: n(s.comments_written) === 1 ? "comment written" : "comments written", sub: "",
    });
  }

  if (n(s.events_went) > 0) {
    slides.push({
      id: "events", tone: 3, icon: "ti-calendar-event",
      small: "You showed up to", big: fmt(s.events_went),
      line: n(s.events_went) === 1 ? "campus event" : "campus events", sub: "",
    });
  }

  const badges = achievements(s);
  if (badges.length) {
    slides.push({ id: "badges", tone: 6, icon: "ti-award", small: "Your achievements", big: "", line: "", sub: "", badges });
  }

  slides.push({
    id: "outro", tone: 1, icon: "ti-sparkles",
    small: "Thanks for being here", big: `Here's to ${year + 1}`, line: "See you on campus.", sub: "", last: true,
  });
  return slides;
}