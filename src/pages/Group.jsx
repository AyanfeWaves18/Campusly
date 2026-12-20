import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import Avatar from "../components/Avatar.jsx";
import GroupInfo from "../components/GroupInfo.jsx";
import { BackIcon, SendIcon } from "../components/Icons.jsx";
import { useToast } from "../components/Toast.jsx";
import { ReplyBar, ReplyQuote, previewOf } from "../components/Reply.jsx";
import { EditBar, useMessageActions, withinEditTime } from "../components/MessageActions.jsx";
import DayDivider, { sameDay } from "../components/DayDivider.jsx";
import { clearDraft, getDraft, setDraft } from "../lib/drafts.js";
import { getUser, isLoggedIn, load } from "../utils/storage.js";
import { startPresence } from "../lib/presence.js";
import { isOffline, useOnReconnect } from "../lib/online.js";
import {
  editGroupMessage,
  fetchGroupInfo,
  fetchGroupMessages,
  markGroupRead,
  openGroupTyping,
  sendGroupMessage,
  subscribeToGroup,
} from "../lib/groups.js";
import "./Chat.css";
import "../components/Groups.css";
import "../components/Reply.css";

const MAX_TEXT = 500;
const COLORS = [
  ["#F4C0D1", "#72243E"],
  ["#CECBF6", "#3C3489"],
  ["#F5C4B3", "#712B13"],
  ["#9FE1CB", "#085041"],
  ["#FAC775", "#633806"],
  ["#C0DD97", "#27500A"],
  ["#B5D4F4", "#0C447C"],
];
const colorFor = (id) => COLORS[[...String(id)].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length];
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export default function Group() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const me = getUser();

  const [group, setGroup] = useState(null);
  const [status, setStatus] = useState("loading"); // loading | ok | missing
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState(() => getDraft(`group:${id}`));
  const [sending, setSending] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [typers, setTypers] = useState([]); // who is typing right now
  const [tick, setTick] = useState(0); // goes up when the connection comes back, to ask again

  const [replyTo, setReplyTo] = useState(null); // the message you are answering
  const [editing, setEditing] = useState(null); // the message you are changing: { id, original }
  const draftBeforeEdit = useRef("");

  const endRef = useRef(null);
  const typingRef = useRef(null);
  const inputRef = useRef(null);
  // Swipe a message to reply, press and hold (phone) or right-click (computer) for the menu
  const bindMessage = useMessageActions({
    onReply: (m) => startReply(m),
    onEdit: (m) => startEdit(m),
    onCopied: () => toast("Copied"),
    canCopy: (m) => !!m.body,
    canEdit: (m) => m.sender_id === me?.id && !!m.body && withinEditTime(m.created_at),
  });

  // Esc closes whatever is open first, then leaves the group
  const escRef = useRef(null);
  escRef.current = () => {
    if (showInfo) setShowInfo(false);
    else if (editing) cancelEdit();
    else if (replyTo) setReplyTo(null);
    else navigate("/messages");
  };
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      escRef.current?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function startEdit(m) {
    if (!editing) draftBeforeEdit.current = text;
    setReplyTo(null);
    setEditing({ id: m.id, original: m.body });
    setText(m.body);
    setTimeout(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }, 0);
  }

  function cancelEdit() {
    setEditing(null);
    setText(draftBeforeEdit.current || "");
  }

  async function saveEdit() {
    const t = text.trim().replace(/\n{3,}/g, "\n\n");
    if (!t) {
      toast("A message can't be empty", "err");
      return;
    }
    if (t === editing.original) {
      cancelEdit();
      return;
    }
    if (sending) return;
    setSending(true);
    const res = await editGroupMessage(editing.id, t);
    setSending(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    const row = res.message;
    setMessages((list) => list.map((x) => (x.id === row.id ? { ...x, body: row.body, edited_at: row.edited_at } : x)));
    setEditing(null);
    setText(draftBeforeEdit.current || "");
  }

  function startReply(m) {
    if (editing) cancelEdit();
    setReplyTo({
      id: m.id,
      name: m.sender_id === me?.id ? "yourself" : m.sender_name || "Unavailable account",
      text: previewOf(m),
    });
    inputRef.current?.focus();
  }

  const loadInfo = useCallback(async () => {
    const res = await fetchGroupInfo(id);
    if (!res.error && res.group) setGroup(res.group);
    return res;
  }, [id]);

  // The newest messages. Used first, when someone writes, and as a safety net every 20 seconds.
  const loadMessages = useCallback(async () => {
    const res = await fetchGroupMessages(id);
    if (!res.error) setMessages(res.messages);
    if (document.visibilityState === "visible") markGroupRead(id);
  }, [id]);

  useEffect(() => {
    if (!isLoggedIn()) {
      navigate("/login");
      return;
    }
    let cancelled = false;
    (async () => {
      const [g, m] = await Promise.all([fetchGroupInfo(id), fetchGroupMessages(id)]);
      if (cancelled) return;
      if (g.error && isOffline()) return; // stay on "Loading..." until the connection is back
      if (g.error || !g.group) {
        setStatus("missing");
        return;
      }
      setGroup(g.group);
      setMessages(m.messages || []);
      setStatus("ok");
      markGroupRead(id);
    })();
    return () => {
      cancelled = true;
    };
  }, [id, navigate, tick]);

  // The connection came back: a group still waiting loads now, an open one catches up on what it missed
  useOnReconnect(() => {
    if (status === "loading") {
      setTick((t) => t + 1);
    } else if (status === "ok") {
      loadMessages();
      loadInfo();
    }
  });

  // Live: new messages from anyone in the group
  useEffect(() => {
    if (status !== "ok") return;
    const stop = subscribeToGroup(id, () => loadMessages());
    const tick = setInterval(() => {
      if (document.visibilityState === "visible") loadMessages();
    }, 20000);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        loadMessages();
        loadInfo();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop();
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [id, status, loadMessages, loadInfo]);

  // "Is typing": shows who is writing right now
  useEffect(() => {
    if (status !== "ok") return;
    const t = openGroupTyping(id, me, (list) => {
      const blocked = load("blocked", []);
      setTypers(list.filter((p) => !blocked.includes(p.id)));
    });
    typingRef.current = t;
    return () => {
      t.close();
      typingRef.current = null;
      setTypers([]);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, status]);

  // Scroll down only when a new message arrives (not when an old one is edited or the list refreshes)
  const lastSeen = useRef(null);
  useEffect(() => {
    const last = messages[messages.length - 1]?.id ?? null;
    if (last === lastSeen.current && typers.length === 0) return;
    lastSeen.current = last;
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, typers.length]);

  // This screen has no tab bar, so it keeps you showing as online while you chat
  useEffect(() => startPresence(), []);

  // On a computer the cursor is ready as soon as the group opens
  useEffect(() => {
    if (status === "ok" && window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) {
      inputRef.current?.focus();
    }
  }, [status]);

  function onType(e) {
    setText(e.target.value);
    if (editing) return; // changing an old message: nothing to save as a draft or announce
    setDraft(`group:${id}`, e.target.value);
    typingRef.current?.send(!!e.target.value);
  }

  // The message box grows with the text, up to a limit
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 120) + "px";
  }, [text, status]);

  // Computer: Enter sends and Shift+Enter makes a new line. Phone: Enter always makes a new line.
  function onEnter(e) {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    if (window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) {
      e.preventDefault();
      send();
    }
  }

  async function send(e) {
    e?.preventDefault();
    if (editing) {
      saveEdit();
      return;
    }
    const t = text.trim().replace(/\n{3,}/g, "\n\n");
    if (!t) {
      toast("Type a message first", "err");
      return;
    }
    if (sending) return;
    setSending(true);
    const res = await sendGroupMessage(id, t, replyTo?.id || null);
    setSending(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    const m = res.message;
    if (!m || m.id == null) {
      loadMessages();
      return;
    }
    setMessages((list) =>
      list.some((x) => x.id === m.id)
        ? list
        : [...list, { id: m.id, sender_id: m.sender_id, sender_name: me?.name, sender_uni: me?.uni, body: m.body, created_at: m.created_at, reply_to: m.reply_to || null }]
    );
    setText("");
    clearDraft(`group:${id}`);
    setReplyTo(null);
    typingRef.current?.send(false);
  }

  if (status === "loading") {
    return (
      <div className="ch">
        <div className="ch-empty">Loading...</div>
      </div>
    );
  }

  if (status === "missing") {
    return (
      <div className="ch">
        <div className="ch-empty" style={{ textAlign: "center" }}>
          This group isn't available. It may have been deleted, or you're no longer in it.
          <br />
          <Link to="/messages" style={{ color: "var(--pink)" }}>Back to messages</Link>
        </div>
      </div>
    );
  }

  const [bg, fg] = colorFor(group.id);
  // The box shown at the top of a reply
  const quoteOf = (rid) => {
    const o = messages.find((x) => x.id === rid);
    return o
      ? { id: o.id, name: o.sender_id === me?.id ? "You" : o.sender_name || "Unavailable account", text: previewOf(o) }
      : { missing: true };
  };

  return (
    <div className="ch">
      <header className="ch-top">
        <button className="ch-back" onClick={() => navigate("/messages")} aria-label="Back to messages">
          <BackIcon size={22} />
        </button>
        <button className="ch-who ch-who-btn" onClick={() => setShowInfo(true)} aria-label="Group info">
          <Avatar name={group.name} bg={bg} fg={fg} size={36} />
          <span className="ch-name">
            {group.name}
            <span className="gc-sub">
              {group.member_count} {Number(group.member_count) === 1 ? "member" : "members"} · {group.campus_count}{" "}
              {Number(group.campus_count) === 1 ? "campus" : "campuses"}
            </span>
          </span>
        </button>
        <button className="ch-report" onClick={() => setShowInfo(true)}>Info</button>
      </header>

      <main className="ch-list">
        {messages.length === 0 && (
          <div className="ch-start">
            <p>No messages yet. Say hi to the group.</p>
          </div>
        )}

        {messages.map((m, i) => {
          const isMine = m.sender_id === me?.id;
          const prev = messages[i - 1];
          const newDay = !prev || !sameDay(prev.created_at, m.created_at);
          const showName = !isMine && (!prev || prev.sender_id !== m.sender_id || newDay);
          return (
            <Fragment key={m.id}>
              {newDay && <DayDivider ts={m.created_at} />}
              <div className={`ch-msg ${isMine ? "me" : "them"} sw`} id={`m-${m.id}`} {...bindMessage(m, true)}>
                {showName && (
                  <span className="gc-from">
                    {m.sender_name || "Unavailable account"}
                    {m.sender_uni && <i> · {m.sender_uni}</i>}
                  </span>
                )}
                {m.reply_to && <ReplyQuote quote={quoteOf(m.reply_to)} />}
                <span className="ch-text">{m.body}</span>
                <span className="ch-meta">
                  {m.edited_at && <em className="ch-edited">edited</em>}
                  {clock(m.created_at)}
                </span>
              </div>
            </Fragment>
          );
        })}
        {typers.length > 0 && (
          <div className="ch-peer" aria-live="polite">
            <div className="ch-typing">
              <span></span>
              <span></span>
              <span></span>
            </div>
            <small className="ch-peer-text">
              {typers.length === 1 ? `${typers[0].name} is typing...` : `${typers.length} people are typing...`}
            </small>
          </div>
        )}
        <div ref={endRef}></div>
      </main>

      <div className="ch-tools">
        {replyTo && <ReplyBar reply={replyTo} onCancel={() => setReplyTo(null)} />}
        {editing && <EditBar text={editing.original} onCancel={cancelEdit} />}
        <form className="ch-form" onSubmit={send}>
          <textarea
            ref={inputRef}
            rows={1}
            placeholder="Message the group"
            value={text}
            maxLength={MAX_TEXT}
            onChange={onType}
            onKeyDown={onEnter}
          />
          <button
            type="submit"
            className={`ch-send ${text.trim() ? "" : "off"}`}
            aria-label="Send"
            onMouseDown={(e) => e.preventDefault()}
            disabled={sending}
          >
            <SendIcon size={20} />
          </button>
        </form>
      </div>

      {showInfo && (
        <GroupInfo
          group={group}
          meId={me?.id}
          onClose={() => setShowInfo(false)}
          onChanged={() => {
            loadInfo();
            loadMessages();
          }}
          onLeft={() => navigate("/messages")}
        />
      )}
    </div>
  );
}