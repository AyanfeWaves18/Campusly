import { supabase } from "./supabase.js";

// Storage takes a list of files to remove; send them in small batches
async function removeFiles(bucket, paths) {
  const list = Array.isArray(paths) ? paths.filter((p) => typeof p === "string" && p) : [];
  for (let i = 0; i < list.length; i += 100) {
    try {
      await supabase.storage.from(bucket).remove(list.slice(i, i + 100));
    } catch {
      /* one batch failing shouldn't stop the account from being deleted */
    }
  }
}

// Used when someone deletes their account: removes the photos and videos they sent in chats and groups,
// and the files of their public posts. The database says which files, and keeps the messages
// (now saying "This photo was removed.") for the other people.
export async function removeAllMyFiles() {
  try {
    const { data, error } = await supabase.rpc("release_my_media");
    if (error || !data) return;
    await removeFiles("chat-media", data.chat);
    await removeFiles("posts", data.posts);
  } catch {
    /* never block the deletion */
  }
}