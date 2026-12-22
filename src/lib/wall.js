import { supabase } from "./supabase.js";

// The database writes plain, friendly messages for the things people can fix (too long, slow down...).
// Anything technical is swapped for a calm line instead.
function say(error, fallback) {
  const m = error?.message || "";
  if (!m || m.length > 120 || m === "not allowed" || /permission|function|violates|relation|policy|schema|column/i.test(m)) {
    return fallback;
  }
  return m;
}

// Newest first. Pass the created_at of the last message you have to get the next page.
// The database never sends who wrote a message.
export async function fetchWall(before = null, limit = 20) {
  const { data, error } = await supabase.rpc("wall_feed", { p_before: before, p_limit: limit });
  if (error) return { error: "Couldn't load the Wall. Check your connection and try again." };
  return { posts: (data || []).map((p) => ({ ...p, like_count: Number(p.like_count) || 0 })) };
}

export async function postToWall(body) {
  const { data, error } = await supabase.rpc("create_wall_post", { p_body: body });
  if (error) return { error: say(error, "Couldn't post that. Try again.") };
  return { id: data };
}

export async function toggleWallLike(id) {
  const { data, error } = await supabase.rpc("toggle_wall_like", { p_post: id });
  if (error) return { error: say(error, "Couldn't update your like.") };
  const row = Array.isArray(data) ? data[0] : data;
  return { liked: !!row?.liked, count: Number(row?.like_count) || 0 };
}

export async function reportWallPost(id, reason) {
  const { error } = await supabase.rpc("report_wall_post", { p_post: id, p_reason: reason });
  if (error) return { error: say(error, "Couldn't send your report.") };
  return {};
}

export async function deleteWallPost(id) {
  const { error } = await supabase.rpc("delete_wall_post", { p_post: id });
  if (error) return { error: "Couldn't delete that message." };
  return {};
}