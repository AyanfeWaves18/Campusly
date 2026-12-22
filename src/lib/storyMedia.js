import { STORY_MAX_BYTES, STORY_VIDEO_SECONDS } from "./stories.js";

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

// Checks a video's type, size and length. (Shrinking big videos on the phone can be added here later.)
export async function prepareStoryVideo(file) {
  const ext = VIDEO_EXT[file?.type];
  if (!ext) throw new Error("That video type isn't supported. Use an MP4 or MOV video.");
  if (file.size > STORY_MAX_BYTES) throw new Error("That video is too big (25 MB at most). Try a shorter one.");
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
  return { blob: file, contentType: file.type, ext };
}