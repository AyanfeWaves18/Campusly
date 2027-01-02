// POST /api/pay-start  — a logged-in user asks to buy a boost; we hand back Paystack's payment page address.
// The phone only says WHAT it wants. WHO is read from the login token, and the PRICE is checked
// and fixed by the database.
import { admin, json, userFrom, paystack, SITE } from "./_pay.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRODUCTS = new Set(["boost_post", "boost_profile"]);

// What the database may refuse with, turned into friendly words (nothing else is ever shown)
const WORDS = {
  "bad amount": "That amount isn't allowed. The smallest is \u20A6500, and one payment can be at most \u20A620,000,000.",
  "bad duration": "Please pick one of the listed durations.",
  "not your post": "One of those posts can't be boosted. Please refresh and try again.",
  "too many": "You have too many unfinished payments. Please wait a little and try again.",
  "not allowed": "Your account can't buy a boost right now.",
  "unknown product": "That boost isn't available.",
};

export async function POST(request) {
  const db = admin();
  if (!db || !process.env.PAYSTACK_SECRET_KEY) return json(500, { error: "Payments aren't switched on yet." });

  const user = await userFrom(request, db);
  if (!user) return json(401, { error: "Please log in again." });
  if (!user.email) return json(400, { error: "Your account needs an email address to pay." });

  // read the request: small, valid JSON only
  let b;
  try {
    const raw = await request.text();
    if (raw.length > 5000) return json(413, { error: "That request is too big." });
    b = JSON.parse(raw);
  } catch {
    return json(400, { error: "Something was wrong with that request." });
  }
  if (!b || typeof b !== "object") return json(400, { error: "Something was wrong with that request." });

  // check every field's type and size before it goes anywhere near the database
  if (typeof b.product !== "string" || !PRODUCTS.has(b.product)) return json(400, { error: "That boost isn't available." });
  if (!Number.isInteger(b.amount) || b.amount < 1 || b.amount > 20000000) return json(400, { error: WORDS["bad amount"] });
  if (!Number.isInteger(b.hours) || b.hours < 1 || b.hours > 720) return json(400, { error: WORDS["bad duration"] });
  let posts = null;
  if (b.product === "boost_post") {
    if (!Array.isArray(b.posts) || b.posts.length < 1 || b.posts.length > 10 || !b.posts.every((p) => typeof p === "string" && UUID.test(p))) {
      return json(400, { error: WORDS["not your post"] });
    }
    posts = b.posts;
  }

  // the database sets the price and creates the unpaid order
  const { data: order, error } = await db.rpc("start_order", {
    p_user: user.id,
    p_product: b.product,
    p_posts: posts,
    p_amount_kobo: b.amount * 100, // naira to kobo
    p_hours: b.hours,
  });
  if (error || !order?.reference) {
    const hit = Object.keys(WORDS).find((k) => String(error?.message || "").includes(k));
    return json(hit ? 400 : 500, { error: hit ? WORDS[hit] : "We couldn't start that payment. Please try again." });
  }

  // ask Paystack for the payment page, using the amount and reference the DATABASE gave us
  const init = await paystack("/transaction/initialize", {
    method: "POST",
    body: JSON.stringify({
      email: user.email,
      amount: String(order.amount_kobo),
      currency: "NGN",
      reference: order.reference,
      callback_url: `${SITE}/boost/done`,
      metadata: JSON.stringify({ order_id: order.order_id }),
    }),
  });
  const url = init.body?.data?.authorization_url;
  if (!init.ok || typeof url !== "string" || !url.startsWith("https://checkout.paystack.com/")) {
    console.error("pay: paystack init failed", order.reference);
    return json(502, { error: "We couldn't open the payment page. Please try again." });
  }

  return json(200, { url, reference: order.reference });
}