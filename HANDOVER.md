# Handover: Security Q&A Research

This document is for the new owner of the project. It lists every part of the system, where it runs, and what to do to take it over. No passwords or keys are written here.

For how the system works and why each design decision was made, see `PROJECT.md`.

## What the project is

A website that answers security questions from 57,141 Security Stack Exchange threads, with a citation for every claim. It also records how visitors use it, for research.

- Website: https://secqa.vercel.app
- API: https://secqa-api.onrender.com (interactive docs at `/docs`, status at `/api/health`)
- Code: https://github.com/kavyahj04/stackoverflow-cybersecurity-rag

## The five parts

| Part | Service | Owner today | What the new owner does |
|---|---|---|---|
| Code | GitHub | Kavya | Make your own copy of the repository (steps below). Kavya keeps the original |
| Web page | Vercel | Kavya | Create the project in your own Vercel account (steps below) |
| API server | Render | Kavya | Create the service in your own Render account (steps below) |
| Database | Supabase | The lab | Nothing to transfer. Change the database password, since Kavya knows it |
| Language model | OpenAI | Kavya's API key | Create your own API key. Kavya's key will be removed |

The website and the API can be rebuilt from the code in about 30 minutes. Nothing is lost by creating them fresh: all the data lives in the lab's Supabase database.

## Take over the code (GitHub)

1. Sign in to GitHub and open https://github.com/new/import
2. Paste `https://github.com/kavyahj04/stackoverflow-cybersecurity-rag` as the source, choose a name, and start the import.

The copy is fully yours and independent of the original, with the complete history. Use it in the Render and Vercel steps below. (The Fork button on the repository page also works; a fork stays linked to the original.)

## Take over the API (Render)

1. Sign in at https://render.com with GitHub.
2. New > Web Service > choose your copy of the repository.
3. Settings:
   - Language: Docker (the `Dockerfile` in the repository is used)
   - Region: Virginia (the database is in us-east-1)
   - Instance type: Starter, $7 a month, always on. The Free type also works, but it sleeps after 15 minutes without visitors and takes 1 to 3 minutes to wake.
   - Health check path: `/api/health`
4. Environment variables:

| Name | Value |
|---|---|
| `DATABASE_URL` | The Supabase connection string (Supabase > Connect > Session pooler). Ask the person who manages the lab's Supabase project |
| `OPENAI_API_KEY` | Your own key from https://platform.openai.com |
| `CORS_ORIGINS` | The address of the web page, for example `https://secqa.vercel.app`, with no `/` at the end |
| `CLIENT_IP_HEADER` | `True-Client-IP` |
| `ASK_PER_MINUTE` | `10` (answers per visitor per minute) |
| `ASK_PER_DAY` | `300` (answers per day for everyone together; this caps the OpenAI cost) |

5. Deploy. The log should end with `ready in ...: 57141 threads searchable`.

If the log shows `EADDRNOTALLOWED`, the database is refusing the server's address. Supabase > Database > Settings > Network Restrictions must include Render's outbound addresses. They are listed in Render under the service's Connect > Outbound tab. Today these are `74.220.49.0/24` and `74.220.57.0/24`.

## Take over the web page (Vercel)

1. Sign in at https://vercel.com with GitHub. The free plan is enough.
2. Add New > Project > import your copy of the repository.
3. Root Directory: `frontend`
4. Environment variable: `VITE_API_URL` = the Render address, for example `https://secqa-api.onrender.com`, with no `/` at the end.
5. Deploy, then put the page's address into `CORS_ORIGINS` on Render and redeploy the API.

The name `secqa.vercel.app` belongs to Kavya's Vercel project. Kavya has to delete that project before the name can be used in another account. Until then the new project gets a different address.

## What is stored, and where to see it

Everything is in the Supabase database, in tables whose names start with `usage_`. Open Supabase > Table Editor, or run queries in the SQL Editor.

| Table | One row per |
|---|---|
| `usage_questions` | Question asked, with the answer shown, the sources cited and the time taken |
| `usage_tab_events` | Time the visitor left the page, came back or closed it, with seconds away |
| `usage_section_views` | Stretch of time spent on one part of the page (question box, answer, sources, ...) |
| `usage_actions` | Click, copy, paste, typing burst, right-click, browser shortcut, window resize, print |

Each visitor is identified by a random ID kept in their browser. No names, emails or accounts are collected. Times are in UTC. The README has a sample query.

A web page cannot see what a visitor does in other tabs, other apps or inside the browser's developer tools.

## Costs

| Item | Cost |
|---|---|
| Render Starter | $7 a month (or Free, with sleeping) |
| Vercel | Free |
| OpenAI | Under 1 cent per answer with `gpt-4.1-mini` (about 6,000 tokens in, 450 out); at most 300 answers a day |
| Supabase | Whatever the lab's plan is |

## Open items

1. **Ethics approval.** The site records what visitors type and do. Decide whether this needs IRB approval or a consent step. Today there is only a short notice in the page footer.
2. **Database password.** Change it in Supabase, then update `DATABASE_URL` on Render.
3. **OpenAI budget.** Set a monthly limit on the account that owns the key.
4. **Answer quality check.** `reports/` holds the retrieval and answer evaluations. A hand check of the automatic judge (`reports/judge_check_*.md`) was started and not finished.
5. **Database access for the server.** The server connects with the main database user. A user that can only read the threads and insert into the `usage_` tables would be safer.

## Run it on a laptop

See `README.md`. In short: put `DATABASE_URL` and `OPENAI_API_KEY` in a file named `.env`, build the frontend, and start the server. The laptop's address must be allowed in Supabase's Network Restrictions.
