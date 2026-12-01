import { getDatabase } from "@netlify/database";
import { getSessionUser, jsonResponse } from "./_auth.mjs";

export default async (request) => {
  const session = getSessionUser(request);
  if (!session) {
    return jsonResponse({ error: "Unauthorized. Please sign in." }, 401);
  }

  const db = getDatabase();

  try {
    if (request.method === "GET") {
      const rows = await db.sql`
        SELECT calc_inputs, quote_inputs, scenarios, playbook_tasks, updated_at
        FROM user_states
        WHERE user_id = ${session.id}
        LIMIT 1
      `;
      if (!rows.length) {
        return jsonResponse({
          calc_inputs: {},
          quote_inputs: {},
          scenarios: [],
          playbook_tasks: {}
        });
      }
      return jsonResponse(rows[0]);
    }

    if (request.method === "PUT") {
      const body = await request.json().catch(() => ({}));
      const calcInputs = JSON.stringify(body.calc_inputs || {});
      const quoteInputs = JSON.stringify(body.quote_inputs || {});
      const scenarios = JSON.stringify(Array.isArray(body.scenarios) ? body.scenarios.slice(0, 20) : []);
      const playbookTasks = JSON.stringify(body.playbook_tasks || {});

      await db.sql`
        INSERT INTO user_states (user_id, calc_inputs, quote_inputs, scenarios, playbook_tasks, updated_at)
        VALUES (${session.id}, ${calcInputs}::jsonb, ${quoteInputs}::jsonb, ${scenarios}::jsonb, ${playbookTasks}::jsonb, NOW())
        ON CONFLICT (user_id) DO UPDATE SET
          calc_inputs = EXCLUDED.calc_inputs,
          quote_inputs = EXCLUDED.quote_inputs,
          scenarios = EXCLUDED.scenarios,
          playbook_tasks = EXCLUDED.playbook_tasks,
          updated_at = NOW()
      `;
      return jsonResponse({ ok: true, saved_at: new Date().toISOString() });
    }

    return jsonResponse({ error: "Method not allowed" }, 405);
  } catch (err) {
    console.error("state error:", err);
    return jsonResponse({ error: "Could not sync user data." }, 500);
  }
};
