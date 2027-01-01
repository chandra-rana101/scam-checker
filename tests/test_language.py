import pytest

from app import web
from app.checker.ai import TRICKS
from app.checker.language import LANGUAGES, in_language
from app.checker.score import check

LINK_SIGNS = {"copied_brand", "broken_link", "hidden_address", "ip_address", "fake_letters", "short_link", "unknown_link", "reported_link", "known_trick", "ai_suspicious", "learned", "looks_like", "hidden_link", "new_website", "no_website"}


@pytest.mark.parametrize("code", LANGUAGES)
def test_every_language_is_complete(code):
    texts, english = LANGUAGES[code], LANGUAGES["en"]
    assert set(texts["reasons"]) == set(TRICKS) | LINK_SIGNS
    assert texts["risk"].keys() == english["risk"].keys() == texts["advice"].keys()
    assert len(texts["help"]) == len(english["help"])
    assert "{brand}" in texts["reasons"]["copied_brand"]
    assert "cyberbureau@nepalpolice.gov.np" in texts["help"][-1]


def test_brand_is_named_and_unknown_language_becomes_english():
    answer = in_language(check("See esewa-gift.com"), "xx")
    assert answer["code"] == "en" and "eSewa" in answer["reasons"][0]


def test_visitor_can_choose_a_language(monkeypatch):
    monkeypatch.delenv("AI_BASE_URL", raising=False)
    reply = web.app.test_client().post("/", data={"message": "Send me your OTP", "language": "ar"})
    page = reply.data.decode()
    assert 'dir="rtl"' in page and LANGUAGES["ar"]["risk"]["HIGH RISK"] in page
