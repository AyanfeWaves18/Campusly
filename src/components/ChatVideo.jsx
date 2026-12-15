import { useCallback, useEffect, useRef, useState } from "react";
import "./ChatVideo.css";

const clock = (n) => {
  const s = Math.max(0, Math.floor(Number(n) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

// One video playing at a time, so two chats' videos never talk over each other
let active = null;

/* A clean video player for chats: big play button, a seek bar you can drag, time, sound on/off.
   Tap to play or pause. Double-tap the left or right side to jump 10 seconds back or forward.
   There is no download button, no picture-in-picture and no speed menu. */
export default function ChatVideo({ src, autoPlay = false }) {
  const box = useRef(null);
  const vid = useRef(null);
  const hideTimer = useRef(null);
  const tapTimer = useRef(null);
  const lastTap = useRef({ t: 0, side: 0 });
  const dragging = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(0);
  const [length, setLength] = useState(0);
  const [muted, setMuted] = useState(false);
  const [busy, setBusy] = useState(false); // buffering
  const [ended, setEnded] = useState(false);
  const [ui, setUi] = useState(true); // controls showing
  const [skip, setSkip] = useState(null); // { side: -1 | 1, n }

  const showUi = useCallback(() => {
    setUi(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      const v = vid.current;
      if (v && !v.paused && !dragging.current) setUi(false);
    }, 2600);
  }, []);

  function toggle() {
    const v = vid.current;
    if (!v) return;
    if (v.paused || v.ended) {
      if (active && active !== v) active.pause();
      active = v;
      if (v.ended) v.currentTime = 0;
      v.play().catch(() => {});
    } else {
      v.pause();
    }
    showUi();
  }

  function jump(by) {
    const v = vid.current;
    if (!v || !v.duration) return;
    v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + by));
    setNow(v.currentTime);
    setEnded(false);
  }

  // A single tap plays or pauses. Two quick taps on the left or right side jump instead.
  function onStageClick(e) {
    const r = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientX - r.left) / r.width;
    const side = rel < 0.35 ? -1 : rel > 0.65 ? 1 : 0;
    const t = Date.now();
    const prev = lastTap.current;
    if (side !== 0 && prev.side === side && t - prev.t < 300) {
      clearTimeout(tapTimer.current);
      lastTap.current = { t: 0, side: 0 };
      jump(side * 10);
      setSkip({ side, n: t });
      setTimeout(() => setSkip((s) => (s && s.n === t ? null : s)), 600);
      showUi();
      return;
    }
    lastTap.current = { t, side };
    clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(toggle, side === 0 ? 0 : 260);
  }

  function onSeek(e) {
    const v = vid.current;
    if (!v || !v.duration) return;
    v.currentTime = (Number(e.target.value) / 1000) * v.duration;
    setNow(v.currentTime);
    setEnded(false);
    showUi();
  }

  function toggleMute() {
    const v = vid.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
    showUi();
  }

  function onKey(e) {
    if (e.key === " " || e.key === "k") {
      e.preventDefault();
      toggle();
    } else if (e.key === "ArrowRight") {
      jump(5);
      showUi();
    } else if (e.key === "ArrowLeft") {
      jump(-5);
      showUi();
    } else if (e.key === "m") {
      toggleMute();
    }
  }

  useEffect(() => {
    if (autoPlay) {
      const v = vid.current;
      if (v) {
        active = v;
        v.play().catch(() => setPlaying(false)); // the browser may want a tap first
      }
    }
    return () => {
      clearTimeout(hideTimer.current);
      clearTimeout(tapTimer.current);
      if (active === vid.current) active = null;
    };
  }, [autoPlay]);

  const pct = length ? Math.min(100, (now / length) * 100) : 0;
  const showCenter = ui || !playing || ended; // shown with the controls, so it fades away while you watch

  return (
    <div
      className={`cv ${ui || !playing ? "ui" : ""}`}
      ref={box}
      tabIndex={0}
      onKeyDown={onKey}
      onPointerMove={(e) => e.pointerType === "mouse" && showUi()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <video
        ref={vid}
        src={src}
        playsInline
        preload="metadata"
        controlsList="nodownload noplaybackrate noremoteplayback"
        disablePictureInPicture
        disableRemotePlayback
        onLoadedMetadata={(e) => setLength(e.currentTarget.duration || 0)}
        onDurationChange={(e) => setLength(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => !dragging.current && setNow(e.currentTarget.currentTime)}
        onPlay={() => {
          setPlaying(true);
          setEnded(false);
          showUi();
        }}
        onPause={() => {
          setPlaying(false);
          setUi(true);
        }}
        onEnded={() => {
          setPlaying(false);
          setEnded(true);
          setUi(true);
        }}
        onWaiting={() => setBusy(true)}
        onPlaying={() => setBusy(false)}
        onCanPlay={() => setBusy(false)}
      />

      <div className="cv-stage" onClick={onStageClick}>
        {busy && playing && <span className="cv-spin" aria-label="Loading"></span>}
        {skip && (
          <span className={`cv-skip ${skip.side < 0 ? "left" : "right"}`} key={skip.n}>
            <i className={`ti ${skip.side < 0 ? "ti-player-track-prev-filled" : "ti-player-track-next-filled"}`}></i>
            10 s
          </span>
        )}
      </div>

      {showCenter && (
        <button
          className="cv-big"
          type="button"
          onClick={toggle}
          aria-label={ended ? "Watch again" : playing ? "Pause video" : "Play video"}
        >
          <i className={`ti ${ended ? "ti-reload" : playing ? "ti-player-pause-filled" : "ti-player-play-filled"}`}></i>
        </button>
      )}

      <div className="cv-bar" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="cv-ico" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>
          <i className={`ti ${playing ? "ti-player-pause-filled" : "ti-player-play-filled"}`}></i>
        </button>
        <span className="cv-time">{clock(now)}</span>
        <input
          className="cv-range"
          type="range"
          min="0"
          max="1000"
          step="1"
          value={length ? Math.round((now / length) * 1000) : 0}
          style={{ "--p": `${pct}%` }}
          onChange={onSeek}
          onPointerDown={() => {
            dragging.current = true;
          }}
          onPointerUp={() => {
            dragging.current = false;
          }}
          onPointerCancel={() => {
            dragging.current = false;
          }}
          aria-label="Seek"
        />
        <span className="cv-time">{clock(length)}</span>
        <button type="button" className="cv-ico" onClick={toggleMute} aria-label={muted ? "Turn sound on" : "Turn sound off"}>
          <i className={`ti ${muted ? "ti-volume-off" : "ti-volume"}`}></i>
        </button>
      </div>
    </div>
  );
}