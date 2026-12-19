"""Writes what people ask, what they were shown and when they leave the page (tables: usage_log.sql).

Only INSERTs. The API calls these after the response is sent, so a slow or failed
write never delays or breaks an answer.
"""
from pathlib import Path

from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

from rag.generation.answer import Answer


class UsageLog:
    def __init__(self, pool: ConnectionPool):
        self.pool = pool

    def ensure_tables(self) -> None:
        """Create the tables if they are not there yet. Called once when the API starts."""
        with self.pool.connection() as conn:
            conn.execute(Path(__file__).with_name("usage_log.sql").read_text())

    def answer(self, request_id: str, visitor_id: str | None, answer: Answer) -> None:
        r, u = answer.retrieval, answer.usage
        self._question(request_id, visitor_id, "answer", answer.question, answer.found, answer.text,
                       [s.answer_id for s in answer.sources], [s.answer_id for s in answer.context_sources],
                       r.get("threads", []), r.get("exact_match"), r.get("best_distance"),
                       u.get("model"), u.get("prompt_tokens"), u.get("completion_tokens"), u.get("seconds"))

    def search(self, request_id: str, visitor_id: str | None, query: str, hits: list, seconds: float) -> None:
        distances = [h.distance for h in hits if h.distance is not None]
        self._question(request_id, visitor_id, "search", query, None, None, None, None,
                       [h.question_id for h in hits], any(h.source == "exact" for h in hits),
                       min(distances) if distances else None, None, None, None, seconds)

    def tab_event(self, visitor_id: str, request_id: str | None, event: str, how: str,
                  away_seconds: float | None) -> None:
        with self.pool.connection() as conn:
            conn.execute(
                "INSERT INTO usage_tab_events (visitor_id, request_id, event, how, away_seconds) "
                "VALUES (%s, %s, %s, %s, %s)", (visitor_id, request_id, event, how, away_seconds))

    def section_view(self, visitor_id: str, request_id: str | None, section: str, seconds: float) -> None:
        with self.pool.connection() as conn:
            conn.execute(
                "INSERT INTO usage_section_views (visitor_id, request_id, section, seconds) "
                "VALUES (%s, %s, %s, %s)", (visitor_id, request_id, section, seconds))

    def action(self, visitor_id: str, request_id: str | None, action: str, detail: str | None,
               client_time) -> None:
        with self.pool.connection() as conn:
            conn.execute(
                "INSERT INTO usage_actions (visitor_id, request_id, action, detail, client_time) "
                "VALUES (%s, %s, %s, %s, %s)", (visitor_id, request_id, action, detail, client_time))

    def _question(self, request_id, visitor_id, mode, question, found, answer, cited, context, threads,
                  exact_match, best_distance, model, prompt_tokens, completion_tokens, seconds) -> None:
        as_json = lambda ids: None if ids is None else Jsonb(list(ids))
        with self.pool.connection() as conn:
            conn.execute(
                "INSERT INTO usage_questions (request_id, visitor_id, mode, question, found, answer, "
                "cited_answer_ids, context_answer_ids, thread_ids, exact_match, best_distance, model, "
                "prompt_tokens, completion_tokens, seconds) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                (request_id, visitor_id, mode, question, found, answer, as_json(cited), as_json(context),
                 as_json(threads), exact_match, best_distance, model, prompt_tokens, completion_tokens, seconds))
