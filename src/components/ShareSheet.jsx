import { useEffect, useMemo, useState } from "react";
import Avatar from "./Avatar.jsx";
import { useToast } from "./Toast.jsx";
import { fetchConversations } from "../lib/chat.js";
import { fetchPeopleByIds } from "../lib/people.js";
import { sharePost } from "../lib/posts.js";
import "./Share.css";

/* Pick people from your chats and send them a post */
export default function ShareSheet({ post, onClose }) {
  const toast = useToast();
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [state, setState] = useState({}); // id -> "sending" | "sent"

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const c = await fetchConversations();
      if (cancelled) return;
      if (c.error) {
        setError(c.error);
        setLoading(false);
        return;
      }
      const ids = [...new Set(c.chats.map((x) => x.partner_id))];
      const res = await fetchPeopleByIds(ids);
      if (cancelled) return;
      if (res.error) {
        setError("We couldn't load your chats.");
        setLoading(false);
        return;
      }
      const byId = new Map((res.people || []).map((p) => [p.id, p]));
      // Newest chat first
      const list = [...c.chats]
        .sort((a, b) => new Date(b.last_at) - new Date(a.last_at))
        .map((x) => byId.get(x.partner_id))
        .filter(Boolean);
      setPeople(list);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? people.filter((p) => (p.name || "").toLowerCase().includes(t)) : people;
  }, [people, q]);

  async function send(p) {
    if (state[p.id]) return;
    setState((s) => ({ ...s, [p.id]: "sending" }));
    const res = await sharePost(p.id, post.id);
    if (res.error) {
      setState((s) => {
        const { [p.id]: _x, ...rest } = s;
        return rest;
      });
      toast(res.error, "err");
      return;
    }
    setState((s) => ({ ...s, [p.id]: "sent" }));
  }

  return (
    <div className="sh-overlay" onClick={onClose}>
      <div className="sh-sheet" role="dialog" aria-label="Share post" onClick={(e) => e.stopPropagation()}>
        <div className="sh-head">
          <b>Share with</b>
          <button className="sh-close" onClick={onClose} aria-label="Close">
            <i className="ti ti-x"></i>
          </button>
        </div>

        {!loading && !error && people.length > 0 && (
          <div className="sh-search">
            <i className="ti ti-search"></i>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search your chats"
              aria-label="Search your chats"
            />
          </div>
        )}

        <div className="sh-list">
          {loading ? (
            <p className="sh-note">Loading...</p>
          ) : error ? (
            <p className="sh-note">{error}</p>
          ) : people.length === 0 ? (
            <p className="sh-note">No chats yet. Once you match with someone, you can share posts with them here.</p>
          ) : shown.length === 0 ? (
            <p className="sh-note">No one with that name in your chats.</p>
          ) : (
            shown.map((p) => (
              <div className="sh-row" key={p.id}>
                <Avatar photo={p.photoUrl} name={p.name} size={44} />
                <span className="sh-name">{p.name}</span>
                <button
                  className={`sh-send ${state[p.id] === "sent" ? "done" : ""}`}
                  onClick={() => send(p)}
                  disabled={!!state[p.id]}
                >
                  {state[p.id] === "sent" ? "Sent" : state[p.id] === "sending" ? "..." : "Send"}
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}