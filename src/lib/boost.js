import { supabase } from "./supabase.js";

// The limits shown on screen. The server and the database check them again, so these only guide the person.
export const AMOUNT_MIN = 500;
// There is no maximum amount. The slider is only a quick way to pick; a bigger amount can be typed.
export const SLIDER_MAX = 20000;
// The one technical limit: a single payment has to fit the database's number size (N20,000,000 in all).
export const TOTAL_CEILING = 20000000;
export const unitCeiling = (count) => Math.floor(TOTAL_CEILING / Math.max(1, count) / 100) * 100;
export const AMOUNT_STEP = 100;
export const MAX_POSTS = 10;
export const DURATIONS = [
  { hours: 12, label: "12 hours" },
  { hours: 24, label: "1 day" },
  { hours: 48, label: "2 days" },
  { hours: 72, label: "3 days" },
  { hours: 168, label: "7 days" },
];

export const naira = (n) => "\u20A6" + Math.round(Number(n) || 0).toLocaleString("en-NG");

const CHECKOUT = "https://checkout.paystack.com/";
const REF = /^cmp_[a-f0-9]{32}$/;
export const isReference = (s) => typeof s === "string" && REF.test(s);

// Talks to our own payment server. The login token says who is asking; nothing else identifies the person.
async function api(path, body) {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) return { error: "Please log in again.", status: 401 };
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { error: typeof json.error === "string" ? json.error : "Something went wrong. Please try again.", status: res.status };
    }
    return json;
  } catch {
    return { error: "No connection. Please try again." };
  }
}

// Starts a payment for boosting posts (or, with product "boost_profile", your profile).
// Returns { url } (Paystack's payment page) or { error }.
export async function startBoostPayment({ product = "boost_post", posts, amount, hours }) {
  const body = product === "boost_profile" ? { product, amount, hours } : { product: "boost_post", posts, amount, hours };
  const res = await api("/api/pay-start", body);
  if (res.error) return res;
  if (typeof res.url !== "string" || !res.url.startsWith(CHECKOUT)) {
    return { error: "We couldn't open the payment page. Please try again." };
  }
  return { url: res.url, reference: res.reference };
}

// After paying: asks the server to confirm. Returns { status } (paid | pending | failed | paid_no_target) or { error }.
export async function checkBoostPayment(reference) {
  if (!isReference(reference)) return { error: "bad", status: 400 };
  return api("/api/pay-verify", { reference });
}