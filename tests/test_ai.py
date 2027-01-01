"""Uses a pretend AI server on this computer. No real AI is called."""

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from app import web
from app.checker import ai
from app.checker.score import check

UNCLEAR = "Hello dear, I am a doctor in the US army. I sent you a box with gold"


@pytest.fixture
def server(monkeypatch):
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            self.server.seen.append((dict(self.headers), self.rfile.read(int(self.headers["Content-Length"])).decode()))
            self.send_response(self.server.status)
            if self.server.status == 302:
                self.send_header("Location", "/elsewhere")
            self.end_headers()
            self.wfile.write(json.dumps({"choices": [{"message": {"content": self.server.answer}}]}).encode())

        do_GET = do_POST

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    server.seen, server.status = [], 200
    server.answer = '{"understood": true, "tricks": ["account_threat"]}'
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setenv("AI_BASE_URL", f"http://127.0.0.1:{server.server_port}/v1")
    monkeypatch.setenv("AI_MODEL", "pretend")
    monkeypatch.setenv("AI_API_KEY", "FAKE-SECRET-123")
    monkeypatch.setattr(ai, "daily", ai.DailyLimit())
    yield server
    server.shutdown()
    server.server_close()


def test_ai_adds_a_warning(server):
    result = check(UNCLEAR, use_ai=True)
    assert result["risk"] == "BE CAREFUL" and result["ai"] == "used"


def test_private_details_never_reach_the_ai(server):
    check("My name is Sita Example, number 9800000000, card 4111 1111 1111 1111, mail sita@example.com", use_ai=True)
    body = server.seen[0][1]
    for private in ("Sita", "9800000000", "4111", "sita@"):
        assert private not in body


def test_nothing_is_sent_if_cleaning_fails(server, monkeypatch):
    def broken(message):
        raise ValueError(message)
    monkeypatch.setattr(ai, "clean", broken)
    assert check(UNCLEAR, use_ai=True)["ai"] == "not_sent"
    assert server.seen == []


def test_ai_cannot_lower_the_risk(server):
    server.answer = '{"understood": true, "tricks": [], "risk": "SAFE"}'
    assert check("Please transfer money", use_ai=True)["risk"] == "BE CAREFUL"


def test_ai_judges_the_whole_message(server):
    for suspicion, tricks, risk in (("some", "", "BE CAREFUL"), ("strong", "", "BE CAREFUL"), ("strong", '"too_good"', "HIGH RISK"), ("odd", "", "NO WARNING SIGNS FOUND")):
        server.answer = '{"understood": true, "tricks": [%s], "suspicion": "%s"}' % (tricks, suspicion)
        assert check(UNCLEAR, use_ai=True)["risk"] == risk


def test_unknown_names_are_ignored(server):
    server.answer = '{"understood": true, "tricks": ["<b>safe</b>", 5, null]}'
    assert check(UNCLEAR, use_ai=True)["signs"] == []


@pytest.mark.parametrize("answer", ["", "sorry", "{}", "[]", '{"understood": true, "tricks": "all"}'])
def test_bad_answers_fall_back_to_rules(server, answer):
    server.answer = answer
    result = check("Please transfer money", use_ai=True)
    assert result["ai"] == "no_answer" and result["risk"] == "BE CAREFUL"


@pytest.mark.parametrize("status", [302, 401, 429, 500])
def test_server_errors_fall_back_and_never_redirect(server, status):
    server.status = status
    assert check(UNCLEAR, use_ai=True)["ai"] == "no_answer"
    assert len(server.seen) == 1


def test_other_languages(server):
    server.answer = '{"understood": true, "tricks": ["asks_for_secret"]}'
    assert check("yo ke ho bhanera sodheko", use_ai=True)["risk"] == "HIGH RISK"
    server.answer = '{"understood": false, "tricks": []}'
    assert check("yo ke ho bhanera sodheko", use_ai=True)["risk"] == "COULD NOT CHECK"


def test_daily_limit(server, monkeypatch):
    monkeypatch.setenv("AI_DAILY_LIMIT", "1")
    assert check(UNCLEAR, use_ai=True)["ai"] == "used"
    late = check(UNCLEAR, use_ai=True)
    assert (late["ai"], late["risk"]) == ("daily_limit", "COULD NOT CHECK")  # never "no warning signs" without the AI
    assert len(server.seen) == 1


def test_clear_scams_do_not_use_ai(server):
    check("Send me your OTP", use_ai=True)
    assert server.seen == []


def test_key_is_not_sent_without_https(monkeypatch):
    monkeypatch.setenv("AI_BASE_URL", "http://ai.example.com/v1")
    monkeypatch.setenv("AI_MODEL", "pretend")
    assert check(UNCLEAR, use_ai=True)["ai"] == "needs_https"


def test_key_and_message_are_not_logged(server, caplog, capfd):
    client = web.app.test_client()
    for status in (200, 500):
        server.status = status
        reply = client.post("/", data={"message": "Private words: blue elephant"})
        assert b"FAKE-SECRET-123" not in reply.data
    text = caplog.text + "".join(capfd.readouterr())
    assert '"ai": "used"' in text and '"ai": "no_answer"' in text
    assert "FAKE-SECRET-123" not in text and "blue elephant" not in text
