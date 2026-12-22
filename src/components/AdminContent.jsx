import { useCallback, useEffect, useState } from "react";
import { useToast } from "./Toast.jsx";
import { supabase } from "../lib/supabase.js";
import { postUrl } from "../lib/posts.js";
import { formatWhen } from "../utils/data.js";

const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? "" : "s"}`;

async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  return error ? { error } : { data };
}

// Two-tap button: the first tap asks "Sure?", the second does it
function Sure({ label, sure, onGo, busy }) {
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    if (!ask) return undefined;
    const t = setTimeout(() => setAsk(false), 4000);
    return () => clearTimeout(t);
  }, [ask]);
  return (
    <button
      className="ad-small"
      style={ask ? { background: "#d93a5a", color: "#fff" } : undefined}
      disabled={busy}
      onClick={() => {
        if (!ask) setAsk(true);
        else {
          setAsk(false);
          onGo();
        }
      }}
    >
      {ask ? sure : label}
    </button>
  );
}

function Thumb({ kind, path, size = 96 }) {
  if (!path) return null;
  const style = { width: size, height: size, objectFit: "cover", borderRadius: 10, background: "#000", flexShrink: 0 };
  return kind === "video" ? (
    <video src={`${postUrl(path)}#t=0.1`} preload="metadata" muted playsInline controls style={style} />
  ) : (
    <img src={postUrl(path)} alt="" loading="lazy" style={style} />
  );
}

// How many reported or hidden posts, comments and Wall messages are waiting (shown as a number on the Content tab).
// The Wall part is optional, so the Content tab still works before the Wall SQL has been run.
export async function fetchContentCount() {
  const [p, c, w] = await Promise.all([rpc("admin_posts"), rpc("admin_comments"), rpc("admin_wall_posts")]);
  if (p.error || c.error) return 0;
  return (p.data || []).length + (c.data || []).length + (w.error ? 0 : (w.data || []).length);
}

/* The Content tab: posts, comments and Wall messages that people reported, or that were hidden after 3 reports.
   "Remove" deletes it for good. "Keep it" puts it back and clears the reports. */
export default function AdminContent({ onPerson, onCount }) {
  const toast = useToast();
  const [part, setPart] = useState("posts"); // posts | comments | wall
  const [posts, setPosts] = useState(null);
  const [comments, setComments] = useState(null);
  const [wall, setWall] = useState([]);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    const [p, c, w] = await Promise.all([rpc("admin_posts"), rpc("admin_comments"), rpc("admin_wall_posts")]);
    if (p.error || c.error) {
      setError("We couldn't load the reported content. Check that the admin SQL was run.");
      return;
    }
    setError("");
    setPosts(p.data || []);
    setComments(c.data || []);
    setWall(w.error ? [] : w.data || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Tell the tab how many are waiting, and keep it right as you remove or keep things
  useEffect(() => {
    if (posts && comments) onCount?.(posts.length + comments.length + wall.length);
  }, [posts, comments, wall, onCount]);

  async function removePost(p) {
    setBusyId(p.id);
    const res = await rpc("admin_remove_post", { p_post: p.id });
    if (res.error) {
      setBusyId(null);
      toast("We couldn't remove that post.", "err");
      return;
    }
    // The database gives back the file's path so the file goes too
    if (res.data) await supabase.storage.from("posts").remove([res.data]);
    setPosts((list) => list.filter((x) => x.id !== p.id));
    setComments((list) => (list || []).filter((x) => x.post_id !== p.id));
    setBusyId(null);
    toast("Post removed");
  }

  async function keepPost(p) {
    setBusyId(p.id);
    const res = await rpc("admin_restore_post", { p_post: p.id });
    setBusyId(null);
    if (res.error) {
      toast("We couldn't do that.", "err");
      return;
    }
    setPosts((list) => list.filter((x) => x.id !== p.id));
    toast("Kept. Reports cleared.");
  }

  async function removeComment(c) {
    setBusyId(c.id);
    const res = await rpc("admin_remove_comment", { p_comment: c.id });
    setBusyId(null);
    if (res.error) {
      toast("We couldn't remove that comment.", "err");
      return;
    }
    setComments((list) => list.filter((x) => x.id !== c.id && x.parent_id !== c.id));
    toast("Comment removed");
  }

  async function keepComment(c) {
    setBusyId(c.id);
    const res = await rpc("admin_restore_comment", { p_comment: c.id });
    setBusyId(null);
    if (res.error) {
      toast("We couldn't do that.", "err");
      return;
    }
    setComments((list) => list.filter((x) => x.id !== c.id));
    toast("Kept. Reports cleared.");
  }

  async function removeWall(w) {
    setBusyId(w.id);
    const res = await rpc("admin_remove_wall_post", { p_post: w.id });
    setBusyId(null);
    if (res.error) {
      toast("We couldn't remove that message.", "err");
      return;
    }
    setWall((list) => list.filter((x) => x.id !== w.id));
    toast("Message removed");
  }

  async function keepWall(w) {
    setBusyId(w.id);
    const res = await rpc("admin_restore_wall_post", { p_post: w.id });
    setBusyId(null);
    if (res.error) {
      toast("We couldn't do that.", "err");
      return;
    }
    setWall((list) => list.filter((x) => x.id !== w.id));
    toast("Kept. Reports cleared.");
  }

  if (error) {
    return (
      <div className="empty">
        <i className="ti ti-alert-triangle"></i>
        <h3>Couldn't load</h3>
        <p>{error}</p>
        <button className="ad-small" onClick={load}>Try again</button>
      </div>
    );
  }
  if (posts === null) return <p className="pg-note">Loading...</p>;

  const list = part === "posts" ? posts : part === "comments" ? comments : wall;
  const noun = part === "posts" ? "post" : part === "comments" ? "comment" : "message";

  return (
    <>
      <div className="pg-tabs" style={{ marginBottom: 12 }}>
        <button className={part === "posts" ? "on" : ""} onClick={() => setPart("posts")}>
          Posts
          {posts.length > 0 && <span className="tab-count">{posts.length}</span>}
        </button>
        <button className={part === "comments" ? "on" : ""} onClick={() => setPart("comments")}>
          Comments
          {comments.length > 0 && <span className="tab-count">{comments.length}</span>}
        </button>
        <button className={part === "wall" ? "on" : ""} onClick={() => setPart("wall")}>
          Wall
          {wall.length > 0 && <span className="tab-count">{wall.length}</span>}
        </button>
      </div>
      <p className="pg-note">
        Reported {part === "wall" ? "Wall messages" : part}, most reported first. Anything reported by 3 different people
        is already hidden from everyone.
        {part === "wall" && " Wall messages are anonymous to students. Only you can see who wrote one, so use it only to stop abuse."}
      </p>

      {list.length === 0 && (
        <div className="empty">
          <i className="ti ti-flag-off"></i>
          <h3>Nothing reported</h3>
          <p>When someone reports a {noun}, it shows up here.</p>
        </div>
      )}

      {part === "posts" &&
        posts.map((p) => (
          <div className="ev-card" key={p.id}>
            <div style={{ display: "flex", gap: 12 }}>
              <Thumb kind={p.kind} path={p.path} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <span className={`ad-pill ${p.hidden_at ? "open" : ""}`}>
                  {p.hidden_at ? "Hidden" : "Visible"} · {plural(p.report_count, "report")}
                </span>
                <div className="ev-meta" style={{ marginTop: 6 }}>
                  {p.author_name || "A deleted account"}
                  {p.author_uni ? ` · ${p.author_uni}` : ""} · {formatWhen(new Date(p.created_at).getTime())}
                </div>
                {p.caption && <p style={{ margin: "6px 0", overflowWrap: "anywhere" }}>{p.caption}</p>}
              </div>
            </div>
            {p.reasons?.length > 0 && <div className="ev-meta">Reasons: {[...new Set(p.reasons)].join(", ")}</div>}
            <div className="ad-row-actions">
              {p.author_name && (
                <button className="ad-small" onClick={() => onPerson?.(p.user_id)}>View {p.author_name}</button>
              )}
              <button className="ad-small" disabled={busyId === p.id} onClick={() => keepPost(p)}>Keep it</button>
              <Sure label="Remove post" sure="Tap again to remove" busy={busyId === p.id} onGo={() => removePost(p)} />
            </div>
          </div>
        ))}

      {part === "comments" &&
        comments.map((c) => (
          <div className="ev-card" key={c.id}>
            <span className={`ad-pill ${c.hidden_at ? "open" : ""}`}>
              {c.hidden_at ? "Hidden" : "Visible"} · {plural(c.report_count, "report")}
            </span>
            <div className="ev-meta" style={{ marginTop: 6 }}>
              {c.author_name || "A deleted account"} · {c.parent_id ? "a reply" : "a comment"} ·{" "}
              {formatWhen(new Date(c.created_at).getTime())}
            </div>
            <div style={{ display: "flex", gap: 12, alignItems: "flex-start", margin: "8px 0" }}>
              <Thumb kind={c.post_kind} path={c.post_path} size={56} />
              <p style={{ margin: 0, overflowWrap: "anywhere" }}>"{c.body}"</p>
            </div>
            {c.reasons?.length > 0 && <div className="ev-meta">Reasons: {[...new Set(c.reasons)].join(", ")}</div>}
            <div className="ad-row-actions">
              {c.author_name && (
                <button className="ad-small" onClick={() => onPerson?.(c.user_id)}>View {c.author_name}</button>
              )}
              <button className="ad-small" disabled={busyId === c.id} onClick={() => keepComment(c)}>Keep it</button>
              <Sure
                label={c.parent_id ? "Remove reply" : "Remove comment"}
                sure="Tap again to remove"
                busy={busyId === c.id}
                onGo={() => removeComment(c)}
              />
            </div>
          </div>
        ))}

      {part === "wall" &&
        wall.map((w) => (
          <div className="ev-card" key={w.id}>
            <span className={`ad-pill ${w.hidden_at ? "open" : ""}`}>
              {w.hidden_at ? "Hidden" : "Visible"} · {plural(w.report_count, "report")}
            </span>
            <div className="ev-meta" style={{ marginTop: 6 }}>
              Written by {w.author_name || "a deleted account"}
              {w.author_uni ? ` · ${w.author_uni}` : ""} · {formatWhen(new Date(w.created_at).getTime())}
            </div>
            <p style={{ margin: "8px 0", overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>"{w.body}"</p>
            {w.reasons?.length > 0 && <div className="ev-meta">Reasons: {[...new Set(w.reasons)].join(", ")}</div>}
            <div className="ad-row-actions">
              {w.author_name && (
                <button className="ad-small" onClick={() => onPerson?.(w.user_id)}>View {w.author_name}</button>
              )}
              <button className="ad-small" disabled={busyId === w.id} onClick={() => keepWall(w)}>Keep it</button>
              <Sure label="Remove message" sure="Tap again to remove" busy={busyId === w.id} onGo={() => removeWall(w)} />
            </div>
          </div>
        ))}
    </>
  );
}