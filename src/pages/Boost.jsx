import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import AppLayout from "../components/AppLayout.jsx";
import { useToast } from "../components/Toast.jsx";
import { fetchUserPosts } from "../lib/posts.js";
import { isOffline } from "../lib/online.js";
import { getUser, save } from "../utils/storage.js";
import { SUPPORT_EMAIL } from "../utils/legal.js";
import {
  SLIDER_MAX,
  unitCeiling,
  AMOUNT_MIN,
  AMOUNT_STEP,
  DURATIONS,
  MAX_POSTS,
  checkBoostPayment,
  isReference,
  naira,
  startBoostPayment,
} from "../lib/boost.js";
import "./Inner.css";
import "./Boost.css";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUICK = [500, 1000, 2000, 5000];

// The nearest allowed amount to whatever was typed
function tidy(n, count = 1) {
  const v = Math.round(n / AMOUNT_STEP) * AMOUNT_STEP;
  return Math.min(unitCeiling(count), Math.max(AMOUNT_MIN, v));
}

/* ---------- The boost form (lives inside the Promote page, "Create" tab) ---------- */
export function BoostForm({ register }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const me = getUser() || {};

  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [picked, setPicked] = useState(() => {
    // ?post=<id> (one post) or ?posts=<id>,<id> (several, e.g. "Promote again")
    const ids = [params.get("post"), ...(params.get("posts") || "").split(",")].filter((x) => x && UUID.test(x));
    return [...new Set(ids)].slice(0, MAX_POSTS);
  });
  const [goal, setGoal] = useState(params.get("goal") === "profile" ? "profile" : "posts"); // "posts" | "profile"
  const isProfile = goal === "profile";
  const [amount, setAmount] = useState(1000);
  const [typed, setTyped] = useState("1000");
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    const res = await fetchUserPosts(me.id, null, 50);
    if (res.error) {
      setLoadError(res.error);
    } else {
      setLoadError("");
      setPosts(res.posts);
      // forget a pre-picked post that isn't one of yours
      setPicked((list) => list.filter((id) => res.posts.some((p) => p.id === id)));
    }
    setLoading(false);
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // lets the page above refresh this tab when the person pulls down
  useEffect(() => {
    register?.(load);
  });

  function toggle(id) {
    setPicked((list) => {
      if (list.includes(id)) return list.filter((x) => x !== id);
      if (list.length >= MAX_POSTS) {
        toast(`You can boost up to ${MAX_POSTS} posts at once`, "err");
        return list;
      }
      return [...list, id];
    });
  }

  function setAmountTo(n) {
    const v = tidy(n, isProfile ? 1 : picked.length);
    setAmount(v);
    setTyped(String(v));
  }
  function commitTyped() {
    const n = parseInt(String(typed).replace(/[^\d]/g, ""), 10);
    if (Number.isNaN(n)) {
      setTyped(String(amount));
      return;
    }
    setAmountTo(n);
  }

  const picks = picked.length;
  const count = isProfile ? 1 : picks; // how many things this payment boosts
  const total = amount * count;
  // picking more posts can push the total past the one technical limit: bring the budget back under it
  useEffect(() => {
    const c = unitCeiling(count);
    if (amount > c) {
      setAmount(c);
      setTyped(String(c));
    }
  }, [count]); // eslint-disable-line react-hooks/exhaustive-deps
  const perHour = amount / hours;
  const duration = DURATIONS.find((d) => d.hours === hours)?.label || "";

  async function pay() {
    if (busy) return;
    if (!isProfile && !picks) {
      toast("Pick at least one post", "err");
      return;
    }
    if (isOffline()) {
      toast("You're offline. Connect and try again.", "err");
      return;
    }
    setBusy(true);
    const res = await startBoostPayment(isProfile ? { product: "boost_profile", amount, hours } : { posts: picked, amount, hours });
    if (res.error) {
      setBusy(false);
      toast(res.error, "err");
      return;
    }
    try {
      if (isReference(res.reference)) {
        localStorage.setItem("boost_ref", res.reference); // so we can still find the payment if the link back loses it
        localStorage.setItem("boost_goal", (isProfile ? "profile:" : "posts:") + res.reference); // so the page we come back to can say the right thing
      }
    } catch {}
    window.location.assign(res.url); // Paystack's payment page; the button stays busy while we leave
  }

  return (
    <>
        <div className="in-card">
          <h3 className="bt-goal-title">Choose your goal</h3>
          <div className="bt-goals" role="tablist">
            <button className={isProfile ? "" : "on"} role="tab" aria-selected={!isProfile} onClick={() => setGoal("posts")}>
              Boost posts
            </button>
            <button className={isProfile ? "on" : ""} role="tab" aria-selected={isProfile} onClick={() => setGoal("profile")}>
              Boost profile
            </button>
          </div>
        </div>

        {!isProfile && (
        <div className="in-card">
          <div className="bt-row">
            <h3>Choose posts</h3>
            <span className="bt-count">{picks ? `${picks} selected` : "none selected"}</span>
          </div>
          {loading ? (
            <div className="bt-strip">
              {[1, 2, 3, 4].map((n) => <div className="bt-thumb skel" key={n}></div>)}
            </div>
          ) : loadError ? (
            <p className="bt-note">
              {loadError} <a href="/boost" onClick={(e) => { e.preventDefault(); load(); }}>Try again</a>
            </p>
          ) : posts.length === 0 ? (
            <p className="bt-note">
              You haven't posted anything yet. Share a post first, then come back to boost it.{" "}
              <Link to="/feed" onClick={() => save("feed_tab", "posts")}>Go to Posts</Link>
            </p>
          ) : (
            <div className="bt-strip">
              {posts.map((p) => {
                const on = picked.includes(p.id);
                return (
                  <button
                    key={p.id}
                    className={`bt-thumb ${on ? "on" : ""}`}
                    onClick={() => toggle(p.id)}
                    aria-pressed={on}
                    aria-label={on ? "Remove this post from the boost" : "Add this post to the boost"}
                  >
                    {p.kind === "video" ? (
                      <video src={`${p.url}#t=0.1`} preload="metadata" muted playsInline />
                    ) : (
                      <img src={p.url} alt={p.caption || "Photo"} loading="lazy" />
                    )}
                    <span className="bt-tick">{on && <i className="ti ti-check"></i>}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        )}

        <div className="in-card">
          <div className="bt-row">
            <h3>{isProfile ? "Budget" : "Budget for each post"}</h3>
            <label className="bt-money">
              <span>&#8358;</span>
              <input
                inputMode="numeric"
                value={typed}
                aria-label="Budget in naira"
                onChange={(e) => setTyped(e.target.value.replace(/[^\d]/g, "").slice(0, 9))}
                onBlur={commitTyped}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
            </label>
          </div>
          <input
            className="bt-range"
            type="range"
            min={AMOUNT_MIN}
            max={SLIDER_MAX}
            step={AMOUNT_STEP}
            value={Math.min(amount, SLIDER_MAX)}
            onChange={(e) => setAmountTo(Number(e.target.value))}
            aria-label="Budget"
          />
          <div className="bt-minmax"><span>{naira(AMOUNT_MIN)} minimum</span><span>No maximum. Type any amount.</span></div>
          <div className="bt-quick">
            {QUICK.map((q) => (
              <button key={q} className={amount === q ? "on" : ""} onClick={() => setAmountTo(q)}>{naira(q)}</button>
            ))}
          </div>

          <h3 className="bt-sub">How long</h3>
          <div className="bt-seg">
            {DURATIONS.map((d) => (
              <button key={d.hours} className={hours === d.hours ? "on" : ""} onClick={() => setHours(d.hours)}>
                {d.label}
              </button>
            ))}
          </div>
          {isProfile ? (
            <p className="bt-note">
              A boosted profile is shown at the top of the Campuses list, to everyone who can already see you. People on
              other campuses see you only while "Visible to other campuses" is on. The more you spend each hour, the more
              often you come first. Nobody sees a "Boosted" label.
            </p>
          ) : (
            <p className="bt-note">
              Boosted posts are shown at the top of the Posts feed. The more you spend each hour, the more often yours comes
              first. Nobody sees a "Boosted" label.
            </p>
          )}
        </div>

        <div className="in-card">
          <h3>Price details</h3>
          {isProfile ? (
            <>
              <div className="bt-line"><span>Boosting</span><b>Your profile</b></div>
              <div className="bt-line"><span>Lasts</span><b>{duration}</b></div>
              <div className="bt-line bt-faint"><span>About</span><b>{naira(perHour)} an hour</b></div>
            </>
          ) : (
            <>
              <div className="bt-line"><span>Budget per post</span><b>{naira(amount)}</b></div>
              <div className="bt-line"><span>Posts</span><b>{count}</b></div>
              <div className="bt-line"><span>Lasts</span><b>{duration}</b></div>
              <div className="bt-line bt-faint"><span>About, per post</span><b>{naira(perHour)} an hour</b></div>
            </>
          )}
          <div className="bt-line bt-total"><span>Total</span><b>{naira(total)}</b></div>
          <p className="bt-terms">
            By paying you agree to Campusly's <Link to="/terms">Terms</Link>. A boost starts as soon as your payment is
            confirmed and can't be cancelled or refunded once it has started. You pay on Paystack's secure page, and we
            never see or keep your card details.
          </p>
          <button className="bt-pay" onClick={pay} disabled={busy || (!isProfile && !picks)}>
            {busy ? "Opening payment page..." : picks || isProfile ? `Pay ${naira(total)}` : "Pick a post to boost"}
          </button>
        </div>
    </>
  );
}

/* ---------- Stand-alone version (kept so old links to /boost still work) ---------- */
export default function Boost() {
  const navigate = useNavigate();
  return (
    <AppLayout>
      <div className="in-wrap bt-wrap">
        <button className="bt-back" onClick={() => navigate(-1)} aria-label="Back">
          <i className="ti ti-arrow-left"></i> Back
        </button>
        <BoostForm />
      </div>
    </AppLayout>
  );
}

/* ---------- Where Paystack sends people back to ---------- */
export function BoostDone() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  let saved = "";
  try {
    saved = localStorage.getItem("boost_ref") || "";
  } catch {}
  const ref = params.get("reference") || params.get("trxref") || saved;
  const valid = isReference(ref);
  let goal = "";
  try {
    goal = localStorage.getItem("boost_goal") || "";
  } catch {}
  const forProfile = valid && goal === "profile:" + ref; // only when it is the same payment we saved it for
  const [why, setWhy] = useState(valid ? "" : "no-reference");
  // checking | paid | pending | failed | gone | login | bad
  const [state, setState] = useState(valid ? "checking" : "bad");
  const alive = useRef(true);

  async function run() {
    setState("checking");
    for (let i = 0; i < 6; i++) {
      const res = await checkBoostPayment(ref);
      if (!alive.current) return;
      if (res.status === 401 && res.error) return setState("login");
      if (res.status === 404 || res.status === 400) {
        setWhy("code-" + res.status);
        return setState("bad");
      }
      if (!res.error) {
        if (res.status === "paid") return setState("paid");
        if (res.status === "paid_no_target") return setState("gone");
        if (res.status === "failed") return setState("failed");
      }
      await new Promise((r) => setTimeout(r, 3000)); // not confirmed yet: look again in a moment
      if (!alive.current) return;
    }
    setState("pending");
  }

  useEffect(() => {
    alive.current = true;
    if (valid) run();
    return () => {
      alive.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function goCampuses() {
    save("feed_tab", "campuses");
    save("feed_scope", "campus");
    navigate("/feed");
  }

  function goPosts() {
    save("feed_tab", "posts");
    navigate("/feed");
  }

  const view = {
    checking: ["ti-loader-2 bt-spin", "Confirming your payment...", "This usually takes a few seconds."],
    paid: [
      "ti-circle-check bt-ok",
      "Your boost is live",
      forProfile ? "Your profile is now shown at the top of the Campuses list." : "Your posts are now shown at the top of the Posts feed.",
    ],
    pending: ["ti-clock", "Still waiting for confirmation", "This can take a minute. Tap Check again. If you were charged and it still doesn't show, write to " + SUPPORT_EMAIL + " with the reference below."],
    failed: ["ti-circle-x bt-bad", "The payment didn't go through", "No boost was started. If money left your account, write to " + SUPPORT_EMAIL + " with the reference below."],
    gone: ["ti-alert-circle bt-bad", "Payment received, but the post is gone", "The post was removed before your boost could start. Write to " + SUPPORT_EMAIL + " with the reference below and we'll refund you."],
    login: ["ti-lock", "Please log in again", "Log in, then open Promote on your profile to check your boost."],
    bad: ["ti-help-circle", "We couldn't find that payment", "If you just paid, give it a minute and open Promote on your profile. Otherwise write to " + SUPPORT_EMAIL + "."],
  }[state];

  return (
    <AppLayout>
      <div className="in-wrap bt-wrap">
        <div className="in-card bt-done">
          <i className={`ti ${view[0]} bt-big`}></i>
          <h2>{view[1]}</h2>
          <p>{view[2]}</p>
          {valid && ["pending", "failed", "gone"].includes(state) && <small className="bt-ref">Reference: {ref}</small>}
          {state === "bad" && <small className="bt-ref">Code: {why}</small>}
          <div className="bt-actions">
            {state === "pending" && <button className="bt-pay" onClick={run}>Check again</button>}
            {state === "login" ? (
              <button className="bt-pay" onClick={() => navigate("/login")}>Log in</button>
            ) : (
              <>
                {["paid", "pending", "failed", "gone"].includes(state) && (
                  <button className={state === "paid" ? "bt-pay" : "bt-ghost"} onClick={() => navigate("/promote?tab=dashboard")}>
                    See my boosts
                  </button>
                )}
                <button
                  className={state === "pending" || state === "paid" ? "bt-ghost" : "bt-pay"}
                  onClick={forProfile ? goCampuses : goPosts}
                  disabled={state === "checking"}
                >
                  {forProfile ? "Back to Campuses" : "Back to Posts"}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </AppLayout>
  );
}