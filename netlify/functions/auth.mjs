import { getDatabase } from "@netlify/database";
import {
  hashPassword,
  verifyPassword,
  createSessionCookie,
  clearSessionCookie,
  getSessionUser,
  jsonResponse
} from "./_auth.mjs";

const UNLOCK_TOKEN = process.env.PRO_UNLOCK_TOKEN || "rm_pro_8f3k9x2p";

export default async (request) => {
  const db = getDatabase();

  try {
    if (request.method === "GET") {
      const session = getSessionUser(request);
      if (!session) return jsonResponse({ authenticated: false, user: null });

      const rows = await db.sql`
        SELECT id, email, is_pro, created_at
        FROM users
        WHERE id = ${session.id}
        LIMIT 1
      `;
      if (!rows.length) {
        return jsonResponse({ authenticated: false, user: null }, 200, { "Set-Cookie": clearSessionCookie() });
      }
      return jsonResponse({ authenticated: true, user: rows[0] });
    }

    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    const body = await request.json().catch(() => ({}));
    const action = body.action;

    if (action === "logout") {
      return jsonResponse({ ok: true }, 200, { "Set-Cookie": clearSessionCookie() });
    }

    if (action === "claim-pro") {
      const session = getSessionUser(request);
      if (!session) return jsonResponse({ error: "Sign in first to unlock Pro." }, 401);
      if (String(body.token || "").trim() !== UNLOCK_TOKEN) {
        return jsonResponse({ error: "Invalid unlock token." }, 400);
      }
      const updated = await db.sql`
        UPDATE users
        SET is_pro = TRUE, updated_at = NOW()
        WHERE id = ${session.id}
        RETURNING id, email, is_pro, created_at
      `;
      return jsonResponse({ authenticated: true, user: updated[0] });
    }

    if (action === "signup") {
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const hasValidUnlock = String(body.unlockToken || "").trim() === UNLOCK_TOKEN;
      if (!email || !email.includes("@")) return jsonResponse({ error: "Valid email is required." }, 400);
      if (password.length < 8) return jsonResponse({ error: "Password must be at least 8 characters." }, 400);

      const existing = await db.sql`SELECT id FROM users WHERE email = ${email} LIMIT 1`;
      if (existing.length) return jsonResponse({ error: "An account with that email already exists." }, 409);

      const paidRows = await db.sql`
        SELECT id FROM stripe_purchases WHERE LOWER(email) = ${email} LIMIT 1
      `;
      const isPro = hasValidUnlock || paidRows.length > 0;

      const passwordHash = await hashPassword(password);
      const inserted = await db.sql`
        INSERT INTO users (email, password_hash, is_pro)
        VALUES (${email}, ${passwordHash}, ${isPro})
        RETURNING id, email, is_pro, created_at
      `;
      const user = inserted[0];
      await db.sql`INSERT INTO user_states (user_id) VALUES (${user.id}) ON CONFLICT DO NOTHING`;

      return jsonResponse({ authenticated: true, user }, 201, {
        "Set-Cookie": createSessionCookie(user)
      });
    }

    if (action === "login") {
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const hasValidUnlock = String(body.unlockToken || "").trim() === UNLOCK_TOKEN;
      if (!email || !password) return jsonResponse({ error: "Email and password are required." }, 400);

      const rows = await db.sql`
        SELECT id, email, password_hash, is_pro, created_at
        FROM users
        WHERE email = ${email}
        LIMIT 1
      `;
      if (!rows.length) return jsonResponse({ error: "Invalid email or password." }, 401);

      const user = rows[0];
      const valid = await verifyPassword(password, user.password_hash);
      if (!valid) return jsonResponse({ error: "Invalid email or password." }, 401);

      let isPro = user.is_pro;
      if (!isPro) {
        const paidRows = await db.sql`
          SELECT id FROM stripe_purchases WHERE LOWER(email) = ${email} LIMIT 1
        `;
        if (hasValidUnlock || paidRows.length > 0) {
          await db.sql`UPDATE users SET is_pro = TRUE, updated_at = NOW() WHERE id = ${user.id}`;
          isPro = true;
        }
      }

      const safeUser = { id: user.id, email: user.email, is_pro: isPro, created_at: user.created_at };
      return jsonResponse({ authenticated: true, user: safeUser }, 200, {
        "Set-Cookie": createSessionCookie(safeUser)
      });
    }

    return jsonResponse({ error: "Unknown action" }, 400);
  } catch (err) {
    console.error("auth error:", err);
    return jsonResponse({ error: "Authentication service error." }, 500);
  }
};
