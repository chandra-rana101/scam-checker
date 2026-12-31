"""All details below are fake."""

import pytest

from app.checker.privacy import clean


@pytest.mark.parametrize("message, private", [
    ("Call me on 9800000000", "9800000000"),
    ("Call +977 980-000-0000 now", "000-0000"),
    ("Call +971 50 000 0000", "000 0000"),
    ("My card is 4111 1111 1111 1111", "1111"),
    ("My account is 0123456789012", "0123456789012"),
    ("I gave them OTP 482913", "482913"),
    ("OTP is 482 913", "913"),
    ("OTP 4 8 2 9 1 3", "3"),
    ("482913 is your verification code", "482913"),
    ("My PIN is \u096a\u096e\u0968\u0967", "4821"),
    ("My PIN is \u096a\u096e\u0968\u0967", "\u096a\u096e\u0968\u0967"),
    ("मेरो ओटीपी ४८२९१३ हो", "482913"),
    ("password: Hunter2!", "Hunter2"),
    ("Write to sita.test@example.com", "sita"),
    ("Hi, my name is Sita Example", "Sita"),
    ("See https://bad.com/login?email=sita@example.com&id=77", "sita"),
    ("See https://bad.com/u/sita-example", "sita"),
])
def test_private_details_are_removed(message, private):
    assert private not in clean(message)


def test_useful_details_stay():
    text = clean("This is Nabil Bank. Pay NPR 15,000 today at https://esewa-gift.com/x")
    assert "Nabil Bank" in text and "15,000" in text and "esewa-gift.com" in text
