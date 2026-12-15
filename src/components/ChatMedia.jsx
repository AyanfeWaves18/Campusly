import { useEffect, useState } from "react";
import { useBackClose } from "../lib/backClose.js";
import ChatVideo from "./ChatVideo.jsx";
import "./ChatMedia.css";

const clock = (n) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, "0")}`;

// A photo or video inside a chat bubble. Tap it to see it full screen.
export function MediaBubble({ kind, url, onOpen }) {
  if (!url) {
    return (
      <div className="cm-box loading" aria-label={kind === "video" ? "Loading video" : "Loading photo"}>
        <i className={`ti ${kind === "video" ? "ti-video" : "ti-photo"}`}></i>
      </div>
    );
  }
  return (
    <button type="button" className="cm-box" onClick={() => onOpen({ kind, url })} aria-label={kind === "video" ? "Play video" : "Open photo"}>
      {kind === "video" ? (
        <>
          <video src={`${url}#t=0.1`} preload="metadata" playsInline muted />
          <span className="cm-play"><i className="ti ti-player-play-filled"></i></span>
        </>
      ) : (
        <img src={url} alt="Photo" loading="lazy" />
      )}
    </button>
  );
}

// A photo or video that is still uploading: shows what you picked, with a spinner on top
export function PendingMedia({ kind, url }) {
  return (
    <div className="cm-box sending" aria-label={kind === "video" ? "Sending video" : "Sending photo"}>
      {kind === "video" ? <video src={`${url}#t=0.1`} preload="metadata" playsInline muted /> : <img src={url} alt="" />}
      <span className="cm-upload">
        <i className="cm-spin"></i>
      </span>
    </div>
  );
}

// Full screen. Esc on a computer and the back button on a phone close it.
export function MediaViewer({ item, onClose }) {
  useBackClose(onClose);
  return (
    <div className="cm-viewer" onClick={onClose} role="dialog" aria-modal="true" aria-label={item.kind === "video" ? "Video" : "Photo"}>
      <button type="button" className="cm-x" onClick={onClose} aria-label="Close">
        <i className="ti ti-x"></i>
      </button>
      {item.kind === "video" ? (
        <div className="cm-player" onClick={(e) => e.stopPropagation()}>
          <ChatVideo src={item.url} autoPlay />
        </div>
      ) : (
        <img src={item.url} alt="Photo" onClick={(e) => e.stopPropagation()} />
      )}
    </div>
  );
}

// Shown after picking a file, before it is sent
export function MediaPreview({ picked, busy, onSend, onCancel }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const u = URL.createObjectURL(picked.file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [picked.file]);

  // While it uploads, closing is refused so nothing is lost halfway
  useBackClose(() => {
    if (busy) return false;
    onCancel();
    return undefined;
  });

  return (
    <div className="cm-viewer cm-preview" role="dialog" aria-modal="true" aria-label="Send photo or video">
      <button type="button" className="cm-x" onClick={onCancel} disabled={busy} aria-label="Cancel">
        <i className="ti ti-x"></i>
      </button>
      <div className="cm-stage">
        {url &&
          (picked.kind === "video" ? (
            <div className="cm-player">
              <ChatVideo src={`${url}#t=0.1`} />
            </div>
          ) : (
            <img src={url} alt="Preview" />
          ))}
      </div>
      <div className="cm-actions">
        {picked.kind === "video" && picked.seconds ? <span className="cm-len">{clock(picked.seconds)}</span> : <span></span>}
        <button type="button" className="cm-send" onClick={onSend} disabled={busy}>
          {busy ? "Sending..." : "Send"}
          {!busy && <i className="ti ti-send"></i>}
        </button>
      </div>
    </div>
  );
}