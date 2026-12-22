import { useCallback, useEffect, useRef, useState } from "react";
import AppLayout from "../components/AppLayout.jsx";
import { useToast } from "../components/Toast.jsx";
import { reportReasons } from "../utils/options.js";
import { useBackClose } from "../lib/backClose.js";
import { deleteWallPost, fetchWall, postToWall, reportWallPost, toggleWallLike } from "../lib/wall.js";
import "../components/Modals.css";
import "./Inner.css";
import "./Wall.css";

const PAGE = 20;
const MAX = 280;
// A colour from the message id, so every message has its own look. It says nothing about who wrote it.
const COLORS = [
  ["#7c4dff", "#ff3d81"],
  ["#1fb5a5", "#7c4dff"],
  ["#ff7a45", "#ff3d81"],
  ["#3b82f6", "#1fb5a5"],
  ["#f59e0b", "#ef4444"],
];
const colorFor = (id) => COLORS[[...String(id)].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length];

function ago(ts) {
  const s = Math.max(0, Math.floor((Date.now() - new Date(ts).getTime()) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/* The sheet that opens from the "..." on a message: report it, or delete it if it's yours */
function MessageSheet({ post, onClose, onGone }) {
  const toast = useToast();
  const [step, setStep] = useState("menu"); // menu | report | delete
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useBackClose(onClose);

  async function doReport() {
    if (!reason) {
      toast("Pick a reason first.", "err");
      return;
    }
    setBusy(true);
    const res = await reportWallPost(post.id, reason);
    setBusy(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    toast("Thanks. We'll look at it.");
    onClose();
  }

  async function doDelete() {
    setBusy(true);
    const res = await deleteWallPost(post.id);
    setBusy(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    toast("Message deleted");
    onGone(post.id);
    onClose();
  }

  return (
    <div className="md-overlay" onClick={onClose}>
      <div className="md-sheet" onClick={(e) => e.stopPropagation()}>
        <h2>{post.is_mine ? "Your message" : "This message"}</h2>

        {step === "menu" && (
          <div className="md-list">
            {post.is_mine ? (
              <button onClick={() => setStep("delete")}><i className="ti ti-trash"></i> Delete message</button>
            ) : (
              <button onClick={() => setStep("report")}><i className="ti ti-flag"></i> Report message</button>
            )}
            <button className="ghost" onClick={onClose}>Cancel</button>
          </div>
        )}

        {step === "report" && (
          <>
            <p className="md-text">Why are you reporting this message?</p>
            <div className="md-reasons">
              {reportReasons.map((r) => (
                <label key={r} className={reason === r ? "on" : ""}>
                  <input type="radio" name="wall-reason" checked={reason === r} onChange={() => setReason(r)} />
                  {r}
                </label>
              ))}
            </div>
            <div className="md-row">
              <button className="md-btn ghost" onClick={() => setStep("menu")} disabled={busy}>Back</button>
              <button className="md-btn" onClick={doReport} disabled={busy}>{busy ? "Sending..." : "Send report"}</button>
            </div>
          </>
        )}

        {step === "delete" && (
          <>
            <p className="md-text">Delete this message? This can't be undone.</p>
            <div className="md-row">
              <button className="md-btn ghost" onClick={() => setStep("menu")} disabled={busy}>Back</button>
              <button className="md-btn danger" onClick={doDelete} disabled={busy}>{busy ? "Deleting..." : "Delete"}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function Wall() {
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const [busyMore, setBusyMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sheet, setSheet] = useState(null);
  const liking = useRef(new Set());

  // quiet = refresh in place, without flashing the loading placeholders
  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    const res = await fetchWall(null, PAGE);
    setRefreshing(false);
    setLoading(false);
    if (res.error) {
      if (quiet) toastRef.current(res.error, "err");
      else setError(res.error);
      return;
    }
    setError("");
    setItems(res.posts);
    setMore(res.posts.length === PAGE);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function loadMore() {
    if (busyMore || !items.length) return;
    setBusyMore(true);
    const res = await fetchWall(items[items.length - 1].created_at, PAGE);
    setBusyMore(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    const added = res.posts.filter((p) => !items.some((x) => x.id === p.id));
    setItems((list) => [...list, ...added]);
    setMore(res.posts.length === PAGE);
  }

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    if (body.length > MAX) {
      toast(`Keep it to ${MAX} characters.`, "err");
      return;
    }
    setSending(true);
    const res = await postToWall(body);
    setSending(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    setText("");
    setItems((list) => [
      { id: res.id, body, created_at: new Date().toISOString(), like_count: 0, liked_by_me: false, is_mine: true },
      ...list,
    ]);
    toast("Posted anonymously");
  }

  async function like(p) {
    if (liking.current.has(p.id)) return;
    liking.current.add(p.id);
    const flip = (liked, count) =>
      setItems((list) => list.map((x) => (x.id === p.id ? { ...x, liked_by_me: liked, like_count: count } : x)));
    flip(!p.liked_by_me, Math.max(0, p.like_count + (p.liked_by_me ? -1 : 1)));
    const res = await toggleWallLike(p.id);
    liking.current.delete(p.id);
    if (res.error) {
      flip(p.liked_by_me, p.like_count); // put it back
      toast(res.error, "err");
      return;
    }
    flip(res.liked, res.count);
  }

  const left = MAX - text.length;

  return (
    <AppLayout>
      <div className="in-wrap">
        <div className="in-card wl-card">
          <div className="wl-head">
            <h2><i className="ti ti-ghost"></i> The Wall</h2>
            <button
              className={`wl-refresh ${refreshing ? "spin" : ""}`}
              onClick={() => load(true)}
              disabled={refreshing || loading}
              aria-label="Refresh the Wall"
            >
              <i className="ti ti-refresh"></i>
            </button>
          </div>
          <p className="wl-sub">Say it anonymously. Everyone on Campusly can read it, like it and report it.</p>

          <div className="wl-compose">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="What's on your mind? Nobody will know it's you."
              maxLength={MAX + 40}
              rows={3}
              aria-label="Write an anonymous message"
            />
            <div className="wl-compose-row">
              <span className={`wl-count ${left < 0 ? "over" : left < 30 ? "low" : ""}`}>{left}</span>
              <button className="wl-send" onClick={send} disabled={sending || !text.trim() || left < 0}>
                {sending ? "Posting..." : "Post anonymously"}
              </button>
            </div>
            <p className="wl-rules">
              No links, phone numbers or @names, and be kind. Other students can't see who wrote a message. If one is
              reported, Campusly's admins can.
            </p>
          </div>

          {loading && (
            <div className="wl-skel" aria-hidden="true">
              <span></span><span></span><span></span>
            </div>
          )}

          {!loading && error && (
            <div className="empty">
              <i className="ti ti-wifi-off"></i>
              <h3>Couldn't load</h3>
              <p>{error}</p>
              <button className="wl-send" onClick={() => load()}>Try again</button>
            </div>
          )}

          {!loading && !error && items.length === 0 && (
            <div className="empty">
              <i className="ti ti-ghost"></i>
              <h3>It's quiet here</h3>
              <p>Be the first to say something.</p>
            </div>
          )}

          {!loading &&
            !error &&
            items.map((p) => {
              const [a, b] = colorFor(p.id);
              return (
                <div className="wl-msg" key={p.id}>
                  <span className="wl-av" style={{ background: `linear-gradient(135deg, ${a}, ${b})` }} aria-hidden="true">
                    <i className="ti ti-ghost"></i>
                  </span>
                  <div className="wl-body">
                    <div className="wl-meta">
                      <span>Anonymous{p.is_mine ? " (you)" : ""}</span>
                      <span>{ago(p.created_at)}</span>
                    </div>
                    <p className="wl-text">{p.body}</p>
                    <div className="wl-actions">
                      <button
                        className={p.liked_by_me ? "on" : ""}
                        onClick={() => like(p)}
                        aria-label={p.liked_by_me ? "Unlike" : "Like"}
                        aria-pressed={p.liked_by_me}
                      >
                        <i className={`ti ${p.liked_by_me ? "ti-heart-filled" : "ti-heart"}`}></i>
                        {p.like_count > 0 && <span>{p.like_count}</span>}
                      </button>
                      <button onClick={() => setSheet(p)} aria-label="More options">
                        <i className="ti ti-dots"></i>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

          {!loading && !error && more && (
            <button className="wl-more" onClick={loadMore} disabled={busyMore}>
              {busyMore ? "Loading..." : "Show more"}
            </button>
          )}
        </div>
      </div>

      {sheet && (
        <MessageSheet
          post={sheet}
          onClose={() => setSheet(null)}
          onGone={(id) => setItems((list) => list.filter((x) => x.id !== id))}
        />
      )}
    </AppLayout>
  );
}