import pytest

from app.checker.links import copied_brand
from app.checker.score import check


@pytest.mark.parametrize("message", [
    "Claim your prize at esewa-gift.com/claim",
    "Go to https://esewagift.xyz",
    "Go to https://es\u0435wa.com",                      # a Russian letter
    "Go to https://xn--eswa-u4d.com",                    # the same trick, encoded
    "Go to https://esewa.com.np.verify-login.com",
    "Go to https://esewa.com.np@bad-site.com and login to eSewa http://es3wa.com",
    "Visit WWW.KHALTl-OFFER.COM or khaltii.com",
])
def test_fake_brand_links_are_high_risk(message):
    assert check(message)["risk"] == "HIGH RISK"


@pytest.mark.parametrize("message", [
    "You can log in at https://esewa.com.np/#/home",
    "The bank website is https://www.nicasiabank.com/",
    "Your order was cancelled, see https://cancelled.com",
    "I paid with eSewa.Please check your account",
    "The meeting is at 5.30 and the file is report.pdf",
])
def test_normal_links_are_not_flagged(message):
    assert check(message)["risk"] == "NO WARNING SIGNS FOUND"


@pytest.mark.parametrize("link", ["https://bit.ly/abc", "http://192.168.4.4/login", "http://[broken"])
def test_unclear_links_need_care(link):
    assert check("Please see " + link)["risk"] == "BE CAREFUL"


def test_official_subdomain_is_not_a_copy():
    assert copied_brand("login.esewa.com.np") is None
    assert copied_brand("notesewa.com.np") == "eSewa"
