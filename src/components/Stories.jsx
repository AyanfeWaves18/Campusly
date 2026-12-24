import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { useToast } from "./Toast.jsx";
import { reportReasons } from "../utils/options.js";
import { loadPhotoUrls } from "../lib/photos.js";
import { useBackClose } from "../lib/backClose.js";
import { getUser } from "../utils/storage.js";
import { prepareStoryPhoto, prepareStoryVideo } from "../lib/storyMedia.js";
import { QUIET_MS, worthShrinking } from "../lib/videoShrink.js";
import {
  STORY_BGS,
  addStoryComment,
  bgFor,
  cleanupExpiredStories,
  createStory,
  deleteMyStory,
  deleteStoryComment,
  fetchStoriesOf,
  fetchStoryComments,
  fetchStoryRow,
  fetchViewers,
  markViewed,
  photoKey,
  reportStory,
  reportStoryComment,
  storyUrls,
  toggleStoryLike,
} from "../lib/stories.js";
import "./Modals.css";
import "./Stories.css";

const IMAGE_MS = 5000;
const TEXT_MS = 6000;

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
  return `${Math.floor(s / 86400)}d`;
}

// A round profile picture, or the first letter of the name on a colour
function Avatar({ id, name, src, size = 40 }) {
  const [a, b] = colorFor(id);
  return (
    <span className="st-av" style={{ width: size, height: size, background: src ? "#222" : `linear-gradient(135deg, ${a}, ${b})` }}>
      {src ? <img src={src} alt="" /> : <span>{(name || "?")[0]}</span>}
    </span>
  );
}

// Turns profile photo paths into web links, and keeps them
function usePhotos() {
  const [map, setMap] = useState({});
  const asked = useRef(new Set());
  const ask = useCallback((paths) => {
    const need = [...new Set(paths.filter((p) => p && !asked.current.has(p)))];
    if (!need.length) return;
    need.forEach((p) => asked.current.add(p));
    const direct = {};
    const real = [];
    need.forEach((p) => (/^(data:|https?:)/.test(p) ? (direct[p] = p) : real.push(p)));
    if (Object.keys(direct).length) setMap((m) => ({ ...m, ...direct }));
    if (real.length) {
      loadPhotoUrls(real)
        .then((got) => setMap((m) => ({ ...m, ...got })))
        .catch(() => {});
    }
  }, []);
  return [map, ask];
}

/* ============================== Add a story ============================== */
function Composer({ onClose, onDone }) {
  const toast = useToast();
  const [mode, setMode] = useState("pick"); // pick | photo | video | text
  const [prepared, setPrepared] = useState(null);
  const [preview, setPreview] = useState("");
  const [caption, setCaption] = useState("");
  const [text, setText] = useState("");
  const [bg, setBg] = useState(0);
  const [busy, setBusy] = useState(false);
  const photoInput = useRef(null);
  const videoInput = useRef(null);
  const [pct, setPct] = useState(null); // shows while a big video is being shrunk
  const jobRef = useRef(null);
  useBackClose(onClose);

  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);
  // Closing the screen stops a shrink that is still running
  useEffect(() => () => jobRef.current?.cancel(), []);

  async function chosen(e, kind) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setPct(null);
    // Shrinking is quiet. The bar only shows if it is still going after a moment.
    let last = 0;
    const showTimer = kind === "video" && worthShrinking(file) ? setTimeout(() => setPct(last), QUIET_MS) : null;
    try {
      const p =
        kind === "image"
          ? await prepareStoryPhoto(file)
          : await prepareStoryVideo(file, {
              onProgress: (v) => {
                last = Math.round(v * 100);
                setPct((cur) => (cur === null ? cur : last));
              },
              onHandle: (job) => {
                jobRef.current = job;
              },
            });
      if (!p.cancelled) {
        setPrepared(p);
        setPreview(URL.createObjectURL(p.blob));
        setMode(kind === "image" ? "photo" : "video");
      }
    } catch (err) {
      toast(err.message || "Couldn't use that file.", "err");
    }
    clearTimeout(showTimer);
    jobRef.current = null;
    setPct(null);
    setBusy(false);
  }

  const textOk = mode === "text" && text.trim().length > 0 && text.length <= 200;
  const ready = mode === "text" ? textOk : !!prepared;

  async function post() {
    if (busy || !ready) return;
    setBusy(true);
    const res =
      mode === "text"
        ? await createStory({ kind: "text", text: text.trim(), bg })
        : await createStory({ kind: mode === "photo" ? "image" : "video", prepared, text: caption.trim(), bg: 0 });
    setBusy(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    toast("Your story is up for 24 hours.");
    onDone();
  }

  return (
    <div className="st-full st-compose" role="dialog" aria-label="Add to your story">
      <div className="st-top">
        <button className="st-x" onClick={onClose} aria-label="Close"><i className="ti ti-x"></i></button>
        <b>Add to your story</b>
        <span style={{ width: 40 }}></span>
      </div>

      {mode === "pick" && (
        <div className="st-pick">
          <p>Stories disappear after 24 hours. Everyone on Campusly can watch them and comment.</p>
          <button disabled={busy} onClick={() => photoInput.current?.click()}><i className="ti ti-photo"></i> Photo</button>
          <button disabled={busy} onClick={() => videoInput.current?.click()}><i className="ti ti-video"></i> Video (up to 30 seconds)</button>
          <button disabled={busy} onClick={() => setMode("text")}><i className="ti ti-typography"></i> Text on a colour</button>
          {busy && pct !== null ? (
            <div className="st-shrink" role="status">
              <span>Shrinking your video... {pct}%</span>
              <div className="st-shrink-bar"><i style={{ width: `${pct}%` }}></i></div>
              <button type="button" className="st-shrink-cancel" onClick={() => jobRef.current?.cancel()}>Cancel</button>
            </div>
          ) : (
            busy && <small>Getting your file ready...</small>
          )}
          <input ref={photoInput} type="file" accept="image/*" hidden onChange={(e) => chosen(e, "image")} />
          <input ref={videoInput} type="file" accept="video/mp4,video/quicktime,video/webm" hidden onChange={(e) => chosen(e, "video")} />
        </div>
      )}

      {(mode === "photo" || mode === "video") && (
        <div className="st-prev">
          <div className="st-prevbox">
            {mode === "photo" ? <img src={preview} alt="Your photo" /> : <video src={preview} controls playsInline muted />}
          </div>
          <div className="st-capbar">
            <input
              value={caption}
              maxLength={150}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Add a caption (optional)"
              aria-label="Caption"
            />
            <small>{150 - caption.length}</small>
          </div>
        </div>
      )}

      {mode === "text" && (
        <div className="st-textmode" style={{ background: bgFor(bg) }}>
          <textarea
            autoFocus
            value={text}
            maxLength={200}
            onChange={(e) => setText(e.target.value)}
            placeholder="Type something..."
            aria-label="Your story text"
          />
          <small className={text.length > 180 ? "warn" : ""}>{200 - text.length}</small>
          <div className="st-swatches">
            {STORY_BGS.map((_, i) => (
              <button
                key={i}
                className={bg === i ? "on" : ""}
                style={{ background: bgFor(i) }}
                onClick={() => setBg(i)}
                aria-label={`Colour ${i + 1}`}
              ></button>
            ))}
          </div>
        </div>
      )}

      {mode !== "pick" && (
        <div className="st-foot">
          <button className="st-back" onClick={() => { setMode("pick"); setPrepared(null); setPreview(""); setCaption(""); }} disabled={busy}>Back</button>
          <button className="st-post" onClick={post} disabled={busy || !ready}>{busy ? "Posting..." : "Share story"}</button>
        </div>
      )}
    </div>
  );
}

/* ============================== Sheets over the viewer ============================== */
function Sheet({ title, onClose, children }) {
  useBackClose(onClose);
  // Drawn on the page itself (not inside the full-screen viewer), so the lists can scroll by touch
  return createPortal(
    <div className="st-ov" onClick={onClose}>
      <div className="st-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="st-sheethead">
          <h3>{title}</h3>
          <button onClick={onClose} aria-label="Close"><i className="ti ti-x"></i></button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

function ReportBox({ title, send, onBack, onDone }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function go() {
    if (!reason) {
      toast("Pick a reason first.", "err");
      return;
    }
    setBusy(true);
    const res = await send(reason);
    setBusy(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    toast("Thanks. We'll look at it.");
    onDone();
  }
  return (
    <>
      <p className="md-text">{title}</p>
      <div className="md-reasons">
        {reportReasons.map((r) => (
          <label key={r} className={reason === r ? "on" : ""}>
            <input type="radio" name="story-reason" checked={reason === r} onChange={() => setReason(r)} />
            {r}
          </label>
        ))}
      </div>
      <div className="md-row">
        <button className="md-btn ghost" onClick={onBack} disabled={busy}>Back</button>
        <button className="md-btn" onClick={go} disabled={busy}>{busy ? "Sending..." : "Send report"}</button>
      </div>
    </>
  );
}

function MenuSheet({ story, onClose, onDeleted }) {
  const toast = useToast();
  const [step, setStep] = useState("menu");
  const [busy, setBusy] = useState(false);
  async function del() {
    setBusy(true);
    const res = await deleteMyStory(story.id);
    setBusy(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    toast("Story deleted");
    onDeleted();
  }
  return (
    <Sheet title={story.is_mine ? "Your story" : "This story"} onClose={onClose}>
      {step === "menu" && (
        <div className="md-list">
          {story.is_mine ? (
            <button onClick={() => setStep("delete")}><i className="ti ti-trash"></i> Delete story</button>
          ) : (
            <button onClick={() => setStep("report")}><i className="ti ti-flag"></i> Report story</button>
          )}
          <button className="ghost" onClick={onClose}>Cancel</button>
        </div>
      )}
      {step === "report" && (
        <ReportBox title="Why are you reporting this story?" send={(r) => reportStory(story.id, r)} onBack={() => setStep("menu")} onDone={onClose} />
      )}
      {step === "delete" && (
        <>
          <p className="md-text">Delete this story? This can't be undone.</p>
          <div className="md-row">
            <button className="md-btn ghost" onClick={() => setStep("menu")} disabled={busy}>Back</button>
            <button className="md-btn danger" onClick={del} disabled={busy}>{busy ? "Deleting..." : "Delete"}</button>
          </div>
        </>
      )}
    </Sheet>
  );
}

function ViewersSheet({ story, photos, askPhotos, onClose }) {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let alive = true;
    fetchViewers(story.id).then((res) => {
      if (!alive) return;
      if (res.error) {
        toast(res.error, "err");
        setRows([]);
        return;
      }
      setRows(res.viewers);
      askPhotos(res.viewers.map((v) => photoKey(v.photo)));
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story.id]);
  const total = story.view_count ?? rows?.length ?? 0;
  return (
    <Sheet title={`Seen by ${total}`} onClose={onClose}>
      {rows === null ? (
        <p className="st-empty">Loading...</p>
      ) : rows.length === 0 ? (
        <p className="st-empty">No one has watched this yet.</p>
      ) : (
        <div className="st-list">
          {rows.map((v) => (
            <div className="st-li" key={v.viewer_id}>
              <Avatar id={v.viewer_id} name={v.name} src={photos[photoKey(v.photo)]} size={38} />
              <div className="st-li-t">
                <b>{v.name}</b>
                <small>{ago(v.viewed_at)}</small>
              </div>
              {v.liked && <i className="ti ti-heart-filled st-liked" aria-label="Liked your story"></i>}
            </div>
          ))}
          {total > rows.length && <p className="st-empty">Showing the latest {rows.length}.</p>}
        </div>
      )}
    </Sheet>
  );
}

function CommentsSheet({ story, photos, askPhotos, onClose, onCount }) {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [older, setOlder] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState(null); // a comment being reported
  const endRef = useRef(null);

  const load = useCallback(async () => {
    const res = await fetchStoryComments(story.id);
    if (res.error) {
      toast(res.error, "err");
      setRows((r) => r || []);
      return;
    }
    setRows(res.comments);
    setOlder(res.comments.length >= 30);
    askPhotos(res.comments.map((c) => photoKey(c.photo)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story.id]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [rows?.length]);

  async function loadOlder() {
    if (!rows?.length) return;
    const res = await fetchStoryComments(story.id, rows[0].created_at);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    setRows((r) => [...res.comments, ...r]);
    setOlder(res.comments.length >= 30);
    askPhotos(res.comments.map((c) => photoKey(c.photo)));
  }

  async function send() {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    const res = await addStoryComment(story.id, body);
    setBusy(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    setText("");
    await load();
    onCount(1);
  }

  async function remove(c) {
    const res = await deleteStoryComment(c.id);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    setRows((r) => r.filter((x) => x.id !== c.id));
    onCount(-1);
  }

  if (target) {
    return (
      <Sheet title="Report comment" onClose={() => setTarget(null)}>
        <ReportBox
          title="Why are you reporting this comment?"
          send={(r) => reportStoryComment(target.id, r)}
          onBack={() => setTarget(null)}
          onDone={() => setTarget(null)}
        />
      </Sheet>
    );
  }

  return (
    <Sheet title="Comments" onClose={onClose}>
      <div className="st-list st-comments">
        {rows === null ? (
          <p className="st-empty">Loading...</p>
        ) : rows.length === 0 ? (
          <p className="st-empty">No comments yet. Be the first.</p>
        ) : (
          <>
            {older && <button className="st-older" onClick={loadOlder}>Earlier comments</button>}
            {rows.map((c) => (
              <div className="st-li" key={c.id}>
                <Avatar id={c.user_id} name={c.name} src={photos[photoKey(c.photo)]} size={34} />
                <div className="st-li-t">
                  <b>{c.name} <small>{ago(c.created_at)}</small></b>
                  <span>{c.body}</span>
                </div>
                {c.can_delete ? (
                  <button className="st-mini" onClick={() => remove(c)} aria-label="Delete comment"><i className="ti ti-trash"></i></button>
                ) : (
                  <button className="st-mini" onClick={() => setTarget(c)} aria-label="Report comment"><i className="ti ti-flag"></i></button>
                )}
              </div>
            ))}
          </>
        )}
        <div ref={endRef}></div>
      </div>
      <div className="st-send">
        <input
          value={text}
          maxLength={300}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder="Add a comment..."
          aria-label="Add a comment"
        />
        <button onClick={send} disabled={busy || !text.trim()} aria-label="Send comment"><i className="ti ti-send"></i></button>
      </div>
    </Sheet>
  );
}

/* ============================== Watching stories ============================== */
function Viewer({ queue, start, intent, photos, askPhotos, onClose }) {
  const toast = useToast();
  const [qi, setQi] = useState(start);
  const [stories, setStories] = useState(null);
  const [idx, setIdx] = useState(0);
  const [urls, setUrls] = useState({});
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const [sheet, setSheet] = useState(null); // comments | viewers | menu
  const [muted, setMuted] = useState(false);
  const [readyId, setReadyId] = useState(null); // the story whose file has loaded
  const videoRef = useRef(null);
  const gesture = useRef(null);
  const intentRef = useRef(intent || null); // "open this story, maybe with its comments", used once
  const sheetRef = useRef(null);
  sheetRef.current = sheet;
  const me = getUser() || {};

  // Esc or the back button closes a sheet first (the sheet handles its own), and only then the viewer
  useBackClose(() => {
    if (!sheetRef.current) onClose();
  });

  const who = queue[qi];
  const story = stories?.[idx];
  const ready = !!story && (story.kind === "text" || readyId === story.id);

  // Load the stories of the person on screen
  useEffect(() => {
    let alive = true;
    setStories(null);
    setIdx(0);
    setProgress(0);
    (async () => {
      const res = await fetchStoriesOf(who.user_id);
      if (!alive) return;
      if (res.error || !res.stories.length) {
        if (res.error) toast(res.error, "err");
        advanceUser();
        return;
      }
      const first = res.stories.findIndex((s) => !s.seen_by_me && who.user_id !== me.id);
      setStories(res.stories);
      const want = intentRef.current;
      intentRef.current = null;
      const wanted = want ? res.stories.findIndex((s) => s.id === want.story) : -1;
      setIdx(wanted >= 0 ? wanted : first > 0 ? first : 0);
      if (wanted >= 0 && want.sheet === "comments") setSheet("comments");
      const got = await storyUrls(res.stories.map((s) => s.path));
      if (alive) setUrls((u) => ({ ...u, ...got }));
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qi]);

  function advanceUser() {
    if (qi + 1 < queue.length) setQi(qi + 1);
    else onClose();
  }
  function next() {
    if (!stories) return;
    if (idx + 1 < stories.length) {
      // the bar goes back to empty in the same moment, so a full bar can't carry over to the next story
      setProgress(0);
      setIdx(idx + 1);
    } else advanceUser();
  }
  function prev() {
    if (progress > 0.15 || idx === 0) {
      setProgress(0);
      if (videoRef.current) videoRef.current.currentTime = 0;
      return;
    }
    setProgress(0);
    setIdx(idx - 1);
  }

  // Every time a different story shows: reset the bar and tell the server it was watched
  useEffect(() => {
    if (!story) return;
    setProgress(0);
    if (who.user_id !== me.id && !story.seen_by_me) {
      markViewed(story.id);
      setStories((list) => list.map((s) => (s.id === story.id ? { ...s, seen_by_me: true } : s)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story?.id]);

  const paused = holding || !!sheet;

  // The clock for photos and text. Videos report their own time.
  useEffect(() => {
    if (!story || story.kind === "video" || paused || !ready) return;
    const total = story.kind === "text" ? TEXT_MS : IMAGE_MS;
    const t = setInterval(() => setProgress((p) => Math.min(1, p + 50 / total)), 50);
    return () => clearInterval(t);
  }, [story?.id, paused, ready]);

  useEffect(() => {
    if (progress >= 1 && story && story.kind !== "video") next();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (paused) v.pause();
    else v.play?.().catch(() => {});
  }, [paused, story?.id, urls]);

  // Touch and mouse: tap the sides to move, hold to pause, swipe up for viewers (yours), down to close
  function down(e) {
    gesture.current = { x: e.clientX, y: e.clientY, t: Date.now() };
    setHolding(true);
  }
  function up(e) {
    const g = gesture.current;
    gesture.current = null;
    setHolding(false);
    if (!g) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    const quick = Date.now() - g.t < 300;
    if (dy < -60 && Math.abs(dx) < 90) {
      if (who.user_id === me.id && story) setSheet("viewers");
      return;
    }
    if (dy > 90 && Math.abs(dx) < 90) {
      onClose();
      return;
    }
    if (quick && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      const w = e.currentTarget.getBoundingClientRect().width;
      if (e.clientX - e.currentTarget.getBoundingClientRect().left < w / 3) prev();
      else next();
    }
  }
  function cancel() {
    gesture.current = null;
    setHolding(false);
  }

  async function like() {
    if (!story) return;
    const wasLiked = story.liked_by_me;
    const patch = (liked, count) =>
      setStories((list) => list.map((s) => (s.id === story.id ? { ...s, liked_by_me: liked, like_count: count } : s)));
    patch(!wasLiked, Math.max(0, story.like_count + (wasLiked ? -1 : 1)));
    const res = await toggleStoryLike(story.id);
    if (res.error) {
      patch(wasLiked, story.like_count);
      toast(res.error, "err");
      return;
    }
    patch(res.liked, res.count);
  }

  function bumpComments(n) {
    setStories((list) =>
      list.map((s) => (s.id === story.id ? { ...s, comment_count: Math.max(0, s.comment_count + n) } : s))
    );
  }

  function deleted() {
    setSheet(null);
    const left = stories.filter((s) => s.id !== story.id);
    if (!left.length) {
      advanceUser();
      return;
    }
    setStories(left);
    setIdx(Math.min(idx, left.length - 1));
  }

  const mine = who.user_id === me.id;
  const url = story ? urls[story.path] : null;

  return (
    <div className="st-full st-viewer" role="dialog" aria-label={`${who.name}'s story`}>
      <div
        className="st-stage"
        onPointerDown={down}
        onPointerUp={up}
        onPointerCancel={cancel}
        onPointerLeave={() => gesture.current && cancel()}
        style={story?.kind === "text" ? { background: bgFor(story.bg) } : undefined}
      >
        {story?.kind === "image" && url && <img key={story.id} className="st-media" src={url} alt="" draggable={false} onLoad={() => setReadyId(story.id)} onError={() => { toast("Couldn't load this photo.", "err"); next(); }} />}
        {story?.kind === "video" && url && (
          <video
            key={story.id}
            ref={videoRef}
            className="st-media"
            src={url}
            playsInline
            autoPlay
            muted={muted}
            onLoadedData={() => setReadyId(story.id)}
            onTimeUpdate={(e) => e.currentTarget.duration && setProgress(e.currentTarget.currentTime / e.currentTarget.duration)}
            onEnded={next}
            onError={() => { toast("Couldn't play this video.", "err"); next(); }}
          />
        )}
        {story?.kind === "text" && <div className="st-bigtext">{story.body}</div>}
        {story && story.kind !== "text" && !ready && <div className="st-spin"><i className="ti ti-loader-2"></i></div>}
        {story && story.kind !== "text" && story.body && <div className="st-caption">{story.body}</div>}
      </div>

      <div className="st-bars" aria-hidden="true">
        {(stories || [{ id: 0 }]).map((s, i) => (
          <span key={s.id}><i style={{ width: `${(i < idx ? 1 : i === idx ? progress : 0) * 100}%` }}></i></span>
        ))}
      </div>

      <div className="st-head">
        <Avatar id={who.user_id} name={who.name} src={photos[photoKey(who.photo)]} size={36} />
        <div className="st-who">
          <b>{mine ? "Your story" : who.name}</b>
          {story && <small>{ago(story.created_at)}</small>}
        </div>
        {story?.kind === "video" && (
          <button onClick={() => setMuted((m) => !m)} aria-label={muted ? "Turn sound on" : "Turn sound off"}>
            <i className={`ti ${muted ? "ti-volume-off" : "ti-volume"}`}></i>
          </button>
        )}
        {story && <button onClick={() => setSheet("menu")} aria-label="More"><i className="ti ti-dots"></i></button>}
        <button onClick={onClose} aria-label="Close"><i className="ti ti-x"></i></button>
      </div>

      {story && (
        <div className="st-actions">
          {mine && (
            <button className="st-seen" onClick={() => setSheet("viewers")} aria-label="See who watched">
              <i className="ti ti-eye"></i> {story.view_count ?? 0}
              <small>Swipe up</small>
            </button>
          )}
          <span className="st-gap"></span>
          <button className={story.liked_by_me ? "on" : ""} onClick={like} aria-label={story.liked_by_me ? "Unlike" : "Like"}>
            <i className={`ti ${story.liked_by_me ? "ti-heart-filled" : "ti-heart"}`}></i> {story.like_count > 0 && story.like_count}
          </button>
          <button onClick={() => setSheet("comments")} aria-label="Comments">
            <i className="ti ti-message-circle"></i> {story.comment_count > 0 && story.comment_count}
          </button>
        </div>
      )}

      {sheet === "viewers" && story && <ViewersSheet story={story} photos={photos} askPhotos={askPhotos} onClose={() => setSheet(null)} />}
      {sheet === "comments" && story && <CommentsSheet story={story} photos={photos} askPhotos={askPhotos} onClose={() => setSheet(null)} onCount={bumpComments} />}
      {sheet === "menu" && story && <MenuSheet story={{ ...story, is_mine: mine }} onClose={() => setSheet(null)} onDeleted={deleted} />}
    </div>
  );
}

/* ============================== The row at the top of the feed ============================== */
export default function Stories({ refreshKey = 0 }) {
  const toast = useToast();
  const me = getUser() || {};
  const [rows, setRows] = useState(null);
  const [photos, askPhotos] = usePhotos();
  const [composing, setComposing] = useState(false);
  const [watching, setWatching] = useState(null); // index in the row
  const [intent, setIntent] = useState(null);
  const [deep, setDeep] = useState(null);
  const loc = useLocation();
  const nav = useNavigate();
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const load = useCallback(async () => {
    const res = await fetchStoryRow();
    if (res.error) {
      setRows((r) => r || []);
      return;
    }
    setRows(res.rows);
    askPhotos(res.rows.map((r) => photoKey(r.photo)));
  }, [askPhotos]);

  useEffect(() => {
    cleanupExpiredStories();
  }, []);

  // A notification (in the app or on the phone) opens your story: /feed?mystory=<id>&open=comments
  useEffect(() => {
    const q = new URLSearchParams(loc.search);
    const id = q.get("mystory");
    if (!id) return;
    setDeep({ story: id, sheet: q.get("open") === "comments" ? "comments" : null });
    q.delete("mystory");
    q.delete("open");
    const rest = q.toString();
    nav(loc.pathname + (rest ? `?${rest}` : ""), { replace: true });
  }, [loc.search, loc.pathname, nav]);
  useEffect(() => {
    if (!deep || rows === null) return;
    if (rows.some((r) => r.is_mine)) {
      setIntent(deep);
      setWatching(0); // your own story is always first
    } else {
      toastRef.current("That story has ended.");
    }
    setDeep(null);
  }, [deep, rows]);
  useEffect(() => {
    load();
  }, [load, refreshKey]);

  if (rows === null) {
    return (
      <div className="st-row" aria-hidden="true">
        {[1, 2, 3, 4].map((n) => <div className="st-tile skel" key={n}><span className="st-ring"></span></div>)}
      </div>
    );
  }

  const mineRow = rows.find((r) => r.is_mine);
  const others = rows.filter((r) => !r.is_mine);
  const queue = [...(mineRow ? [mineRow] : []), ...others];

  return (
    <>
      <div className="st-row">
        <div className="st-tile">
          <button
            className={`st-ring ${mineRow ? "seen" : "empty"}`}
            onClick={() => (mineRow ? setWatching(0) : setComposing(true))}
            aria-label={mineRow ? "Watch your story" : "Add to your story"}
          >
            <Avatar id={me.id} name={me.name} src={mineRow ? photos[photoKey(mineRow.photo)] : photos[photoKey(me.photos?.[0])]} size={58} />
          </button>
          <button className="st-plus" onClick={() => setComposing(true)} aria-label="Add to your story"><i className="ti ti-plus"></i></button>
          <span className="st-name">Your story</span>
        </div>
        {others.map((r) => {
          const at = queue.indexOf(r);
          return (
            <div className="st-tile" key={r.user_id}>
              <button className={`st-ring ${r.unseen ? "new" : "seen"}`} onClick={() => setWatching(at)} aria-label={`Watch ${r.name}'s story`}>
                <Avatar id={r.user_id} name={r.name} src={photos[photoKey(r.photo)]} size={58} />
              </button>
              <span className="st-name">{r.name}</span>
            </div>
          );
        })}
      </div>

      {composing && (
        <Composer
          onClose={() => setComposing(false)}
          onDone={() => {
            setComposing(false);
            load();
          }}
        />
      )}
      {watching !== null && (
        <Viewer
          queue={queue}
          start={watching}
          intent={intent}
          photos={photos}
          askPhotos={askPhotos}
          onClose={() => {
            setWatching(null);
            setIntent(null);
            load();
          }}
        />
      )}
    </>
  );
}