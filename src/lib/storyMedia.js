import { STORY_MAX_BYTES, STORY_VIDEO_SECONDS } from "./stories.js";
import { RAW_VIDEO_MAX, startShrink } from "./videoShrink.js";

const VIDEO_EXT = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" };

async function readImage(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("bad image"));
      };
      img.src = url;
    });
  }
}

// Shrinks a photo to at most 1080 pixels on the long side, as a JPEG. Throws an Error with a friendly message.
export async function prepareStoryPhoto(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error("Pick a photo.");
  let img;
  try {
    img = await readImage(file);
  } catch {
    throw new Error("Couldn't read that photo. Try a different one.");
  }
  const w = img.width || img.naturalWidth;
  const h = img.height || img.naturalHeight;
  if (!w || !h) throw new Error("Couldn't read that photo. Try a different one.");
  const scale = Math.min(1, 1080 / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error("Couldn't prepare that photo. Try a different one.");
  if (blob.size > STORY_MAX_BYTES) throw new Error("That photo is too big.");
  return { blob, contentType: "image/jpeg", ext: "jpg" };
}

// Checks a video's type, size and length, then shrinks it on the phone (720p MP4) so it uploads fast.
// opts.onProgress gets 0 to 1 while it shrinks, opts.onHandle gets { cancel } so the screen can stop it.
// Answers { blob, contentType, ext }, or { cancelled: true }. Throws an Error with a friendly message.
export async function prepareStoryVideo(file, opts = {}) {
  const ext = VIDEO_EXT[file?.type];
  if (!ext) throw new Error("That video type isn't supported. Use an MP4 or MOV video.");
  const mb = (n) => Math.round(n / 1024 / 1024);
  if (file.size > RAW_VIDEO_MAX) throw new Error(`That video is too big (${mb(RAW_VIDEO_MAX)} MB at most). Try a shorter one.`);
  const seconds = await new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(v.duration);
    };
    v.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(NaN);
    };
    v.src = url;
  });
  if (!Number.isFinite(seconds)) throw new Error("Couldn't read that video. Try a different one.");
  if (seconds > STORY_VIDEO_SECONDS + 0.5) throw new Error(`Stories can be up to ${STORY_VIDEO_SECONDS} seconds.`);

  // Big videos are shrunk first. If this phone can't do it, the original is used as it is.
  const job = startShrink(file, opts.onProgress);
  if (opts.onHandle) opts.onHandle(job);
  const r = await job.promise;
  if (r.cancelled) return { cancelled: true };
  if (r.file.size > STORY_MAX_BYTES) {
    throw new Error(
      r.shrunk
        ? `That video is still over ${mb(STORY_MAX_BYTES)} MB after shrinking. Try a shorter one.`
        : `That video is over ${mb(STORY_MAX_BYTES)} MB and this phone can't shrink it. Try a shorter one.`
    );
  }
  return r.shrunk ? { blob: r.file, contentType: "video/mp4", ext: "mp4" } : { blob: file, contentType: file.type, ext };
}