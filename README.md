# LinkedIn Competitor Analyzer

A self-hosted tool for tracking engagement on competitor LinkedIn posts, identifying your Ideal Customer Profile (ICP) from that engagement, and exporting leads — all powered by Apify for scraping and Claude (Anthropic) for AI qualification.

**Stack:** React 19 · Vite · Tailwind CSS · Supabase (Auth, Postgres, Edge Functions) · Apify · Anthropic Claude

---

## Features

- **Competitor tracking** — Add LinkedIn profiles or company pages, scrape their recent posts, and choose which ones to monitor
- **Engagement sync** — Pull reactions and comments from tracked posts in one click or on a schedule
- **ICP matching** — Define your ideal customer in plain text; Claude classifies every person who engaged as a match or not
- **Enriched profiles** — Optionally scrape full LinkedIn profiles via Apify before running ICP checks for deeper signal; results are cached to avoid re-scraping
- **Scheduled automation** — Set daily/weekly/biweekly schedules for both engagement syncs and ICP checks
- **CSV export** — Download ICP-matched contacts or the full engagement list with ICP status column
- **Multi-user** — Each user has isolated data; Apify and Anthropic keys are encrypted per user and never exposed client-side

---

## Prerequisites

Before starting, make sure you have:

- **Node.js 18+** and **npm**
- A **Supabase** account — [supabase.com](https://supabase.com) (free tier works)
- An **Apify** account — [apify.com](https://apify.com) (free tier: 5 actor runs/month)
- An **Anthropic** account — [console.anthropic.com](https://console.anthropic.com) (pay-per-use, Haiku is very cheap)
- **Supabase CLI** — install with `npm install -g supabase`

---

## 1. Clone the repo

```bash
git clone https://github.com/your-username/linkedin-competitor-analyzer.git
cd linkedin-competitor-analyzer
```

---

## 2. Create a Supabase project

1. Go to [supabase.com](https://supabase.com) and sign in
2. Click **New project**, give it a name, choose a region, set a database password
3. Wait ~1 minute for the project to provision
4. From the project dashboard, go to **Settings → API** and copy:
   - **Project URL** (looks like `https://xxxxxxxxxxxx.supabase.co`)
   - **anon public** key
   - **service_role** key (keep this secret)
5. Also copy your **Project Reference ID** from Settings → General (the short ID in the URL)

---

## 3. Set up the database

Open the **SQL Editor** in your Supabase dashboard (left sidebar → SQL Editor → New query) and run the following SQL in order.

### Tables

```sql
-- User profiles
CREATE TABLE user_profiles (
  id         UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email      TEXT UNIQUE NOT NULL,
  first_name TEXT NOT NULL DEFAULT '',
  last_name  TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Competitor LinkedIn profiles/pages
CREATE TABLE competitors (
  id          BIGSERIAL PRIMARY KEY,
  user_id     UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  url         TEXT NOT NULL,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL DEFAULT 'person',
  initialized BOOLEAN NOT NULL DEFAULT false,
  archived    BOOLEAN DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Posts scraped from competitor profiles
CREATE TABLE tracked_posts (
  id            TEXT PRIMARY KEY,
  user_id       UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  url           TEXT NOT NULL,
  author        TEXT,
  text          TEXT,
  type          TEXT NOT NULL DEFAULT 'text',
  tracked       BOOLEAN NOT NULL DEFAULT true,
  tracked_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  competitor_id BIGINT REFERENCES competitors(id) ON DELETE SET NULL
);

-- Reactions and comments on tracked posts
CREATE TABLE engagements (
  id            BIGSERIAL PRIMARY KEY,
  user_id       UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  post_id       TEXT,
  post_url      TEXT,
  name          TEXT,
  occupation    TEXT,
  action        TEXT,
  reaction_type TEXT,
  comment       TEXT,
  profile_url   TEXT,
  avatar        TEXT,
  kind          TEXT,
  synced_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Encrypted Apify tokens (one per user)
CREATE TABLE user_api_keys (
  user_id         UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  encrypted_token TEXT NOT NULL,
  updated_at      TIMESTAMPTZ DEFAULT now()
);

-- Encrypted Anthropic API keys (one per user)
CREATE TABLE user_anthropic_keys (
  user_id         UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  encrypted_token TEXT NOT NULL,
  updated_at      TIMESTAMPTZ DEFAULT now()
);

-- ICP criteria text per user
CREATE TABLE user_settings (
  user_id      UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  icp_criteria TEXT NOT NULL DEFAULT '',
  updated_at   TIMESTAMPTZ DEFAULT now()
);

-- Engagement sync schedules
CREATE TABLE user_schedules (
  user_id    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  frequency  TEXT NOT NULL DEFAULT 'weekly',
  day_of_week INT NOT NULL DEFAULT 1,
  hour        INT NOT NULL DEFAULT 9,
  enabled     BOOLEAN NOT NULL DEFAULT false,
  last_run    TIMESTAMPTZ,
  updated_at  TIMESTAMPTZ DEFAULT now()
);

-- ICP check schedules
CREATE TABLE user_icp_schedules (
  user_id     UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  enabled     BOOLEAN NOT NULL DEFAULT false,
  frequency   TEXT NOT NULL DEFAULT 'Weekly',
  day_of_week INT NOT NULL DEFAULT 1,
  hour        INT NOT NULL DEFAULT 9,
  mode        TEXT NOT NULL DEFAULT 'surface',
  last_run    TIMESTAMPTZ,
  updated_at  TIMESTAMPTZ DEFAULT now()
);

-- ICP match results (cached per profile + criteria)
CREATE TABLE icp_results (
  id            BIGSERIAL PRIMARY KEY,
  user_id       UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  profile_url   TEXT NOT NULL,
  name          TEXT,
  is_match      BOOLEAN NOT NULL,
  reason        TEXT,
  mode          TEXT NOT NULL,
  criteria_hash TEXT,
  enriched_data JSONB,
  checked_at    TIMESTAMPTZ DEFAULT now(),
  UNIQUE(user_id, profile_url)
);

-- Background ICP job tracking
CREATE TABLE icp_jobs (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  status        TEXT NOT NULL DEFAULT 'running',
  mode          TEXT NOT NULL,
  criteria_hash TEXT NOT NULL,
  total         INT NOT NULL DEFAULT 0,
  done          INT NOT NULL DEFAULT 0,
  error         TEXT,
  created_at    TIMESTAMPTZ DEFAULT now(),
  updated_at    TIMESTAMPTZ DEFAULT now()
);

-- Cached enriched LinkedIn profile data
CREATE TABLE enriched_profiles (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  profile_url   TEXT NOT NULL,
  enriched_data JSONB NOT NULL,
  enriched_at   TIMESTAMPTZ DEFAULT now(),
  UNIQUE(user_id, profile_url)
);
```

### Row Level Security

```sql
-- Enable RLS on all tables
ALTER TABLE user_profiles      ENABLE ROW LEVEL SECURITY;
ALTER TABLE competitors        ENABLE ROW LEVEL SECURITY;
ALTER TABLE tracked_posts      ENABLE ROW LEVEL SECURITY;
ALTER TABLE engagements        ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_api_keys      ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_anthropic_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_settings      ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_schedules     ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_icp_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE icp_results        ENABLE ROW LEVEL SECURITY;
ALTER TABLE icp_jobs           ENABLE ROW LEVEL SECURITY;
ALTER TABLE enriched_profiles  ENABLE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY "email lookup"          ON user_profiles      FOR SELECT USING (true);
CREATE POLICY "own profile write"     ON user_profiles      FOR ALL    USING (auth.uid() = id);
CREATE POLICY "own data"              ON competitors        FOR ALL    USING (auth.uid() = user_id);
CREATE POLICY "own data"              ON tracked_posts      FOR ALL    USING (auth.uid() = user_id);
CREATE POLICY "own data"              ON engagements        FOR ALL    USING (auth.uid() = user_id);
CREATE POLICY "own key only"          ON user_api_keys      FOR ALL    USING (auth.uid() = user_id);
CREATE POLICY "own anthropic key only" ON user_anthropic_keys FOR ALL  USING (auth.uid() = user_id);
CREATE POLICY "own settings"          ON user_settings      FOR ALL    USING (auth.uid() = user_id);
CREATE POLICY "own schedule"          ON user_schedules     FOR ALL    USING (auth.uid() = user_id);
CREATE POLICY "own icp schedule"      ON user_icp_schedules FOR ALL    USING (auth.uid() = user_id);
CREATE POLICY "own icp results"       ON icp_results        FOR ALL    USING (auth.uid() = user_id);
CREATE POLICY "own icp jobs"          ON icp_jobs           FOR ALL    USING (auth.uid() = user_id);
CREATE POLICY "own enriched profiles" ON enriched_profiles  FOR ALL    USING (auth.uid() = user_id);
```

---

## 4. Configure Supabase Auth

1. In your Supabase dashboard go to **Authentication → URL Configuration**
2. Set **Site URL** to `http://localhost:5174` (change to your production URL when deploying)
3. Under **Redirect URLs**, add:
   - `http://localhost:5174/**`
   - Your production URL with `/**` suffix when deploying
4. Go to **Authentication → Email** and ensure **Enable Email Confirmations** is turned **off** (the app uses magic links, not confirmation emails — or leave on if you prefer both)

Magic links are enabled by default in Supabase — no extra configuration needed.

---

## 5. Deploy Edge Functions

The app uses Supabase Edge Functions for all server-side logic (encrypting API keys, proxying Apify calls, running ICP jobs).

### Install and link the Supabase CLI

```bash
npm install -g supabase
supabase login
supabase link --project-ref YOUR_PROJECT_REF_ID
```

### Generate an encryption key

This key encrypts users' Apify and Anthropic tokens at rest. Generate a strong random key and store it safely — losing it means users will need to re-enter their API keys.

```bash
openssl rand -base64 32
# Example output: K7gNU3sdo+OL0wNhqoVWhr3g6s1xYv72ol/pe/Unols=
```

### Set Edge Function secrets

```bash
supabase secrets set ENCRYPTION_KEY="your-generated-key-here"
```

> The `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` secrets are automatically available inside Edge Functions — you don't need to set them manually.

### Deploy all functions

```bash
supabase functions deploy apify-proxy
supabase functions deploy store-api-key
supabase functions deploy run-icp-job
supabase functions deploy schedule-runner
```

Verify deployment:

```bash
supabase functions list
```

All four functions should show status **ACTIVE**.

---

## 6. Configure the frontend

Copy the example environment file and fill in your Supabase credentials:

```bash
cp app/.env.example app/.env
```

Edit `app/.env`:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key
```

Both values come from **Supabase dashboard → Settings → API**.

> Never commit `.env` to source control. It is already in `.gitignore`.

---

## 7. Install dependencies and run

```bash
cd app
npm install
npm run dev
```

The app runs at **http://localhost:5174**.

Open it, enter your email, and sign up. You'll receive a magic link — click it to log in.

---

## 8. Add your API keys in Settings

Once logged in, go to **Settings** and add:

### Apify token

1. Sign up at [apify.com](https://apify.com)
2. Go to [apify.com/account/integrations](https://apify.com/account/integrations)
3. Copy your **Personal API Token**
4. Paste it into Settings → Apify Integration → Save

The free Apify plan includes 5 actor runs per month. Each sync uses 2 runs (reactions + comments). Profile enrichment uses a separate run.

**Apify actors used by this app:**

| Actor | Purpose |
|-------|---------|
| `S6mgSO5lezSZKi0zN` | Scrape reactions from posts |
| `ZI6ykbLlGS3APaPE8` | Scrape comments from posts |
| `A3cAPGpwBEG8RJwse` | Scrape posts from a profile |
| `LpVuK3Zozwuipa5bp` | Full LinkedIn profile enrichment |

These actors must be accessible on your Apify account. They are public actors on the Apify marketplace.

### Anthropic API key

1. Sign up at [console.anthropic.com](https://console.anthropic.com)
2. Go to [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys)
3. Create a new API key
4. Paste it into Settings → Anthropic Integration → Save

ICP checks use `claude-haiku-4-5` — approximately **$0.25 per 1,000 profiles checked**. Enriched checks cost more due to Apify usage.

### ICP Criteria

In Settings → ICP Criteria, describe your ideal customer in plain text. Example:

```
B2B SaaS founders or heads of sales at companies with 10–200 employees.
Actively building outbound pipelines. Prefer US/UK-based.
Signals: talking about GTM, cold email, revenue growth, or AI automation.
```

The more specific, the better the AI matching.

---

## 9. Start tracking

1. **Competitors page** → Add LinkedIn profile URLs (e.g. `https://www.linkedin.com/in/username`) or company pages
2. Select which of their recent posts to track → posts appear in Post Tracking
3. **Post Engagements page** → Click **Sync now** to pull reactions and comments
4. Toggle **ICP Checker** → choose Surface (fast, free) or Enrich & Check (deeper, uses Apify credits) → Run
5. Green **ICP Match** badges appear on qualifying contacts
6. Export matched contacts via **Export CSV → Download ICP list**

---

## Project structure

```
.
├── app/                        # React frontend
│   ├── src/
│   │   ├── pages/
│   │   │   ├── Login.jsx       # Magic link auth
│   │   │   ├── Intelligence.jsx # Competitor management
│   │   │   ├── Posts.jsx       # Engagement tracking + ICP
│   │   │   └── Settings.jsx    # API keys + schedules
│   │   ├── components/
│   │   │   ├── Sidebar.jsx
│   │   │   ├── Header.jsx
│   │   │   └── PostURLFinder.jsx
│   │   ├── contexts/
│   │   │   └── AuthContext.jsx
│   │   ├── services/
│   │   │   └── api.js          # All Supabase + Edge Function calls
│   │   └── lib/
│   │       └── supabase.js     # Supabase client
│   ├── .env                    # Local env vars (not committed)
│   └── package.json
│
├── supabase/
│   └── functions/
│       ├── _shared/
│       │   ├── cors.ts         # CORS headers
│       │   └── encrypt.ts      # AES-256-GCM encrypt/decrypt
│       ├── apify-proxy/        # Proxies all Apify API calls
│       ├── store-api-key/      # Encrypts + stores user API keys
│       ├── run-icp-job/        # Background ICP checking via Claude
│       └── schedule-runner/    # Hourly cron for scheduled syncs
│
├── LICENSE
└── README.md
```

---

## Environment variables reference

### Frontend (`app/.env`)

| Variable | Description |
|----------|-------------|
| `VITE_SUPABASE_URL` | Your Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase anon/public key |

### Edge Functions (set via `supabase secrets set`)

| Variable | Description |
|----------|-------------|
| `ENCRYPTION_KEY` | Random 32+ char key for AES-256-GCM encryption of user tokens |
| `SUPABASE_URL` | Auto-injected by Supabase runtime |
| `SUPABASE_ANON_KEY` | Auto-injected by Supabase runtime |
| `SUPABASE_SERVICE_ROLE_KEY` | Auto-injected by Supabase runtime |

User API keys (Apify, Anthropic) are stored **encrypted in the database** — there are no server-side env vars for them.

---

## Security model

- User Apify and Anthropic tokens are encrypted with AES-256-GCM before storage using `ENCRYPTION_KEY`
- Tokens are decrypted only inside Edge Functions (server-side Deno) — the raw key never reaches the browser
- All database tables use Row Level Security — users can only read/write their own rows
- Supabase Auth handles session management with JWTs; Edge Functions verify the JWT before processing any request

---

## Deploying to production

1. Deploy the frontend to any static host (Vercel, Netlify, Cloudflare Pages):
   ```bash
   cd app && npm run build
   # deploy the dist/ folder
   ```
2. Update **Supabase Auth → URL Configuration** with your production domain
3. Update `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in your host's environment variable settings

Edge Functions are already deployed on Supabase's infrastructure — no extra steps needed for the backend.

---

## License

MIT — see [LICENSE](LICENSE)
