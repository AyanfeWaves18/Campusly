import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useToast } from "./Toast.jsx";
import { addComment, deleteComment, fetchComments } from "../lib/posts.js";
import "./Comments.css";

const PAGE = 20;
const MAX = 500;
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

/* The comments for one post, as a sheet from the bottom */
export default function Comments({ post, onClose, onCount }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [more, setMore] = useState(false);
  const [busyMore, setBusyMore] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const boxRef = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchComments(post.id, null, PAGE);
    if (res.error) {
      setLoadError(res.error);
    } else {
      setLoadError("");
      setItems(res.comments);
      setMore(res.comments.length === PAGE);
    }
    setLoading(false);
  }, [post.id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Grow the box as you type
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [text]);

  async function loadMore() {
    if (busyMore || !items.length) return;
    setBusyMore(true);
    const res = await fetchComments(post.id, items[items.length - 1].created_at, PAGE);
    setBusyMore(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    setItems((list) => [...list, ...res.comments.filter((c) => !list.some((x) => x.id === c.id))]);
    setMore(res.comments.length === PAGE);
  }

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    const res = await addComment(post.id, body);
    setSending(false);
    if (res.error || !res.comment) {
      toast(res.error || "Couldn't post your comment.", "err");
      return;
    }
    setText("");
    setItems((list) => [res.comment, ...list]);
    onCount?.(post.id, 1);
  }

  async function remove(c) {
    if (!window.confirm("Delete this comment?")) return;
    const res = await deleteComment(c.id);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    setItems((list) => list.filter((x) => x.id !== c.id));
    onCount?.(post.id, -1);
  }

  function onKeyDown(e) {
    // On a computer Enter sends and Shift+Enter makes a new line. On a phone Enter is a new line.
    const desktop = window.matchMedia && window.matchMedia("(pointer: fine)").matches;
    if (desktop && e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  function goTo(c) {
    onClose();
    navigate(c.is_mine ? "/profile" : `/user/${c.user_id}`);
  }

  return (
    <div className="cm-overlay" onClick={onClose}>
      <div className="cm-sheet" role="dialog" aria-label="Comments" onClick={(e) => e.stopPropagation()}>
        <div className="cm-head">
          <b>Comments</b>
          <button className="cm-close" onClick={onClose} aria-label="Close comments">
            <i className="ti ti-x"></i>
          </button>
        </div>

        <div className="cm-list">
          {loading ? (
            <p className="cm-note">Loading...</p>
          ) : loadError ? (
            <div className="cm-note">
              {loadError}
              <br />
              <button className="cm-link" onClick={load}>Try again</button>
            </div>
          ) : items.length === 0 ? (
            <p className="cm-note">No comments yet. Say something nice.</p>
          ) : (
            <>
              {items.map((c) => {
                const [a, b] = colorFor(c.user_id);
                return (
                  <div className="cm-item" key={c.id}>
                    <button className="cm-av" style={{ background: `linear-gradient(135deg, ${a}, ${b})` }} onClick={() => goTo(c)} aria-label={`Open ${c.author_name}'s profile`}>
                      {c.author_name?.[0] || "?"}
                    </button>
                    <div className="cm-body">
                      <div className="cm-meta">
                        <button onClick={() => goTo(c)}>{c.author_name || "Campusly user"}</button>
                        <span>{ago(c.created_at)}</span>
                      </div>
                      <p>{c.body}</p>
                    </div>
                    {c.can_delete && (
                      <button className="cm-del" onClick={() => remove(c)} aria-label="Delete comment">
                        <i className="ti ti-trash"></i>
                      </button>
                    )}
                  </div>
                );
              })}
              {more && (
                <button className="cm-link cm-more" onClick={loadMore} disabled={busyMore}>
                  {busyMore ? "Loading..." : "Load more"}
                </button>
              )}
            </>
          )}
        </div>

        <div className="cm-form">
          <textarea
            ref={boxRef}
            rows={1}
            value={text}
            maxLength={MAX}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Add a comment"
            aria-label="Add a comment"
          />
          <button className="cm-send" onClick={send} disabled={sending || !text.trim()}>
            {sending ? "..." : "Send"}
          </button>
        </div>
      </div>
    </div>
  );
}