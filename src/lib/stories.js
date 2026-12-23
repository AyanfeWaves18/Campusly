import { supabase } from "./supabase.js";
import { getUser } from "../utils/storage.js";

// Colours for text stories. The number saved in the database is the position in this list (0 to 7).
export const STORY_BGS = [
  ["#7c4dff", "#ff3d81"],
  ["#1fb5a5", "#3b82f6"],
  ["#ff7a45", "#ff3d81"],
  ["#f59e0b", "#ef4444"],
  ["#10b981", "#065f46"],
  ["#6366f1", "#0ea5e9"],
  ["#ec4899", "#8b5cf6"],
  ["#334155", "#0f172a"],
];
export const bgFor = (i) => {
  const [a, b] = STORY_BGS[Number(i) >= 0 && Number(i) < STORY_BGS.length ? Number(i) : 0];
  return `linear-gradient(160deg, ${a}, ${b})`;
};

export const STORY_VIDEO_SECONDS = 30;
export const STORY_MAX_BYTES = 25 * 1024 * 1024;

// The database writes plain, friendly messages for the things people can fix. Anything technical is swapped for a calm line.
function say(error, fallback) {
  const m = error?.message || "";
  if (!m || m.length > 120 || m === "not allowed" || /permission|function|violates|relation|policy|schema|column|bucket|row-level/i.test(m)) {
    return fallback;
  }
  return m;
}

// A profile photo can come back as a text path, or (if stored differently) an object. This gives the text.
export function photoKey(p) {
  if (!p) return "";
  if (typeof p === "string") return p;
  return p.path || p.url || "";
}

export async function fetchStoryRow() {
  const { data, error } = await supabase.rpc("stories_feed");
  if (error) return { error: "Couldn't load stories." };
  return { rows: data || [] };
}

export async function fetchStoriesOf(userId) {
  const { data, error } = await supabase.rpc("stories_of", { p_user: userId });
  if (error) return { error: "Couldn't load this story." };
  return {
    stories: (data || []).map((s) => ({
      ...s,
      like_count: Number(s.like_count) || 0,
      comment_count: Number(s.comment_count) || 0,
      view_count: s.view_count == null ? null : Number(s.view_count),
    })),
  };
}

// Story likes and comments for the Notifications page. If this isn't set up yet, the page just shows the post ones.
export async function fetchStoryNotifications(before = null, limit = 30) {
  const { data, error } = await supabase.rpc("my_story_notifications", { p_before: before, p_limit: limit });
  if (error) return { error: "Couldn't load story notifications." };
  return { items: data || [] };
}

// Fire and forget: a failed "seen" mark should never get in the way of watching
export function markViewed(id) {
  supabase.rpc("view_story", { p_story: id }).then(() => {}, () => {});
}

export async function fetchViewers(id) {
  const { data, error } = await supabase.rpc("story_viewers", { p_story: id });
  if (error) return { error: "Couldn't load who watched." };
  return { viewers: data || [] };
}

export async function toggleStoryLike(id) {
  const { data, error } = await supabase.rpc("toggle_story_like", { p_story: id });
  if (error) return { error: say(error, "Couldn't update your like.") };
  const row = Array.isArray(data) ? data[0] : data;
  return { liked: !!row?.liked, count: Number(row?.like_count) || 0 };
}

export async function fetchStoryComments(id, before = null, limit = 30) {
  const { data, error } = await supabase.rpc("story_comments_list", { p_story: id, p_before: before, p_limit: limit });
  if (error) return { error: "Couldn't load comments." };
  return { comments: data || [] };
}

export async function addStoryComment(id, body) {
  const { data, error } = await supabase.rpc("add_story_comment", { p_story: id, p_body: body });
  if (error) return { error: say(error, "Couldn't send your comment.") };
  return { id: data };
}

export async function deleteStoryComment(id) {
  const { error } = await supabase.rpc("delete_story_comment", { p_comment: id });
  if (error) return { error: "Couldn't delete that comment." };
  return {};
}

export async function reportStory(id, reason) {
  const { error } = await supabase.rpc("report_story", { p_story: id, p_reason: reason });
  if (error) return { error: say(error, "Couldn't send your report.") };
  return {};
}

export async function reportStoryComment(id, reason) {
  const { error } = await supabase.rpc("report_story_comment", { p_comment: id, p_reason: reason });
  if (error) return { error: say(error, "Couldn't send your report.") };
  return {};
}

// Deletes the story, then its file
export async function deleteMyStory(id) {
  const { data, error } = await supabase.rpc("delete_story", { p_story: id });
  if (error) return { error: "Couldn't delete that story." };
  if (data) await supabase.storage.from("stories").remove([data]).catch(() => {});
  return {};
}

// Web links to the files of the stories on screen. They work for about an hour, and only while the story is live.
export async function storyUrls(paths) {
  const list = [...new Set(paths.filter(Boolean))];
  if (!list.length) return {};
  const { data, error } = await supabase.storage.from("stories").createSignedUrls(list, 3600);
  if (error || !data) return {};
  const map = {};
  data.forEach((x) => {
    if (x.signedUrl && x.path) map[x.path] = x.signedUrl;
  });
  return map;
}

// Uploads the file, then creates the story. kind: "image" | "video" | "text".
// For text stories, pass text and bg. For photos and videos pass prepared = { blob, contentType, ext } and an optional caption in text.
export async function createStory({ kind, prepared, text, bg }) {
  const me = getUser() || {};
  let path = null;
  if (kind !== "text") {
    if (!me.id || !prepared?.blob) return { error: "Couldn't add your story." };
    const id = crypto.randomUUID();
    path = `${me.id}/${id}.${prepared.ext}`;
    const up = await supabase.storage.from("stories").upload(path, prepared.blob, {
      contentType: prepared.contentType,
      upsert: false,
    });
    if (up.error) return { error: "Couldn't upload that file. Check your connection and try again." };
  }
  const { data, error } = await supabase.rpc("create_story", {
    p_kind: kind,
    p_path: path,
    p_text: text || null,
    p_bg: bg || 0,
  });
  if (error) {
    if (path) supabase.storage.from("stories").remove([path]).catch(() => {});
    return { error: say(error, "Couldn't add your story. Try again.") };
  }
  return { id: data };
}

// Your own stories that have run out: the rows are removed and their files are deleted. Never throws.
// It runs once each time the app is opened.
export async function cleanupExpiredStories() {
  try {
    if (sessionStorage.getItem("stories_cleaned")) return;
    sessionStorage.setItem("stories_cleaned", "1");
  } catch {
    /* storage unavailable: just run */
  }
  try {
    const { data } = await supabase.rpc("take_my_expired_stories");
    const paths = (data || []).filter(Boolean);
    for (let i = 0; i < paths.length; i += 100) {
      await supabase.storage.from("stories").remove(paths.slice(i, i + 100));
    }
  } catch {
    /* nothing to do */
  }
}

// Before an account is deleted: every file the person still has in Stories. Never throws.
export async function removeMyStoryFiles() {
  try {
    const { data } = await supabase.rpc("my_story_paths");
    const paths = (data || []).filter(Boolean);
    for (let i = 0; i < paths.length; i += 100) {
      await supabase.storage.from("stories").remove(paths.slice(i, i + 100));
    }
  } catch {
    /* the account deletion carries on */
  }
}