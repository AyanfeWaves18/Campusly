import { useRef, useState } from "react";
import Avatar from "./Avatar.jsx";
import { searchPeople } from "../lib/posts.js";
import "./Mentions.css";

const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* Type @name in a text box to pick someone to tag */
export function useMentionInput(initial = "") {
  const [text, setText] = useState(initial);
  const [tags, setTags] = useState([]); // { id, name }
  const [pick, setPick] = useState(null); // { token, results, busy } while typing @name
  const ref = useRef(null);
  const req = useRef(0);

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
      setPick({ token, results: [], busy: false });
      return;
    }
    const id = ++req.current;
    setPick({ token, results: [], busy: true });
    setTimeout(async () => {
      if (id !== req.current) return;
      const res = await searchPeople(token);
      if (id !== req.current) return;
      setPick({ token, results: res.people || [], busy: false });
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
    setPick({ token: "", results: [], busy: false });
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

  return { text, setText, tags, pick, ref, onType, choose, insertAt, mentionIds };
}

/* The list of people that opens while you type @name */
export function MentionList({ pick, onChoose }) {
  if (!pick) return null;
  return (
    <div className="mn-list" role="listbox" aria-label="People to tag">
      {pick.token.length < 2 ? (
        <p className="mn-note">Type a name to tag someone</p>
      ) : pick.busy ? (
        <p className="mn-note">Searching...</p>
      ) : pick.results.length === 0 ? (
        <p className="mn-note">No one found</p>
      ) : (
        pick.results.map((p) => (
          <button key={p.id} type="button" className="mn-row" onMouseDown={(e) => e.preventDefault()} onClick={() => onChoose(p)}>
            <Avatar photo={null} name={p.name} size={34} />
            <span>
              <b>{p.name}</b>
              <small>{[p.department, p.uni].filter(Boolean).join(" · ")}</small>
            </span>
          </button>
        ))
      )}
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