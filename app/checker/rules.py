"""The scam rules. Each rule looks for one TRICK, not one exact message."""

import re
import tomllib
import unicodedata
from pathlib import Path

# --- Trick 1: asking for a secret code -------------------------------------
SECRET = (
    # "pin code" next to an address is a postal code, not a secret
    r"(?:otp|pin(?!\s?code\b[^.!?\n]*\b(?:address|delivery|area|city)\b)|cvv|password|passcode|(?:verification|security) code"
    r"|\d+[- ]digit code|code you (?:just )?received)"
)
GIVE = r"(?:send|share|tell|give|provide|forward|submit|reply with)"
ASK = r"(?:ask(?:s|ed|ing)?(?: me| you)? for)"

# "send" + up to 40 characters of the same sentence + "OTP"
ASKS_FOR_SECRET = re.compile(rf"\b({GIVE}|{ASK})\b[^.!?\n]{{0,40}}?\b{SECRET}\b")

# "never send", "do not share or give": a warning, so it is not a trick
WARNING_BEFORE = re.compile(
    r"\b(?:never|not|don't|no one should)"
    r"(?:\s+(?:ever|please|or|and|share|send|give|tell|forward))*\s+$"
)
# "if you do not send ...": this is a threat, not a warning
THREAT_BEFORE = re.compile(r"\b(?:if|unless)\b[^.!?\n]*$")
# "we will send an OTP": they send it to you, which is normal
THEY_SEND = re.compile(r"\b(?:we|i)(?:'ll| will| have| can)?\s+$")

# You never need a PIN or OTP to receive money
PIN_TO_RECEIVE = re.compile(
    rf"\b(?:enter|type|use|put)\b[^.!?\n]{{0,30}}\b{SECRET}\b[^.!?\n]{{0,20}}\bto (?:receive|get|claim|accept)\b"
)


def asks_for_secret(text):
    for match in ASKS_FOR_SECRET.finditer(text):
        before = text[: match.start()]
        verb = match.group(1)
        if WARNING_BEFORE.search(before) and not THREAT_BEFORE.search(before):
            continue
        if THEY_SEND.search(before) and not verb.startswith("ask"):
            continue
        return True
    return PIN_TO_RECEIVE.search(text) is not None


# --- All tricks: the patterns are shared with the Cloudflare app -------------
def finder(rule):
    compiled = [re.compile(unicodedata.normalize("NFKC", p)) for p in rule["patterns"]]

    def finds(text):
        if rule["name"] == "asks_for_secret" and asks_for_secret(text):
            return True
        return any(p.search(text) for p in compiled)

    return finds


ALL = tomllib.loads((Path(__file__).parents[2] / "data" / "rules.toml").read_text("utf-8"))["rule"]
# (name, points, function that finds the trick). The texts are in data/languages/
RULES = [(rule["name"], rule["points"], finder(rule)) for rule in ALL]
# Tricks a visitor can tick after a phone call
QUESTIONS = [rule["name"] for rule in ALL if rule.get("ask", True)]
