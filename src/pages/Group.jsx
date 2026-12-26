import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import Avatar from "../components/Avatar.jsx";
import GroupInfo from "../components/GroupInfo.jsx";
import { BackIcon, SendIcon } from "../components/Icons.jsx";
import { useToast } from "../components/Toast.jsx";
import { ReplyBar, ReplyQuote, previewOf } from "../components/Reply.jsx";
import { EditBar, useMessageActions, withinEditTime } from "../components/MessageActions.jsx";
import { MediaBubble, MediaPreview, MediaViewer, PendingMedia } from "../components/ChatMedia.jsx";
import VideoPrep from "../components/VideoPrep.jsx";
import DayDivider, { sameDay } from "../components/DayDivider.jsx";
import { clearDraft, getDraft, setDraft } from "../lib/drafts.js";
import { getUser, isLoggedIn, load } from "../utils/storage.js";
import { discardUpload, loadMediaUrls, prepareChatFile, sendGroupUploaded, startUpload } from "../lib/media.js";
import { QUIET_MS, worthShrinking } from "../lib/videoShrink.js";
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

const MAX_BATCH = 10; // photos and videos sent at once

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

  // Photos and videos
  const [mediaUrls, setMediaUrls] = useState({}); // viewing links
  const [picked, setPicked] = useState(null); // a photo chosen, not sent yet
  const [sendingMedia, setSendingMedia] = useState(false);
  const pickedRef = useRef(null);
  pickedRef.current = picked;
  const [prep, setPrep] = useState(null); // a big video is being shrunk: { pct }
  const prepJob = useRef(null);
  const preparing = useRef(false); // a picked file is being got ready (the message only shows if it takes a while)
  const stopBatch = useRef(false); // Cancel, or leaving: the rest of several picked files is not sent
  const failedBatch = useRef(false); // one of several failed: the rest is not sent
  const [pendingMedia, setPendingMedia] = useState(null); // on its way: { kind, url }
  const [viewing, setViewing] = useState(null); // open full screen
  const fileRef = useRef(null);
  const nearBottom = useRef(true); // true while you are reading the newest messages
  useEffect(
    () => () => {
      stopBatch.current = true;
      prepJob.current?.cancel();
    },
    []
  );
  // Leaving with a photo still waiting in the preview removes its upload
  useEffect(() => () => discardUpload(pickedRef.current?.upload), []);

  const endRef = useRef(null);
  const typingRef = useRef(null);
  const inputRef = useRef(null);
  // Swipe a message to reply, press and hold (phone) or right-click (computer) for the menu
  const bindMessage = useMessageActions({
    onReply: (m) => startReply(m),
    onEdit: (m) => startEdit(m),
    onCopied: () => toast("Copied"),
    canCopy: (m) => !!m.body && !m.media_path,
    canEdit: (m) => m.sender_id === me?.id && !!m.body && !m.media_path && withinEditTime(m.created_at),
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

  // Viewing links for photos and videos
  useEffect(() => {
    const paths = messages.map((m) => m.media_path).filter((p) => p && !mediaUrls[p]);
    if (!paths.length) return;
    let cancelled = false;
    loadMediaUrls(paths).then((map) => {
      if (!cancelled) setMediaUrls((v) => ({ ...v, ...map }));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages]);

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

  // Gets ONE picked file ready. A big video is shrunk first. The "Shrinking" message is quiet:
  // it only shows if this is still going after a moment.
  async function prepareQuiet(file) {
    let lastPct = 0;
    const bigVideo = (file.type || "").startsWith("video/") && worthShrinking(file);
    const showTimer = bigVideo ? setTimeout(() => setPrep({ pct: lastPct }), QUIET_MS) : null;
    const res = await prepareChatFile(file, {
      onProgress: (p) => {
        lastPct = Math.round(p * 100);
        setPrep((x) => (x && x.pct !== lastPct ? { pct: lastPct } : x));
      },
      onHandle: (job) => {
        prepJob.current = job;
      },
    });
    clearTimeout(showTimer);
    prepJob.current = null;
    setPrep(null);
    return res;
  }

  // Pick photos and videos. One photo shows a preview first. One video goes straight out.
  // Several at once: each goes out as its own message, in the order they were picked.
  async function onPickFile(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length || sendingMedia || preparing.current || editing) return;
    if (files.length > 1) {
      sendMany(files);
      return;
    }
    preparing.current = true;
    stopBatch.current = false;
    const res = await prepareQuiet(files[0]);
    preparing.current = false;
    if (res.cancelled) return;
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    // The upload starts now, so it is already under way while the photo is being looked at
    const item = { ...res, upload: startUpload(res.file) };
    if (item.kind === "video") sendMedia(item);
    else {
      if (pickedRef.current) discardUpload(pickedRef.current.upload);
      setPicked(item);
    }
  }

  // Several files: get each one ready in turn. Each one's upload starts as soon as it is ready,
  // while the one before it is still going out. The messages go out in order.
  async function sendMany(all) {
    const files = all.slice(0, MAX_BATCH);
    if (all.length > files.length) toast(`You can send up to ${MAX_BATCH} at a time. Sending the first ${files.length}.`, "err");
    preparing.current = true;
    stopBatch.current = false;
    failedBatch.current = false;
    if (pickedRef.current) cancelPicked();
    let replyId = replyTo?.id || null; // only the first one replies to the message
    let chain = Promise.resolve();
    for (const file of files) {
      if (stopBatch.current || failedBatch.current) break;
      const res = await prepareQuiet(file);
      if (stopBatch.current || res.cancelled) break;
      if (res.error) {
        toast(`${file.name}: ${res.error}`, "err");
        continue;
      }
      const item = { ...res, upload: startUpload(res.file) };
      const rid = replyId;
      replyId = null;
      chain = chain.then(async () => {
        if (stopBatch.current || failedBatch.current) {
          discardUpload(item.upload);
          return;
        }
        const ok = await sendMedia(item, { chain: true, replyId: rid });
        if (!ok) failedBatch.current = true;
      });
    }
    await chain;
    preparing.current = false;
  }

  function cancelPrep() {
    stopBatch.current = true;
    prepJob.current?.cancel();
    setPrep(null);
  }

  // A photo that was picked but never sent is cleaned up
  function cancelPicked() {
    if (picked) discardUpload(picked.upload);
    setPicked(null);
  }

  // Sends one prepared photo or video as a message. Gives back true when it went, false when it did not.
  async function sendMedia(item, opts = {}) {
    if (!item || (sendingMedia && !opts.chain)) return false;
    setSendingMedia(true);
    // It shows up in the chat right away, with a spinner until it has gone
    const local = URL.createObjectURL(item.file);
    setPendingMedia({ kind: item.kind, url: local });
    setPicked(null);
    const replyId = opts.replyId !== undefined ? opts.replyId : replyTo?.id || null;
    setReplyTo(null);
    nearBottom.current = true;
    const res = await sendGroupUploaded(id, item.upload, item.kind, replyId);
    setSendingMedia(false);
    setPendingMedia(null);
    setTimeout(() => URL.revokeObjectURL(local), 1000);
    if (res.error) {
      toast(res.error, "err");
      return false;
    }
    const m = res.message;
    if (!m || m.id == null) {
      loadMessages();
      return true;
    }
    setMessages((list) =>
      list.some((x) => x.id === m.id)
        ? list
        : [
            ...list,
            {
              id: m.id,
              sender_id: m.sender_id,
              sender_name: me?.name,
              sender_uni: me?.uni,
              body: m.body,
              created_at: m.created_at,
              reply_to: m.reply_to || null,
              media_path: m.media_path,
              media_kind: m.media_kind,
              edited_at: null,
            },
          ]
    );
    return true;
  }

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

      <main
        className="ch-list"
        onScroll={(e) => {
          const l = e.currentTarget;
          nearBottom.current = l.scrollHeight - l.scrollTop - l.clientHeight < 160;
        }}
        // A photo or video finished loading: if you were at the bottom, stay there
        onLoadCapture={() => nearBottom.current && endRef.current?.scrollIntoView({ block: "end" })}
        onLoadedMetadataCapture={() => nearBottom.current && endRef.current?.scrollIntoView({ block: "end" })}
      >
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
              <div className={`ch-msg ${isMine ? "me" : "them"} sw ${m.media_path ? "has-media" : ""}`} id={`m-${m.id}`} {...bindMessage(m, true)}>
                {showName && (
                  <span className="gc-from">
                    {m.sender_name || "Unavailable account"}
                    {m.sender_uni && <i> · {m.sender_uni}</i>}
                  </span>
                )}
                {m.reply_to && <ReplyQuote quote={quoteOf(m.reply_to)} />}
                {m.media_path ? (
                  <MediaBubble kind={m.media_kind} url={mediaUrls[m.media_path]} onOpen={setViewing} />
                ) : (
                  <span className="ch-text">{m.body}</span>
                )}
                <span className="ch-meta">
                  {m.edited_at && <em className="ch-edited">edited</em>}
                  {clock(m.created_at)}
                </span>
              </div>
            </Fragment>
          );
        })}
        {pendingMedia && (
          <div className="ch-msg me has-media">
            <PendingMedia kind={pendingMedia.kind} url={pendingMedia.url} />
          </div>
        )}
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
          <button
            type="button"
            className="ch-ico"
            aria-label="Send a photo or video"
            disabled={!!editing || sendingMedia}
            onClick={() => fileRef.current?.click()}
          >
            <i className="ti ti-photo" style={{ fontSize: 22 }}></i>
          </button>
          <input ref={fileRef} type="file" accept="image/*,video/*" multiple hidden onChange={onPickFile} />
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

      {prep && <VideoPrep floating pct={prep.pct} onCancel={cancelPrep} />}
      {picked && <MediaPreview picked={picked} busy={sendingMedia} onSend={() => sendMedia(picked)} onCancel={cancelPicked} />}
      {viewing && <MediaViewer item={viewing} onClose={() => setViewing(null)} />}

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