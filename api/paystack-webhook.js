// POST /api/paystack-webhook  — Paystack tells us a payment succeeded, even if the person closed the app.
// Nothing here is trusted: we always ask Paystack directly whether the payment is real (finishOrder),
// so a fake call to this address can never switch a boost on.
import { createHmac, timingSafeEqual } from "node:crypto";
import { admin, finishOrder, isRef } from "./_pay.js";

const ok = () => new Response("ok", { status: 200 });

export async function POST(request) {
  const key = process.env.PAYSTACK_SECRET_KEY;
  const db = admin();
  if (!key || !db) return new Response("not set up", { status: 500 });

  const raw = await request.text();
  if (raw.length > 100000) return new Response("too big", { status: 413 });

  // If Paystack signed it the classic way, the signature must match (this stops junk early).
  const sig = request.headers.get("x-paystack-signature");
  if (sig) {
    const want = createHmac("sha512", key).update(raw).digest("hex");
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(want, "utf8");
    if (a.length !== b.length || !timingSafeEqual(a, b)) return new Response("bad signature", { status: 401 });
  }

  let evt;
  try {
    evt = JSON.parse(raw);
  } catch {
    return new Response("bad request", { status: 400 });
  }

  // only successful charges matter; everything else is acknowledged and ignored
  if (evt?.event !== "charge.success") return ok();
  const ref = evt?.data?.reference;
  if (!isRef(ref)) return ok();

  const result = await finishOrder(db, ref);
  // "pending" = Paystack doesn't show it as paid yet or we couldn't reach it: ask Paystack to try again later
  if (result === "pending") return new Response("try again", { status: 503 });
  return ok();
}