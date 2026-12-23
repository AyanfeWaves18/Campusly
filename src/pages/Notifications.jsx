import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import AppLayout from "../components/AppLayout.jsx";
import SharedPost from "../components/SharedPost.jsx";
import { useToast } from "../components/Toast.jsx";
import { loadPhotoUrls } from "../lib/photos.js";
import { postUrl } from "../lib/posts.js";
import { bgFor, fetchStoryNotifications, storyUrls } from "../lib/stories.js";
import { isOffline, useOnReconnect } from "../lib/online.js";
import {
  fetchNotifications,
  markNotificationsRead,
  refreshNotifCount,
} from "../lib/notifications.js";
import "./Inner.css";
import "./Notifications.css";

const PAGE = 30;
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

const TEXT = {
  post_like: "liked your post",
  comment_like: "liked your comment",
  comment: "commented on your post",
  story_like: "liked your story",
  story_comment: "commented on your story",
  reply: "replied to your comment",
  mention_comment: "mentioned you in a comment",
  mention_post: "mentioned you in a post",
};

// Post notifications and story notifications come from two lists. They are put together here, newest first.
// If the story list can't be loaded (for example it isn't set up yet), the post ones still show.
async function fetchAll(before) {
  const [a, b] = await Promise.all([fetchNotifications(before, PAGE), fetchStoryNotifications(before, PAGE)]);
  if (a.error) return a;
  const merged = [...a.items, ...(b.error ? [] : b.items)]
    .sort((x, y) => new Date(y.created_at) - new Date(x.created_at))
    .slice(0, PAGE);
  return { items: merged };
}

export default function Notifications() {
  const toast = useToast();
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [fresh, setFresh] = useState(() => new Set()); // the ones that were new when you opened the page
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const [busyMore, setBusyMore] = useState(false);
  const [photos, setPhotos] = useState({});
  const [openPost, setOpenPost] = useState(null);
  const [storyPics, setStoryPics] = useState({});
  const askedStory = useRef(new Set());
  const asked = useRef(new Set());
  const toastRef = useRef(toast); // keeps the loader steady even if toast changes
  toastRef.current = toast;

  const [refreshing, setRefreshing] = useState(false);

  // quiet = refresh in place, without flashing the loading skeleton
  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    const res = await fetchAll(null);
    setRefreshing(false);
    if (res.error) {
      // With no connection, whatever is on screen stays (or the loading shapes keep showing)
      if (isOffline()) return;
      if (quiet) toastRef.current(res.error, "err");
      else setError(res.error);
      setLoading(false);
      return;
    }
    setError("");
    setItems(res.items);
    setMore(res.items.length === PAGE);
    const unread = res.items.filter((n) => !n.read_at).map((n) => n.id);
    setFresh(new Set(unread));
    setLoading(false);
    // Opening the page counts as seeing them
    if (unread.length) {
      markNotificationsRead(null).then(() => refreshNotifCount());
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // The connection came back: load what was waiting
  useOnReconnect(() => load(items.length > 0));

  // Coming back to the app? Check for anything new
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === "visible") load(true);
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [load]);

  // Profile photos of the people involved
  useEffect(() => {
    const need = [...new Set(items.map((n) => n.actor_photo).filter((p) => p && !p.startsWith("data:") && !asked.current.has(p)))];
    if (!need.length) return;
    need.forEach((p) => asked.current.add(p));
    loadPhotoUrls(need)
      .then((map) => setPhotos((cur) => ({ ...cur, ...map })))
      .catch(() => {});
  }, [items]);

  // Small pictures for story rows (story files are private, so they need a temporary link)
  useEffect(() => {
    const need = [...new Set(items.filter((n) => n.story_path && !askedStory.current.has(n.story_path)).map((n) => n.story_path))];
    if (!need.length) return;
    need.forEach((p) => askedStory.current.add(p));
    storyUrls(need)
      .then((map) => setStoryPics((cur) => ({ ...cur, ...map })))
      .catch(() => {});
  }, [items]);

  // Tapping a row opens the post, or your story (with its comments if it was a comment)
  function openRow(n) {
    if (n.story_id) {
      navigate(`/feed?mystory=${n.story_id}${n.kind === "story_comment" ? "&open=comments" : ""}`);
    } else {
      setOpenPost(n.post_id);
    }
  }

  async function loadMore() {
    if (busyMore || !items.length) return;
    setBusyMore(true);
    const res = await fetchAll(items[items.length - 1].created_at);
    setBusyMore(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    const added = res.items.filter((n) => !items.some((x) => x.id === n.id));
    setItems((list) => [...list, ...added]);
    setFresh((f) => new Set([...f, ...added.filter((n) => !n.read_at).map((n) => n.id)]));
    setMore(res.items.length === PAGE);
  }

  return (
    <AppLayout>
      <div className="in-wrap">
        <div className="in-card nf-card">
          <div className="nf-head">
            <h2>Notifications</h2>
            <button
              className={`nf-refresh ${refreshing ? "spin" : ""}`}
              onClick={() => load(true)}
              disabled={refreshing || loading}
              aria-label="Refresh notifications"
            >
              <i className="ti ti-refresh"></i>
            </button>
          </div>

          {loading ? (
            <div className="nf-skel">
              {[1, 2, 3, 4].map((n) => (
                <div className="nf-row skel" key={n}>
                  <div className="nf-av"></div>
                  <div className="nf-line"></div>
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="nf-empty">
              <p>{error}</p>
              <button className="in-btn" onClick={() => load()}>Try again</button>
            </div>
          ) : items.length === 0 ? (
            <div className="nf-empty">
              <i className="ti ti-bell"></i>
              <p>Nothing yet. When someone likes, comments on or tags you in a post, or likes or comments on your story, you'll see it here.</p>
            </div>
          ) : (
            <>
              {items.map((n) => {
                const [a, b] = colorFor(n.actor_id);
                const photo = photos[n.actor_photo];
                const isNew = fresh.has(n.id);
                return (
                  <div className={`nf-row ${isNew ? "new" : ""}`} key={n.id}>
                    <button
                      className="nf-av"
                      style={photo ? undefined : { background: `linear-gradient(135deg, ${a}, ${b})` }}
                      onClick={() => navigate(`/user/${n.actor_id}`)}
                      aria-label={`Open ${n.actor_name}'s profile`}
                    >
                      {photo ? <img src={photo} alt="" /> : n.actor_name?.[0] || "?"}
                    </button>
                    <button className="nf-body" onClick={() => openRow(n)}>
                      <span className="nf-text">
                        <b>{n.actor_name || "Someone"}</b> {TEXT[n.kind] || "did something"}
                        <i>{ago(n.created_at)}</i>
                      </span>
                      {n.comment_body && <span className="nf-snip">{n.comment_body}</span>}
                    </button>
                    <button className="nf-thumb" onClick={() => openRow(n)} aria-label={n.story_id ? "Open your story" : "Open the post"}>
                      {n.story_id ? (
                        n.story_kind === "text" ? (
                          <span style={{ display: "block", width: "100%", height: "100%", background: bgFor(n.story_bg) }}></span>
                        ) : n.story_kind === "video" ? (
                          <>
                            <video src={`${storyPics[n.story_path] || ""}#t=0.1`} preload="metadata" muted playsInline />
                            <i className="ti ti-player-play-filled"></i>
                          </>
                        ) : storyPics[n.story_path] ? (
                          <img src={storyPics[n.story_path]} alt="" loading="lazy" />
                        ) : null
                      ) : n.post_kind === "video" ? (
                        <>
                          <video src={`${postUrl(n.post_path)}#t=0.1`} preload="metadata" muted playsInline />
                          <i className="ti ti-player-play-filled"></i>
                        </>
                      ) : (
                        <img src={postUrl(n.post_path)} alt="" loading="lazy" />
                      )}
                    </button>
                    {isNew && <span className="nf-dot" aria-label="New"></span>}
                  </div>
                );
              })}
              {more && (
                <button className="nf-more" onClick={loadMore} disabled={busyMore}>
                  {busyMore ? "Loading..." : "Load more"}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {openPost && <SharedPost key={openPost} id={openPost} bare onClose={() => setOpenPost(null)} />}
    </AppLayout>
  );
}