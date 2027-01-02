import { supabase } from "./supabase.js";
import { DURATIONS, naira } from "./boost.js";

// Reads the person's OWN orders and boosts. The database only ever hands back rows that belong to them.
export async function loadPromoteData() {
  const o = await supabase
    .from("orders")
    .select("id, product_id, status, amount_kobo, unit_amount_kobo, hours, post_ids, reference, created_at, paid_at")
    .order("created_at", { ascending: false })
    .limit(50);
  if (o.error) return { error: "We couldn't load your boosts. Please try again." };
  const orders = o.data || [];
  let boosts = [];
  if (orders.length) {
    const b = await supabase
      .from("boosts")
      .select("id, order_id, post_id, starts_at, ends_at, amount_kobo")
      .in("order_id", orders.map((x) => x.id));
    if (b.error) return { error: "We couldn't load your boosts. Please try again." };
    boosts = b.data || [];
  }
  return { orders, boosts };
}

const ms = (d) => new Date(d).getTime();

// pending | unpaid | failed | active | scheduled | completed | no_target
export function orderStatus(order, boosts, now = Date.now()) {
  if (order.status === "failed") return "failed";
  if (order.status !== "paid") return now - ms(order.created_at) > 3600e3 ? "unpaid" : "pending";
  const mine = boosts.filter((b) => b.order_id === order.id);
  if (!mine.length) return "no_target";
  if (mine.some((b) => ms(b.starts_at) <= now && now < ms(b.ends_at))) return "active";
  if (mine.some((b) => ms(b.starts_at) > now)) return "scheduled";
  return "completed";
}

export const STATUS_LABEL = {
  pending: "Pending payment",
  unpaid: "Not paid",
  failed: "Failed",
  active: "Active",
  scheduled: "Scheduled",
  completed: "Completed",
  no_target: "Post removed",
};
export const STATUS_GROUP = {
  pending: "pending",
  active: "active",
  scheduled: "active",
  completed: "completed",
  failed: "failed",
  unpaid: "failed",
  no_target: "failed",
};
export const STATUS_TONE = {
  pending: "wait",
  scheduled: "wait",
  active: "ok",
  completed: "done",
  failed: "bad",
  unpaid: "bad",
  no_target: "bad",
};

export const kobo = (k) => naira((Number(k) || 0) / 100);
export const lasts = (hours) => DURATIONS.find((d) => d.hours === hours)?.label || `${hours} hours`;

export const day = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
export const dayTime = (d) =>
  new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function timeLeft(msLeft) {
  const m = Math.max(0, Math.floor(msLeft / 60000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${mm}m`;
  return `${mm}m`;
}

// One short line about where an order stands
export function statusLine(order, mine, status, now = Date.now()) {
  if (status === "active") {
    const ends = Math.max(...mine.filter((b) => ms(b.starts_at) <= now && now < ms(b.ends_at)).map((b) => ms(b.ends_at)));
    return `Time left: ${timeLeft(ends - now)}`;
  }
  if (status === "scheduled") return `Starts ${dayTime(Math.min(...mine.filter((b) => ms(b.starts_at) > now).map((b) => ms(b.starts_at))))}`;
  if (status === "completed") return `Ended ${day(Math.max(...mine.map((b) => ms(b.ends_at))))}`;
  if (status === "pending") return "Waiting for payment";
  if (status === "no_target") return "Payment received, but the post was removed";
  return "No boost started";
}

// Numbers for the "Results overview" card: the last 28 days, from the person's own paid orders
export function overview(orders, boosts, now = Date.now()) {
  const from = now - 28 * 86400e3;
  const paid = orders.filter((o) => o.status === "paid" && o.paid_at && ms(o.paid_at) >= from);
  const recent = boosts.filter((b) => paid.some((o) => o.id === b.order_id));
  return {
    spent: paid.reduce((t, o) => t + (o.amount_kobo || 0), 0),
    boosts: recent.length,
    active: boosts.filter((b) => ms(b.starts_at) <= now && now < ms(b.ends_at)).length,
    posts: new Set(recent.map((b) => b.post_id).filter(Boolean)).size,
  };
}