import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useToast } from "./Toast.jsx";
import { reportReasons } from "../utils/options.js";
import { blockPerson } from "../lib/blocks.js";
import {
  MAX_BYTES,
  MAX_ITEMS,
  MAX_SECONDS,
  deletePost,
  fetchPosts,
  isAllowedType,
  kindOf,
  reportPost,
  searchPeople,
  toggleLike,
} from "../lib/posts.js";
import AuthorAvatar from "./AuthorAvatar.jsx";
import PostingBanner from "./PostingBanner.jsx";
import VideoPrep from "./VideoPrep.jsx";
import { QUIET_MS, RAW_VIDEO_MAX, startShrink, worthShrinking } from "../lib/videoShrink.js";
import { startPosting } from "../lib/postingQueue.js";
import Comments from "./Comments.jsx";
import ShareSheet from "./ShareSheet.jsx";
import { MentionList, MentionText, useMentionInput } from "./Mentions.jsx";
import { getUser } from "../utils/storage.js";
import { useBackClose } from "../lib/backClose.js";
import { slowNotice } from "../lib/slow.js";
import { isOffline, useOnReconnect, useOnline } from "../lib/online.js";
import "./Modals.css";
import "./Posts.css";
import "./PostMedia.css";
import "./DoubleTap.css";

const PAGE = 20;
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

const clock = (n) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, "0")}`;

function videoLength(url) {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    const done = (n) => {
      v.removeAttribute("src");
      v.load();
      resolve(n);
    };
    v.preload = "metadata";
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null);
    v.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
    v.src = url;
  });
}

/* ---------- Video: controls underneath, tap to pause or play, press and hold for 2x ---------- */
let activeVideo = null; // only one video plays at a time
const SPEEDS = [1, 1.5, 2, 0.5];

function VideoPlayer({ src, onDoubleTap }) {
  const toast = useToast();
  const stall = useRef(null);
  const box = useRef(null);
  const ref = useRef(null);
  const holdTimer = useRef(null);
  const held = useRef(false);
  const lastTap = useRef(0);
  const rate = useRef(1);
  const [playing, setPlaying] = useState(false);
  const [fast, setFast] = useState(false);
  const [now, setNow] = useState(0);
  const [length, setLength] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);

  function toggle() {
    const v = ref.current;
    if (!v) return;
    if (v.paused) {
      if (activeVideo && activeVideo !== v) activeVideo.pause();
      activeVideo = v;
      // Watched to the end? Start again from the top
      if (v.ended) v.currentTime = 0;
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  }

  function endHold() {
    clearTimeout(holdTimer.current);
    if (held.current && ref.current) ref.current.playbackRate = rate.current;
    held.current = false;
    setFast(false);
  }

  function down() {
    held.current = false;
    clearTimeout(holdTimer.current);
    holdTimer.current = setTimeout(() => {
      const v = ref.current;
      if (v && !v.paused) {
        held.current = true;
        v.playbackRate = 2;
        setFast(true);
      }
    }, 350);
  }

  function up() {
    clearTimeout(holdTimer.current);
    if (held.current) {
      endHold(); // it was a hold, so let go without pausing
      return;
    }
    // Two quick taps: the first one already paused or played, so the second puts it back and likes the post
    const now = Date.now();
    if (onDoubleTap && now - lastTap.current < 300) {
      lastTap.current = 0;
      toggle();
      onDoubleTap();
      return;
    }
    lastTap.current = now;
    toggle();
  }

  function seekTo(e) {
    const v = ref.current;
    if (!v || !v.duration) return;
    v.currentTime = (Number(e.target.value) / 1000) * v.duration;
    setNow(v.currentTime);
  }

  function toggleMute() {
    const v = ref.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  }

  function nextSpeed() {
    const v = ref.current;
    const next = SPEEDS[(SPEEDS.indexOf(rate.current) + 1) % SPEEDS.length];
    rate.current = next;
    if (v) v.playbackRate = next;
    setSpeed(next);
  }

  function fullscreen() {
    const v = ref.current;
    const el = box.current;
    if (!v || !el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen?.();
    } else if (el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    } else if (el.webkitRequestFullscreen) {
      el.webkitRequestFullscreen();
    } else if (v.webkitEnterFullscreen) {
      v.webkitEnterFullscreen(); // iPhone: the phone's own player takes over
    }
  }

  // Scrolled away? Stop it, so the sound doesn't carry on behind the next post
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const watcher = new IntersectionObserver(
      ([entry]) => {
        const v = ref.current;
        if (entry.intersectionRatio < 0.3 && v && !v.paused && !document.fullscreenElement) v.pause();
      },
      { threshold: 0.3 }
    );
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => () => {
    clearTimeout(holdTimer.current);
    clearTimeout(stall.current);
    if (activeVideo === ref.current) activeVideo = null;
  }, []);

  // A video that keeps buffering for a few seconds means the connection is slow
  const waiting = () => {
    clearTimeout(stall.current);
    stall.current = setTimeout(() => slowNotice(toast), 2500);
  };
  const flowing = () => clearTimeout(stall.current);

  return (
    <div className="pv" ref={box}>
      <div className="pv-stage">
        <video
          ref={ref}
          src={src}
          playsInline
          preload="metadata"
          disablePictureInPicture
          controlsList="nodownload"
          onWaiting={waiting}
          onPlaying={flowing}
          onCanPlay={flowing}
          onLoadedMetadata={(e) => setLength(e.currentTarget.duration || 0)}
          onDurationChange={(e) => setLength(e.currentTarget.duration || 0)}
          onPlay={() => setPlaying(true)}
          onPause={() => {
            flowing();
            setPlaying(false);
          }}
          onEnded={() => setPlaying(false)}
          onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
        />
        <div
          className="pv-tap"
          role="button"
          tabIndex={0}
          aria-label={playing ? "Pause video" : "Play video"}
          onPointerDown={down}
          onPointerUp={up}
          onPointerCancel={endHold}
          onPointerLeave={endHold}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === " " || e.key === "Enter") {
              e.preventDefault();
              toggle();
            }
          }}
        >
          {!playing && (
            <span className="pv-play">
              <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.5-6.5a1 1 0 0 0 0-1.8L9.5 4.6A1 1 0 0 0 8 5.5z" />
              </svg>
            </span>
          )}
          {fast && <span className="pv-fast">2x</span>}
        </div>
      </div>

      <div className="pv-bar">
        <button className="pv-btn" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>
          {playing ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="6" y="5" width="4" height="14" rx="1" />
              <rect x="14" y="5" width="4" height="14" rx="1" />
            </svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.5-6.5a1 1 0 0 0 0-1.8L9.5 4.6A1 1 0 0 0 8 5.5z" />
            </svg>
          )}
        </button>
        <span className="pv-time">{clock(now)}</span>
        <input
          className="pv-range"
          type="range"
          min="0"
          max="1000"
          value={length ? Math.min(1000, Math.round((now / length) * 1000)) : 0}
          onChange={seekTo}
          aria-label="Seek"
          style={{ "--pv-fill": `${length ? Math.min(100, (now / length) * 100) : 0}%` }}
        />
        <span className="pv-time">{clock(length)}</span>
        <button className="pv-btn pv-speed" onClick={nextSpeed} aria-label={`Speed ${speed}x. Tap to change`}>
          {speed}x
        </button>
        <button className="pv-btn" onClick={toggleMute} aria-label={muted ? "Unmute" : "Mute"}>
          {muted ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M11 5 6 9H3v6h3l5 4V5z" fill="currentColor" />
              <path d="m16 9 5 6m0-6-5 6" />
            </svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M11 5 6 9H3v6h3l5 4V5z" fill="currentColor" />
              <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a9 9 0 0 1 0 12" />
            </svg>
          )}
        </button>
        <button className="pv-btn" onClick={fullscreen} aria-label="Full screen">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
          </svg>
        </button>
      </div>
    </div>
  );
}

/* ---------- A photo, full screen ---------- */
export function ImageViewer({ post, onClose }) {
  useBackClose(onClose);
  return (
    <div className="iv" onClick={onClose} role="dialog" aria-modal="true" aria-label="Photo">
      <button className="iv-x" onClick={onClose} aria-label="Close photo">
        <i className="ti ti-x"></i>
      </button>
      <img src={post.url} alt={post.caption || "Photo"} />
    </div>
  );
}

/* ---------- Several photos or videos in one post: swipe through them ---------- */
function MediaSlides({ media, caption, slide, onSlide, onPhoto, onDoubleTap }) {
  const track = useRef(null);
  const raf = useRef(0);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  function onScroll() {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const el = track.current;
      if (!el || !el.clientWidth) return;
      const i = Math.max(0, Math.min(media.length - 1, Math.round(el.scrollLeft / el.clientWidth)));
      if (i !== slide) onSlide(i);
    });
  }

  function go(i) {
    const el = track.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  }

  return (
    <div className="pm">
      <div className="pm-track" ref={track} onScroll={onScroll}>
        {media.map((m, i) => (
          <div className="pm-slide" key={m.path || m.url} role="group" aria-label={`${i + 1} of ${media.length}`}>
            {m.kind === "video" ? (
              Math.abs(i - slide) > 1 ? (
                <div className="pm-far"></div> // far away: nothing is loaded until you get close
              ) : (
                <VideoPlayer src={m.url} onDoubleTap={onDoubleTap} />
              )
            ) : (
              <button className="pt-imgbtn" onClick={() => onPhoto(m.url)} aria-label="View photo full screen. Double tap to like">
                <img src={m.url} alt={caption || `Photo ${i + 1}`} loading="lazy" />
              </button>
            )}
          </div>
        ))}
      </div>
      <span className="pm-count" aria-hidden="true">{slide + 1}/{media.length}</span>
      {slide > 0 && (
        <button className="pm-nav prev" onClick={() => go(slide - 1)} aria-label="Previous">
          <i className="ti ti-chevron-left"></i>
        </button>
      )}
      {slide < media.length - 1 && (
        <button className="pm-nav next" onClick={() => go(slide + 1)} aria-label="Next">
          <i className="ti ti-chevron-right"></i>
        </button>
      )}
    </div>
  );
}

/* ---------- One post ---------- */
export function PostCard({ post, onLike, onMenu, onOpenImage, onComment, onShare }) {
  const navigate = useNavigate();
  const [a, b] = colorFor(post.user_id);
  const [burst, setBurst] = useState(0); // goes up with every double tap, to play the heart again
  const photoTap = useRef(null);
  const [slide, setSlide] = useState(0); // which photo or video of a multi-media post is showing
  const media = post.media?.length ? post.media : [{ kind: post.kind, url: post.url }];
  const many = media.length > 1;
  useEffect(() => () => clearTimeout(photoTap.current), []);

  // Double tap likes the post (it never takes a like away) and a heart pops up
  function likeByTap() {
    setBurst((n) => n + 1);
    if (!post.liked_by_me) onLike(post);
  }

  // One tap on a photo opens it full screen, but only after a short wait, in case a second tap follows
  function photoClick(url) {
    if (photoTap.current) {
      clearTimeout(photoTap.current);
      photoTap.current = null;
      likeByTap();
      return;
    }
    photoTap.current = setTimeout(() => {
      photoTap.current = null;
      onOpenImage({ ...post, url: url || post.url });
    }, 280);
  }

  return (
    <article className="pt-card">
      <div className="pt-head">
        <AuthorAvatar userId={post.user_id} name={post.author_name} gradient={`linear-gradient(135deg, ${a}, ${b})`} />
        <button className="pt-who" onClick={() => navigate(post.is_mine ? "/profile" : `/user/${post.user_id}`)}>
          <b>{post.author_name || "Campusly user"}</b>
          <span>
            {post.author_uni ? `${post.author_uni} · ` : ""}
            {ago(post.created_at)}
          </span>
        </button>
        <button className="pt-more" onClick={() => onMenu(post)} aria-label="More options">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="5" cy="12" r="1.8" />
            <circle cx="12" cy="12" r="1.8" />
            <circle cx="19" cy="12" r="1.8" />
          </svg>
        </button>
      </div>

      <div className="pt-media">
        {many ? (
          <MediaSlides
            media={media}
            caption={post.caption}
            slide={slide}
            onSlide={setSlide}
            onPhoto={photoClick}
            onDoubleTap={likeByTap}
          />
        ) : post.kind === "video" ? (
          <VideoPlayer src={post.url} onDoubleTap={likeByTap} />
        ) : (
          <button className="pt-imgbtn" onClick={() => photoClick(post.url)} aria-label="View photo full screen. Double tap to like">
            <img src={post.url} alt={post.caption || "Photo"} loading="lazy" />
          </button>
        )}
        {burst > 0 && (
          <span className="pt-burst" key={burst} onAnimationEnd={() => setBurst(0)} aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 21s-8-5.2-8-11.2A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 8 2.8C20 15.8 12 21 12 21z" />
            </svg>
          </span>
        )}
      </div>

      {many && (
        <div className="pm-dots" aria-hidden="true">
          {media.map((m, i) => (
            <i key={m.path || i} className={i === slide ? "on" : ""}></i>
          ))}
        </div>
      )}

      {post.caption && (
        <p className="pt-cap">
          <MentionText
            text={post.caption}
            mentions={post.mentions}
            onProfile={(id) => navigate(id === getUser()?.id ? "/profile" : `/user/${id}`)}
          />
        </p>
      )}

      <div className="pt-actions">
        <button
          className={`pt-like ${post.liked_by_me ? "on" : ""}`}
          onClick={() => onLike(post)}
          aria-label={post.liked_by_me ? "Unlike" : "Like"}
          aria-pressed={post.liked_by_me}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill={post.liked_by_me ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" />
          </svg>
          {post.like_count}
        </button>
        {onComment && (
          <button className="pt-like" onClick={() => onComment(post)} aria-label="Comments">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.5-4.6A8 8 0 1 1 21 12z" />
            </svg>
            {post.comment_count || 0}
          </button>
        )}
        {onShare && (
          <button className="pt-like" onClick={() => onShare(post)} aria-label="Share with someone on Campusly">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
              <path d="M21 4 10.5 14.5M21 4l-6.5 17-4-6.5L4 10.5 21 4z" />
            </svg>
          </button>
        )}
      </div>
    </article>
  );
}

/* ---------- The ... menu: report, block or delete ---------- */
export function PostMenu({ post, onClose, onRemoved }) {
  const toast = useToast();
  useBackClose(onClose);
  const [step, setStep] = useState("menu");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  async function doReport() {
    if (!reason) {
      toast("Pick a reason first", "err");
      return;
    }
    setBusy(true);
    const res = await reportPost(post.id, reason);
    setBusy(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    toast("Report sent. Thanks for keeping Campusly safe.");
    onClose();
  }

  async function doBlock() {
    setBusy(true);
    const res = await blockPerson(post.user_id);
    setBusy(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    toast(`${post.author_name} blocked`);
    onRemoved("block");
    onClose();
  }

  async function doDelete() {
    setBusy(true);
    const res = await deletePost(post.id);
    setBusy(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    toast("Post deleted");
    onRemoved("delete");
    onClose();
  }

  return (
    <div className="md-overlay" onClick={onClose}>
      <div className="md-sheet" onClick={(e) => e.stopPropagation()}>
        <h2>{post.is_mine ? "Your post" : `${post.author_name}'s post`}</h2>

        {step === "menu" && (
          <div className="md-list">
            {post.is_mine ? (
              <>
                <button onClick={() => { onClose(); navigate(`/boost?post=${post.id}`); }}><i className="ti ti-rocket"></i> Boost post</button>
                <button onClick={() => setStep("delete")}><i className="ti ti-trash"></i> Delete post</button>
              </>
            ) : (
              <>
                <button onClick={() => setStep("report")}><i className="ti ti-flag"></i> Report post</button>
                <button onClick={() => setStep("block")}><i className="ti ti-ban"></i> Block {post.author_name}</button>
              </>
            )}
            <button className="ghost" onClick={onClose}>Cancel</button>
          </div>
        )}

        {step === "report" && (
          <>
            <p className="md-text">Why are you reporting this post?</p>
            <div className="md-reasons">
              {reportReasons.map((r) => (
                <label key={r} className={reason === r ? "on" : ""}>
                  <input type="radio" name="post-reason" checked={reason === r} onChange={() => setReason(r)} />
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

        {step === "block" && (
          <>
            <p className="md-text">
              {post.author_name} won't see your profile and you won't see theirs or their posts. You can unblock them
              later in account settings.
            </p>
            <div className="md-row">
              <button className="md-btn ghost" onClick={() => setStep("menu")} disabled={busy}>Back</button>
              <button className="md-btn danger" onClick={doBlock} disabled={busy}>{busy ? "Blocking..." : "Block"}</button>
            </div>
          </>
        )}

        {step === "delete" && (
          <>
            <p className="md-text">Delete this post? This can't be undone.</p>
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

/* ---------- Record a video inside the app ---------- */
function Recorder({ onDone, onClose }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const recRef = useRef(null);
  const chunks = useRef([]);
  const timer = useRef(null);
  const startedAt = useRef(0);
  const [facing, setFacing] = useState("user");
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);
  const [err, setErr] = useState("");
  useBackClose(() => (recording ? false : onClose()));

  const stopStream = () => streamRef.current?.getTracks().forEach((t) => t.stop());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      stopStream();
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        setErr("Recording isn't supported on this browser. Upload a video instead.");
        return;
      }
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: true,
        });
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = s;
        if (videoRef.current) videoRef.current.srcObject = s;
      } catch {
        setErr("Camera or microphone isn't available. Allow access in your browser settings, or upload a video instead.");
      }
    })();
    return () => {
      cancelled = true;
      stopStream();
      clearInterval(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facing]);

  function start() {
    if (!streamRef.current) return;
    chunks.current = [];
    const types = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
    const mimeType = types.find((t) => window.MediaRecorder.isTypeSupported?.(t)) || "";
    let rec;
    try {
      rec = new MediaRecorder(streamRef.current, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: 2000000, // keeps a full minute around 15 MB
        audioBitsPerSecond: 96000,
      });
    } catch {
      setErr("Recording didn't start. Upload a video instead.");
      return;
    }
    rec.ondataavailable = (e) => e.data && e.data.size && chunks.current.push(e.data);
    rec.onstop = () => {
      clearInterval(timer.current);
      const type = (rec.mimeType || mimeType || "video/webm").split(";")[0];
      const blob = new Blob(chunks.current, { type });
      const took = Math.max(1, Math.round((Date.now() - startedAt.current) / 1000));
      const file = new File([blob], `recording.${type.includes("mp4") ? "mp4" : "webm"}`, { type });
      onDone(file, Math.min(took, MAX_SECONDS));
    };
    recRef.current = rec;
    startedAt.current = Date.now();
    rec.start(1000);
    setRecording(true);
    setSecs(0);
    timer.current = setInterval(() => {
      const t = (Date.now() - startedAt.current) / 1000;
      setSecs(t);
      if (t >= MAX_SECONDS) stop();
    }, 250);
  }

  function stop() {
    if (recRef.current && recRef.current.state !== "inactive") recRef.current.stop();
    setRecording(false);
  }

  return (
    <div className="pr">
      <video ref={videoRef} autoPlay muted playsInline className={facing === "user" ? "mirror" : ""} />
      <div className="pr-top">
        <button onClick={onClose} aria-label="Close camera" disabled={recording}>
          <i className="ti ti-x"></i>
        </button>
        <span className={`pr-time ${recording ? "rec" : ""}`}>{clock(secs)} / {clock(MAX_SECONDS)}</span>
        <button
          onClick={() => setFacing(facing === "user" ? "environment" : "user")}
          aria-label="Switch camera"
          disabled={recording}
        >
          <i className="ti ti-camera-rotate"></i>
        </button>
      </div>
      {err && <div className="pr-err">{err}</div>}
      <div className="pr-bottom">
        {recording ? (
          <button className="pr-btn stop" onClick={stop} aria-label="Stop recording"><span></span></button>
        ) : (
          <button className="pr-btn" onClick={start} aria-label="Start recording" disabled={!!err}><span></span></button>
        )}
      </div>
    </div>
  );
}

/* ---------- New post ---------- */
function NewPost({ onClose, onStarted }) {
  const toast = useToast();
  const fileRef = useRef(null);
  const [items, setItems] = useState([]); // { id, file, preview, seconds }: up to 10 photos and videos for ONE post
  const [cur, setCur] = useState(0); // which one is shown big
  const tagger = useMentionInput();
  const [recording, setRecording] = useState(false);
  const [prep, setPrep] = useState(null); // a big video is being shrunk: { pct }. It only shows if this takes a while.
  const [getting, setGetting] = useState(false); // files are being got ready (the Post button waits)
  const prepJob = useRef(null);
  const stopRef = useRef(false);
  const itemsRef = useRef([]);
  const counter = useRef(0);
  useBackClose(onClose);

  const commit = (next) => {
    itemsRef.current = next;
    setItems(next);
  };

  useEffect(
    () => () => {
      stopRef.current = true;
      prepJob.current?.cancel();
      itemsRef.current.forEach((i) => URL.revokeObjectURL(i.preview));
    },
    []
  );

  function cancelPrep() {
    stopRef.current = true;
    prepJob.current?.cancel();
    setPrep(null);
  }

  // Gets ONE file ready: checks it, and shrinks a big video on the phone so it posts fast.
  // Gives back { file, preview, seconds }, or { error }, or { cancelled: true }
  async function prepareOne(f, knownSeconds) {
    if (!isAllowedType(f)) {
      return { error: "That file type isn't supported. Use JPG, PNG, WebP, GIF, MP4, WebM or MOV." };
    }
    const video = kindOf(f) === "video";
    const limit = video ? RAW_VIDEO_MAX : MAX_BYTES;
    if (f.size > limit) {
      return {
        error: video
          ? "That video is too big. Try a shorter one."
          : `That file is ${Math.round(f.size / 1024 / 1024)} MB. The limit is ${limit / 1024 / 1024} MB.`,
      };
    }
    const url = URL.createObjectURL(f);
    let secs = knownSeconds || 0;
    if (video && !secs) {
      const len = await videoLength(url);
      if (len && len > MAX_SECONDS + 0.5) {
        URL.revokeObjectURL(url);
        return { error: `Videos can be up to 1 minute. This one is ${clock(len)}.` };
      }
      secs = len ? Math.max(1, Math.round(len)) : 0;
    }
    let out = f;
    let outUrl = url;
    if (video && worthShrinking(f)) {
      // Quiet: the "Shrinking" message only shows if this is still going after a moment
      let lastPct = 0;
      const showTimer = setTimeout(() => setPrep({ pct: lastPct }), QUIET_MS);
      const job = startShrink(f, (p) => {
        lastPct = Math.round(p * 100);
        setPrep((x) => (x && x.pct !== lastPct ? { pct: lastPct } : x));
      });
      prepJob.current = job;
      const r = await job.promise;
      clearTimeout(showTimer);
      prepJob.current = null;
      setPrep(null);
      if (r.cancelled) {
        URL.revokeObjectURL(url);
        return { cancelled: true };
      }
      out = r.file;
      if (r.shrunk) {
        URL.revokeObjectURL(url);
        outUrl = URL.createObjectURL(out);
      }
    }
    if (out.size > MAX_BYTES) {
      URL.revokeObjectURL(outUrl);
      return {
        error: `That video is still ${Math.round(out.size / 1024 / 1024)} MB. The limit is ${MAX_BYTES / 1024 / 1024} MB. Try a shorter one.`,
      };
    }
    return { file: out, preview: outUrl, seconds: secs };
  }

  // Adds the picked files one after another, in the order they were picked
  async function addFiles(list, knownSeconds = 0) {
    if (getting || !list.length) return;
    const room = MAX_ITEMS - itemsRef.current.length;
    if (room <= 0) {
      toast(`You can add up to ${MAX_ITEMS} photos or videos to one post.`, "err");
      return;
    }
    const use = list.slice(0, room);
    if (list.length > room) toast(`You can add up to ${MAX_ITEMS} to one post. Using the first ${room}.`, "err");
    stopRef.current = false;
    setGetting(true);
    let added = 0;
    for (const f of use) {
      if (stopRef.current) break;
      const r = await prepareOne(f, use.length === 1 ? knownSeconds : 0);
      if (stopRef.current || r.cancelled) {
        if (r.preview) URL.revokeObjectURL(r.preview);
        break;
      }
      if (r.error) {
        toast(use.length > 1 ? `${f.name}: ${r.error}` : r.error, "err");
        continue;
      }
      const at = itemsRef.current.length;
      commit([...itemsRef.current, { id: ++counter.current, file: r.file, preview: r.preview, seconds: r.seconds }]);
      if (added === 0) setCur(at); // show the first new one
      added += 1;
    }
    setGetting(false);
  }

  function onPick(e) {
    const list = Array.from(e.target.files || []);
    e.target.value = "";
    addFiles(list);
  }

  function removeItem(i) {
    const gone = itemsRef.current[i];
    if (!gone) return;
    URL.revokeObjectURL(gone.preview);
    const next = itemsRef.current.filter((_, k) => k !== i);
    commit(next);
    setCur((c) => Math.max(0, Math.min(i < c ? c - 1 : c, next.length - 1)));
  }

  // The upload carries on in the background; the composer closes straight away
  function submit() {
    if (!items.length) return;
    startPosting(
      { items: items.map((i) => ({ file: i.file, seconds: i.seconds || 1 })), caption: tagger.text, mentions: tagger.mentionIds() },
      toast
    );
    onStarted();
  }

  const shown = items[Math.min(cur, items.length - 1)];
  const isVideo = shown && kindOf(shown.file) === "video";
  const full = items.length >= MAX_ITEMS;

  return (
    <div className="pc">
      <div className="pc-top">
        <button className="pc-cancel" onClick={onClose}>Cancel</button>
        <b>New post</b>
        <button className="pc-post" onClick={submit} disabled={!items.length || !!prep || getting}>Post</button>
      </div>

      <div className="pc-body">
        {prep ? (
          <VideoPrep pct={prep.pct} onCancel={cancelPrep} />
        ) : shown ? (
          <div className="pc-preview">
            {isVideo ? (
              <video key={shown.id} src={shown.preview} controls playsInline />
            ) : (
              <img key={shown.id} src={shown.preview} alt="Your photo" />
            )}
            {isVideo && shown.seconds > 0 && <span className="pc-len">{clock(shown.seconds)} of {clock(MAX_SECONDS)}</span>}
          </div>
        ) : (
          <div className="pc-empty">Add photos or videos</div>
        )}

        {items.length > 0 && (
          <div className="pm-strip">
            {items.map((it, i) => (
              <div key={it.id} className={`pm-thumb ${i === cur ? "on" : ""}`}>
                <button className="pm-thumbpick" onClick={() => setCur(i)} aria-label={`Show ${i + 1} of ${items.length}`}>
                  {kindOf(it.file) === "video" ? (
                    <>
                      <video src={`${it.preview}#t=0.1`} muted playsInline preload="metadata" />
                      <i className="pm-thumbplay" aria-hidden="true"></i>
                    </>
                  ) : (
                    <img src={it.preview} alt="" />
                  )}
                </button>
                <button className="pm-thumbx" onClick={() => removeItem(i)} aria-label={`Remove ${i + 1} of ${items.length}`}>
                  <i className="ti ti-x"></i>
                </button>
              </div>
            ))}
            {!full && (
              <button className="pm-thumbadd" onClick={() => fileRef.current?.click()} disabled={getting || !!prep} aria-label="Add more">
                <i className="ti ti-plus"></i>
              </button>
            )}
          </div>
        )}
        {items.length > 1 && <p className="pm-note">{items.length} of {MAX_ITEMS}. They go up as one post that people swipe through.</p>}

        <div className="pc-picks">
          <button onClick={() => fileRef.current?.click()} disabled={getting || !!prep || full}>
            <i className="ti ti-upload"></i> {items.length ? "Add more" : "Upload from device"}
          </button>
          <button className="rec" onClick={() => setRecording(true)} disabled={getting || !!prep || full}>
            <i className="ti ti-camera"></i> Record now
          </button>
          <input ref={fileRef} type="file" accept="image/*,video/*" multiple hidden onChange={onPick} />
        </div>

        <label className="pc-label" htmlFor="pc-caption">Caption</label>
        <div className="pc-cap">
          <textarea
            id="pc-caption"
            ref={tagger.ref}
            rows="3"
            maxLength={300}
            placeholder="Say something about it. Type @ to tag someone"
            value={tagger.text}
            onChange={tagger.onType}
          />
          <button type="button" className="pc-at" onClick={tagger.insertAt} aria-label="Tag someone">@</button>
          <span>{tagger.text.length} / 300</span>
        </div>
        <MentionList pick={tagger.pick} recents={tagger.recents} onChoose={tagger.choose} />

        <p className="pc-hint">
          <i className="ti ti-world"></i>
          Everyone on Campusly can see this, on every campus. Up to {MAX_ITEMS} photos or videos in one post. Videos can be up to 1 minute.
        </p>
      </div>

      {recording && (
        <Recorder
          onClose={() => setRecording(false)}
          onDone={(f, secs) => {
            setRecording(false);
            addFiles([f], secs);
          }}
        />
      )}
    </div>
  );
}

/* ---------- Search for people ---------- */
function PeopleSearch() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [results, setResults] = useState(null); // null = not searching
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const reqId = useRef(0);
  const online = useOnline();

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      reqId.current++;
      setResults(null);
      setBusy(false);
      setErr("");
      return undefined;
    }
    setBusy(true);
    const t = setTimeout(async () => {
      const id = ++reqId.current;
      const res = await searchPeople(term);
      if (id !== reqId.current) return;
      if (res.error && isOffline()) return; // keeps saying "Searching..." and tries again when the connection is back
      setBusy(false);
      if (res.error) {
        setErr(res.error);
        setResults([]);
      } else {
        setErr("");
        setResults(res.people);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [q, online]);

  return (
    <div className="ps-wrap">
      <div className="ps-box">
        <i className="ti ti-search"></i>
        <input
          type="search"
          value={q}
          maxLength={60}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search people by name"
          aria-label="Search people by name"
        />
        {q && (
          <button className="ps-x" onClick={() => setQ("")} aria-label="Clear search">
            <i className="ti ti-x"></i>
          </button>
        )}
      </div>
      {results !== null || busy ? (
        <div className="ps-list">
          {busy && results === null && <p className="ps-note">Searching...</p>}
          {err && <p className="ps-note">{err}</p>}
          {!busy && !err && results && results.length === 0 && (
            <p className="ps-note">No one found with that name.</p>
          )}
          {results &&
            results.map((p) => {
              const [a, b] = colorFor(p.id);
              return (
                <button className="ps-row" key={p.id} onClick={() => navigate(`/user/${p.id}`)}>
                  <AuthorAvatar as="span" userId={p.id} name={p.name} gradient={`linear-gradient(135deg, ${a}, ${b})`} />
                  <span className="ps-who">
                    <b>{p.name}</b>
                    <span>{[p.department, p.uni].filter(Boolean).join(" · ")}</span>
                  </span>
                </button>
              );
            })}
        </div>
      ) : null}
    </div>
  );
}

/* ---------- The Posts tab ---------- */
export default function Posts({ refreshKey = 0 }) {
  const toast = useToast();
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [more, setMore] = useState(false);
  const [busyMore, setBusyMore] = useState(false);
  const [composing, setComposing] = useState(false);
  const [menu, setMenu] = useState(null);
  const [viewer, setViewer] = useState(null);
  const [commenting, setCommenting] = useState(null);
  const [sharing, setSharing] = useState(null);
  const reqId = useRef(0);
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const load = useCallback(async (showSkeleton) => {
    const id = ++reqId.current;
    if (showSkeleton) setLoading(true);
    const started = Date.now();
    const res = await fetchPosts(null, PAGE);
    if (id !== reqId.current) return;
    if (Date.now() - started > 5000) slowNotice(toastRef.current);
    if (res.error) {
      // With no connection, the loading shapes (or the posts already on screen) stay until it's back
      if (isOffline()) {
        setLoadError("");
        return;
      }
      setLoadError(res.error);
    } else {
      setLoadError("");
      setPosts(res.posts);
      setMore(res.posts.length >= PAGE);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load(refreshKey === 0);
  }, [load, refreshKey]);

  // The connection came back: load what was waiting
  useOnReconnect(() => load(posts.length === 0));

  // A background post just finished: show it in the list
  useEffect(() => {
    const done = () => load(false);
    window.addEventListener("campusly:posted", done);
    return () => window.removeEventListener("campusly:posted", done);
  }, [load]);

  async function loadMore() {
    if (busyMore || !posts.length) return;
    setBusyMore(true);
    const res = await fetchPosts(posts[posts.length - 1].created_at, PAGE);
    setBusyMore(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    setPosts((list) => [...list, ...res.posts.filter((p) => !list.some((x) => x.id === p.id))]);
    setMore(res.posts.length >= PAGE);
  }

  async function like(post) {
    // Show it straight away, then settle on the real count
    const flip = (liked, count) =>
      setPosts((list) => list.map((p) => (p.id === post.id ? { ...p, liked_by_me: liked, like_count: count } : p)));
    flip(!post.liked_by_me, Math.max(0, post.like_count + (post.liked_by_me ? -1 : 1)));
    const res = await toggleLike(post.id);
    if (res.error) {
      flip(post.liked_by_me, post.like_count);
      toast(res.error, "err");
      return;
    }
    flip(res.liked, res.count);
  }

  function removed(kind, post) {
    setPosts((list) => list.filter((p) => (kind === "block" ? p.user_id !== post.user_id : p.id !== post.id)));
  }

  return (
    <>
      <PeopleSearch />
      <PostingBanner />
      {loading ? (
        <div className="pt-list">
          {[1, 2].map((n) => (
            <div className="pt-card skel" key={n}>
              <div className="pt-head"><div className="pt-av"></div></div>
              <div className="pt-media"></div>
            </div>
          ))}
        </div>
      ) : loadError ? (
        <div className="pt-empty">
          <p>{loadError}</p>
          <button onClick={() => load(true)}>Try again</button>
        </div>
      ) : posts.length === 0 ? (
        <div className="pt-empty">
          <p>No posts yet. Be the first to share something.</p>
          <button onClick={() => setComposing(true)}>Make a post</button>
        </div>
      ) : (
        <div className="pt-list">
          {posts.map((p) => (
            <PostCard key={p.id} post={p} onLike={like} onMenu={setMenu} onOpenImage={setViewer} onComment={setCommenting} onShare={setSharing} />
          ))}
          {more && (
            <button className="pt-loadmore" onClick={loadMore} disabled={busyMore}>
              {busyMore ? "Loading..." : "Load more"}
            </button>
          )}
        </div>
      )}

      <button className="pt-fab" onClick={() => setComposing(true)} aria-label="New post">
        <i className="ti ti-plus"></i>
      </button>

      {sharing && <ShareSheet post={sharing} onClose={() => setSharing(null)} />}
      {commenting && (
        <Comments
          post={commenting}
          onClose={() => setCommenting(null)}
          onCount={(id, d) =>
            setPosts((list) => list.map((p) => (p.id === id ? { ...p, comment_count: Math.max(0, (p.comment_count || 0) + d) } : p)))
          }
        />
      )}
      {viewer && <ImageViewer post={viewer} onClose={() => setViewer(null)} />}
      {menu && <PostMenu post={menu} onClose={() => setMenu(null)} onRemoved={(k) => removed(k, menu)} />}
      {composing && (
        <NewPost
          onClose={() => setComposing(false)}
          onStarted={() => setComposing(false)}
        />
      )}
    </>
  );
}