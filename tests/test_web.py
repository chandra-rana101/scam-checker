import time

import pytest

from app import web
from app.checker.score import check

PRIVATE = "FAKE-SECRET-123 my OTP is 482913, card 4111 1111 1111 1111"


@pytest.fixture(autouse=True)
def no_ai(monkeypatch):
    monkeypatch.delenv("AI_BASE_URL", raising=False)
    monkeypatch.delenv("AI_PROVIDER", raising=False)


@pytest.fixture
def client():
    return web.app.test_client()


@pytest.fixture
def logs(caplog, capfd):
    def read():
        out, err = capfd.readouterr()
        return out + err + caplog.text
    return read


def test_result_page(client):
    reply = client.post("/", data={"message": "Send OTP now to keep your account"})
    assert reply.status_code == 200 and b"High risk" in reply.data


def test_phone_call_without_a_message(client):
    reply = client.post("/", data={"happened": ["asks_for_secret"]})
    assert b"High risk" in reply.data


def test_messages_are_never_logged(client, logs):
    client.post("/", data={"message": PRIVATE})
    text = logs()
    assert '"checked"' in text
    for secret in ("FAKE-SECRET-123", "482913", "4111"):
        assert secret not in text


def test_errors_do_not_leak(client, logs, monkeypatch):
    def broken(message, *args, **kwargs):
        raise ValueError(message)
    monkeypatch.setattr(web, "check", broken)
    reply = client.post("/", data={"message": PRIVATE})
    text = logs()
    assert reply.status_code == 500 and "ValueError" in text
    assert "FAKE-SECRET-123" not in text and b"FAKE-SECRET-123" not in reply.data


def test_html_is_not_run(client):
    reply = client.post("/", data={"message": "<script>alert(1)</script> hello"})
    assert b"<script>" not in reply.data


@pytest.mark.parametrize("data", [{}, {"message": "a" * 5001}])
def test_bad_input_is_refused(client, data):
    assert client.post("/", data=data).status_code == 400


def test_unknown_language_is_not_called_clear():
    assert check("OTP pathaunus hai")["risk"] == "COULD NOT CHECK"
    assert check("\u0913\u091f\u0940\u092a\u0940 \u092a\u0920\u093e\u0909\u0928\u0941\u0939\u094b\u0938\u094d")["risk"] == "COULD NOT CHECK"


@pytest.mark.parametrize("piece", ["send ", "a.", "1 ", "otp ", "never share ", "http://", "I am Aa "])
def test_long_messages_are_fast(piece):
    message = (piece * 5000)[:5000]
    started = time.monotonic()
    check(message)
    web.clean(message)
    assert time.monotonic() - started < 2
