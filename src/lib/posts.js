import { supabase } from "./supabase.js";
import { getUser } from "../utils/storage.js";
import { sendMessage } from "./chat.js";

export const MAX_SECONDS = 60; // one minute
export const MAX_BYTES = 50 * 1024 * 1024; // 50 MB, the most Supabase's free plan accepts
export const MAX_ITEMS = 10; // photos and videos in one post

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

// Every post carries "media": all its photos and videos in order, each with its link.
// Older posts (one file) get a list of one.
function shape(p) {
  const list = Array.isArray(p.media) && p.media.length ? p.media : [{ kind: p.kind, path: p.path, seconds: p.seconds }];
  return {
    ...p,
    like_count: Number(p.like_count) || 0,
    media: list.map((m) => ({ ...m, url: postUrl(m.path) })),
    url: postUrl(p.path),
  };
}

// Newest first. Pass the created_at of the last post you have to get the next page.
export async function fetchPosts(before = null, limit = 20) {
  const { data, error } = await supabase.rpc("feed_posts", { p_before: before, p_limit: limit });
  if (error) return { error: "Couldn't load posts. Check your connection and try again." };
  return { posts: (data || []).map(shape) };
}

// One person's posts, for their profile
export async function fetchUserPosts(userId, before = null, limit = 24) {
  const { data, error } = await supabase.rpc("user_posts", { p_user: userId, p_before: before, p_limit: limit });
  if (error) return { error: "Couldn't load posts. Check your connection and try again." };
  return { posts: (data || []).map(shape) };
}

// Find people by name (only people you're allowed to see)
export async function searchPeople(query) {
  const { data, error } = await supabase.rpc("search_people", { p_query: query, p_limit: 20 });
  if (error) return { error: "Search isn't working right now. Try again." };
  return { people: data || [] };
}

// Uploads the files into your own folder, then adds ONE post that holds them all.
// Pass items: [{ file, seconds }, ...] (up to 10). A single { file, seconds } still works.
export async function createPost({ items, file, seconds, caption, mentions = [], onProgress }) {
  const me = getUser()?.id;
  if (!me) return { error: "Log in first." };
  const list = items && items.length ? items : file ? [{ file, seconds }] : [];
  if (!list.length) return { error: "Add a photo or a video first." };
  if (list.length > MAX_ITEMS) return { error: `You can add up to ${MAX_ITEMS} photos or videos to one post.` };

  const prepared = [];
  for (const it of list) {
    const f = it.file;
    const label = list.length > 1 && f?.name ? `${f.name}: ` : "";
    if (!f || !isAllowedType(f)) {
      return { error: `${label}That file type isn't supported. Use JPG, PNG, WebP, GIF, MP4, WebM or MOV.` };
    }
    if (f.size > MAX_BYTES) {
      return { error: `${label}That file is over ${MAX_BYTES / 1024 / 1024} MB.` };
    }
    const mime = mimeOf(f);
    const kind = kindOf(f);
    prepared.push({
      file: f,
      mime,
      kind,
      seconds: kind === "video" ? Math.max(1, Math.min(MAX_SECONDS, Math.round(it.seconds || 1))) : null,
      path: `${me}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${TYPES[mime]}`,
      uploaded: false,
    });
  }

  // Upload up to 3 at a time
  let next = 0;
  let finished = 0;
  let failed = false;
  async function worker() {
    while (!failed) {
      const i = next++;
      if (i >= prepared.length) return;
      const p = prepared[i];
      const up = await supabase.storage
        .from("posts")
        .upload(p.path, p.file, { contentType: p.mime, cacheControl: "31536000", upsert: false });
      if (up.error) {
        failed = true;
        return;
      }
      p.uploaded = true;
      finished += 1;
      onProgress?.(finished, prepared.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, prepared.length) }, worker));

  const cleanup = () => {
    const paths = prepared.filter((p) => p.uploaded).map((p) => p.path);
    return paths.length ? supabase.storage.from("posts").remove(paths) : null; // don't leave files with no post
  };
  if (failed) {
    await cleanup();
    return { error: "The upload didn't go through. Check your connection and try again." };
  }

  const [first, ...rest] = prepared;
  const { data, error } = await supabase.rpc("create_post", {
    p_kind: first.kind,
    p_path: first.path,
    p_seconds: first.seconds,
    p_caption: caption || "",
    p_mentions: mentions,
    p_extra: rest.map((p) => ({ kind: p.kind, path: p.path, seconds: p.seconds })),
  });
  if (error) {
    await cleanup();
    return { error: error.message && error.message.length < 120 ? error.message : "Couldn't post that. Try again." };
  }
  return { id: data, path: first.path };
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

// Deletes your own post and all its files
export async function deletePost(id) {
  const listed = await supabase.rpc("post_files", { p_post: id }); // every file of the post, asked for before it is gone
  const files = !listed.error && Array.isArray(listed.data) ? listed.data : [];
  const { data, error } = await supabase.rpc("delete_post", { p_post: id });
  if (error) return { error: "Couldn't delete that post." };
  const all = [...new Set([...files, ...(data ? [data] : [])])];
  if (all.length) await supabase.storage.from("posts").remove(all);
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
  return { post: { ...shape(row), comment_count: Number(row.comment_count) || 0 } };
}