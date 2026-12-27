import pytest

from app import web
from app.checker import ai
from app.visitor import visitor_id
from tests.test_ai import server  # noqa: F401  (the pretend AI server)


def who(address="1.1.1.1", forwarded=None):
    headers = {"X-Forwarded-For": forwarded} if forwarded else {}
    with web.app.test_request_context(headers=headers, environ_base={"REMOTE_ADDR": address}):
        return visitor_id(web.request)


def test_address_is_scrambled():
    assert "1.1.1.1" not in who() and who() == who() != who("2.2.2.2")


def test_header_is_ignored_without_proxies(monkeypatch):
    monkeypatch.delenv("TRUSTED_PROXIES", raising=False)
    assert who(forwarded="9.9.9.9") == who()


def test_fake_addresses_do_not_help(monkeypatch):
    monkeypatch.setenv("TRUSTED_PROXIES", "2")
    assert who(forwarded="6.6.6.6, 5.5.5.5, 10.0.0.1") == who(forwarded="7.7.7.7, 5.5.5.5, 10.0.0.2")


def test_one_ipv6_home_is_one_visitor():
    assert who("2001:db8:1:2::1") == who("2001:db8:1:2::ffff") != who("2001:db8:1:3::1")


def test_limit_is_for_each_visitor(server, monkeypatch):  # noqa: F811
    monkeypatch.setenv("AI_VISITOR_LIMIT", "1")
    client = web.app.test_client()

    def ask(address):
        return client.post("/", data={"message": "Tell me about it"}, environ_base={"REMOTE_ADDR": address}).data

    assert b"used your AI checks" not in ask("1.1.1.1")
    assert b"used your AI checks" in ask("1.1.1.1")
    assert b"used your AI checks" not in ask("2.2.2.2")


def test_zero_turns_the_visitor_limit_off():
    limit = ai.DailyLimit()
    for _ in range(5):
        limit.take(5, "someone", 0)
    with pytest.raises(ai.AIError, match="daily_limit"):
        limit.take(5, "someone", 0)
