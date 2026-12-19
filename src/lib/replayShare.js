import { prepareChatFile, sendChatMedia } from "./media.js";

// Can this phone or browser hand a picture to other apps (WhatsApp, Instagram, Messages...)?
export function canShareFiles(file) {
  try {
    return typeof navigator !== "undefined" && !!navigator.share && !!navigator.canShare && navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

// Opens the phone's own share menu with the picture
export async function shareToApps(file, year) {
  try {
    await navigator.share({
      files: [file],
      title: `My ${year} on Campusly`,
      text: `My ${year} on Campusly. Meet students on your campus and beyond.`,
    });
    return { ok: true };
  } catch (e) {
    if (e && e.name === "AbortError") return { cancelled: true }; // they just closed the menu
    return { error: "We couldn't open the share menu. Save the image instead." };
  }
}

// Downloads the picture
export function saveImage(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// Sends the picture to someone on Campusly as a normal photo message
export async function sendToPerson(partnerId, file) {
  const prep = await prepareChatFile(file);
  if (prep.error) return { error: prep.error };
  return sendChatMedia(partnerId, prep.file, prep.kind);
}