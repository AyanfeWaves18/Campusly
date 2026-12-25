import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "./Toast.jsx";
import { ImageViewer, PostCard, PostMenu } from "./Posts.jsx";
import Comments from "./Comments.jsx";
import { useBackClose } from "../lib/backClose.js";
import ShareSheet from "./ShareSheet.jsx";
import { fetchUserPosts, toggleLike } from "../lib/posts.js";
import "./UserPosts.css";
import "./PostMedia.css";

const PAGE = 24;

/* A person's posts, as a grid for their profile. Tap one to open it. */
export default function UserPosts({ userId }) {
  const toast = useToast();
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [more, setMore] = useState(false);
  const [busyMore, setBusyMore] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [menu, setMenu] = useState(null);
  const [viewer, setViewer] = useState(null);
  const [commenting, setCommenting] = useState(null);
  const [sharing, setSharing] = useState(null);
  const reqId = useRef(0);

  const load = useCallback(async () => {
    const id = ++reqId.current;
    setLoading(true);
    const res = await fetchUserPosts(userId, null, PAGE);
    if (id !== reqId.current) return;
    if (res.error) {
      setLoadError(res.error);
    } else {
      setLoadError("");
      setPosts(res.posts);
      setMore(res.posts.length === PAGE);
    }
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    if (userId) load();
  }, [userId, load]);

  async function loadMore() {
    if (busyMore || !posts.length) return;
    setBusyMore(true);
    const res = await fetchUserPosts(userId, posts[posts.length - 1].created_at, PAGE);
    setBusyMore(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    setPosts((list) => [...list, ...res.posts.filter((p) => !list.some((x) => x.id === p.id))]);
    setMore(res.posts.length === PAGE);
  }

  async function like(post) {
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

  const isOpen = openId !== null;
  const modalRef = useRef(null);
  const endRef = useRef(null);
  useBackClose(() => setOpenId(null), isOpen);

  // Opening a post: jump to it in the list. The ones before and after it are right there to scroll to.
  useEffect(() => {
    if (!isOpen) return;
    const el = modalRef.current?.querySelector(`[data-post="${openId}"]`);
    if (el) el.scrollIntoView({ block: "start" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Nothing left to scroll through (the last one was deleted)
  useEffect(() => {
    if (isOpen && posts.length === 0) setOpenId(null);
  }, [isOpen, posts.length]);

  // Reaching the bottom loads the next batch
  useEffect(() => {
    if (!isOpen || !more || !endRef.current) return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) loadMore();
      },
      { root: modalRef.current, rootMargin: "400px" }
    );
    io.observe(endRef.current);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, more, posts.length, busyMore]);

  return (
    <section className="up">
      <h3 className="up-title">Posts</h3>

      {loading ? (
        <div className="up-grid">
          {[1, 2, 3].map((n) => <div className="up-cell skel" key={n}></div>)}
        </div>
      ) : loadError ? (
        <div className="up-empty">
          <p>{loadError}</p>
          <button onClick={load}>Try again</button>
        </div>
      ) : posts.length === 0 ? (
        <p className="up-empty">No posts yet.</p>
      ) : (
        <>
          <div className="up-grid">
            {posts.map((p) => (
              <button className="up-cell" key={p.id} onClick={() => setOpenId(p.id)} aria-label={p.media?.length > 1 ? `Open post with ${p.media.length} photos and videos` : p.kind === "video" ? "Open video" : "Open photo"}>
                {p.kind === "video" ? (
                  <>
                    <video src={`${p.url}#t=0.1`} preload="metadata" muted playsInline />
                    {!(p.media?.length > 1) && <span className="up-badge"><i className="ti ti-player-play-filled"></i></span>}
                  </>
                ) : (
                  <img src={p.url} alt={p.caption || "Photo"} loading="lazy" />
                )}
                {p.media?.length > 1 && <span className="pm-multi" aria-hidden="true"><i></i></span>}
              </button>
            ))}
          </div>
          {more && (
            <button className="up-more" onClick={loadMore} disabled={busyMore}>
              {busyMore ? "Loading..." : "Load more"}
            </button>
          )}
        </>
      )}

      {isOpen && (
        <div className="up-modal" ref={modalRef}>
          <button className="up-close" onClick={() => setOpenId(null)} aria-label="Close">
            <i className="ti ti-x"></i>
          </button>
          <div className="up-feed">
            {posts.map((p) => (
              <div key={p.id} data-post={p.id} className="up-item">
                <PostCard post={p} onLike={like} onMenu={setMenu} onOpenImage={setViewer} onComment={setCommenting} onShare={setSharing} />
              </div>
            ))}
            {more && <div ref={endRef} className="up-end">{busyMore ? "Loading..." : ""}</div>}
          </div>
        </div>
      )}

      {viewer && <ImageViewer post={viewer} onClose={() => setViewer(null)} />}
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
      {menu && (
        <PostMenu
          post={menu}
          onClose={() => setMenu(null)}
          onRemoved={(kind) => {
            if (kind === "block") setOpenId(null);
            setPosts((list) => list.filter((p) => (kind === "block" ? p.user_id !== menu.user_id : p.id !== menu.id)));
          }}
        />
      )}
    </section>
  );
}