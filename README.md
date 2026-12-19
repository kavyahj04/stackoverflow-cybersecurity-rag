# Security Q&A Research

Cited answers to security questions, written from 57,141 Security Stack Exchange threads.

## Run it

Needs `rag-dev/.env` with `DATABASE_URL` and `OPENAI_API_KEY`.

**One server (what researchers use):**

```bash
cd frontend && npm install && npm run build && cd ..   # once, and after frontend changes
.venv/bin/uvicorn rag.api.app:app --port 8000
```

Open http://localhost:8000. The API docs are at http://localhost:8000/docs. Startup takes about 10 s, because the keyword index is built in memory.

**While changing the frontend** (the page reloads on save):

```bash
.venv/bin/uvicorn rag.api.app:app --port 8000 --reload   # terminal 1
cd frontend && npm run dev                               # terminal 2: open http://localhost:5173
```

**From the terminal:** `.venv/bin/python -m rag.ask "How do I prevent SQL injection in PHP?"`

## Production

The API runs on Render (Docker), and the page runs on Vercel.

| Piece | File | Settings |
|---|---|---|
| API | `Dockerfile`, `render.yaml` | `DATABASE_URL`, `OPENAI_API_KEY`, `CORS_ORIGINS` (the Vercel address), `CLIENT_IP_HEADER=True-Client-IP`, `ASK_PER_MINUTE`, `ASK_PER_DAY` |
| Page | `frontend/vercel.json` | `VITE_API_URL` (the Render address) |

Build and run the production image locally:
`docker build -t secqa . && docker run --env-file .env -p 8080:8080 -e PORT=8080 secqa`

## What is stored

For the study, the API stores every question and what was shown, what is clicked, copied, pasted and typed, how long each part of the page is viewed, and when a person leaves the page, comes back or closes it. The tables are created when the API starts (`rag/api/usage_log.sql`).

| Table | One row per | Main columns |
|---|---|---|
| `usage_questions` | question asked (answer or search mode) | `visitor_id`, `question`, `answer`, `cited_answer_ids`, `thread_ids`, `seconds`, `created_at` |
| `usage_tab_events` | time the page was left, returned to or closed | `visitor_id`, `request_id` (the result on screen), `event` (`left`, `returned`, `closed`), `how` (`tab` or `window`), `away_seconds` |
| `usage_actions` | click, copy, cut, paste, typing burst, right-click, browser shortcut (developer tools, find, print, ...), window resize, print, page open | `visitor_id`, `request_id`, `action`, `detail`, `client_time` (the person's clock), `created_at` (server) |
| `usage_section_views` | stretch of time spent on one part of the page | `visitor_id`, `request_id`, `section` (`ask`, `answer`, `sources`, `details`, `results`, `footer`), `seconds` |

`visitor_id` is a random ID kept in the browser: no name, no login. A different browser or cleared site data gets a new one. The page footer tells visitors what is stored.

A web page cannot see what happens in other tabs or apps, or inside the browser's developer tools. Those show up only as leaving the page (`usage_tab_events`), a developer-tools shortcut, or a window resize.

```sql
-- One person's questions, with how often and how long they left the page while each was on screen
SELECT q.created_at, q.mode, q.question,
       count(e.id) AS times_left, coalesce(sum(e.away_seconds), 0) AS seconds_away
FROM usage_questions q
LEFT JOIN usage_tab_events e ON e.request_id = q.request_id AND e.event = 'returned'
WHERE q.visitor_id = '...'
GROUP BY q.id ORDER BY q.created_at;
```

## Tests

```bash
.venv/bin/python -m pytest                               # unit + API tests, no database or OpenAI
RUN_DB_TESTS=1 .venv/bin/python -m pytest -m db          # checks against the real database
```

## Layout

| Path | What it does |
|---|---|
| `rag/retrieval/` | dense search (pgvector HNSW), BM25 for exact identifiers, hybrid routing, thread store |
| `rag/context.py` | picks the best answers per thread and fits the token budget |
| `rag/generation/` | prompt, LLM call, citation check, age note |
| `rag/api/` | FastAPI: `/api/ask`, `/api/search`, `/api/events`, `/api/sections`, `/api/actions`, `/api/health`, `/api/info`; stores usage; serves the built frontend |
| `frontend/` | React + Vite page |
| `rag/eval/` | retrieval and answer evaluations; reports in `reports/` |
