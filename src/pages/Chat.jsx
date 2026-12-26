import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import Avatar from "../components/Avatar.jsx";
import EmojiPicker from "../components/EmojiPicker.jsx";
import { BackIcon, SendIcon, SmileIcon } from "../components/Icons.jsx";
import { ReportModal } from "../components/Modals.jsx";
import { PullIndicator, usePullToRefresh } from "../components/PullToRefresh.jsx";
import { MicIcon, RecorderBar, VoicePlayer, useRecorder } from "../components/VoiceBits.jsx";
import { ReplyBar, ReplyQuote, previewOf } from "../components/Reply.jsx";
import { EditBar, useMessageActions, withinEditTime } from "../components/MessageActions.jsx";
import { MediaBubble, MediaPreview, MediaViewer, PendingMedia } from "../components/ChatMedia.jsx";
import DayDivider, { sameDay } from "../components/DayDivider.jsx";
import { clearDraft, getDraft, setDraft } from "../lib/drafts.js";
import { loadChatCache, saveChatCache } from "../lib/chatCache.js";
import { useToast } from "../components/Toast.jsx";
import { getUser, isLoggedIn } from "../utils/storage.js";
import { formatWhen } from "../utils/data.js";
import { fetchPerson } from "../lib/people.js";
import { sharedPostId } from "../lib/posts.js";
import SharedPost from "../components/SharedPost.jsx";
import { likePerson } from "../lib/likes.js";
import { loadVoiceUrls, sendVoiceNote } from "../lib/voice.js";
import { discardUpload, loadMediaUrls, prepareChatFile, sendUploaded, startUpload } from "../lib/media.js";
import { QUIET_MS, worthShrinking } from "../lib/videoShrink.js";
import VideoPrep from "../components/VideoPrep.jsx";
import { fetchInvitesWith, respondToInvite, subscribeToInvites } from "../lib/invites.js";
import { fetchPresence, startPresence, subscribeToPresence } from "../lib/presence.js";
import {
  editMessage,
  fetchChatState,
  fetchMessages,
  markRead,
  openTypingChannel,
  sendOrQueue,
  subscribeToChat,
  subscribeToEdits,
  subscribeToOutbox,
  subscribeToReads,
  waitingMessages,
} from "../lib/chat.js";
import "./Chat.css";
import "./ChatExtras.css";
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

// One tick = sent. Two ticks = seen.
function Ticks({ seen }) {
  return (
    <svg
      className={`ch-ticks ${seen ? "seen" : ""}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-label={seen ? "Seen" : "Sent"}
    >
      {seen ? (
        <>
          <path d="M1.5 12.5l4.5 4.5L15.5 7.5" />
          <path d="M10 16.5l1 1L21.5 7.5" />
        </>
      ) : (
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      )}
    </svg>
  );
}

// An event invite shown inside the chat
function InviteCard({ inv, meId, name, busy, onAnswer }) {
  const iAmInviter = inv.inviterId === meId;
  const past = inv.start && inv.start < Date.now();

  let note = null;
  let buttons = false;
  if (inv.status === "accepted") {
    note = iAmInviter ? `${name} accepted. It's on your profile.` : "You accepted. It's on your profile.";
  } else if (inv.status === "declined") {
    note = iAmInviter ? `${name} can't make it.` : "You said not now.";
  } else if (past) {
    note = "This event has already started.";
  } else if (iAmInviter) {
    note = `Waiting for ${name}...`;
  } else {
    buttons = true;
  }

  return (
    <div className="inv">
      <small className="inv-tag"><i className="ti ti-calendar-event"></i> Event invite</small>
      <h4>{inv.title}</h4>
      <div className="inv-meta">
        {inv.start ? formatWhen(inv.start) : ""}
        {inv.where ? ` · ${inv.where}` : ""}
      </div>
      {buttons ? (
        <div className="inv-actions">
          <button onClick={() => onAnswer(inv.id, true)} disabled={busy}>Accept</button>
          <button className="ghost" onClick={() => onAnswer(inv.id, false)} disabled={busy}>Not now</button>
        </div>
      ) : (
        <div className="inv-note">{note}</div>
      )}
    </div>
  );
}

const MAX_BATCH = 10; // photos and videos sent at once

export default function Chat() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const me = getUser();
  const recorder = useRecorder();

  const [person, setPerson] = useState(null);
  const [status, setStatus] = useState("loading"); // loading | ok | missing | offline (a deleted account counts as ok)
  const [offline, setOffline] = useState(false); // showing saved messages because there is no connection
  const [reloadKey, setReloadKey] = useState(0);
  const [chat, setChat] = useState({ state: "closed", remaining: null });
  const [messages, setMessages] = useState([]);
  const [invites, setInvites] = useState({});
  const [busyInvite, setBusyInvite] = useState(false);
  const [voiceUrls, setVoiceUrls] = useState({});
  const [text, setText] = useState(() => getDraft(`chat:${id}`));
  const [sending, setSending] = useState(false);
  const [sendingVoice, setSendingVoice] = useState(false);
  const [peer, setPeer] = useState(null); // what the other person is doing: "typing" | "recording" | null
  const [presence, setPresence] = useState(null); // "online" | "offline" | null (they keep it private)
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [busyLike, setBusyLike] = useState(false);
  const [waiting, setWaiting] = useState(() => waitingMessages(id)); // messages waiting for internet
  const [optimistic, setOptimistic] = useState([]); // messages that are on screen already and on their way out
  const sendChain = useRef(Promise.resolve()); // keeps quick messages going out in the order they were typed
  const [replyTo, setReplyTo] = useState(null); // the message you are answering
  const [editing, setEditing] = useState(null); // the message you are changing: { id, original }
  const [mediaUrls, setMediaUrls] = useState({}); // viewing links for photos and videos
  const [picked, setPicked] = useState(null); // a photo or video chosen, not sent yet
  const [sendingMedia, setSendingMedia] = useState(false);
  const pickedRef = useRef(null);
  pickedRef.current = picked;
  const [prep, setPrep] = useState(null); // a big video is being shrunk: { pct }
  const prepJob = useRef(null);
  const preparing = useRef(false); // a picked file is being got ready (the message only shows if it takes a while)
  const stopBatch = useRef(false); // Cancel, or leaving: the rest of several picked files is not sent
  const failedBatch = useRef(false); // one of several failed: the rest is not sent
  useEffect(
    () => () => {
      stopBatch.current = true;
      prepJob.current?.cancel();
    },
    []
  );
  // Leaving the chat with a photo still waiting in the preview removes its upload
  useEffect(() => () => discardUpload(pickedRef.current?.upload), []);
  const [pendingMedia, setPendingMedia] = useState(null); // a video on its way: { kind, url } shown in the chat
  const [viewing, setViewing] = useState(null); // a photo or video open full screen
  const fileRef = useRef(null);
  const draftBeforeEdit = useRef("");
  const inputRef = useRef(null);
  const justSent = useRef(0);
  const [unreadMark, setUnreadMark] = useState(null); // where the messages you hadn't read start: { id, count }
  const unreadFor = useRef(null);
  const [markAbove, setMarkAbove] = useState(false); // that spot is above what is on screen
  const [showDown, setShowDown] = useState(false); // you are reading further up, so the down arrow shows
  const [away, setAway] = useState(0); // new messages that came in while you were reading further up
  const awayIds = useRef(new Set());

  // Remembers which messages were unread when the chat was opened, before they are marked as read
  function markUnread(chatId, list) {
    if (unreadFor.current === chatId) return;
    unreadFor.current = chatId;
    const unread = list.filter((x) => x.sender_id !== me?.id && !x.read_at);
    setUnreadMark(unread.length ? { id: unread[0].id, count: unread.length } : null);
  }

  // A different chat starts clean
  useEffect(() => {
    unreadFor.current = null;
    awayIds.current = new Set();
    setUnreadMark(null);
    setAway(0);
    setShowDown(false);
    setMarkAbove(false);
  }, [id]);
  const actions = useMessageActions({
    onReply: (m) => startReply(m),
    onEdit: (m) => startEdit(m),
    onCopied: () => toast("Copied"),
    canCopy: (m) => !!m.body && !m.audio_path && !m.media_path && !m.invite_id && !sharedPostId(m.body),
    canEdit: (m) =>
      m.sender_id === me?.id && !!m.body && !m.audio_path && !m.media_path && !m.invite_id && !sharedPostId(m.body) && withinEditTime(m.created_at),
  });
  // Swipe to reply, press and hold (phone) or right-click (computer) for the menu
  const bindMessage = actions;

  // Esc closes whatever is open first, then leaves the chat
  const escRef = useRef(null);
  escRef.current = () => {
    if (emojiOpen) setEmojiOpen(false);
    else if (menu) setMenu(false);
    else if (editing) cancelEdit();
    else if (replyTo) setReplyTo(null);
    else if (recorder.active) return; // never lose a voice note by accident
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
    setEmojiOpen(false);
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
    const res = await editMessage(editing.id, t);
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
    setReplyTo({ id: m.id, name: m.sender_id === me?.id ? "yourself" : person?.name || "them", text: previewOf(m) });
    inputRef.current?.focus();
  }

  const listRef = useRef(null);
  const endRef = useRef(null);
  const typingRef = useRef(null);
  const typingTimer = useRef(null);

  const refreshState = useCallback(async () => {
    const res = await fetchChatState(id);
    if (!res.error) setChat({ state: res.state, remaining: res.remaining });
  }, [id]);

  const toastRef = useRef(toast);
  toastRef.current = toast;

  // Puts a message you just sent on screen. If the server gave nothing back, reload the chat instead.
  const addSent = useCallback(
    async (msg) => {
      if (msg && msg.id != null) {
        setMessages((list) => (list.some((x) => x.id === msg.id) ? list : [...list, msg]));
        return;
      }
      const m = await fetchMessages(id);
      if (!m.error) setMessages(m.messages);
    },
    [id]
  );

  // Messages written with no internet: shown with a red note, then sent by themselves later
  useEffect(() => {
    setWaiting(waitingMessages(id));
    return subscribeToOutbox((evt) => {
      setWaiting(waitingMessages(id));
      if (evt.partnerId !== id) return;
      if (evt.type === "sent") {
        addSent(evt.message);
        refreshState();
      } else if (evt.type === "failed") {
        toastRef.current(evt.error, "err");
        refreshState();
      }
    });
  }, [id, refreshState, addSent]);

  const loadInvites = useCallback(async () => {
    const res = await fetchInvitesWith(id);
    if (!res.error) setInvites(res.invites);
  }, [id]);

  // Pull down at the top of the messages to refresh
  async function refresh() {
    const [m, s, iv] = await Promise.all([fetchMessages(id), fetchChatState(id), fetchInvitesWith(id)]);
    if (m.error) {
      toast("Can't refresh without internet.", "err");
      return;
    }
    if (!m.error) setMessages(m.messages);
    if (!s.error) setChat({ state: s.state, remaining: s.remaining });
    if (!iv.error) setInvites(iv.invites);
    markRead(id);
    toast("Chat refreshed");
  }
  const { pull, refreshing } = usePullToRefresh(refresh, listRef);

  // Load the person, the messages, and where the chat stands
  useEffect(() => {
    if (!isLoggedIn()) {
      navigate("/login");
      return;
    }
    let cancelled = false;
    (async () => {
      const [p, m, s, iv] = await Promise.all([
        fetchPerson(id),
        fetchMessages(id),
        fetchChatState(id),
        fetchInvitesWith(id),
      ]);
      if (cancelled) return;
      // No connection (not a missing person): show the saved copy of this chat if there is one
      if (p.error && (navigator.onLine === false || m.error)) {
        const saved = loadChatCache(id);
        if (saved) {
          setPerson(saved.person);
          setMessages(saved.messages || []);
          setChat({ state: saved.state || "closed", remaining: saved.remaining ?? null });
          setOffline(true);
          setStatus("ok");
        } else {
          setStatus("offline");
        }
        return;
      }
      setOffline(false);
      if (p.error) {
        // Their account is gone, but the chat stays so you can still read it
        if (!s.error && s.state === "gone") {
          setPerson({ id, name: "Unavailable account", photoUrls: [], verified: false, gone: true });
          setMessages(m.messages || []);
          markUnread(id, m.messages || []);
          setChat({ state: "gone", remaining: null });
          setStatus("ok");
          markRead(id);
          return;
        }
        setStatus("missing");
        return;
      }
      setPerson(p.person);
      setMessages(m.messages || []);
      markUnread(id, m.messages || []);
      if (!s.error) setChat({ state: s.state, remaining: s.remaining });
      if (!iv.error) setInvites(iv.invites);
      setStatus("ok");
      markRead(id);
    })();
    return () => {
      cancelled = true;
    };
   }, [id, navigate, reloadKey]);

  // When the connection comes back, load the real chat again
  useEffect(() => {
    const back = () => setReloadKey((k) => k + 1);
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, []);

  // Keep a small saved copy of this chat so it opens with no internet
  useEffect(() => {
    if (status !== "ok" || !person || offline) return;
    saveChatCache(id, { person, messages, state: chat.state, remaining: chat.remaining });
  }, [id, status, person, messages, chat, offline]);

  // Live updates: new messages, "seen" ticks, invite answers, and the typing / recording signs
  useEffect(() => {
    if (status !== "ok") return;

    const stopMessages = subscribeToChat(id, (m) => {
      setMessages((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]));
      // Reading further up? Count it, so the down arrow can say how many are waiting below
      if (m.sender_id !== me?.id && !stick.current && !awayIds.current.has(m.id)) {
        awayIds.current.add(m.id);
        setAway(awayIds.current.size);
      }
      setPeer(null);
      if (m.invite_id) loadInvites();
      if (document.visibilityState === "visible") markRead(id);
      refreshState();
    });
    const stopReads = subscribeToReads(id, (row) => {
      setMessages((list) => list.map((x) => (x.id === row.id ? { ...x, read_at: row.read_at } : x)));
    });
    const stopEdits = subscribeToEdits(id, (row) => {
      setMessages((list) => list.map((x) => (x.id === row.id ? { ...x, body: row.body, edited_at: row.edited_at } : x)));
    });
    const stopInvites = subscribeToInvites(() => loadInvites());
    const typingChannel = openTypingChannel(id, (kind) => {
      clearTimeout(typingTimer.current);
      setPeer(kind);
      // If the signal stops coming (closed tab, lost signal), clear it after a moment
      if (kind) typingTimer.current = setTimeout(() => setPeer(null), 3500);
    });
    typingRef.current = typingChannel;

    const onVisible = () => {
      if (document.visibilityState === "visible") markRead(id);
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      stopMessages();
      stopReads();
      stopEdits();
      stopInvites();
      typingChannel.close();
      typingRef.current = null;
      clearTimeout(typingTimer.current);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [id, status, refreshState, loadInvites]);

  // While you record, keep telling the other person. When you stop, tell them that too.
  useEffect(() => {
    if (!recorder.active || recorder.stopped) return;
    typingRef.current?.send("recording");
    const t = setInterval(() => typingRef.current?.send("recording"), 2000);
    return () => {
      clearInterval(t);
      typingRef.current?.send(false);
    };
  }, [recorder.active, recorder.stopped]);

  // Ask for listening links for any voice notes that don't have one yet
  useEffect(() => {
    const paths = messages.map((m) => m.audio_path).filter((p) => p && !voiceUrls[p]);
    if (!paths.length) return;
    let cancelled = false;
    loadVoiceUrls(paths).then((map) => {
      if (!cancelled) setVoiceUrls((v) => ({ ...v, ...map }));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages]);

  // ...and viewing links for photos and videos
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

  // The chat opens at the newest message, and stays there while pictures and cards finish loading
  const stick = useRef(true); // true while you are reading the bottom of the chat
  const openedFor = useRef(null);
  const toBottom = (smooth) => {
    const list = listRef.current;
    if (!list) return;
    if (smooth) list.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
    else list.scrollTop = list.scrollHeight;
  };
  // Works out which of the two helpers show: the down arrow, and the pill that jumps to the unread line
  function checkScroll() {
    const l = listRef.current;
    if (!l) return;
    const gap = l.scrollHeight - l.scrollTop - l.clientHeight;
    stick.current = gap < 140;
    setShowDown(gap > 260);
    if (gap < 140 && awayIds.current.size) {
      awayIds.current = new Set();
      setAway(0);
    }
    const mark = unreadMark ? l.querySelector("#unread-mark") : null;
    setMarkAbove(!!mark && mark.getBoundingClientRect().bottom < l.getBoundingClientRect().top);
  }
  useEffect(() => {
    const t = requestAnimationFrame(checkScroll);
    return () => cancelAnimationFrame(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, unreadMark, status, optimistic.length]);

  function goDown() {
    stick.current = true;
    awayIds.current = new Set();
    setAway(0);
    toBottom(true);
  }
  function goUnread() {
    document.getElementById("unread-mark")?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  useLayoutEffect(() => {
    if (status !== "ok") return;
    if (openedFor.current !== id && (messages.length || waiting.length)) {
      openedFor.current = id;
      stick.current = true;
      toBottom(false); // jump straight there, no scrolling down from the top
      return;
    }
    const last = messages[messages.length - 1];
    if (stick.current || waiting.length || optimistic.length || last?.sender_id === me?.id) toBottom(openedFor.current === id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, invites, peer, sendingVoice, pendingMedia, waiting, optimistic, status, id]);

  // A photo, card or quote that finishes loading pushes the bottom down: follow it
  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => {
      if (stick.current) list.scrollTop = list.scrollHeight;
    });
    Array.from(list.children).forEach((child) => ro.observe(child));
    return () => ro.disconnect();
  }, [status, messages, invites, waiting, optimistic, sendingVoice, pendingMedia, peer]);

  // This screen has no tab bar, so it keeps you showing as online while you chat
  useEffect(() => startPresence(), []);

  // Is the other person online? Updates the moment it changes.
  // Nothing shows if they keep it private.
  useEffect(() => {
    if (status !== "ok" || offline || person?.gone) {
      setPresence(null);
      return;
    }
    let cancelled = false;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const res = await fetchPresence([id]);
      if (!cancelled) setPresence(res.map[id] || null);
    };
    check();
    // Changes arrive at once. The 30-second check is a backup, and also catches someone switching it off.
    const stop = subscribeToPresence(id, check);
    const timer = setInterval(check, 30000);
    document.addEventListener("visibilitychange", check);
    return () => {
      cancelled = true;
      stop();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [id, status, offline, person?.gone]);

  const canSend = chat.state === "matched" || chat.state === "open";

  // On a computer the cursor is ready as soon as the chat opens
  useEffect(() => {
    if (status === "ok" && canSend && window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) {
      inputRef.current?.focus();
    }
  }, [status, canSend]);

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
    if (!canSend) return;
    // The message appears and the box clears straight away. The sending happens behind it.
    const replyId = replyTo?.id || null;
    const tmpId = `o${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
    setOptimistic((list) => [...list, { tmpId, text: t, replyId, ts: Date.now() }]);
    justSent.current = Date.now();
    setText("");
    setReplyTo(null);
    clearDraft(`chat:${id}`);
    setEmojiOpen(false);
    typingRef.current?.send(false);

    sendChain.current = sendChain.current.then(async () => {
      const res = await sendOrQueue(id, t, replyId);
      if (res.error) {
        // It didn't go: take it off the screen and put the words back so nothing is lost
        setOptimistic((list) => list.filter((x) => x.tmpId !== tmpId));
        setText((cur) => cur || t);
        toast(res.error, "err");
        refreshState();
        return;
      }
      if (res.queued) {
        setWaiting(waitingMessages(id)); // no internet: it waits and goes out by itself
      } else {
        addSent(res.message);
      }
      setOptimistic((list) => list.filter((x) => x.tmpId !== tmpId));
      refreshState();
    });
  }

  function onType(e) {
    setText(e.target.value);
    if (editing) return; // changing an old message: nothing to save as a draft or announce
    setDraft(`chat:${id}`, e.target.value);
    if (canSend && e.target.value) typingRef.current?.send("typing");
  }

  async function startRecording() {
    if (!canSend || sending || editing) return;
    if (text.trim()) {
      send(); // there is a typed message, so this tap means send
      return;
    }
    if (Date.now() - justSent.current < 1000) return; // a double tap right after sending
    setEmojiOpen(false);
    setReplyTo(null);
    const res = await recorder.start();
    if (res.error) toast(res.error, "err");
  }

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
    if (!files.length || !canSend || sendingMedia || preparing.current) return;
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
    setEmojiOpen(false);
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
    setEmojiOpen(false);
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
    justSent.current = Date.now();
    const res = await sendUploaded(id, item.upload, item.kind, replyId);
    setSendingMedia(false);
    setPendingMedia(null);
    setTimeout(() => URL.revokeObjectURL(local), 1000);
    if (res.error) {
      toast(res.error, "err");
      refreshState();
      return false;
    }
    addSent(res.message);
    refreshState();
    return true;
  }

  const sendPicked = () => sendMedia(picked);

  async function sendRecording() {
    const r = await recorder.finish();
    if (!r) return;
    if (r.blob.size < 800) {
      toast("That voice note was too short.", "err");
      return;
    }
    setSendingVoice(true);
    const res = await sendVoiceNote(id, r.blob, r.seconds, r.mime);
    setSendingVoice(false);
    if (res.error) {
      toast(res.error, "err");
      refreshState();
      return;
    }
    addSent(res.message);
    refreshState();
  }

  // Accept or decline an event invite
  async function answerInvite(inviteId, accepted) {
    if (busyInvite) return;
    setBusyInvite(true);
    const res = await respondToInvite(inviteId, accepted);
    if (res.error) {
      setBusyInvite(false);
      toast(res.error, "err");
      loadInvites();
      return;
    }
    // Your answer is also posted in the chat, so reload what the chat shows
    const [m, iv] = await Promise.all([fetchMessages(id), fetchInvitesWith(id)]);
    setBusyInvite(false);
    if (!m.error) setMessages(m.messages);
    if (!iv.error) setInvites(iv.invites);
    toast(accepted ? "You're going together! It's on your profile." : "Okay, we let them know.");
  }

  async function like() {
    setBusyLike(true);
    const res = await likePerson(id);
    setBusyLike(false);
    if (res.error) {
      toast(res.error, "err");
      return;
    }
    if (res.match) toast(`It's a match with ${person.name}!`, "match");
    else toast("Liked! You can send up to 3 free messages.");
    refreshState();
  }

  if (status === "loading") {
    return (
      <div className="ch">
        <div className="ch-empty">Loading...</div>
      </div>
    );
  }

  if (status === "offline") {
    return (
      <div className="ch">
        <div className="ch-empty" style={{ textAlign: "center" }}>
          You're offline. This chat opens as soon as you're back online.
          <br />
          <Link to="/messages" style={{ color: "var(--pink)" }}>Back to messages</Link>
        </div>
      </div>
    );
  }
  if (status === "missing") {
    return (
      <div className="ch">
        <div className="ch-empty" style={{ textAlign: "center" }}>
          This chat isn't available.
          <br />
          <Link to="/messages" style={{ color: "var(--pink)" }}>Back to messages</Link>
        </div>
      </div>
    );
  }

  const [bg, fg] = colorFor(person.id);
  const name = person.name;
  const mine = messages.filter((m) => m.sender_id === me?.id);
  const lastMineId = mine.length ? mine[mine.length - 1].id : null;
  const unreadLabel = unreadMark
    ? `${unreadMark.count > 99 ? "99+" : unreadMark.count} unread ${unreadMark.count === 1 ? "message" : "messages"}`
    : "";

  // The box shown at the top of a reply
  const quoteOf = (rid) => {
    const o = messages.find((x) => x.id === rid);
    return o
      ? { id: o.id, name: o.sender_id === me?.id ? "You" : name, text: previewOf(o) }
      : { missing: true };
  };

  let bar = null;
  if (offline) {
    bar = (
      <div className="ch-bar">
        You're offline. These are your saved messages. Anything you send goes out when you're back online.
      </div>
    );
  } else if (chat.state === "open") {
    bar = (
      <div className="ch-bar">
        {chat.remaining} free {chat.remaining === 1 ? "message" : "messages"} left. Once you both like
        each other, chat is unlimited.
      </div>
    );
  } else if (chat.state === "limit_wait") {
    bar = <div className="ch-bar lock">{name} needs to like you back before you can keep chatting.</div>;
  } else if (chat.state === "limit_like") {
    bar = (
      <div className="ch-bar lock">
        Like {name} back to keep chatting.
        <button onClick={like} disabled={busyLike}>Like back</button>
      </div>
    );
  } else if (chat.state === "like_first") {
    bar = (
      <div className="ch-bar lock">
        Like {name} before you message them.
        <button onClick={like} disabled={busyLike}>Like {name}</button>
      </div>
    );
  } else if (chat.state === "gone") {
    bar = <div className="ch-bar lock">This user's account has been deleted or suspended.</div>;
  } else if (chat.state === "closed") {
    bar = <div className="ch-bar lock">You can't message this person right now.</div>;
  }

  // A deleted account has no profile to open
  const Who = person.gone ? "div" : Link;
  const whoProps = person.gone ? {} : { to: `/user/${person.id}` };

  return (
    <div className="ch">
      <header className="ch-top">
        <button className="ch-back" onClick={() => navigate("/messages")} aria-label="Back to messages">
          <BackIcon size={22} />
        </button>
        <Who {...whoProps} className="ch-who">
          <Avatar photo={person.photoUrls?.[0]} name={person.gone ? "?" : name} bg={bg} fg={fg} size={36} />
          <span style={{ display: "flex", flexDirection: "column", minWidth: 0, lineHeight: 1.25 }}>
            <span className="ch-name">
              {name}
              {person.verified && <i className="ti ti-rosette-discount-check vb"></i>}
            </span>
            {presence && (
              <small
                style={{
                  fontSize: "0.72rem",
                  fontWeight: 600,
                  color: presence === "online" ? "#1D9E75" : "var(--muted)",
                }}
              >
                {presence === "online" ? "● Online" : "Offline"}
              </small>
            )}
          </span>
        </Who>
        {!person.gone && (
          <button className="ch-report" onClick={() => setMenu(true)}>Block / Report</button>
        )}
      </header>

      <PullIndicator pull={pull} refreshing={refreshing} top={64} />

      {unreadMark && markAbove && (
        <div className="ch-unread-anchor">
          <button type="button" className="ch-unread-top" onClick={goUnread}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
            {unreadLabel}
          </button>
        </div>
      )}

      <main
        className="ch-list"
        ref={listRef}
        onScroll={checkScroll}
      >
        {messages.length === 0 && waiting.length === 0 && chat.state !== "gone" && (
          <div className="ch-start">
            <p>
              {chat.state === "matched"
                ? `It's a match. Say hi to ${name}.`
                : `Say hi to ${name}.`}
            </p>
          </div>
        )}

        {messages.map((m, i) => {
          const isMine = m.sender_id === me?.id;
          const newDay = i === 0 || !sameDay(messages[i - 1].created_at, m.created_at);
          const inv = m.invite_id ? invites[m.invite_id] : null;
          // The invite itself is a card. The answer ("Accepted: ...") is a normal message.
          const isInviteCard = inv && m.sender_id === inv.inviterId;
          return (
            <div key={m.id} style={{ display: "contents" }}>
                            {newDay && <DayDivider ts={m.created_at} />}
              {unreadMark?.id === m.id && (
                <div className="ch-unread" id="unread-mark" role="separator">
                  <span>{unreadLabel}</span>
                </div>
              )}
              <div
                className={`ch-msg ${isMine ? "me" : "them"} ${canSend ? "sw" : ""} ${m.media_path ? "has-media" : ""}`}
                id={`m-${m.id}`}
                {...bindMessage(m, canSend)}
              >
                {m.reply_to && <ReplyQuote quote={quoteOf(m.reply_to)} />}
                {m.media_path ? (
                  <MediaBubble kind={m.media_kind} url={mediaUrls[m.media_path]} onOpen={setViewing} />
                ) : m.audio_path ? (
                  <VoicePlayer url={voiceUrls[m.audio_path]} seconds={m.audio_seconds} />
                ) : isInviteCard ? (
                  <InviteCard
                    inv={inv}
                    meId={me?.id}
                    name={name}
                    busy={busyInvite}
                    onAnswer={answerInvite}
                  />
                ) : sharedPostId(m.body) ? (
                  <SharedPost id={sharedPostId(m.body)} />
                ) : (
                  <span className="ch-text">{m.body}</span>
                )}
                <span className="ch-meta">
                  {m.edited_at && <em className="ch-edited">edited</em>}
                  {clock(m.created_at)}
                  {isMine && <Ticks seen={!!m.read_at} />}
                </span>
              </div>
              {isMine && m.id === lastMineId && m.read_at && <div className="ch-seen">Seen</div>}
            </div>
          );
        })}

        {optimistic.map((w) => (
          <div className="ch-msg me pending" key={w.tmpId}>
            {w.replyId && <ReplyQuote quote={quoteOf(w.replyId)} />}
            <span className="ch-text">{w.text}</span>
            <span className="ch-meta">{clock(w.ts)}</span>
          </div>
        ))}

        {waiting.map((w) => (
          <div key={w.tmpId} style={{ display: "contents" }}>
            <div className="ch-msg me pending">
              {w.replyId && <ReplyQuote quote={quoteOf(w.replyId)} />}
              <span className="ch-text">{w.text}</span>
              <span className="ch-meta">{clock(w.ts)}</span>
            </div>
            <div className="ch-wait">Waiting to send, connect to internet</div>
          </div>
        ))}

        {sendingVoice && <div className="ch-msg me pending">Sending voice note...</div>}
        {pendingMedia && (
          <div className="ch-msg me has-media">
            <PendingMedia kind={pendingMedia.kind} url={pendingMedia.url} />
          </div>
        )}

        {peer && (
          <div
            className="ch-peer"
            aria-label={peer === "recording" ? `${name} is recording a voice note` : `${name} is typing`}
          >
            {peer === "recording" ? (
              <>
                <div className="ch-recording">
                  <span className="ch-mic"><MicIcon size={15} /></span>
                  <span className="ch-bars"><i></i><i></i><i></i><i></i><i></i></span>
                </div>
                <small className="ch-peer-text">{name} is recording a voice note...</small>
              </>
            ) : (
              <div className="ch-typing">
                <span></span>
                <span></span>
                <span></span>
              </div>
            )}
          </div>
        )}
        <div ref={endRef}></div>
      </main>

      {bar}

      <div className="ch-tools">
        {showDown && !emojiOpen && (
          <button
            type="button"
            className="ch-down"
            onMouseDown={(e) => e.preventDefault()}
            onClick={goDown}
            aria-label={away ? `Go to the newest message. ${away} new` : "Go to the newest message"}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 5v14M5 12l7 7 7-7" />
            </svg>
            {away > 0 && <b>{away > 99 ? "99+" : away}</b>}
          </button>
        )}
        {replyTo && canSend && <ReplyBar reply={replyTo} onCancel={() => setReplyTo(null)} />}
        {editing && canSend && <EditBar text={editing.original} onCancel={cancelEdit} />}
        {emojiOpen && canSend && (
          <div className="ch-pop emo-pop">
            <EmojiPicker
              onPick={(e) => {
                const next = (text + e).slice(0, MAX_TEXT);
                setText(next);
                if (!editing) setDraft(`chat:${id}`, next);
              }}
            />
          </div>
        )}

        {recorder.active ? (
          <RecorderBar
            seconds={recorder.seconds}
            stopped={recorder.stopped}
            onCancel={recorder.cancel}
            onSend={sendRecording}
          />
        ) : (
          <form className={`ch-form ${canSend ? "" : "locked"}`} onSubmit={send}>
            <button
              type="button"
              className="ch-ico"
              aria-label="Emojis"
              disabled={!canSend}
              onClick={() => setEmojiOpen(!emojiOpen)}
            >
              <SmileIcon size={20} />
            </button>
            <button
              type="button"
              className="ch-ico"
              aria-label="Send a photo or video"
              disabled={!canSend || !!editing || sendingMedia}
              onClick={() => fileRef.current?.click()}
            >
              <i className="ti ti-photo" style={{ fontSize: 22 }}></i>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*,video/*"
              multiple
              hidden
              onChange={onPickFile}
            />
            <textarea
              ref={inputRef}
              rows={1}
              placeholder={canSend ? "Type a message" : "Messages locked"}
              value={text}
              maxLength={MAX_TEXT}
              disabled={!canSend}
              onChange={onType}
              onKeyDown={onEnter}
            />
            {text.trim() || !canSend || editing ? (
              <button
                key="send"
                type="submit"
                className={`ch-send ${text.trim() && canSend ? "" : "off"}`}
                aria-label="Send"
                onMouseDown={(e) => e.preventDefault()}
                disabled={sending}
              >
                <SendIcon size={20} />
              </button>
            ) : (
              <button key="mic" type="button" className="ch-send" aria-label="Record a voice note" onClick={startRecording}>
                <MicIcon size={20} />
              </button>
            )}
          </form>
        )}
      </div>

      {prep && <VideoPrep floating pct={prep.pct} onCancel={cancelPrep} />}
      {picked && <MediaPreview picked={picked} busy={sendingMedia} onSend={sendPicked} onCancel={cancelPicked} />}
      {viewing && <MediaViewer item={viewing} onClose={() => setViewing(null)} />}

      {menu && (
        <ReportModal
          profile={{ id: person.id, name }}
          onClose={() => setMenu(false)}
          onDone={(action) => action === "block" && navigate("/messages")}
        />
      )}
    </div>
  );
}