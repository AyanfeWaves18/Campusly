import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import AppLayout from "../components/AppLayout.jsx";
import { PullIndicator, usePullToRefresh } from "../components/PullToRefresh.jsx";
import { useToast } from "../components/Toast.jsx";
import { fetchUserPosts } from "../lib/posts.js";
import { getUser } from "../utils/storage.js";
import { SUPPORT_EMAIL } from "../utils/legal.js";
import { naira } from "../lib/boost.js";
import {
  STATUS_GROUP,
  STATUS_LABEL,
  STATUS_TONE,
  day,
  dayTime,
  kobo,
  lasts,
  loadPromoteData,
  orderStatus,
  overview,
  statusLine,
} from "../lib/promote.js";
import { BoostForm } from "./Boost.jsx";
import "./Inner.css";
import "./Boost.css";
import "./Promote.css";

const TABS = [
  ["create", "Create"],
  ["dashboard", "Dashboard"],
  ["mine", "Mine"],
];

/* ---------- The Promote page: Create | Dashboard | Mine ---------- */
export default function Promote() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([k]) => k === params.get("tab")) ? params.get("tab") : "create";
  const regs = useRef({}); // each tab tells us how to refresh itself

  function go(k) {
    if (k === tab) return;
    setParams({ tab: k }, { replace: true });
  }

  async function refresh() {
    await regs.current[tab]?.();
  }
  const { pull, refreshing } = usePullToRefresh(refresh);

  return (
    <AppLayout>
      <PullIndicator pull={pull} refreshing={refreshing} top={70} />
      <div className="in-wrap bt-wrap">
        <div className="pm-top">
          <button className="bt-back" onClick={() => navigate(-1)} aria-label="Back">
            <i className="ti ti-arrow-left"></i>
          </button>
          <h2>Promote</h2>
        </div>
        <div className="pm-tabs" role="tablist">
          {TABS.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => go(k)}>
              {label}
            </button>
          ))}
        </div>

        {tab === "create" && <BoostForm register={(fn) => (regs.current.create = fn)} />}
        {tab === "dashboard" && <Dashboard register={(fn) => (regs.current.dashboard = fn)} go={go} />}
        {tab === "mine" && <Mine register={(fn) => (regs.current.mine = fn)} />}
      </div>
    </AppLayout>
  );
}

/* ---------- shared: load the person's orders, boosts and their post pictures ---------- */
function usePromoteData(register) {
  const me = getUser() || {};
  const [state, setState] = useState({ loading: true, error: "", orders: [], boosts: [], posts: {} });

  async function load() {
    setState((s) => ({ ...s, loading: true }));
    const [data, pics] = await Promise.all([loadPromoteData(), fetchUserPosts(me.id, null, 100)]);
    if (data.error) {
      setState((s) => ({ ...s, loading: false, error: data.error }));
      return;
    }
    const posts = {};
    (pics.posts || []).forEach((p) => (posts[p.id] = p));
    setState({ loading: false, error: "", orders: data.orders, boosts: data.boosts, posts });
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    register?.(load);
  });
  return { ...state, load };
}

function Thumb({ post, profile }) {
  if (profile) return <span className="pm-thumb prof"><i className="ti ti-user"></i></span>;
  if (!post) return <span className="pm-thumb gone"><i className="ti ti-photo-off"></i></span>;
  return (
    <span className="pm-thumb">
      {post.kind === "video" ? (
        <video src={`${post.url}#t=0.1`} preload="metadata" muted playsInline />
      ) : (
        <img src={post.url} alt="" loading="lazy" />
      )}
    </span>
  );
}

/* ---------- Dashboard ---------- */
const FILTERS = [
  ["all", "All"],
  ["pending", "Pending"],
  ["active", "Active"],
  ["completed", "Completed"],
  ["failed", "Failed"],
];

function Dashboard({ register, go }) {
  const navigate = useNavigate();
  const { loading, error, orders, boosts, posts, load } = usePromoteData(register);
  const [filter, setFilter] = useState("all");
  const [open, setOpen] = useState(null);

  const now = Date.now();
  const rows = useMemo(
    () =>
      orders.map((o) => {
        const mine = boosts.filter((b) => b.order_id === o.id);
        const status = orderStatus(o, boosts, now);
        const ids = mine.length ? mine.map((b) => b.post_id).filter(Boolean) : o.post_ids || [];
        return { o, mine, status, ids, group: STATUS_GROUP[status] };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orders, boosts]
  );
  const shown = rows.filter((r) => filter === "all" || r.group === filter);
  const ov = overview(orders, boosts, now);

  if (loading && !orders.length) {
    return (
      <>
        <div className="in-card"><div className="pm-skel" style={{ height: 120 }}></div></div>
        <div className="in-card"><div className="pm-skel" style={{ height: 180 }}></div></div>
      </>
    );
  }
  if (error) {
    return (
      <div className="in-card">
        <p className="bt-note">
          {error} <a href="/promote" onClick={(e) => { e.preventDefault(); load(); }}>Try again</a>
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="in-card">
        <div className="bt-row">
          <h3>Results overview</h3>
          <span className="bt-count">Last 28 days</span>
        </div>
        <div className="pm-tiles">
          <div className="pm-tile"><small>Ad cost</small><b>{kobo(ov.spent)}</b></div>
          <div className="pm-tile"><small>Boosts bought</small><b>{ov.boosts}</b></div>
          <div className="pm-tile"><small>Active now</small><b>{ov.active}</b></div>
          <div className="pm-tile"><small>Posts boosted</small><b>{ov.posts}</b></div>
        </div>
      </div>

      <div className="in-card">
        <h3>Order history</h3>
        <div className="pm-filters">
          {FILTERS.map(([k, label]) => (
            <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{label}</button>
          ))}
        </div>

        {orders.length === 0 ? (
          <div className="pm-empty">
            <p className="bt-note">You haven't boosted anything yet. Your boosts will show up here, with their status and time left.</p>
            <button className="bt-pay" onClick={() => go("create")}>Create a boost</button>
          </div>
        ) : shown.length === 0 ? (
          <p className="bt-note">Nothing here yet.</p>
        ) : (
          shown.map(({ o, mine, status, ids }) => {
            const isOpen = open === o.id;
            const isProfile = o.product_id === "boost_profile";
            return (
              <div className="pm-order" key={o.id}>
                <div className="pm-order-head">
                  <span className={`pm-status ${STATUS_TONE[status]}`}>{STATUS_LABEL[status]}</span>
                  <span className="pm-when">{isProfile ? "Boost profile" : "Boost posts"}, {day(o.created_at)}</span>
                </div>
                <div className="pm-order-body">
                  <div className="pm-thumbs">
                    {isProfile ? (
                      <Thumb profile />
                    ) : (
                      <>
                        {ids.slice(0, 3).map((id) => <Thumb key={id} post={posts[id]} />)}
                        {ids.length > 3 && <span className="pm-more">+{ids.length - 3}</span>}
                      </>
                    )}
                  </div>
                  <div className="pm-facts">
                    <div><span>Ad cost</span><b>{kobo(o.amount_kobo)}</b></div>
                    {isProfile ? <div><span>Boosting</span><b>Your profile</b></div> : <div><span>Posts</span><b>{ids.length || 1}</b></div>}
                    <div><span>Lasts</span><b>{lasts(o.hours)}</b></div>
                  </div>
                </div>
                <p className="pm-line">{statusLine(o, mine, status, now)}</p>
                <div className="pm-actions">
                  <button className="pm-btn" onClick={() => setOpen(isOpen ? null : o.id)} aria-expanded={isOpen}>
                    {isOpen ? "Hide details" : "View details"}
                  </button>
                  {status === "completed" && (isProfile || ids.length > 0) && (
                    <button
                      className="pm-btn hot"
                      onClick={() => navigate(isProfile ? "/promote?tab=create&goal=profile" : `/promote?tab=create&posts=${ids.slice(0, 10).join(",")}`)}
                    >
                      Promote again
                    </button>
                  )}
                </div>

                {isOpen && (
                  <div className="pm-details">
                    {mine.length > 0 ? (
                      mine.map((b) => (
                        <div className="pm-det" key={b.id}>
                          <Thumb post={posts[b.post_id]} profile={isProfile} />
                          <div>
                            <b>{kobo(b.amount_kobo)} for {isProfile ? "your profile" : "this post"}</b>
                            <small>Starts {dayTime(b.starts_at)}</small>
                            <small>Ends {dayTime(b.ends_at)}</small>
                          </div>
                        </div>
                      ))
                    ) : (
                      <p className="bt-note">No boost started for this order.</p>
                    )}
                    <div className="bt-line"><span>Price</span><b>{kobo(o.amount_kobo)}</b></div>
                    {o.paid_at && <div className="bt-line"><span>Paid</span><b>{dayTime(o.paid_at)}</b></div>}
                    <small className="bt-ref">Reference: {o.reference}</small>
                    {(status === "failed" || status === "unpaid" || status === "no_target") && (
                      <p className="bt-note">
                        If money left your account and no boost started, write to {SUPPORT_EMAIL} with this reference.
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </>
  );
}

/* ---------- Mine ---------- */
function Mine({ register }) {
  const toast = useToast();
  const navigate = useNavigate();
  const { loading, error, orders, boosts, load } = usePromoteData(register);
  const [sub, setSub] = useState(null); // null | "transactions" | "receipts" | "how"
  const [receipt, setReceipt] = useState(null);

  const paid = orders.filter((o) => o.status === "paid");
  const total = paid.reduce((t, o) => t + (o.amount_kobo || 0), 0);
  const active = boosts.filter((b) => new Date(b.starts_at) <= new Date() && new Date() < new Date(b.ends_at)).length;

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied");
    } catch {
      toast("Couldn't copy. Select the text and copy it.", "err");
    }
  }

  if (sub) {
    return (
      <div className="in-card">
        <button className="pm-subback" onClick={() => { setSub(null); setReceipt(null); }}>
          <i className="ti ti-arrow-left"></i> Mine
        </button>

        {sub === "transactions" && (
          <>
            <h3>Transactions</h3>
            {orders.length === 0 ? (
              <p className="bt-note">No payments yet.</p>
            ) : (
              orders.map((o) => {
                const status = orderStatus(o, boosts);
                return (
                  <div className="pm-tx" key={o.id}>
                    <div>
                      <b>{kobo(o.amount_kobo)}</b>
                      <small>{dayTime(o.paid_at || o.created_at)}</small>
                    </div>
                    <span className={`pm-status ${o.status === "paid" ? "ok" : STATUS_TONE[status]}`}>
                      {o.status === "paid" ? "Paid" : STATUS_LABEL[status]}
                    </span>
                  </div>
                );
              })
            )}
          </>
        )}

        {sub === "receipts" && !receipt && (
          <>
            <h3>Receipts</h3>
            {paid.length === 0 ? (
              <p className="bt-note">You'll find a receipt here for every boost you pay for.</p>
            ) : (
              paid.map((o) => (
                <button className="pm-rowbtn" key={o.id} onClick={() => setReceipt(o)}>
                  <span><b>{kobo(o.amount_kobo)}</b><small>{dayTime(o.paid_at)}</small></span>
                  <i className="ti ti-chevron-right"></i>
                </button>
              ))
            )}
          </>
        )}

        {sub === "receipts" && receipt && (
          <>
            <h3>Receipt</h3>
            <div className="bt-line"><span>Item</span><b>Campusly boost</b></div>
            <div className="bt-line"><span>Boosting</span><b>{receipt.product_id === "boost_profile" ? "Your profile" : `${receipt.post_ids ? receipt.post_ids.length : 1} post${receipt.post_ids?.length === 1 ? "" : "s"}`}</b></div>
            <div className="bt-line"><span>Lasts</span><b>{lasts(receipt.hours)}</b></div>
            <div className="bt-line"><span>Boost price</span><b>{kobo(receipt.amount_kobo)}</b></div>
            <div className="bt-line"><span>Paid</span><b>{dayTime(receipt.paid_at)}</b></div>
            <small className="bt-ref">Reference: {receipt.reference}</small>
            <p className="bt-note">Paystack may add a small processing fee on its payment page. Your card or bank statement shows the exact amount.</p>
            <button
              className="bt-ghost"
              onClick={() =>
                copy(
                  `Campusly boost receipt\nAmount: ${kobo(receipt.amount_kobo)}\nPaid: ${dayTime(receipt.paid_at)}\nReference: ${receipt.reference}`
                )
              }
            >
              Copy receipt
            </button>
          </>
        )}

        {sub === "how" && (
          <>
            <h3>How boosting works</h3>
            <ul className="pm-how">
              <li>A boosted post is shown at the top of the Posts feed. Nobody sees a "Boosted" label.</li>
              <li>You choose the budget for each post, from {naira(500)} with no maximum. The more you spend each hour, the more often your post comes first.</li>
              <li>Pick how long it runs: 12 hours up to 7 days. It starts as soon as your payment is confirmed.</li>
              <li>You can boost several posts in one payment. Each one gets the budget you set.</li>
              <li>A boost starts right away once your payment is confirmed, even if that post is already boosted. Boosts on the same post add up.</li>
              <li>You pay on Paystack's secure page. Campusly never sees or keeps your card details.</li>
              <li>A boost can't be cancelled or refunded once it has started.</li>
            </ul>
          </>
        )}
      </div>
    );
  }

  return (
    <>
      {error && !loading && (
        <div className="in-card">
          <p className="bt-note">{error} <a href="/promote" onClick={(e) => { e.preventDefault(); load(); }}>Try again</a></p>
        </div>
      )}
      <div className="in-card">
        <h3>Your account</h3>
        <button className="pm-rowbtn" onClick={() => setSub("transactions")}>
          <span><b><i className="ti ti-wallet"></i> Payments</b><small>Total spent on boosts</small></span>
          <span className="pm-right">{loading ? "..." : kobo(total)} <i className="ti ti-chevron-right"></i></span>
        </button>
        <div className="bt-line"><span>Running boosts</span><b>{loading ? "..." : active}</b></div>
      </div>

      <div className="in-card">
        <h3>Academy</h3>
        <button className="pm-rowbtn" onClick={() => setSub("how")}>
          <span><b><i className="ti ti-school"></i> How boosting works</b><small>Tips and answers</small></span>
          <i className="ti ti-chevron-right"></i>
        </button>
      </div>

      <div className="in-card">
        <h3>Other functions</h3>
        <button className="pm-rowbtn" onClick={() => setSub("transactions")}>
          <span><b><i className="ti ti-arrows-exchange"></i> Transactions</b></span><i className="ti ti-chevron-right"></i>
        </button>
        <button className="pm-rowbtn" onClick={() => setSub("receipts")}>
          <span><b><i className="ti ti-receipt"></i> Receipts</b></span><i className="ti ti-chevron-right"></i>
        </button>
        <a className="pm-rowbtn" href={`mailto:${SUPPORT_EMAIL}?subject=Campusly%20boost%20help`}>
          <span><b><i className="ti ti-help-circle"></i> Help and support</b><small>{SUPPORT_EMAIL}</small></span><i className="ti ti-chevron-right"></i>
        </a>
        <button className="pm-rowbtn" onClick={() => navigate("/terms")}>
          <span><b><i className="ti ti-file-text"></i> Terms</b></span><i className="ti ti-chevron-right"></i>
        </button>
      </div>
    </>
  );
}