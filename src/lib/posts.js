import { supabase } from "./supabase.js";
import { getUser } from "../utils/storage.js";
import { sendMessage } from "./chat.js";

export const MAX_SECONDS = 60; // one minute
export const MAX_BYTES = 50 * 1024 * 1024; // 50 MB, the most Supabase's free plan accepts

const TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

export const mimeOf = (file) => (file?.type || "").split(";")[0].toLowerCase();
export const kindOf = (file) => (mimeOf(file).startsWith("video/") ? "video" : "image");
export const isAllowedType = (file) => !!TYPES[mimeOf(file)];

export const postUrl = (path) => supabase.storage.from("posts").getPublicUrl(path).data.publicUrl;

// Newest first. Pass the created_at of the last post you have to get the next page.
export async function fetchPosts(before = null, limit = 20) {
  const { data, error } = await supabase.rpc("feed_posts", { p_before: before, p_limit: limit });
  if (error) return { error: "Couldn't load posts. Check your connection and try again." };
  return { posts: (data || []).map((p) => ({ ...p, like_count: Number(p.like_count) || 0, url: postUrl(p.path) })) };
}

// One person's posts, for their profile
export async function fetchUserPosts(userId, before = null, limit = 24) {
  const { data, error } = await supabase.rpc("user_posts", { p_user: userId, p_before: before, p_limit: limit });
  if (error) return { error: "Couldn't load posts. Check your connection and try again." };
  return { posts: (data || []).map((p) => ({ ...p, like_count: Number(p.like_count) || 0, url: postUrl(p.path) })) };
}

// Find people by name (only people you're allowed to see)
export async function searchPeople(query) {
  const { data, error } = await supabase.rpc("search_people", { p_query: query, p_limit: 20 });
  if (error) return { error: "Search isn't working right now. Try again." };
  return { people: data || [] };
}

// Uploads the file into your own folder, then adds the post
export async function createPost({ file, seconds, caption, mentions = [] }) {
  const me = getUser()?.id;
  if (!me) return { error: "Log in first." };
  if (!isAllowedType(file)) {
    return { error: "That file type isn't supported. Use JPG, PNG, WebP, GIF, MP4, WebM or MOV." };
  }
  if (file.size > MAX_BYTES) {
    return { error: `That file is over ${MAX_BYTES / 1024 / 1024} MB.` };
  }
  const mime = mimeOf(file);
  const kind = kindOf(file);
  const path = `${me}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${TYPES[mime]}`;

  const up = await supabase.storage
    .from("posts")
    .upload(path, file, { contentType: mime, cacheControl: "31536000", upsert: false });
  if (up.error) return { error: "The upload didn't go through. Check your connection and try again." };

  const { data, error } = await supabase.rpc("create_post", {
    p_kind: kind,
    p_path: path,
    p_seconds: kind === "video" ? Math.max(1, Math.min(MAX_SECONDS, Math.round(seconds || 1))) : null,
    p_caption: caption || "",
    p_mentions: mentions,
  });
  if (error) {
    await supabase.storage.from("posts").remove([path]); // don't leave a file with no post
    return { error: error.message && error.message.length < 120 ? error.message : "Couldn't post that. Try again." };
  }
  return { id: data, path };
}

export async function toggleLike(id) {
  const { data, error } = await supabase.rpc("toggle_post_like", { p_post: id });
  if (error) return { error: error.message || "Couldn't update your like." };
  const row = Array.isArray(data) ? data[0] : data;
  return { liked: !!row?.liked, count: Number(row?.like_count) || 0 };
}

export async function reportPost(id, reason) {
  const { error } = await supabase.rpc("report_post", { p_post: id, p_reason: reason });
  if (error) return { error: error.message || "Couldn't send your report." };
  return {};
}

// Deletes your own post and its file
export async function deletePost(id) {
  const { data, error } = await supabase.rpc("delete_post", { p_post: id });
  if (error) return { error: "Couldn't delete that post." };
  if (data) await supabase.storage.from("posts").remove([data]);
  return {};
}

// Comments
export async function fetchComments(postId, before = null, limit = 20) {
  const { data, error } = await supabase.rpc("post_comments", { p_post: postId, p_before: before, p_limit: limit });
  if (error) {
    return { error: error.message && error.message.length < 80 ? error.message : "Couldn't load comments." };
  }
  return { comments: data || [] };
}

export async function addComment(postId, body, parentId = null, mentionIds = []) {
  const { data, error } = await supabase.rpc("add_comment", {
    p_post: postId,
    p_body: body,
    p_parent: parentId,
    p_mentions: mentionIds,
  });
  if (error) return { error: error.message && error.message.length < 120 ? error.message : "Couldn't post your comment." };
  const row = Array.isArray(data) ? data[0] : data;
  return { comment: row };
}

export async function fetchReplies(parentId) {
  const { data, error } = await supabase.rpc("comment_replies", { p_parent: parentId, p_limit: 50 });
  if (error) return { error: "Couldn't load replies." };
  return { replies: data || [] };
}

export async function toggleCommentLike(id) {
  const { data, error } = await supabase.rpc("toggle_comment_like", { p_comment: id });
  if (error) return { error: "Couldn't update your like." };
  const row = Array.isArray(data) ? data[0] : data;
  return { liked: !!row?.liked, count: Number(row?.like_count) || 0 };
}

export async function reportComment(id, reason) {
  const { error } = await supabase.rpc("report_comment", { p_comment: id, p_reason: reason });
  if (error) return { error: error.message && error.message.length < 120 ? error.message : "Couldn't send your report." };
  return {};
}

export async function deleteComment(id) {
  const { error } = await supabase.rpc("delete_comment", { p_comment: id });
  if (error) return { error: "Couldn't delete that comment." };
  return {};
}

// Sharing a post sends it to one person in a chat. The message is just this tag, and the chat shows it as a post.
const SHARE_TAG = /^\[post:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]$/i;
export function sharedPostId(body) {
  const m = SHARE_TAG.exec(String(body || "").trim());
  return m ? m[1] : null;
}

export async function sharePost(partnerId, postId) {
  const res = await sendMessage(partnerId, `[post:${postId}]`);
  if (res.error) return { error: res.error };
  return {};
}

// One post by id (null when it was removed or you can't see it)
export async function fetchPost(id) {
  const { data, error } = await supabase.rpc("get_post", { p_post: id });
  if (error) return { error: "Couldn't load that post." };
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return { post: null };
  return { post: { ...row, like_count: Number(row.like_count) || 0, comment_count: Number(row.comment_count) || 0, url: postUrl(row.path) } };
}