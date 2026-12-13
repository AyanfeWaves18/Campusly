import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import Avatar from "./Avatar.jsx";
import { useToast } from "./Toast.jsx";
import { getUser } from "../utils/storage.js";
import { useBackClose } from "../lib/backClose.js";
import { loadPhotoUrls } from "../lib/photos.js";
import { reportReasons } from "../utils/options.js";
import {
  addComment,
  deleteComment,
  fetchComments,
  fetchReplies,
  reportComment,
  searchPeople,
  toggleCommentLike,
} from "../lib/posts.js";
import "./Modals.css";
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

const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* The text of a comment, with tagged people as links to their profiles */
function CommentText({ c, onProfile }) {
  const tags = Array.isArray(c.mentions) ? c.mentions : [];
  if (!tags.length) return c.body;
  const re = new RegExp(`(@(?:${tags.map((t) => escapeRe(t.name)).join("|")}))`, "g");
  return c.body.split(re).map((part, i) => {
    const hit = part.startsWith("@") ? tags.find((t) => `@${t.name}` === part) : null;
    return hit ? (
      <button
        key={i}
        className="cm-tag"
        onClick={(e) => {
          e.stopPropagation();
          onProfile({ user_id: hit.id, is_mine: hit.id === getUser()?.id });
        }}
      >
        {part}
      </button>
    ) : (
      part
    );
  });
}

/* One comment or reply */
function Row({ c, reply, photo, onLike, onReply, onMenu, onProfile }) {
  const [a, b] = colorFor(c.user_id);
  return (
    <div className={`cm-item ${reply ? "is-reply" : ""}`}>
      <button
        className="cm-av"
        style={photo ? undefined : { background: `linear-gradient(135deg, ${a}, ${b})` }}
        onClick={() => onProfile(c)}
        aria-label={`Open ${c.author_name}'s profile`}
      >
        {photo ? <img src={photo} alt="" /> : c.author_name?.[0] || "?"}
      </button>
      <div className="cm-body">
        <div className="cm-meta">
          <button onClick={() => onProfile(c)}>{c.author_name || "Campusly user"}</button>
          {c.is_creator && <em className="cm-creator">Creator</em>}
          <span>{ago(c.created_at)}</span>
        </div>
        <p className="cm-text" onClick={() => onReply(c)}><CommentText c={c} onProfile={onProfile} /></p>
        <div className="cm-acts">
          <button onClick={() => onReply(c)}>Reply</button>
        </div>
      </div>
      <button
        className={`cm-heart ${c.liked_by_me ? "on" : ""}`}
        onClick={() => onLike(c)}
        aria-label={c.liked_by_me ? "Unlike comment" : "Like comment"}
        aria-pressed={c.liked_by_me}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill={c.liked_by_me ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" />
        </svg>
        {c.like_count > 0 && <span>{c.like_count}</span>}
      </button>
      <button className="cm-more-btn" onClick={() => onMenu(c)} aria-label="More options">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.7" />
          <circle cx="12" cy="12" r="1.7" />
          <circle cx="19" cy="12" r="1.7" />
        </svg>
      </button>
    </div>
  );
}

/* Report or delete one comment */
function CommentMenu({ c, onClose, onDeleted }) {
  const toast = useToast();
  useBackClose(onClose);
  const [step, setStep] = useState("menu");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function doReport() {
    if (!reason) {
      toast("Pick a reason first", "err");
      return;
    }
    setBusy(true);
    const res = await reportComment(c.id, reason);
    setBusy(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    toast("Report sent. Thanks for keeping Campusly safe.");
    onClose();
  }

  async function doDelete() {
    setBusy(true);
    const res = await deleteComment(c.id);
    setBusy(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    toast("Comment deleted");
    onDeleted(c);
    onClose();
  }

  return (
    <div className="cm-menuwrap">
      <div className="md-overlay" onClick={onClose}>
        <div className="md-sheet" onClick={(e) => e.stopPropagation()}>
          <h2>{c.is_mine ? "Your comment" : `${c.author_name}'s comment`}</h2>

          {step === "menu" && (
            <div className="md-list">
              {c.can_delete && (
                <button onClick={() => setStep("delete")}><i className="ti ti-trash"></i> Delete comment</button>
              )}
              {!c.is_mine && (
                <button onClick={() => setStep("report")}><i className="ti ti-flag"></i> Report comment</button>
              )}
              <button className="ghost" onClick={onClose}>Cancel</button>
            </div>
          )}

          {step === "report" && (
            <>
              <p className="md-text">Why are you reporting this comment?</p>
              <div className="md-reasons">
                {reportReasons.map((r) => (
                  <label key={r} className={reason === r ? "on" : ""}>
                    <input type="radio" name="comment-reason" checked={reason === r} onChange={() => setReason(r)} />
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
              <p className="md-text">
                Delete this comment? This can't be undone.
                {!c.parent_id && c.reply_count > 0 ? " The replies under it go too." : ""}
              </p>
              <div className="md-row">
                <button className="md-btn ghost" onClick={() => setStep("menu")} disabled={busy}>Back</button>
                <button className="md-btn danger" onClick={doDelete} disabled={busy}>{busy ? "Deleting..." : "Delete"}</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* The comments for one post, as a sheet from the bottom */
export default function Comments({ post, onClose, onCount }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [replies, setReplies] = useState({}); // parent id -> { list, open, loading }
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [more, setMore] = useState(false);
  const [busyMore, setBusyMore] = useState(false);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState(null); // { parentId, name }
  const [sending, setSending] = useState(false);
  const [menu, setMenu] = useState(null);
  const [tags, setTags] = useState([]); // people tagged so far: { id, name }
  const [pick, setPick] = useState(null); // { token, results, busy } while typing @name
  const [photos, setPhotos] = useState({}); // photo path -> viewing link
  const asked = useRef(new Set());
  const boxRef = useRef(null);
  const pickReq = useRef(0);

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

  useBackClose(onClose);

  // Profile photos of the people who commented
  useEffect(() => {
    const all = [...items, ...Object.values(replies).flatMap((r) => r.list || [])];
    const need = [...new Set(all.map((x) => x.author_photo).filter((p) => p && !p.startsWith("data:") && !asked.current.has(p)))];
    if (!need.length) return;
    need.forEach((p) => asked.current.add(p));
    loadPhotoUrls(need)
      .then((map) => setPhotos((cur) => ({ ...cur, ...map })))
      .catch(() => {});
  }, [items, replies]);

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

  async function openReplies(id) {
    const cur = replies[id];
    if (cur?.open) {
      setReplies((r) => ({ ...r, [id]: { ...cur, open: false } }));
      return;
    }
    if (cur?.list) {
      setReplies((r) => ({ ...r, [id]: { ...cur, open: true } }));
      return;
    }
    setReplies((r) => ({ ...r, [id]: { list: [], open: true, loading: true } }));
    const res = await fetchReplies(id);
    if (res.error) {
      toast(res.error, "err");
      setReplies((r) => ({ ...r, [id]: { list: null, open: false, loading: false } }));
      return;
    }
    setReplies((r) => ({ ...r, [id]: { list: res.replies, open: true, loading: false } }));
  }

  // Like a comment or a reply: show it straight away, then settle on the real count
  async function like(c) {
    const apply = (liked, count) => {
      const edit = (x) => (x.id === c.id ? { ...x, liked_by_me: liked, like_count: count } : x);
      setItems((list) => list.map(edit));
      setReplies((r) => {
        const next = {};
        Object.keys(r).forEach((k) => {
          next[k] = r[k].list ? { ...r[k], list: r[k].list.map(edit) } : r[k];
        });
        return next;
      });
    };
    apply(!c.liked_by_me, Math.max(0, c.like_count + (c.liked_by_me ? -1 : 1)));
    const res = await toggleCommentLike(c.id);
    if (res.error) {
      apply(c.liked_by_me, c.like_count);
      toast(res.error, "err");
      return;
    }
    apply(res.liked, res.count);
  }

  // Typing @name opens a list of people to tag
  function onType(e) {
    const v = e.target.value;
    setText(v);
    const caret = e.target.selectionStart ?? v.length;
    const m = /(^|\s)@([^\s@]{0,30})$/.exec(v.slice(0, caret));
    if (!m) {
      pickReq.current++;
      setPick(null);
      return;
    }
    const token = m[2];
    if (token.length < 2) {
      pickReq.current++;
      setPick({ token, results: [], busy: false });
      return;
    }
    const id = ++pickReq.current;
    setPick({ token, results: [], busy: true });
    setTimeout(async () => {
      if (id !== pickReq.current) return;
      const res = await searchPeople(token);
      if (id !== pickReq.current) return;
      setPick({ token, results: res.people || [], busy: false });
    }, 250);
  }

  function choose(p) {
    const el = boxRef.current;
    const caret = el?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/@[^\s@]{0,30}$/, `@${p.name} `);
    const after = text.slice(caret);
    setText(before + after);
    setTags((t) => (t.some((x) => x.id === p.id) ? t : [...t, { id: p.id, name: p.name }]));
    pickReq.current++;
    setPick(null);
    setTimeout(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(before.length, before.length);
      }
    }, 0);
  }

  // The @ button: puts an @ at the cursor and starts the list
  function insertAt() {
    const el = boxRef.current;
    const caret = el?.selectionStart ?? text.length;
    const lead = caret > 0 && !/\s/.test(text[caret - 1]) ? " " : "";
    const next = `${text.slice(0, caret)}${lead}@${text.slice(caret)}`;
    setText(next);
    setPick({ token: "", results: [], busy: false });
    setTimeout(() => {
      if (el) {
        el.focus();
        const pos = caret + lead.length + 1;
        el.setSelectionRange(pos, pos);
      }
    }, 0);
  }

  // Tapping a comment (or Reply) points the box at it
  function startReply(c) {
    const parentId = c.parent_id || c.id;
    setReplyTo({ parentId, name: c.author_name || "Campusly user" });
    // Replying to a reply: start with their name so it's clear who you mean, and they get told
    const tagThem = c.parent_id && !c.is_mine && c.author_name;
    setText(tagThem ? `@${c.author_name} ` : "");
    setTags(tagThem ? [{ id: c.user_id, name: c.author_name }] : []);
    setPick(null);
    setTimeout(() => {
      const el = boxRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }, 0);
  }

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    // Only people whose @name is still in the text
    const ids = tags.filter((t) => body.includes(`@${t.name}`)).map((t) => t.id);
    const res = await addComment(post.id, body, replyTo?.parentId || null, ids);
    setSending(false);
    if (res.error || !res.comment) {
      toast(res.error || "Couldn't post your comment.", "err");
      return;
    }
    const added = res.comment;
    setText("");
    setTags([]);
    setPick(null);
    setReplyTo(null);
    if (added.parent_id) {
      const pid = added.parent_id;
      setItems((list) => list.map((x) => (x.id === pid ? { ...x, reply_count: (x.reply_count || 0) + 1 } : x)));
      setReplies((r) => {
        const cur = r[pid];
        // If the replies aren't loaded yet, they load fresh when opened (and will include this one)
        return cur?.list ? { ...r, [pid]: { ...cur, open: true, list: [...cur.list, added] } } : r;
      });
      if (!replies[pid]?.list) openReplies(pid);
    } else {
      setItems((list) => [added, ...list]);
    }
    onCount?.(post.id, 1);
  }

  function deleted(c) {
    if (c.parent_id) {
      setReplies((r) => ({ ...r, [c.parent_id]: { ...r[c.parent_id], list: (r[c.parent_id].list || []).filter((x) => x.id !== c.id) } }));
      setItems((list) => list.map((x) => (x.id === c.parent_id ? { ...x, reply_count: Math.max(0, (x.reply_count || 0) - 1) } : x)));
      onCount?.(post.id, -1);
    } else {
      setItems((list) => list.filter((x) => x.id !== c.id));
      setReplies((r) => {
        const { [c.id]: _gone, ...rest } = r;
        return rest;
      });
      onCount?.(post.id, -(1 + (c.reply_count || 0)));
    }
    if (replyTo?.parentId === c.id) setReplyTo(null);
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

  const rowProps = { onLike: like, onReply: startReply, onMenu: setMenu, onProfile: goTo };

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
                const r = replies[c.id];
                return (
                  <div key={c.id}>
                    <Row c={c} photo={photos[c.author_photo]} {...rowProps} />
                    {c.reply_count > 0 && (
                      <button className="cm-viewrep" onClick={() => openReplies(c.id)}>
                        {r?.open
                          ? "Hide replies"
                          : `View ${c.reply_count} ${c.reply_count === 1 ? "reply" : "replies"}`}
                      </button>
                    )}
                    {r?.open && (
                      <div className="cm-replies">
                        {r.loading && <p className="cm-note small">Loading...</p>}
                        {(r.list || []).map((x) => (
                          <Row key={x.id} c={x} reply photo={photos[x.author_photo]} {...rowProps} />
                        ))}
                      </div>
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

        {replyTo && (
          <div className="cm-replying">
            <span>Replying to <b>{replyTo.name}</b></span>
            <button
              onClick={() => {
                setReplyTo(null);
                setText("");
                setTags([]);
              }}
              aria-label="Cancel reply"
            >
              <i className="ti ti-x"></i>
            </button>
          </div>
        )}
        {pick && (
          <div className="cm-pick" role="listbox" aria-label="People to tag">
            {pick.token.length < 2 ? (
              <p className="cm-pick-note">Type a name to tag someone</p>
            ) : pick.busy ? (
              <p className="cm-pick-note">Searching...</p>
            ) : pick.results.length === 0 ? (
              <p className="cm-pick-note">No one found</p>
            ) : (
              pick.results.map((p) => (
                <button key={p.id} className="cm-pick-row" onMouseDown={(e) => e.preventDefault()} onClick={() => choose(p)}>
                  <Avatar photo={null} name={p.name} size={34} />
                  <span>
                    <b>{p.name}</b>
                    <small>{[p.department, p.uni].filter(Boolean).join(" · ")}</small>
                  </span>
                </button>
              ))
            )}
          </div>
        )}
        <div className="cm-form">
          <button className="cm-at" onClick={insertAt} aria-label="Tag someone" type="button">@</button>
          <textarea
            ref={boxRef}
            rows={1}
            value={text}
            maxLength={MAX}
            onChange={onType}
            onKeyDown={onKeyDown}
            placeholder={replyTo ? "Write a reply" : "Add a comment"}
            aria-label={replyTo ? "Write a reply" : "Add a comment"}
          />
          <button className="cm-send" onClick={send} disabled={sending || !text.trim()}>
            {sending ? "..." : "Send"}
          </button>
        </div>
      </div>

      {menu && (
        <CommentMenu
          c={menu}
          onClose={() => setMenu(null)}
          onDeleted={deleted}
        />
      )}
    </div>
  );
}