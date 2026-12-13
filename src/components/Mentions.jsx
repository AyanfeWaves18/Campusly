import { useEffect, useRef, useState } from "react";
import Avatar from "./Avatar.jsx";
import { fetchConversations } from "../lib/chat.js";
import { fetchPeopleByIds } from "../lib/people.js";
import { searchPeople } from "../lib/posts.js";
import "./Mentions.css";

// The people you chatted with most recently (kept for two minutes so the list opens at once)
let recentCache = null;
export async function loadRecentPeople() {
  if (recentCache && Date.now() - recentCache.at < 120000) return recentCache.people;
  const c = await fetchConversations();
  if (c.error) return recentCache ? recentCache.people : [];
  const ids = [...c.chats]
    .sort((a, b) => new Date(b.last_at) - new Date(a.last_at))
    .map((x) => x.partner_id)
    .filter((id, i, all) => all.indexOf(id) === i)
    .slice(0, 12);
  const res = await fetchPeopleByIds(ids);
  if (res.error) return recentCache ? recentCache.people : [];
  const byId = new Map((res.people || []).map((p) => [p.id, p]));
  const people = ids.map((id) => byId.get(id)).filter(Boolean);
  recentCache = { at: Date.now(), people };
  return people;
}

const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* Type @name in a text box to pick someone to tag */
export function useMentionInput(initial = "") {
  const [text, setText] = useState(initial);
  const [tags, setTags] = useState([]); // { id, name }
  const [pick, setPick] = useState(null); // { token, remote, busy } while typing @name
  const [recents, setRecents] = useState(null);
  const ref = useRef(null);
  const req = useRef(0);

  // When the list opens, fetch the people you talked to lately
  const listOpen = pick !== null;
  useEffect(() => {
    if (!listOpen || recents) return;
    let alive = true;
    loadRecentPeople().then((p) => alive && setRecents(p));
    return () => {
      alive = false;
    };
  }, [listOpen, recents]);

  function onType(e) {
    const v = e.target.value;
    setText(v);
    const caret = e.target.selectionStart ?? v.length;
    const m = /(^|\s)@([^\s@]{0,30})$/.exec(v.slice(0, caret));
    if (!m) {
      req.current++;
      setPick(null);
      return;
    }
    const token = m[2];
    if (token.length < 2) {
      req.current++;
      setPick({ token, remote: [], busy: false });
      return;
    }
    const id = ++req.current;
    setPick({ token, remote: [], busy: true });
    setTimeout(async () => {
      if (id !== req.current) return;
      const res = await searchPeople(token);
      if (id !== req.current) return;
      setPick({ token, remote: res.people || [], busy: false });
    }, 250);
  }

  function choose(p) {
    const el = ref.current;
    const caret = el?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/@[^\s@]{0,30}$/, `@${p.name} `);
    setText(before + text.slice(caret));
    setTags((t) => (t.some((x) => x.id === p.id) ? t : [...t, { id: p.id, name: p.name }]));
    req.current++;
    setPick(null);
    setTimeout(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(before.length, before.length);
      }
    }, 0);
  }

  // The @ button: puts an @ at the cursor and starts the list
  function insertAt() {
    const el = ref.current;
    const caret = el?.selectionStart ?? text.length;
    const lead = caret > 0 && !/\s/.test(text[caret - 1]) ? " " : "";
    setText(`${text.slice(0, caret)}${lead}@${text.slice(caret)}`);
    setPick({ token: "", remote: [], busy: false });
    setTimeout(() => {
      if (el) {
        el.focus();
        const pos = caret + lead.length + 1;
        el.setSelectionRange(pos, pos);
      }
    }, 0);
  }

  // Only people whose @name is still in the text
  const mentionIds = () => tags.filter((t) => text.includes(`@${t.name}`)).map((t) => t.id);

  const clearPick = () => {
    req.current++;
    setPick(null);
  };

  return { text, setText, tags, setTags, pick, recents, ref, onType, choose, insertAt, clearPick, mentionIds };
}

/* The list of people that opens while you type @name: recent chats first, then anyone who matches */
export function MentionList({ pick, recents, onChoose, className = "" }) {
  if (!pick) return null;
  const t = pick.token.toLowerCase();
  const local = (recents || []).filter((p) => {
    const n = (p.name || "").toLowerCase();
    return !t || n.includes(t);
  });
  const seen = new Set(local.map((p) => p.id));
  const list = [...local, ...pick.remote.filter((p) => !seen.has(p.id))];
  return (
    <div className={`mn-list ${className}`} role="listbox" aria-label="People to tag">
      {!t && list.length > 0 && <p className="mn-head">Recent</p>}
      {list.map((p) => (
        <button key={p.id} type="button" className="mn-row" onMouseDown={(e) => e.preventDefault()} onClick={() => onChoose(p)}>
          <Avatar photo={p.photoUrl || null} name={p.name} size={34} />
          <span>
            <b>{p.name}</b>
            <small>{[p.department, p.uni].filter(Boolean).join(" · ")}</small>
          </span>
        </button>
      ))}
      {list.length === 0 && (
        <p className="mn-note">
          {pick.busy
            ? "Searching..."
            : t.length < 2
              ? recents === null
                ? "Loading..."
                : "Type a name to tag someone"
              : "No one found"}
        </p>
      )}
      {list.length > 0 && pick.busy && <p className="mn-note small">Searching...</p>}
    </div>
  );
}

/* Text with the tagged people shown in blue, as links to their profiles */
export function MentionText({ text, mentions, onProfile }) {
  const tags = Array.isArray(mentions) ? mentions : [];
  if (!tags.length) return text;
  const re = new RegExp(`(@(?:${tags.map((t) => escapeRe(t.name)).join("|")}))`, "g");
  return text.split(re).map((part, i) => {
    const hit = part.startsWith("@") ? tags.find((t) => `@${t.name}` === part) : null;
    return hit ? (
      <button
        key={i}
        type="button"
        className="pt-tag"
        onClick={(e) => {
          e.stopPropagation();
          onProfile(hit.id);
        }}
      >
        {part}
      </button>
    ) : (
      part
    );
  });
}