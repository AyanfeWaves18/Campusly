// POST /api/pay-verify  — the person comes back from Paystack; we check their payment and switch the boost on.
// Safe to call any number of times. It only ever looks at the caller's OWN payments.
import { admin, json, userFrom, finishOrder, isRef } from "./_pay.js";

export async function POST(request) {
  const db = admin();
  if (!db || !process.env.PAYSTACK_SECRET_KEY) return json(500, { error: "Payments aren't switched on yet." });

  const user = await userFrom(request, db);
  if (!user) return json(401, { error: "Please log in again." });

  let ref;
  try {
    const raw = await request.text();
    if (raw.length > 1000) return json(413, { error: "That request is too big." });
    ref = JSON.parse(raw)?.reference;
  } catch {
    return json(400, { error: "Something was wrong with that request." });
  }
  if (!isRef(ref)) return json(400, { error: "Something was wrong with that request." });

  // it must be this person's own payment
  const { data: order, error: lookupError } = await db.from("orders").select("status, user_id").eq("reference", ref).maybeSingle();
  if (lookupError) {
    // the lookup itself broke (not "no such payment"): say so honestly and let the page try again
    console.error("pay-verify: order lookup failed", lookupError.code || "");
    return json(500, { error: "Something went wrong. Please try again in a moment." });
  }
  if (!order || order.user_id !== user.id) return json(404, { status: "unknown" });
  if (order.status === "paid") return json(200, { status: "paid" });
  if (order.status === "failed") return json(200, { status: "failed" });

  const result = await finishOrder(db, ref);
  return json(200, { status: result === "unknown" ? "pending" : result });
}