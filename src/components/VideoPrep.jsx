import "./VideoPrep.css";

// "Getting your video ready..." with a progress bar and a Cancel button
export default function VideoPrep({ pct, onCancel, floating = false }) {
  return (
    <div className={`vp ${floating ? "vp-float" : ""}`} role="status" aria-live="polite">
      <div className="vp-text">
        <b>Getting your video ready...</b>
        <span>{pct}%</span>
      </div>
      <div className="vp-bar" aria-hidden="true">
        <span style={{ width: `${pct}%` }}></span>
      </div>
      <button type="button" className="vp-cancel" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}