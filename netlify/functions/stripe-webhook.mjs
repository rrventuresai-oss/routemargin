import crypto from "node:crypto";
import { getDatabase } from "@netlify/database";
import { jsonResponse } from "./_auth.mjs";

function verifyStripeSignature(rawBody, sigHeader, secret) {
  if (!sigHeader || !secret) return false;
  const parts = {};
  for (const item of sigHeader.split(",")) {
    const [k, v] = item.split("=");
    if (k && v) {
      if (!parts[k]) parts[k] = [];
      parts[k].push(v);
    }
  }
  const timestamp = parts.t?.[0];
  const signatures = parts.v1 || [];
  if (!timestamp || !signatures.length) return false;

  // Reject webhooks older than 5 minutes to prevent replay attacks
  const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  if (Number.isNaN(ageSeconds) || ageSeconds > 300) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex");

  return signatures.some(sig => {
    try {
      const a = Buffer.from(sig, "hex");
      const b = Buffer.from(expected, "hex");
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch {
      return false;
    }
  });
}

export default async (request) => {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    console.error("Missing STRIPE_WEBHOOK_SECRET");
    return jsonResponse({ error: "Webhook not configured" }, 503);
  }

  const rawBody = await request.text();
  const sigHeader = request.headers.get("stripe-signature");

  if (!verifyStripeSignature(rawBody, sigHeader, secret)) {
    return jsonResponse({ error: "Invalid Stripe signature" }, 400);
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "Invalid JSON payload" }, 400);
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data?.object || {};
    const paidEmail = String(session.customer_details?.email || session.customer_email || "").trim().toLowerCase();
    const clientRefId = session.client_reference_id ? String(session.client_reference_id).trim() : null;
    const sessionId = String(session.id || "");
    const customerId = session.customer ? String(session.customer) : null;
    const amountTotal = typeof session.amount_total === "number" ? session.amount_total : null;

    const db = getDatabase();
    try {
      if (paidEmail && sessionId) {
        await db.sql`
          INSERT INTO stripe_purchases (email, stripe_session_id, stripe_customer_id, amount_total)
          VALUES (${paidEmail}, ${sessionId}, ${customerId}, ${amountTotal})
          ON CONFLICT (stripe_session_id) DO NOTHING
        `;
      }

      if (clientRefId) {
        await db.sql`
          UPDATE users
          SET is_pro = TRUE, updated_at = NOW()
          WHERE id = ${clientRefId}::uuid
        `;
      }

      if (paidEmail) {
        await db.sql`
          UPDATE users
          SET is_pro = TRUE, updated_at = NOW()
          WHERE LOWER(email) = ${paidEmail}
        `;
      }
    } catch (err) {
      console.error("stripe-webhook DB error:", err);
      return jsonResponse({ error: "Database error" }, 500);
    }
  }

  return jsonResponse({ received: true }, 200);
};
