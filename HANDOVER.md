# Setup guide: Security Q&A Research

How to set up the whole system in your own accounts. It takes about one hour.

The system has four parts: the code (GitHub), the server (Render), the web page (Vercel) and the database (Supabase, already set up). For how it works, see `PROJECT.md`.

## Before you start

| You need | Where to get it |
|---|---|
| Accounts on GitHub, Render and Vercel | https://github.com, https://render.com, https://vercel.com. Sign in to Render and Vercel with GitHub |
| An OpenAI API key | https://platform.openai.com: add credit under Billing, then create a key under API keys. It starts with `sk-` |
| The database address | From the person who manages the Supabase project: Connect, Session pooler, copy the string, and add `?sslmode=require` to the end |

Keep the API key and the database address private. They go only into Render, in part 2.

## Part 1: Copy the code

1. Open https://github.com/new/import
2. Paste `https://github.com/kavyahj04/stackoverflow-cybersecurity-rag` as the source. Leave the username and password empty.
3. Give the repository a name and click "Begin import".

You now have your own copy. Use it in parts 2 and 3.

## Part 2: Create the server (Render)

1. In Render, click "New", then "Web Service", and choose your repository.
2. Fill in the settings:

| Setting | Value |
|---|---|
| Language | Docker |
| Region | Virginia (US East) |
| Root Directory | Leave empty |
| Instance Type | Starter (7 dollars a month, always on) or Free (sleeps when unused) |
| Health Check Path (under Advanced) | `/api/health` |

3. Add the environment variables:

| Name | Value |
|---|---|
| `DATABASE_URL` | The database address |
| `OPENAI_API_KEY` | Your OpenAI key |
| `CLIENT_IP_HEADER` | `True-Client-IP` |
| `ASK_PER_MINUTE` | `10` |
| `ASK_PER_DAY` | `300` |

4. Click "Deploy Web Service" and wait 5 to 10 minutes. In the "Logs" tab, the server is ready when you see `ready in ...: 57141 threads searchable`.
5. Copy the server's address from the top of the page. It ends in `.onrender.com`.

## Part 3: Create the web page (Vercel)

1. In Vercel, click "Add New", then "Project", and import your repository.
2. Set "Root Directory" to `frontend`.
3. Add one environment variable: `VITE_API_URL` = the server's address from part 2, with no `/` at the end.
4. Click "Deploy". Copy the page's address. It ends in `.vercel.app`.

## Part 4: Connect and check

1. In Render, open "Environment" and add `CORS_ORIGINS` = the page's address from part 3, with no `/` at the end. Save and deploy.
2. Open the page. The footer should show "57,141 threads".
3. Ask "How should I store user passwords?". A cited answer should appear in 5 to 15 seconds.
4. In Supabase, open "Table Editor". Your question should be in the `usage_questions` table.

The setup is complete. Every push to the `main` branch of your repository redeploys the server and the page.

## If something goes wrong

| What you see | Fix |
|---|---|
| Render log: `EADDRNOTALLOWED` | The database is refusing the server. In Supabase, Database, Settings, Network Restrictions, add the addresses shown in Render under Connect, Outbound. Then deploy again |
| Render log: `password authentication failed` | The database address is wrong. Correct `DATABASE_URL` |
| Page: "Can't reach the server" | On the Free plan the server may be asleep: open its address with `/api/health` and wait for `ok`. Otherwise check that `CORS_ORIGINS` exactly matches the page's address |
| Page: "no credits left" | Add credit to the OpenAI account |
| Footer shows no thread count | `VITE_API_URL` is wrong. Correct it in Vercel and deploy again |

## Where the data is

Everything visitors do is stored in the Supabase database, in the tables starting with `usage_`: questions and answers, leaving and returning to the page, time on each part of the page, and clicks, copying and pasting. `PROJECT.md` describes each table.
