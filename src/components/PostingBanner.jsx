import { discardPosting, retryPosting, usePostingJobs } from "../lib/postingQueue.js";
import "./PostingBanner.css";

// Shows posts that are still uploading (or that need a retry) at the top of the Posts tab
export default function PostingBanner() {
  const jobs = usePostingJobs();
  if (!jobs.length) return null;
  return (
    <div className="pb-wrap">
      {jobs.map((j) => (
        <div className={`pb ${j.state}`} key={j.id} role="status">
          <div className="pb-thumb">
            {j.thumb ? <img src={j.thumb} alt="" /> : <i className={`ti ${j.isVideo ? "ti-video" : "ti-photo"}`}></i>}
            {j.state === "sending" && <span className="pb-spin"></span>}
          </div>
          <div className="pb-text">
            {j.state === "sending" && (
              <>
                <b>Posting{j.isVideo ? " your video" : ""}...</b>
                <span>You can keep using Campusly.</span>
              </>
            )}
            {j.state === "waiting" && (
              <>
                <b>Waiting for a connection</b>
                <span>It will post as soon as you're back online.</span>
              </>
            )}
            {j.state === "failed" && (
              <>
                <b>Your post didn't upload</b>
                <span>{j.error}</span>
              </>
            )}
          </div>
          {j.state !== "sending" && (
            <div className="pb-actions">
              <button className="pb-retry" onClick={() => retryPosting(j.id)}>Retry</button>
              <button className="pb-drop" onClick={() => discardPosting(j.id)} aria-label="Discard post">
                <i className="ti ti-x"></i>
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}