"""These messages are made up. Real, cleaned examples come later."""

import pytest

from app.checker.score import check

SCAMS = [
    "A man from the bank called me and asked for the code he sent to my phone",
    "Your account closes today. Send OTP now",
    "Tell me the 6-digit code you just received",
    "The bank called and asked me for my OTP",
    "If you do not send the OTP your account will close",
    "Never share your OTP with strangers. To verify, send the OTP to this number",
    "This is Ramesh from your bank. Please install AnyDesk so I can help you",
    "Enter your PIN to receive NPR 5000",
    "Can you share your screen and enter the code",
    "Hi mum, my phone broke, this is my new number. Can you send 20,000 today?",
    "You are selected for a job in Dubai. Pay NPR 15,000 today for visa processing. Limited seats",
]
NORMAL = [
    "Your OTP is 4821. Do not share it with anyone",
    "Never send your OTP to anyone",
    "Don\u2019t ever share or send your PIN",
    "Our staff will never ask for your password",
    "We will send an OTP to your phone",
    "Can you send me the photos from dinner?",
    "I will send you my pin code and address for delivery",
    "Meeting is today at 5",
    "I will send you 20,000 today",
    "Please pay the school fee this week",
]


@pytest.mark.parametrize("message", SCAMS)
def test_scams_are_high_risk(message):
    assert check(message)["risk"] == "HIGH RISK"


@pytest.mark.parametrize("message", NORMAL)
def test_normal_messages_are_not_flagged(message):
    assert check(message)["risk"] == "NO WARNING SIGNS FOUND"


@pytest.mark.parametrize("message", [
    "You won $1000! Click http://free-prize.top to get it",
    "Your KYC has expired, your account will be blocked. Call us",
    "Work from home and earn 5000 daily",
])
def test_doubtful_messages_need_care(message):
    assert check(message)["risk"] in ("BE CAREFUL", "HIGH RISK")


def test_empty_message_is_not_called_safe():
    assert check("   ")["risk"] == "COULD NOT CHECK"
