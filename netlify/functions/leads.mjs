import { getDatabase } from "@netlify/database";
import { jsonResponse } from "./_auth.mjs";

export default async (request) => {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const body = await request.json().catch(() => ({}));
    const email = String(body.email || "").trim().toLowerCase();
    const niche = String(body.niche || "Other").trim().slice(0, 80);

    if (!email || !email.includes("@")) {
      return jsonResponse({ error: "Valid email is required." }, 400);
    }

    const db = getDatabase();
    await db.sql`
      INSERT INTO leads (email, niche)
      VALUES (${email}, ${niche})
    `;

    return jsonResponse({ ok: true }, 201);
  } catch (err) {
    console.error("leads error:", err);
    return jsonResponse({ error: "Could not save lead." }, 500);
  }
};
