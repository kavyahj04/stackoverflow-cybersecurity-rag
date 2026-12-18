-- What people ask and what they were shown, when they leave the page, come back or close it,
-- and how long they look at each part of the page.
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
    event        TEXT NOT NULL CHECK (event IN ('left', 'returned', 'closed')),  -- closed: tab closed or reloaded
    how          TEXT NOT NULL CHECK (how IN ('tab', 'window')),  -- tab hidden, or another window in front
    away_seconds REAL                          -- on 'returned': how long they were gone
);

-- The first version of this table did not allow 'closed'. Replace its rule (does nothing new on later starts).
ALTER TABLE usage_tab_events DROP CONSTRAINT IF EXISTS usage_tab_events_event_check;
ALTER TABLE usage_tab_events ADD CONSTRAINT usage_tab_events_event_check
    CHECK (event IN ('left', 'returned', 'closed'));

CREATE TABLE IF NOT EXISTS usage_section_views (
    id           BIGSERIAL PRIMARY KEY,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),   -- when they moved on from the section
    visitor_id   TEXT NOT NULL,
    request_id   TEXT,                         -- the result on screen, if any
    section      TEXT NOT NULL,                -- ask, answer, sources, details, results, footer
    seconds      REAL NOT NULL                 -- how long it was the part being read, page in front
);

CREATE INDEX IF NOT EXISTS usage_section_views_visitor_idx ON usage_section_views (visitor_id, created_at);
CREATE INDEX IF NOT EXISTS usage_section_views_request_idx ON usage_section_views (request_id);
CREATE INDEX IF NOT EXISTS usage_questions_visitor_idx ON usage_questions (visitor_id, created_at);
CREATE INDEX IF NOT EXISTS usage_questions_request_idx ON usage_questions (request_id);
CREATE INDEX IF NOT EXISTS usage_tab_events_visitor_idx ON usage_tab_events (visitor_id, created_at);

-- Supabase publishes tables in "public" through its own web API. Row level security with no
-- policy closes that door; the API's own database user (the table owner) is not affected.
ALTER TABLE usage_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_tab_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_section_views ENABLE ROW LEVEL SECURITY;
