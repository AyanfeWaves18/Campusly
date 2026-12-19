import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getUser, load, save } from "../utils/storage.js";
import { useBackClose } from "../lib/backClose.js";
import { buildSlides, fetchReplay, replayYear } from "../lib/replay.js";
import "./Replay.css";

const SLIDE_MS = 6000;

/* ---------- The story ---------- */
function Story({ year, onClose }) {
  const [state, setState] = useState({ loading: true, error: "", stats: null });
  const [i, setI] = useState(0);
  const [held, setHeld] = useState(false); // a finger is holding the screen: the bar pauses
  const [tick, setTick] = useState(0); // restarts the bar when the card changes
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
                  style={k === i && !s.last ? { animationDuration: `${SLIDE_MS}ms`, animationPlayState: held ? "paused" : "running" } : undefined}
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
            {slide.last && <button className="rp-btn" onClick={onClose}>Close</button>}
          </div>
        </div>
      )}
      <button className="rp-x" onClick={onClose} aria-label="Close replay">
        <i className="ti ti-x"></i>
      </button>
    </div>
  );
}

/* ---------- The card on the Feed, and the story it opens ---------- */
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
  const [seen, setSeen] = useState(() => (key ? load(key, false) : true));
  const [open, setOpen] = useState(!!preview);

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
      {open && <Story year={year} onClose={close} />}
    </>
  );
}