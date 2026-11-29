// Supabase Edge Function "audit-checkout": ₹99 audit orders with Razorpay Checkout.
//
// POST {action:"create", ...form fields}   → saves the order, creates a Razorpay order, returns what Checkout needs
// POST {action:"verify", order_id, razorpay_order_id, razorpay_payment_id, razorpay_signature}
//                                           → checks Razorpay's signature and marks the order paid
// POST from Razorpay (x-razorpay-signature) → webhook backup: marks the order paid even if the buyer closed the tab
//
// Secrets (Supabase → Edge Functions → Secrets): RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, optional RAZORPAY_WEBHOOK_SECRET.
// Without the key pair the order is still saved and the page shows "we'll send your payment link on WhatsApp".
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const KEY_ID = Deno.env.get("RAZORPAY_KEY_ID") ?? "";
const KEY_SECRET = Deno.env.get("RAZORPAY_KEY_SECRET") ?? "";
const WEBHOOK_SECRET = Deno.env.get("RAZORPAY_WEBHOOK_SECRET") ?? "";
const PRICE_INR = 99;
const AMOUNT_PAISE = PRICE_INR * 100;
const ALLOWED_ORIGINS = [
  "https://postsearchlabs.com",          // main site: the audit order form on the home page
  "https://www.postsearchlabs.com",
  "https://audit.postsearchlabs.com",    // India ads landing page
  "https://buildwithayanc-png.github.io",
  "http://localhost:5178",
  "http://localhost:5179",
];

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

function cors(req: Request) {
  const origin = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(req), "Content-Type": "application/json" },
  });
}

const str = (v: unknown, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);

async function hmacHex(secret: string, message: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function razorpay(path: string, init: RequestInit = {}) {
  return fetch("https://api.razorpay.com/v1" + path, {
    ...init,
    headers: {
      Authorization: "Basic " + btoa(KEY_ID + ":" + KEY_SECRET),
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

async function markPaid(rzpOrderId: string, paymentId: string) {
  const { error } = await db
    .from("audit_orders")
    .update({ status: "paid", razorpay_payment_id: paymentId, paid_at: new Date().toISOString() })
    .eq("razorpay_order_id", rzpOrderId)
    .eq("status", "pending_payment");
  if (error) throw error;
}

async function create(req: Request, b: Record<string, unknown>) {
  const digits = str(b.phone, 20).replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
  const utm = typeof b.utm === "object" && b.utm !== null ? b.utm : {};
  const row = {
    full_name: str(b.full_name, 120),
    email: str(b.email, 254).toLowerCase(),
    phone: "+91" + digits,
    website: str(b.website, 300),
    stage: str(b.stage, 80) || null,
    product: str(b.product, 300) || null,
    page: str(b.page, 300) || null,
    referrer: str(b.referrer, 500) || null,
    utm: JSON.stringify(utm).length <= 1500 ? utm : {},
  };
  if (!row.full_name || !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(row.email) || !/^[6-9]\d{9}$/.test(digits) || row.website.length < 3) {
    return json(req, { ok: false, error: "invalid" }, 400);
  }

  const { data: order, error } = await db.from("audit_orders").insert(row).select("id").single();
  if (error || !order) return json(req, { ok: false, error: "save_failed" }, 500);

  // From here on the order is saved; never report a failure that would make the page save it twice.
  if (!KEY_ID || !KEY_SECRET) return json(req, { ok: true, saved: true, gateway: false });
  try {
    const res = await razorpay("/orders", {
      method: "POST",
      body: JSON.stringify({
        amount: AMOUNT_PAISE,
        currency: "INR",
        receipt: order.id,
        notes: { order_id: order.id, email: row.email, phone: row.phone, website: row.website },
      }),
    });
    const rzp = await res.json();
    if (!res.ok || !rzp.id) throw new Error("razorpay " + res.status + " " + JSON.stringify(rzp?.error ?? {}));
    await db.from("audit_orders").update({ razorpay_order_id: rzp.id }).eq("id", order.id);
    return json(req, {
      ok: true, saved: true, gateway: true,
      key: KEY_ID, order_id: order.id, razorpay_order_id: rzp.id,
      amount: AMOUNT_PAISE, currency: "INR",
    });
  } catch (e) {
    console.error("create order failed", e);
    return json(req, { ok: true, saved: true, gateway: false });
  }
}

async function verify(req: Request, b: Record<string, unknown>) {
  const orderId = str(b.order_id, 64);
  const rzpOrderId = str(b.razorpay_order_id, 64);
  const paymentId = str(b.razorpay_payment_id, 64);
  const signature = str(b.razorpay_signature, 128);
  if (!KEY_SECRET || !orderId || !rzpOrderId || !paymentId || !signature) return json(req, { ok: false, error: "invalid" }, 400);

  const expected = await hmacHex(KEY_SECRET, rzpOrderId + "|" + paymentId);
  if (!sameText(expected, signature)) return json(req, { ok: false, error: "bad_signature" }, 400);

  const { data: order } = await db.from("audit_orders").select("id, status").eq("id", orderId).eq("razorpay_order_id", rzpOrderId).maybeSingle();
  if (!order) return json(req, { ok: false, error: "not_found" }, 404);
  if (order.status !== "pending_payment") return json(req, { ok: true, status: order.status });

  // Capture the payment if the account does not capture automatically, and check the amount.
  try {
    const p = await (await razorpay("/payments/" + paymentId)).json();
    if (p.amount && p.amount !== AMOUNT_PAISE) return json(req, { ok: false, error: "amount_mismatch" }, 400);
    if (p.status === "authorized") {
      await razorpay("/payments/" + paymentId + "/capture", { method: "POST", body: JSON.stringify({ amount: AMOUNT_PAISE, currency: "INR" }) });
    }
  } catch (e) {
    console.error("payment check failed", e);
  }

  await markPaid(rzpOrderId, paymentId);
  return json(req, { ok: true, status: "paid" });
}

async function webhook(req: Request, raw: string, signature: string) {
  if (!WEBHOOK_SECRET) return json(req, { ok: false, error: "webhook_not_configured" }, 400);
  const expected = await hmacHex(WEBHOOK_SECRET, raw);
  if (!sameText(expected, signature)) return json(req, { ok: false, error: "bad_signature" }, 400);
  const evt = JSON.parse(raw);
  const payment = evt?.payload?.payment?.entity;
  if ((evt.event === "payment.captured" || evt.event === "order.paid") && payment?.order_id && payment.amount === AMOUNT_PAISE) {
    await markPaid(payment.order_id, payment.id);
  }
  return json(req, { ok: true });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { ok: false, error: "method" }, 405);
  try {
    const raw = await req.text();
    if (raw.length > 20000) return json(req, { ok: false, error: "too_large" }, 413);
    const rzpSignature = req.headers.get("x-razorpay-signature");
    if (rzpSignature) return await webhook(req, raw, rzpSignature);
    const body = JSON.parse(raw || "{}");
    if (body.company_fax) return json(req, { ok: false, error: "invalid" }, 400);
    if (body.action === "create") return await create(req, body);
    if (body.action === "verify") return await verify(req, body);
    return json(req, { ok: false, error: "unknown_action" }, 400);
  } catch (e) {
    console.error(e);
    return json(req, { ok: false, error: "server" }, 500);
  }
});
