import { discardPosting, retryPosting, usePostingJobs } from "../lib/postingQueue.js";
import "./PostingBanner.css";

// Shows posts that are still uploading (or that need a retry) at the top of the Posts tab
export default function PostingBanner() {
  const jobs = usePostingJobs();
  if (!jobs.length) return null;
  return (
    <div className="pq-wrap">
      {jobs.map((j) => (
        <div className={`pq ${j.state}`} key={j.id} role="status">
          <div className="pq-thumb">
            {j.thumb ? <img src={j.thumb} alt="" /> : <i className={`ti ${j.isVideo ? "ti-video" : "ti-photo"}`}></i>}
            {j.state === "sending" && <span className="pq-spin"></span>}
          </div>
          <div className="pq-text">
            {j.state === "sending" && (
              <>
                <b>
                  {j.count > 1
                    ? `Posting ${Math.min(j.done + 1, j.count)} of ${j.count}...`
                    : `Posting${j.isVideo ? " your video" : ""}...`}
                </b>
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
            <div className="pq-actions">
              <button className="pq-retry" onClick={() => retryPosting(j.id)}>Retry</button>
              <button className="pq-drop" onClick={() => discardPosting(j.id)} aria-label="Discard post">
                <i className="ti ti-x"></i>
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}