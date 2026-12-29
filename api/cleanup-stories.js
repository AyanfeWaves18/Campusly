// Daily clean-up of expired stories (run by Vercel on a schedule, see vercel.json).
//
// For each batch of expired stories it:
//   1. asks the database for their ids and file paths,
//   2. deletes the files from the "stories" storage bucket,
//   3. only then asks the database to delete the story rows.
// If a file can't be deleted, the rows stay and it is tried again the next day.
//
// Secrets (set in Vercel > Settings > Environment Variables, never in the code):
//   CRON_SECRET          - Vercel sends it with every scheduled run; anything else is refused
//   SUPABASE_SECRET_KEY  - the Supabase secret key. It only ever lives here on the server.
import { createClient } from "@supabase/supabase-js";
import { timingSafeEqual } from "node:crypto";

const BATCH = 100;
const TIME_BUDGET_MS = 6000; // stop starting new batches after this; the rest waits for tomorrow

function sameSecret(got, want) {
  const a = Buffer.from(String(got || ""));
  const b = Buffer.from(String(want || ""));
  return a.length === b.length && timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ ok: false });
  }

  // Only Vercel's scheduler knows CRON_SECRET. Without it (or with a wrong one) nothing happens.
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || !sameSecret(req.headers.authorization, `Bearer ${cronSecret}`)) {
    return res.status(401).json({ ok: false });
  }

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    console.error("cleanup-stories: SUPABASE_SECRET_KEY or the Supabase URL is not set");
    return res.status(500).json({ ok: false });
  }

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const started = Date.now();
  let files = 0;
  let rows = 0;

  while (Date.now() - started < TIME_BUDGET_MS) {
    const { data: batch, error } = await db.rpc("expired_story_batch", { p_limit: BATCH });
    if (error) {
      console.error("cleanup-stories: could not list expired stories:", error.message);
      return res.status(500).json({ ok: false, files, rows });
    }
    if (!batch || batch.length === 0) break;

    const paths = batch.map((s) => s.path).filter(Boolean); // text stories have no file
    if (paths.length > 0) {
      const { data: removed, error: removeError } = await db.storage.from("stories").remove(paths);
      if (removeError) {
        // Leave the rows alone, so the files are not forgotten. Tomorrow's run tries again.
        console.error("cleanup-stories: could not delete files:", removeError.message);
        return res.status(500).json({ ok: false, files, rows });
      }
      files += (removed || []).length;
    }

    const { data: gone, error: finishError } = await db.rpc("finish_expired_stories", {
      p_ids: batch.map((s) => s.id),
    });
    if (finishError) {
      console.error("cleanup-stories: could not delete story rows:", finishError.message);
      return res.status(500).json({ ok: false, files, rows });
    }
    rows += gone || 0;

    if (!gone || batch.length < BATCH) break; // nothing more to do (or nothing was deleted: don't loop)
  }

  console.log(`cleanup-stories: removed ${files} files and ${rows} stories`);
  return res.status(200).json({ ok: true, files, rows });
}