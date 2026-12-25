import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useToast } from "./Toast.jsx";
import { ImageViewer, PostCard, PostMenu } from "./Posts.jsx";
import Comments from "./Comments.jsx";
import ShareSheet from "./ShareSheet.jsx";
import { useBackClose } from "../lib/backClose.js";
import { fetchPost, toggleLike } from "../lib/posts.js";
import "./UserPosts.css";
import "./PostMedia.css";
import "./Share.css";

// The pop-ups are drawn on the page itself, so the chat's swipe-to-reply never sees taps inside them
const stop = (e) => e.stopPropagation();

/* A post someone sent you in a chat. Tap it to open it. */
export default function SharedPost({ id, bare = false, onClose }) {
  const toast = useToast();
  const [post, setPost] = useState(undefined); // undefined = loading, null = gone
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(bare);
  const [menu, setMenu] = useState(null);
  const [viewer, setViewer] = useState(null);
  const [commenting, setCommenting] = useState(null);
  const [sharing, setSharing] = useState(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    fetchPost(id).then((res) => {
      if (!alive.current) return;
      if (res.error) setFailed(true);
      else setPost(res.post);
    });
    return () => {
      alive.current = false;
    };
  }, [id]);

  async function like(p) {
    const flip = (liked, count) => setPost((x) => (x ? { ...x, liked_by_me: liked, like_count: count } : x));
    flip(!p.liked_by_me, Math.max(0, p.like_count + (p.liked_by_me ? -1 : 1)));
    const res = await toggleLike(p.id);
    if (res.error) {
      flip(p.liked_by_me, p.like_count);
      toast(res.error, "err");
      return;
    }
    flip(res.liked, res.count);
  }

  // Opened from a notification link: show the post by itself, or say it is gone
  useEffect(() => {
    if (!bare) return;
    if (post === null) {
      toast("This post is no longer available.", "err");
      onClose?.();
    } else if (failed) {
      toast("Couldn't load that post.", "err");
      onClose?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bare, post, failed]);

  const closeCard = () => {
    setOpen(false);
    if (bare) onClose?.();
  };
  useBackClose(closeCard, open && !!post);

  if (bare && (failed || post === null || post === undefined)) return null;
  if (failed) return <span className="sp-gone">Couldn't load this post.</span>;
  if (post === undefined) return <span className="sp-card sp-load">Loading post...</span>;
  if (post === null) return <span className="sp-gone">This post is no longer available.</span>;

  return (
    <>
      {!bare && (
      <button className="sp-card" onClick={() => setOpen(true)} aria-label={`Open ${post.author_name}'s post`}>
        <span className="sp-thumb">
          {post.kind === "video" ? (
            <>
              <video src={`${post.url}#t=0.1`} preload="metadata" muted playsInline />
              <i className="ti ti-player-play-filled sp-play"></i>
            </>
          ) : (
            <img src={post.url} alt={post.caption || "Photo"} loading="lazy" />
          )}
          {post.media?.length > 1 && <span className="pm-multi" aria-hidden="true"><i></i></span>}
        </span>
        <span className="sp-info">
          <b>{post.author_name || "Campusly user"}</b>
          <span>
            {post.caption ||
              (post.media?.length > 1 ? `${post.media.length} photos and videos` : post.kind === "video" ? "Video" : "Photo")}
          </span>
        </span>
      </button>
      )}

      {createPortal(
        <div style={{ display: "contents" }} onClick={stop} onTouchStart={stop} onTouchMove={stop} onTouchEnd={stop} onPointerDown={stop} onMouseDown={stop}>
      {open && (
        <div className="up-modal" onClick={closeCard}>
          <div className="up-card" onClick={(e) => e.stopPropagation()}>
            <button className="up-close" onClick={closeCard} aria-label="Close">
              <i className="ti ti-x"></i>
            </button>
            <PostCard
              post={post}
              onLike={like}
              onMenu={setMenu}
              onOpenImage={setViewer}
              onComment={setCommenting}
              onShare={setSharing}
            />
          </div>
        </div>
      )}

      {viewer && <ImageViewer post={viewer} onClose={() => setViewer(null)} />}
      {sharing && <ShareSheet post={sharing} onClose={() => setSharing(null)} />}
      {commenting && (
        <Comments
          post={commenting}
          onClose={() => setCommenting(null)}
          onCount={(_id, d) => setPost((x) => (x ? { ...x, comment_count: Math.max(0, (x.comment_count || 0) + d) } : x))}
        />
      )}
      {menu && (
        <PostMenu
          post={menu}
          onClose={() => setMenu(null)}
          onRemoved={(kind) => {
            closeCard();
            if (kind === "delete") setPost(null);
          }}
        />
      )}
        </div>,
        document.body
      )}
    </>
  );
}