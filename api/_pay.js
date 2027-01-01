// Shared helpers for the payment functions. The leading underscore keeps this file from becoming a web address.
import { createClient } from "@supabase/supabase-js";

// Where Paystack sends people back to after paying
export const SITE = (process.env.SITE_URL || "https://campusly-psi.vercel.app").replace(/\/+$/, "");

// Every reference we create looks exactly like this (made by the database, never by the phone)
const REF = /^cmp_[a-f0-9]{32}$/;
export const isRef = (s) => typeof s === "string" && REF.test(s);

export const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

// The database client that uses the secret key. It lives only here, on the server.
export function admin() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

// Who is asking? Read from their login token and checked by Supabase, never from the request body.
export async function userFrom(request, db) {
  const m = /^Bearer (.+)$/.exec(request.headers.get("authorization") || "");
  if (!m || m[1].length > 4000) return null;
  const { data, error } = await db.auth.getUser(m[1]);
  if (error || !data?.user?.id) return null;
  return data.user;
}

// Talk to Paystack with the secret key. Gives up after 10 seconds.
export async function paystack(path, init = {}) {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) throw new Error("PAYSTACK_SECRET_KEY is missing");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10000);
  try {
    const res = await fetch("https://api.paystack.co" + path, {
      ...init,
      signal: ctl.signal,
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    });
    const body = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, body };
  } catch {
    return { ok: false, status: 0, body: null };
  } finally {
    clearTimeout(timer);
  }
}

// Ask PAYSTACK (not the phone) whether this payment really went through, then let the database
// count it. The database counts each payment once and only if the amount is exactly right.
// Returns: paid | paid_no_target | failed | pending | unknown
export async function finishOrder(db, reference) {
  if (!isRef(reference)) return "unknown";

  const v = await paystack(`/transaction/verify/${reference}`);
  if (v.status === 404) return "unknown"; // Paystack has never heard of this reference
  const d = v.body?.data;
  if (!v.ok || v.body?.status !== true || !d || d.reference !== reference) return "pending";
  if (d.status === "failed") return "failed";
  if (d.status !== "success") return "pending"; // abandoned or still going
  // "requested_amount" is what WE asked for when we opened the payment page. "amount" can be higher when
  // Paystack adds its own fee on top. We count the payment against what we asked for, and the person
  // must have paid at least that much.
  const asked = Number.isInteger(d.requested_amount) ? d.requested_amount : d.amount;
  if (d.currency !== "NGN" || !Number.isInteger(d.amount) || d.amount < asked) {
    console.error("pay: odd payment details", reference);
    return "failed";
  }

  const { data, error } = await db.rpc("complete_order", { p_reference: reference, p_amount_kobo: asked });
  if (error) {
    console.error("pay: complete_order error", reference);
    return "pending";
  }
  console.log("pay:", reference, data, "paid", d.amount, "asked", asked);

  if (data === "paid" || data === "already" || data === "paid_partial") return "paid";
  if (data === "paid_no_target") return "paid_no_target"; // money arrived but the post/account is gone: refund by hand
  if (data === "amount_mismatch" || data === "failed") return "failed";
  return "unknown";
}