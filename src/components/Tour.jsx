import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { getUser } from "../utils/storage.js";
import "./Tour.css";

/* The tour is only for brand-new sign-ups. Sign-up marks the browser as "new",
   the tour clears the mark when it ends, and logging in clears it too. */
const NEW_KEY = "campusly_tour_new";

export function markNewSignup() {
  try {
    localStorage.setItem(NEW_KEY, "1");
  } catch {
    /* ignore */
  }
}

export function clearNewSignup() {
  try {
    localStorage.removeItem(NEW_KEY);
  } catch {
    /* ignore */
  }
}

export function tourPending() {
  try {
    return localStorage.getItem(NEW_KEY) === "1";
  } catch {
    return false; // if storage is blocked, don't nag
  }
}

const steps = [
  {
    icon: "ti-sparkles",
    title: "Welcome to Campusly",
    text: "A quick look around, so you know where everything is.",
  },
  {
    target: "feed",
    title: "Your feed",
    text: "Scroll through people on your campus. Use Filters to narrow by department or level, and tap Like on anyone you'd like to meet.",
  },
  {
    target: "feed",
    title: "Stories and Posts",
    text: "Stories sit at the top of your feed and disappear after 24 hours. Add yours from the row, and swipe up on your own story to see who watched. Switch to Posts for public photos and videos from every campus.",
  },
  {
    target: "events",
    title: "Events",
    text: "See what's happening on campus, tap Going, and invite a match along.",
  },
  {
    target: "matches",
    title: "Matches",
    text: "Anyone who likes you shows up here. Like them back and it's a match.",
  },
  {
    target: "notifications",
    title: "Notifications",
    text: "Likes, comments and tags on your posts and stories land here, so you never miss a reply.",
  },
  {
    target: "messages",
    title: "Messages",
    text: "Chat with your matches by text or voice note. People who wrote first wait under message requests.",
  },
  {
    target: "profile",
    title: "Your profile",
    text: "Add photos, a bio and prompts. A fuller profile gets noticed more.",
  },
  {
    target: "wall",
    title: "The Wall",
    text: "The ghost icon opens the Wall: short anonymous messages that everyone on Campusly can read. Your name and photo are never shown, and anything that crosses the line can be reported.",
  },
  {
    target: "settings",
    title: "Settings and safety",
    text: "Privacy switches live here, like hiding your online status, and you choose which notifications you get. You can block or report anyone from their profile or chat.",
  },
];

// Several elements can share one tour name (top bar and bottom bar); use the one you can see
function findTarget(name) {
  if (!name) return null;
  const all = document.querySelectorAll(`[data-tour="${name}"]`);
  for (const el of all) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

const PAD = 6;

export default function Tour({ onClose }) {
  const [i, setI] = useState(0);
  const [box, setBox] = useState(null); // spotlight rectangle
  const [vw, setVw] = useState(window.innerWidth);
  const [vh, setVh] = useState(window.innerHeight);
  const s = steps[i];
  const last = i === steps.length - 1;
  const first = (getUser()?.name || "").trim().split(/\s+/)[0];

  const measure = useCallback(() => {
    setVw(window.innerWidth);
    setVh(window.innerHeight);
    const el = findTarget(s.target);
    if (!el) {
      setBox(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setBox({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
  }, [s.target]);

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [measure]);

  const finish = useCallback(() => {
    clearNewSignup();
    onClose();
  }, [onClose]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") finish();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [finish]);

  // Where the card goes: next to the spotlight, or centred when there is none
  const cardW = Math.min(320, vw - 24);
  let cardStyle = { width: cardW };
  let arrow = "";
  if (box) {
    const left = Math.max(12, Math.min(box.left + box.width / 2 - cardW / 2, vw - cardW - 12));
    const below = box.top + box.height / 2 < vh / 2;
    cardStyle = below
      ? { width: cardW, left, top: box.top + box.height + 14 }
      : { width: cardW, left, bottom: vh - box.top + 14 };
    arrow = below ? "up" : "down";
  } else {
    cardStyle = { width: cardW, left: (vw - cardW) / 2, top: "50%", transform: "translateY(-50%)" };
  }

  return (
    <div className="tg" role="dialog" aria-modal="true" aria-label="App tour">
      <div className="tg-block" onClick={(e) => e.stopPropagation()} />
      {box ? (
        <div className="tg-hole" style={{ top: box.top, left: box.left, width: box.width, height: box.height }} />
      ) : (
        <div className="tg-dim" />
      )}

      <div className={`tg-card ${arrow}`} style={cardStyle}>
        {s.icon && <i className={`ti ${s.icon} tg-icon`}></i>}
        <h2>{i === 0 && first ? `Welcome, ${first}` : s.title}</h2>
        <p>{s.text}</p>
        <div className="tg-dots">
          {steps.map((_, n) => (
            <span key={n} className={n === i ? "on" : ""}></span>
          ))}
        </div>
        <div className="tg-row">
          {last ? (
            <button className="tg-link" onClick={() => setI(i - 1)}>Back</button>
          ) : (
            <button className="tg-link" onClick={finish}>Skip</button>
          )}
          <div className="tg-right">
            {i > 0 && !last && (
              <button className="tg-link" onClick={() => setI(i - 1)}>Back</button>
            )}
            <button className="tg-btn" onClick={() => (last ? finish() : setI(i + 1))}>
              {last ? "Got it" : i === 0 ? "Show me" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}