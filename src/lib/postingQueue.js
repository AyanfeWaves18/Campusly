// Posts that are uploading in the background.
// This lives outside React on purpose: the upload keeps going when you leave
// the Posts tab or change pages, and the "uploaded" message still shows.
import { useSyncExternalStore } from "react";
import { createPost } from "./posts.js";

let jobs = [];
const listeners = new Set();
let counter = 0;

function emit(next) {
  jobs = next;
  listeners.forEach((fn) => fn());
  syncGuard();
}

function patch(id, change) {
  emit(jobs.map((j) => (j.id === id ? { ...j, ...change } : j)));
}

function drop(id) {
  const job = jobs.find((j) => j.id === id);
  if (job?.thumb) URL.revokeObjectURL(job.thumb);
  emit(jobs.filter((j) => j.id !== id));
}

// Keep the file and the toast out of the snapshot React sees
const secret = new Map();

function offline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

async function run(id) {
  const hold = secret.get(id);
  if (!hold) return;
  patch(id, { state: "sending", error: "" });
  let res;
  try {
    res = await createPost(hold.input);
  } catch {
    res = { error: "Something went wrong while posting." };
  }
  if (!jobs.some((j) => j.id === id)) return; // discarded while uploading
  if (res && !res.error) {
    secret.delete(id);
    drop(id);
    hold.toast("Your post has been uploaded successfully.");
    window.dispatchEvent(new Event("campusly:posted"));
    return;
  }
  if (offline()) {
    // No connection: wait, and try again on its own when it's back
    patch(id, { state: "waiting", error: "" });
    return;
  }
  const error = res?.error || "Your post didn't upload.";
  patch(id, { state: "failed", error });
  hold.toast(error, "err");
}

export function startPosting(input, toast) {
  const id = ++counter;
  const isVideo = /^video\//.test(input.file?.type || "") || /\.(mp4|webm|mov)$/i.test(input.file?.name || "");
  secret.set(id, { input, toast });
  const thumb = !isVideo && input.file ? URL.createObjectURL(input.file) : "";
  emit([...jobs, { id, state: "sending", error: "", isVideo, thumb, caption: input.caption || "" }]);
  run(id);
  return id;
}

export function retryPosting(id) {
  const job = jobs.find((j) => j.id === id);
  if (job && job.state !== "sending") run(id);
}

export function discardPosting(id) {
  secret.delete(id);
  drop(id);
}

export function postingJobs() {
  return jobs;
}

export function usePostingJobs() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => jobs,
    () => jobs
  );
}

// Back online: send whatever was waiting
if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    jobs.filter((j) => j.state === "waiting").forEach((j) => run(j.id));
  });
}

// Closing the tab mid-upload loses the post, so ask first (desktop browsers; phones ignore this)
let guarding = false;
function guard(e) {
  e.preventDefault();
  e.returnValue = "";
}
function syncGuard() {
  if (typeof window === "undefined") return;
  const active = jobs.some((j) => j.state === "sending");
  if (active && !guarding) {
    window.addEventListener("beforeunload", guard);
    guarding = true;
  } else if (!active && guarding) {
    window.removeEventListener("beforeunload", guard);
    guarding = false;
  }
}