# Google sign-in with Supabase: setup guide

Verdant signs players in with **Google through Supabase Auth**. The browser talks to Supabase; the FastAPI backend only
verifies the access token Supabase issues. No second login system exists.

Values in `<angle brackets>` are placeholders for **your** project. Nothing here is a real URL or credential.

## 1. How the pieces fit

```
Player ── click "CONTINUE WITH GOOGLE" ──► Verdant (browser)
Verdant ── supabase.auth.signInWithOAuth({provider:"google"}) ──► Supabase  /auth/v1/authorize
Supabase ──► Google (accounts.google.com)  player picks an account and consents
Google ──► Supabase callback   https://<project-ref>.supabase.co/auth/v1/callback        (URL #1)
Supabase ──► Verdant redirect  <VERDANT_URL>/?code=...                                    (URL #3)
Verdant ── supabase-js exchanges the code (PKCE) for a session, stored in the browser
Verdant ── rpc ensure_my_profile ──► Supabase DB   (creates/reads the player's profile)
Verdant ── Authorization: Bearer <access token> ──► FastAPI  /api/me  (verifies the token)
```

### Three different URLs: do not mix them up

| # | Name | Example shape | Configured where | Purpose |
|---|------|---------------|------------------|---------|
| 1 | **Google OAuth callback** (Google "Authorized redirect URI") | `https://<project-ref>.supabase.co/auth/v1/callback` | Google Cloud Console | Where **Google** sends the browser after consent. Always a Supabase URL. |
| 2 | **Supabase project URL** | `https://<project-ref>.supabase.co` | `VITE_SUPABASE_URL`, `SUPABASE_URL` | The API host the app talks to. |
| 3 | **Verdant application redirect URL** | `http://localhost:5173/` (dev), `https://<your-verdant-domain>/` (prod) | Supabase → Authentication → URL Configuration, and optionally `VITE_AUTH_REDIRECT_URL` | Where **Supabase** sends the browser after it has finished with Google. Always a Verdant URL. |

Sign-in uses a full-page redirect (not a popup) because Verdant sends `Cross-Origin-Opener-Policy: same-origin`
(needed for SharedArrayBuffer), which breaks popup-based OAuth windows.

## 2. Google Cloud Console

1. Open <https://console.cloud.google.com/> and create a project (or pick one), e.g. `verdant`.
2. **APIs & Services → OAuth consent screen** (shown as *Google Auth Platform → Branding / Audience* in newer consoles).
   - User type: **External** (anyone with a Google account) unless all players are in one Google Workspace.
   - App name, support email, developer contact email.
   - Scopes: the default **`openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`** are all Verdant needs.
     These are non-sensitive scopes, so no Google verification review is required.
   - Publishing status: **Testing** limits sign-in to test users you list (fine for a closed beta). Switch to
     **In production** before inviting the public.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**.
   - Application type: **Web application**.
   - **Authorized redirect URIs**: add the Supabase callback (URL #1):
     `https://<project-ref>.supabase.co/auth/v1/callback`
   - *Authorized JavaScript origins* are not needed for this redirect flow.
4. Copy the **Client ID** and **Client secret**. The secret goes **only** into Supabase (next section), never into the repo or a `VITE_*` variable.

## 3. Supabase dashboard

1. **Authentication → Sign In / Providers → Google**: enable it, paste the **Client ID** and **Client secret**, save.
   The dashboard shows the *Callback URL for OAuth* there; it is the same URL #1 you gave Google.
2. **Authentication → URL Configuration**:
   - **Site URL**: the production Verdant URL, e.g. `https://<your-verdant-domain>`.
   - **Redirect URLs** (allow-list; `redirectTo` must match one of these or Supabase falls back to the Site URL):
     - `http://localhost:5173/**` for `pnpm dev`
     - `http://localhost:4173/**` for `pnpm preview` (optional)
     - `https://<your-verdant-domain>/**` for production
     - Testing from another device on the LAN: add its exact origin, e.g. `http://<LAN-IP>:5173/**`. Note that Google only
       allows Supabase's HTTPS callback; the LAN origin only needs to be in *this* list.
3. **Database**: open the **SQL Editor**, paste `supabase/migrations/20261219000000_profiles.sql`, and run it.
   (Or use the Supabase CLI: `supabase link --project-ref <project-ref>` then `supabase db push`.) It is safe to run twice.
4. **API keys**: *Project Settings → API Keys*: copy the **publishable key** (`sb_publishable_...`, or the legacy `anon` key)
   for the frontend. Do **not** use the `service_role`/secret key anywhere in Verdant.
5. **JWT signing**: *Project Settings → JWT Keys*. New projects use asymmetric signing keys (ES256); the backend verifies
   them with the public JWKS and needs no secret. Only a **legacy** project that still shows a "JWT secret" (HS256)
   needs `SUPABASE_JWT_SECRET` (see below).

## 4. Environment variables

Frontend: copy `apps/web/.env.example` to `apps/web/.env.local` (git-ignored):

| Variable | Required | Notes |
|----------|----------|-------|
| `VITE_SUPABASE_URL` | yes | Project URL (URL #2). |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | yes | Public by design. Never the service-role key. |
| `VITE_AUTH_REDIRECT_URL` | no | Defaults to `<current origin>/`. Must be in the Supabase redirect allow-list. |
| `VITE_API_BASE_URL` | no | Backend base URL when the page is not served by FastAPI (e.g. `http://127.0.0.1:8000` with `pnpm dev`). |

Vite reads these **at build time**: restart `pnpm dev` or rebuild after changing them. Without the first two, the login
button shows **SIGN-IN UNAVAILABLE**; nothing is simulated.

Backend: copy `backend/.env.example` to `backend/.env`:

| Variable | Required | Notes |
|----------|----------|-------|
| `SUPABASE_URL` | yes | Same project URL. Used for the token issuer (`<url>/auth/v1`) and the JWKS (`<url>/auth/v1/.well-known/jwks.json`). Without it, protected endpoints return **503** (fail closed) and public ones keep working. |
| `SUPABASE_JWT_SECRET` | legacy only | HS256 shared secret. Leave empty for asymmetric projects. Backend-only secret. |
| `SUPABASE_JWT_AUDIENCE` | no | Defaults to `authenticated`. |
| `CORS_ORIGINS` | yes in dev | Must list the exact frontend origin, e.g. `http://localhost:5173` (the `Authorization` header is already allowed). |

## 5. What is implemented

- **Login button** (existing interface): states `CHECKING SESSION…` → `CONTINUE WITH GOOGLE` → `REDIRECTING…` →
  `ENTER GAME`. After returning from Google the player enters automatically; after a plain reload with a stored session they
  see *Signed in as …* and press `ENTER GAME`. Duplicate clicks are ignored. Cancelling at Google, or any OAuth error, shows a message and re-enables the button.
- **Logout**: *Not you? Sign out* on the login screen and the sign-out button in the in-game toolbar.
- **Session**: persisted by supabase-js (PKCE flow), restored on reload, refreshed automatically. If the session cannot be
  refreshed while playing, the page returns to the login screen.
- **Profiles**: `public.profiles` (id → `auth.users.id`, display_name, email, avatar_url, created_at, updated_at), created by a
  database trigger and by the `ensure_my_profile()` function (called after login). Row Level Security: a player can read
  and update only their own row, and only `display_name` / `avatar_url`.
- **Backend**: `GET /api/health` is public. `GET /api/me` requires `Authorization: Bearer <token>`; the user id comes from
  the verified `sub` claim. Use the `CurrentUser` dependency (`backend/app/auth.py`) on any future protected endpoint, and
  `apiFetch()` (`apps/web/src/auth/api.ts`) from the frontend.

## 6. Verifying your setup

1. `pnpm dev`, open `http://localhost:5173/`, click **CONTINUE WITH GOOGLE**, pick an account.
2. You return to Verdant and enter the game. In Supabase → *Table Editor → profiles* there is exactly one row for you
   (sign in again: still one row).
3. With the dev server running, in the browser console: `JSON.parse(localStorage[Object.keys(localStorage).find(k => k.endsWith("auth-token"))]).access_token`,
   then `curl -H "Authorization: Bearer <token>" http://127.0.0.1:8000/api/me` returns your id and email;
   without the header it returns `401`.

Common errors:

- `redirect_uri_mismatch` (a Google error page): URL #1 is missing or differs in Google's *Authorized redirect URIs*.
- Back on Verdant with the Site URL instead of your dev URL: URL #3 is not in Supabase's *Redirect URLs* allow-list.
- `Unsupported provider` / `provider is not enabled`: Google is not enabled in Supabase.
- `Could not load your player profile`: the SQL migration has not been run.
- `Access blocked: ... has not completed the Google verification process`: the consent screen is in *Testing* and your account is not a listed test user.

## 7. Tests that ship with the code

- `pnpm test` (frontend): auth store, OAuth-error parsing, login-button states.
- `python -m pytest backend/tests`: token verification (valid, expired, wrong audience/issuer, `alg:none`, algorithm confusion,
  tampered, anon key, key rotation against a local JWKS server, fail-closed when unconfigured).
- `supabase/tests/run-local.sh`: runs the migration (twice) and the RLS tests on a throwaway local PostgreSQL
  (no Supabase account needed; it uses `supabase/tests/stub_supabase.sql` to imitate the `auth` schema).
  Against a real Supabase project, run `supabase/tests/profiles_rls.test.sql` only on a throwaway branch/local stack, never on production data.
