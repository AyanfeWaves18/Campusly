import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "./Toast.jsx";
import { ImageViewer, PostCard, PostMenu } from "./Posts.jsx";
import Comments from "./Comments.jsx";
import ShareSheet from "./ShareSheet.jsx";
import { fetchUserPosts, toggleLike } from "../lib/posts.js";
import "./UserPosts.css";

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

  const open = posts.find((p) => p.id === openId);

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
              <button className="up-cell" key={p.id} onClick={() => setOpenId(p.id)} aria-label={p.kind === "video" ? "Open video" : "Open photo"}>
                {p.kind === "video" ? (
                  <>
                    <video src={`${p.url}#t=0.1`} preload="metadata" muted playsInline />
                    <span className="up-badge"><i className="ti ti-player-play-filled"></i></span>
                  </>
                ) : (
                  <img src={p.url} alt={p.caption || "Photo"} loading="lazy" />
                )}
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

      {open && (
        <div className="up-modal" onClick={() => setOpenId(null)}>
          <div className="up-card" onClick={(e) => e.stopPropagation()}>
            <button className="up-close" onClick={() => setOpenId(null)} aria-label="Close">
              <i className="ti ti-x"></i>
            </button>
            <PostCard post={open} onLike={like} onMenu={setMenu} onOpenImage={setViewer} onComment={setCommenting} onShare={setSharing} />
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
            setOpenId(null);
            setPosts((list) => list.filter((p) => (kind === "block" ? p.user_id !== menu.user_id : p.id !== menu.id)));
          }}
        />
      )}
    </section>
  );
}