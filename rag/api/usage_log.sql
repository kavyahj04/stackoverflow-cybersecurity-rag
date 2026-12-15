-- What people ask and what they were shown, plus when they leave the page and come back.
-- The API runs this file each time it starts (safe to run again), then only ever INSERTs.

CREATE TABLE IF NOT EXISTS usage_questions (
    id                 BIGSERIAL PRIMARY KEY,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    request_id         TEXT NOT NULL,          -- same id as in the server log and the X-Request-ID header
    visitor_id         TEXT,                   -- random id kept in the browser; no name, no login
    mode               TEXT NOT NULL CHECK (mode IN ('answer', 'search')),
    question           TEXT NOT NULL,
    found              BOOLEAN,                -- answer mode: was anything relevant found
    answer             TEXT,                   -- answer mode: the text shown, with [n] citations
    cited_answer_ids   JSONB,                  -- answer mode: the sources behind [1], [2], ... in that order
    context_answer_ids JSONB,                  -- answer mode: every answer the LLM was given
    thread_ids         JSONB,                  -- the threads search returned, best first
    exact_match        BOOLEAN,
    best_distance      REAL,
    model              TEXT,
    prompt_tokens      INTEGER,
    completion_tokens  INTEGER,
    seconds            REAL
);

CREATE TABLE IF NOT EXISTS usage_tab_events (
    id           BIGSERIAL PRIMARY KEY,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    visitor_id   TEXT NOT NULL,
    request_id   TEXT,                         -- the question on screen at that moment, if any
    event        TEXT NOT NULL CHECK (event IN ('left', 'returned')),
    how          TEXT NOT NULL CHECK (how IN ('tab', 'window')),  -- tab hidden, or another window in front
    away_seconds REAL                          -- on 'returned': how long they were gone
);

CREATE INDEX IF NOT EXISTS usage_questions_visitor_idx ON usage_questions (visitor_id, created_at);
CREATE INDEX IF NOT EXISTS usage_questions_request_idx ON usage_questions (request_id);
CREATE INDEX IF NOT EXISTS usage_tab_events_visitor_idx ON usage_tab_events (visitor_id, created_at);

-- Supabase publishes tables in "public" through its own web API. Row level security with no
-- policy closes that door; the API's own database user (the table owner) is not affected.
ALTER TABLE usage_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_tab_events ENABLE ROW LEVEL SECURITY;
