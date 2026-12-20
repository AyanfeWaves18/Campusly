import { supabase } from "./supabase.js";
import { getUser } from "../utils/storage.js";
import { chatError } from "./chat.js";
import { sendGroupMedia } from "./groups.js";
import { RAW_VIDEO_MAX, startShrink } from "./videoShrink.js";

// Photos and videos in chats. Same limits as the database: 25 MB a file, videos up to one minute.
// Big videos are shrunk on the phone before they are checked against the 25 MB limit.
export const MAX_SECONDS = 60;
export const MAX_BYTES = 25 * 1024 * 1024;
const MAX_GIF_BYTES = 8 * 1024 * 1024;
const MAX_SIDE = 1280; // photos are shrunk to this many pixels on the long side
const PHOTO_QUALITY = 0.8;
const EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

const mimeOf = (file) => (file?.type || "").split(";")[0].toLowerCase();

function videoLength(url) {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    const done = (n) => {
      v.removeAttribute("src");
      v.load();
      resolve(n);
    };
    v.preload = "metadata";
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null);
    v.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
    v.src = url;
  });
}

// Shrinks a photo so it uploads fast and doesn't eat storage
async function shrinkPhoto(file) {
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    bitmap = null;
  }
  if (!bitmap) {
    // Older browsers: load it as a normal image
    const url = URL.createObjectURL(file);
    try {
      bitmap = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = url;
      });
    } catch {
      return null;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
  const w = bitmap.width || bitmap.naturalWidth;
  const h = bitmap.height || bitmap.naturalHeight;
  if (!w || !h) return null;
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; // transparent PNGs get a white background
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", PHOTO_QUALITY));
  if (!blob) return null;
  return new File([blob], "photo.jpg", { type: "image/jpeg" });
}

// Checks a picked file and gets it ready: { file, kind, seconds } or { error }
export async function prepareChatFile(file, opts = {}) {
  const mime = mimeOf(file);
  if (!EXT[mime]) {
    return { error: "That file type isn't supported. Send a photo or a video (JPG, PNG, WebP, GIF, MP4, WebM or MOV)." };
  }
  if (mime.startsWith("video/")) {
    if (file.size > RAW_VIDEO_MAX) return { error: `That video is over ${RAW_VIDEO_MAX / 1024 / 1024} MB. Try a shorter one.` };
    const url = URL.createObjectURL(file);
    const seconds = await videoLength(url);
    URL.revokeObjectURL(url);
    if (seconds && seconds > MAX_SECONDS + 0.5) return { error: "Videos can be up to 1 minute long." };
    // Big videos are shrunk on the phone first (720p), so they upload fast and fit the limit
    const job = startShrink(file, opts.onProgress);
    if (opts.onHandle) opts.onHandle(job);
    const r = await job.promise;
    if (r.cancelled) return { cancelled: true };
    if (r.file.size > MAX_BYTES) {
      return {
        error: r.shrunk
          ? `That video is still over ${MAX_BYTES / 1024 / 1024} MB after shrinking. Try a shorter one.`
          : `That video is over ${MAX_BYTES / 1024 / 1024} MB. Try a shorter one.`,
      };
    }
    return { file: r.file, kind: "video", seconds: seconds || null };
  }
  if (mime === "image/gif") {
    if (file.size > MAX_GIF_BYTES) return { error: "That GIF is too big. Keep it under 8 MB." };
    return { file, kind: "image", seconds: null };
  }
  const small = await shrinkPhoto(file);
  if (!small) return { error: "We couldn't read that photo. Try another one." };
  return { file: small, kind: "image", seconds: null };
}

const BUCKET = "chat-media";
const UPLOAD_FAILED = "The upload didn't go through. Check your connection and try again.";

// Starts uploading to your own folder right away and doesn't wait. Use it the moment a file is
// picked, so by the time Send is tapped most of the upload is already done.
// Answers { file, path, done }, where `done` settles to { ok: true } or { error: true }.
export function startUpload(file) {
  const me = getUser()?.id;
  const mime = mimeOf(file);
  const path = `${me}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${EXT[mime] || "bin"}`;
  if (!me) return { file, path, done: Promise.resolve({ error: true }) };
  const done = supabase.storage
    .from(BUCKET)
    .upload(path, file, { contentType: mime, upsert: false })
    .then((r) => (r.error ? { error: true } : { ok: true }))
    .catch(() => ({ error: true }));
  return { file, path, done };
}

// Throws away an upload that was never sent (the photo preview was closed)
export function discardUpload(upload) {
  if (!upload) return;
  upload.done.then((r) => {
    if (r.ok) supabase.storage.from(BUCKET).remove([upload.path]).catch(() => {});
  });
}

// Sends an upload as a message. If it didn't get through, it is tried once more.
export async function sendUploaded(partnerId, upload, kind, replyId = null) {
  if (!getUser()?.id) return { error: "Log in first." };
  let up = upload;
  let result = await up.done;
  if (result.error) {
    up = startUpload(upload.file);
    result = await up.done;
    if (result.error) return { error: UPLOAD_FAILED };
  }
  const args = { target: partnerId, p_path: up.path, p_kind: kind };
  if (replyId) args.p_reply = replyId;
  const { data, error } = await supabase.rpc("send_media_message", args);
  if (error) {
    await supabase.storage.from(BUCKET).remove([up.path]); // don't leave a file with no message
    return { error: chatError(error), code: (error.message || "").trim() };
  }
  return { message: Array.isArray(data) ? data[0] : data };
}

// Same, but to a group. If it didn't get through, it is tried once more.
export async function sendGroupUploaded(groupId, upload, kind, replyId = null) {
  if (!getUser()?.id) return { error: "Log in first." };
  let up = upload;
  let result = await up.done;
  if (result.error) {
    up = startUpload(upload.file);
    result = await up.done;
    if (result.error) return { error: UPLOAD_FAILED };
  }
  const res = await sendGroupMedia(groupId, up.path, kind, replyId);
  if (res.error) {
    await supabase.storage.from(BUCKET).remove([up.path]); // don't leave a file with no message
    return { error: res.error };
  }
  return { message: res.message };
}

// Uploads the file, then sends it as a message (both steps, one after the other)
export async function sendChatMedia(partnerId, file, kind, replyId = null) {
  return sendUploaded(partnerId, startUpload(file), kind, replyId);
}

// Temporary viewing links for photos and videos (good for six hours)
export async function loadMediaUrls(paths) {
  if (!paths.length) return {};
  const { data, error } = await supabase.storage.from("chat-media").createSignedUrls(paths, 6 * 60 * 60);
  if (error || !data) return {};
  const map = {};
  data.forEach((row) => {
    if (row.signedUrl && row.path) map[row.path] = row.signedUrl;
  });
  return map;
}