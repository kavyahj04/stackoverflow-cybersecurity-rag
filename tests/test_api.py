"""The API with fake services: no database and no OpenAI, so these run in a second."""
from contextlib import contextmanager

import openai
import psycopg
import pytest
from fastapi.testclient import TestClient

from rag.api.app import DailyCap, RateLimiter, _client_ip, create_app
from rag.generation.answer import NOT_FOUND, RagPipeline
from rag.retrieval.dense import Hit

from helpers import FakeLLM, FakeRetriever, FakeStore, answer, thread

STORE = FakeStore({1: thread(1, [answer(11, score=5, accepted=True, year=2024), answer(12, score=2, year=2012)],
                             title="Preventing SQL injection"),
                   2: thread(2, [answer(21, year=2024)])})


class FakeUsageLog:
    """Remembers what would have been written to the usage tables."""

    def __init__(self):
        self.rows = []

    def answer(self, request_id, visitor_id, answer):
        self.rows.append(("answer", request_id, visitor_id, answer.question, answer.text))

    def search(self, request_id, visitor_id, query, hits, seconds):
        self.rows.append(("search", request_id, visitor_id, query, [h.question_id for h in hits]))

    def tab_event(self, visitor_id, request_id, event, how, away_seconds):
        self.rows.append(("tab", visitor_id, request_id, event, how, away_seconds))

    def section_view(self, visitor_id, request_id, section, seconds):
        self.rows.append(("section", visitor_id, request_id, section, seconds))

    def action(self, visitor_id, request_id, action, detail, client_time):
        self.rows.append(("action", visitor_id, request_id, action, detail, client_time and client_time.isoformat()))


class FakeServices:
    threads = 2

    def __init__(self, hits=None, llm=None):
        self.hits = hits or [Hit(1, 0.30, "dense"), Hit(2, 0.40, "dense")]
        self.llm = llm or FakeLLM("Use prepared statements [1]. Old answers suggested escaping [2][9].")
        self.borrowed = False   # is a database connection out right now
        self.usage_log = FakeUsageLog()

    @contextmanager
    def pipeline(self):
        self.borrowed = True
        try:
            yield RagPipeline(FakeRetriever(self.hits), STORE, client=self.llm)
        finally:
            self.borrowed = False

    def ping(self):
        return True

    def close(self):
        pass


def client_for(services):
    return TestClient(create_app(lambda: services), raise_server_exceptions=False)


def test_ask_returns_cited_answer_with_sources():
    with client_for(FakeServices()) as client:
        body = client.post("/api/ask", json={"question": "  How do I prevent SQL injection?  "}).json()
    assert body["found"] and body["question"] == "How do I prevent SQL injection?"
    assert body["text"] == "Use prepared statements [1]. Old answers suggested escaping [2]."
    assert [s["n"] for s in body["sources"]] == [1, 2] and len(body["context_sources"]) == 3
    first = body["sources"][0]
    assert first["url"] == "https://security.stackexchange.com/a/11" and first["accepted"]
    assert first["thread_url"] == "https://security.stackexchange.com/q/1" and first["text"] == "answer text"
    assert body["citations"]["invalid_removed"] == [9]
    assert body["usage"]["prompt_tokens"] == 100 and body["usage"]["seconds"] is not None


def test_database_connection_is_returned_before_the_llm_call():
    services = FakeServices()
    services.llm.chat.completions.create = lambda **kw: pytest.fail("connection still borrowed") \
        if services.borrowed else FakeLLM()._create(**kw)
    with client_for(services) as client:
        assert client.post("/api/ask", json={"question": "SQL injection?"}).status_code == 200


def test_nothing_relevant_means_no_llm_call():
    services = FakeServices(hits=[Hit(1, 0.9, "dense")])
    with client_for(services) as client:
        body = client.post("/api/ask", json={"question": "best cookie recipe?"}).json()
    assert not body["found"] and body["text"] == NOT_FOUND and services.llm.calls == []


@pytest.mark.parametrize("question", ["", "  a ", "x" * 1001])
def test_bad_questions_rejected_with_a_readable_message(question):
    with client_for(FakeServices()) as client:
        response = client.post("/api/ask", json={"question": question})
    assert response.status_code == 422 and isinstance(response.json()["detail"], str)


def test_search_returns_threads_without_calling_the_llm():
    services = FakeServices(hits=[Hit(2, None, "exact"), Hit(1, 0.3, "dense")])
    with client_for(services) as client:
        threads = client.post("/api/search", json={"query": "CVE-2017-7494"}).json()["threads"]
    assert [(t["question_id"], t["match"], t["relevant"]) for t in threads] == [(2, "exact", True), (1, "dense", True)]
    assert threads[1]["has_accepted"] and threads[1]["answers"] == 2 and services.llm.calls == []


def test_out_of_credits_gives_a_clear_503():
    services = FakeServices()

    def no_credits(**kwargs):
        raise openai.RateLimitError("quota", response=_response(429), body={"type": "insufficient_quota", "code": "credit_balance_exhausted"})  # as sent in Nov 2026
    services.llm.chat.completions.create = no_credits
    with client_for(services) as client:
        response = client.post("/api/ask", json={"question": "SQL injection?"})
    assert response.status_code == 503 and "credits" in response.json()["detail"]


def test_database_down_gives_503():
    services = FakeServices()

    @contextmanager
    def broken():
        raise psycopg.OperationalError("connection refused")
        yield
    services.pipeline = broken
    with client_for(services) as client:
        response = client.post("/api/ask", json={"question": "SQL injection?"})
    assert response.status_code == 503 and "connection refused" not in response.text  # no internals leaked


def test_rate_limit():
    limiter = RateLimiter(per_minute=2)
    assert limiter.allow("a") and limiter.allow("a") and not limiter.allow("a")
    assert limiter.allow("b")  # counted per address


def test_info_and_health():
    with client_for(FakeServices()) as client:
        assert client.get("/api/health").json() == {"status": "ok"}
        assert client.get("/api/info").json()["threads"] == 2


def _response(status):
    import httpx
    return httpx.Response(status, request=httpx.Request("POST", "https://api.openai.com/v1/chat/completions"))


def test_daily_cap():
    cap = DailyCap(per_day=2)
    assert cap.allow() and cap.allow() and not cap.allow()


def test_visitor_address_header_used_only_when_configured(monkeypatch):
    from dataclasses import replace
    from types import SimpleNamespace

    from rag.config import get_settings

    request = SimpleNamespace(headers={"X-Real-IP": "203.0.113.9"}, client=SimpleNamespace(host="10.0.0.1"))
    assert _client_ip(request) == "10.0.0.1"   # not configured: a visitor could fake the header
    behind_proxy = replace(get_settings(), client_ip_header="X-Real-IP")
    monkeypatch.setattr("rag.api.app.get_settings", lambda: behind_proxy)
    assert _client_ip(request) == "203.0.113.9"


def test_cors_allows_only_the_listed_frontend(monkeypatch):
    from dataclasses import replace

    from rag.config import get_settings
    configured = replace(get_settings(), cors_origins=("https://secqa.vercel.app",))
    monkeypatch.setattr("rag.api.app.get_settings", lambda: configured)
    with client_for(FakeServices()) as client:
        ok = client.get("/api/info", headers={"Origin": "https://secqa.vercel.app"})
        other = client.get("/api/info", headers={"Origin": "https://evil.example"})
    assert ok.headers["access-control-allow-origin"] == "https://secqa.vercel.app"
    assert "access-control-allow-origin" not in other.headers


VISITOR = "3f2b8c1e-6d1a-4c0e-9a57-2f1c0b7e9d44"


def test_question_and_answer_are_stored_with_the_visitor():
    services = FakeServices()
    with client_for(services) as client:
        response = client.post("/api/ask", json={"question": "SQL injection?", "visitor_id": VISITOR})
        found = client.post("/api/search", json={"query": "CVE-2017-7494", "visitor_id": VISITOR}).json()
    body = response.json()
    assert body["request_id"] == response.headers["X-Request-ID"]   # the page and the stored row share one id
    assert services.usage_log.rows == [
        ("answer", body["request_id"], VISITOR, "SQL injection?", body["text"]),
        ("search", found["request_id"], VISITOR, "CVE-2017-7494", [1, 2]),
    ]


def test_scripts_without_a_visitor_id_still_work_and_bad_ids_are_rejected():
    services = FakeServices()
    with client_for(services) as client:
        assert client.post("/api/ask", json={"question": "SQL injection?"}).status_code == 200
        bad = client.post("/api/ask", json={"question": "SQL injection?", "visitor_id": "x'; DROP TABLE--"})
    assert services.usage_log.rows[0][2] is None and bad.status_code == 422 and len(services.usage_log.rows) == 1


def test_failed_storage_never_breaks_an_answer():
    services = FakeServices()

    def down(*args):
        raise psycopg.OperationalError("connection refused")
    services.usage_log.answer = down
    with client_for(services) as client:
        response = client.post("/api/ask", json={"question": "SQL injection?", "visitor_id": VISITOR})
    assert response.status_code == 200 and response.json()["found"]


def test_tab_switches_are_stored():
    services = FakeServices()
    with client_for(services) as client:
        left = client.post("/api/events", json={"visitor_id": VISITOR, "request_id": "0123456789ab",
                                                "event": "left", "how": "tab"})
        back = client.post("/api/events", json={"visitor_id": VISITOR, "request_id": "0123456789ab",
                                                "event": "returned", "how": "tab", "away_seconds": 42.5})
        bad = [client.post("/api/events", json=dict({"visitor_id": VISITOR, "event": "left", "how": "tab"}, **change))
               for change in ({"event": "exploded"}, {"away_seconds": -1}, {"visitor_id": "short"})]
    assert left.status_code == back.status_code == 204 and [r.status_code for r in bad] == [422] * 3
    assert services.usage_log.rows == [("tab", VISITOR, "0123456789ab", "left", "tab", None),
                                       ("tab", VISITOR, "0123456789ab", "returned", "tab", 42.5)]


def test_closing_the_page_and_time_per_section_are_stored():
    services = FakeServices()
    with client_for(services) as client:
        closed = client.post("/api/events", json={"visitor_id": VISITOR, "event": "closed", "how": "tab"})
        viewed = client.post("/api/sections", json={"visitor_id": VISITOR, "request_id": "0123456789ab",
                                                    "section": "sources", "seconds": 12.4})
        bad = client.post("/api/sections", json={"visitor_id": VISITOR, "section": "<script>", "seconds": 1})
    assert closed.status_code == viewed.status_code == 204 and bad.status_code == 422
    assert services.usage_log.rows == [("tab", VISITOR, None, "closed", "tab", None),
                                       ("section", VISITOR, "0123456789ab", "sources", 12.4)]


def test_actions_on_the_page_are_stored():
    services = FakeServices()
    with client_for(services) as client:
        ok = client.post("/api/actions", json={"visitor_id": VISITOR, "request_id": "0123456789ab", "action": "copy",
                                               "detail": "120 chars: Use prepared statements",
                                               "client_time": "2026-12-18T10:00:00.250Z"})
        bad = [client.post("/api/actions", json=dict({"visitor_id": VISITOR, "action": "click"}, **change))
               for change in ({"action": "hack"}, {"detail": "x" * 301}, {"client_time": "yesterday"})]
    assert ok.status_code == 204 and [r.status_code for r in bad] == [422] * 3
    assert services.usage_log.rows == [("action", VISITOR, "0123456789ab", "copy", "120 chars: Use prepared statements",
                                        "2026-12-18T10:00:00.250000+00:00")]
