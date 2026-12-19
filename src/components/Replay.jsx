import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getUser, load, save } from "../utils/storage.js";
import { useBackClose } from "../lib/backClose.js";
import { achievements, buildSlides, fetchReplay, replayYear, replayYears } from "../lib/replay.js";
import { makeReplayImage } from "../lib/replayImage.js";
import { canShareFiles, saveImage, shareToApps } from "../lib/replayShare.js";
import { useToast } from "./Toast.jsx";
import ReplaySend from "./ReplaySend.jsx";
import "./Replay.css";

const SLIDE_MS = 6000;

/* ---------- Share: the picture, other apps, people on Campusly ---------- */
function ShareMenu({ stats, onClose }) {
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [failed, setFailed] = useState(false);
  const [preview, setPreview] = useState("");
  const [sending, setSending] = useState(false);
  useBackClose(onClose);

  useEffect(() => {
    let dead = false;
    let url = "";
    (async () => {
      const first = (getUser()?.name || "").trim();
      const f = await makeReplayImage(stats, {
        name: first,
        badges: achievements(stats).map((b) => b.title),
        site: window.location.host,
      }).catch(() => null);
      if (dead) return;
      if (!f) return setFailed(true);
      url = URL.createObjectURL(f);
      setFile(f);
      setPreview(url);
    })();
    return () => {
      dead = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [stats]);

  const apps = file ? canShareFiles(file) : false;
  const year = stats.year;

  async function toApps() {
    const r = await shareToApps(file, year);
    if (r.error) toast(r.error, "err");
  }

  return (
    <div className="rps-overlay" onClick={onClose}>
      <div className="rps-sheet" role="dialog" aria-label="Share your replay" onClick={(e) => e.stopPropagation()}>
        <div className="rps-head">
          <b>Share my replay</b>
          <button className="rps-close" onClick={onClose} aria-label="Close">
            <i className="ti ti-x"></i>
          </button>
        </div>
        <div className="rps-body">
          <div className="rps-pic">
            {preview ? <img src={preview} alt={`Your ${year} replay picture`} /> : failed ? <p>We couldn't make the picture on this device.</p> : <div className="rp-spin"></div>}
          </div>
          <div className="rps-actions">
            {apps && (
              <button className="rps-btn main" onClick={toApps}>
                <i className="ti ti-share-3"></i> Share to other apps
              </button>
            )}
            <button className={`rps-btn ${apps ? "" : "main"}`} disabled={!file} onClick={() => setSending(true)}>
              <i className="ti ti-send"></i> Send to someone on Campusly
            </button>
            <button className="rps-btn" disabled={!file} onClick={() => saveImage(file)}>
              <i className="ti ti-download"></i> Save image
            </button>
          </div>
        </div>
      </div>
      {sending && file && <ReplaySend file={file} onClose={() => setSending(false)} />}
    </div>
  );
}

/* ---------- The story ---------- */
export function ReplayStory({ year, onClose }) {
  const [state, setState] = useState({ loading: true, error: "", stats: null });
  const [i, setI] = useState(0);
  const [held, setHeld] = useState(false); // a finger is holding the screen: the bar pauses
  const [tick, setTick] = useState(0); // restarts the bar when the card changes
  const [sharing, setSharing] = useState(false);
  useBackClose(onClose);

  const get = useCallback(async () => {
    setState({ loading: true, error: "", stats: null });
    const res = await fetchReplay(year);
    setState(res.error ? { loading: false, error: res.error, stats: null } : { loading: false, error: "", stats: res.stats });
  }, [year]);

  useEffect(() => {
    get();
  }, [get]);

  const first = (getUser()?.name || "").trim().split(/\s+/)[0] || "";
  const slides = useMemo(() => (state.stats ? buildSlides(state.stats, first) : []), [state.stats, first]);
  const slide = slides[i];

  const iRef = useRef(0);
  const countRef = useRef(0);
  countRef.current = slides.length;
  const go = useCallback((to) => {
    const t = Math.max(0, Math.min(countRef.current - 1, to));
    if (t === iRef.current) return;
    iRef.current = t;
    setI(t);
    setTick((x) => x + 1);
  }, []);
  const next = useCallback(() => go(iRef.current + 1), [go]);
  const back = useCallback(() => go(iRef.current - 1), [go]);
  const downAt = useRef(0);

  useEffect(() => {
    const key = (e) => {
      if (e.key === "ArrowRight") next();
      if (e.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [next, back]);

  const tap = (e) => {
    if (e.target.closest("button")) return;
    if (Date.now() - downAt.current > 350) return; // it was a press-and-hold, not a tap
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX - r.left < r.width * 0.3) back();
    else next();
  };

  return (
    <div className="rp" role="dialog" aria-modal="true" aria-label={`Your ${year} on Campusly`}>
      {state.loading && (
        <div className="rp-card t1 rp-center">
          <div className="rp-spin" aria-label="Loading"></div>
        </div>
      )}
      {state.error && (
        <div className="rp-card t1 rp-center">
          <p className="rp-err">{state.error}</p>
          <button className="rp-btn" onClick={get}>Try again</button>
        </div>
      )}
      {slide && (
        <div
          className={`rp-card t${slide.tone}`}
          onClick={tap}
          onPointerDown={() => {
            downAt.current = Date.now();
            setHeld(true);
          }}
          onPointerUp={() => setHeld(false)}
          onPointerLeave={() => setHeld(false)}
          onPointerCancel={() => setHeld(false)}
        >
          <div className="rp-bars" aria-hidden="true">
            {slides.map((s, k) => (
              <span key={s.id + k} className={k < i ? "done" : k === i ? "now" : ""}>
                <b
                  key={k === i ? `n${tick}` : "s"}
                  style={k === i && !s.last ? { animationDuration: `${SLIDE_MS}ms`, animationPlayState: held || sharing ? "paused" : "running" } : undefined}
                  onAnimationEnd={k === i && !s.last ? next : undefined}
                ></b>
              </span>
            ))}
          </div>

          <div className="rp-body" key={slide.id + i}>
            <i className={`ti ${slide.icon} rp-icon`}></i>
            {slide.small && <p className="rp-small">{slide.small}</p>}
            {slide.big && <h1 className="rp-big">{slide.big}</h1>}
            {slide.line && <p className="rp-line">{slide.line}</p>}
            {slide.media &&
              (slide.media.kind === "video" ? (
                <video className="rp-media" src={slide.media.url} muted loop playsInline autoPlay />
              ) : (
                <img className="rp-media" src={slide.media.url} alt="Your most liked post" />
              ))}
            {slide.badges && (
              <ul className="rp-badges">
                {slide.badges.map((b) => (
                  <li key={b.id}>
                    <i className={`ti ${b.icon}`}></i>
                    <div>
                      <b>{b.title}</b>
                      <span>{b.text}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {slide.sub && <p className="rp-sub">{slide.sub}</p>}
            {slide.last && (
              <div className="rp-end">
                <button className="rp-btn" onClick={() => setSharing(true)}>
                  <i className="ti ti-share-3"></i> Share my replay
                </button>
                <button className="rp-btn ghost" onClick={onClose}>Close</button>
              </div>
            )}
          </div>
        </div>
      )}
      <button className="rp-x" onClick={onClose} aria-label="Close replay">
        <i className="ti ti-x"></i>
      </button>
      {state.stats && (
        <button className="rp-share" onClick={() => setSharing(true)} aria-label="Share my replay">
          <i className="ti ti-share-3"></i>
        </button>
      )}
      {sharing && state.stats && <ShareMenu stats={state.stats} onClose={() => setSharing(false)} />}
    </div>
  );
}

/* ---------- The party pop-up, the card on the Feed, and the story they open ---------- */
const CONFETTI = Array.from({ length: 28 }, (_, k) => ({
  left: (k * 37) % 100,
  delay: ((k * 13) % 20) / 10,
  dur: 2.6 + ((k * 7) % 14) / 10,
  color: ["#f59e0b", "#ec4899", "#7c3aed", "#06b6d4", "#fff"][k % 5],
  rot: (k * 47) % 360,
}));

function Celebrate({ year, onWatch, onLater }) {
  useBackClose(onLater);
  return (
    <div className="rp-pop" onClick={onLater}>
      <div className="rp-pop-confetti" aria-hidden="true">
        {CONFETTI.map((c, k) => (
          <i key={k} style={{ left: `${c.left}%`, background: c.color, animationDelay: `${c.delay}s`, animationDuration: `${c.dur}s`, transform: `rotate(${c.rot}deg)` }}></i>
        ))}
      </div>
      <div className="rp-pop-card" role="dialog" aria-label={`Your ${year} replay is ready`} onClick={(e) => e.stopPropagation()}>
        <i className="ti ti-confetti rp-pop-icon"></i>
        <h2>Your {year} replay is ready!</h2>
        <p>See your likes, matches, chats and achievements from the year, and share it with your people.</p>
        <button className="rp-btn" onClick={onWatch}>Watch my replay</button>
        <button className="rp-later" onClick={onLater}>Maybe later</button>
      </div>
    </div>
  );
}

export default function ReplayEntry() {
  // /feed?replay=1 opens this year's replay any time (for trying it out)
  const preview = useMemo(() => {
    try {
      const v = new URLSearchParams(window.location.search).get("replay");
      if (!v) return null;
      const y = Number(v);
      return y > 2000 ? y : new Date().getFullYear();
    } catch {
      return null;
    }
  }, []);
  const year = preview || replayYear();
  const key = year ? `replay_seen_${year}` : "";
  const popKey = year ? `replay_popup_${year}` : "";
  const [seen, setSeen] = useState(() => (key ? load(key, false) : true));
  const [open, setOpen] = useState(!!preview);
  const [pop, setPop] = useState(false);

  // The party pop-up shows once per year, a moment after the Feed opens
  useEffect(() => {
    if (!year || preview || seen || load(popKey, false)) return undefined;
    const t = setTimeout(() => {
      save(popKey, true);
      setPop(true);
    }, 900);
    return () => clearTimeout(t);
  }, [year, preview, seen, popKey]);

  if (!year) return null;

  const close = () => {
    setOpen(false);
    setSeen(true);
    save(key, true);
    if (preview) {
      try {
        window.history.replaceState(window.history.state, "", window.location.pathname);
      } catch {
        /* nothing to clean up */
      }
    }
  };

  return (
    <>
      {!seen && !preview && !open && (
        <div className="rp-banner">
          <button className="rp-go" onClick={() => setOpen(true)}>
            <i className="ti ti-sparkles"></i>
            <span>
              <b>Your {year} on Campusly is ready</b>
              <em>Tap to watch your year</em>
            </span>
          </button>
          <button
            className="rp-dismiss"
            aria-label="Hide for now"
            onClick={() => {
              setSeen(true);
              save(key, true);
            }}
          >
            <i className="ti ti-x"></i>
          </button>
        </div>
      )}
      {pop && (
        <Celebrate
          year={year}
          onWatch={() => {
            setPop(false);
            setOpen(true);
          }}
          onLater={() => setPop(false)}
        />
      )}
      {open && <ReplayStory year={year} onClose={close} />}
    </>
  );
}

/* ---------- On the Profile: watch it again any time ---------- */
export function ReplayProfileCard() {
  const years = replayYears();
  const [watching, setWatching] = useState(null);
  if (!years.length) return null;
  return (
    <div className="in-card">
      <h2>Replay of the year</h2>
      <div className="rp-prof">
        {years.map((y) => (
          <button key={y} className="rp-prof-btn" onClick={() => setWatching(y)}>
            <i className="ti ti-sparkles"></i>
            <span>Your {y} replay</span>
            <i className="ti ti-chevron-right"></i>
          </button>
        ))}
      </div>
      {watching && <ReplayStory year={watching} onClose={() => setWatching(null)} />}
    </div>
  );
}