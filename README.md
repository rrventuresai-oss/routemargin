# RouteMargin — Full-Stack Netlify + Postgres App

## What's Included
- `public/index.html` — RouteMargin web app with Account Sign-In, Pro License Key Activation, and automatic Cloud Sync (falls back to `localStorage` when signed out).
- `netlify/database/migrations/20261130205000_init_routemargin.sql` — Auto-applied Postgres schema (`users`, `user_states`, `leads`) with strict `user_id` isolation.
- `netlify/functions/auth.mjs` — Sign up, login, logout, session check (`HttpOnly` JWT cookie), and server-side Payhip license key verification.
- `netlify/functions/state.mjs` — Authenticated `GET`/`PUT` sync strictly scoped by `WHERE user_id = ${session.id}`.
- `netlify/functions/leads.mjs` — Persists Pro modal leads directly into Postgres.

## 3-Step Deploy Guide
1. **Connect to Netlify**: In Netlify, click **Add new site → Import an existing project**, select `rrventuresai-oss/routemargin`, and deploy. Because `@netlify/database` is in `package.json` and the migration is in `netlify/database/migrations/`, Netlify automatically provisions your managed Postgres database and applies the schema.
2. **Add Environment Variables** (Site configuration → Environment variables):
   - `JWT_SECRET`: Any random 32+ character string (used to sign `HttpOnly` login cookies).
   - `PAYHIP_PRODUCT_SECRET_KEY`: Your Payhip product secret key for RouteMargin Pro (`prod_sk_kEXy5_...`).
3. **Make Site Public**: Under **Site configuration → Access & security**, switch visibility from **Private** to **Public** so visitors don't hit a Netlify login screen.
