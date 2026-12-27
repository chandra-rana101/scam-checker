"""The scam rules. Each rule looks for one TRICK, not one exact message."""

import re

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


# --- Other tricks: a simple pattern is enough -------------------------------
def pattern(expression):
    compiled = re.compile(expression)
    return lambda text: compiled.search(text) is not None


remote_access = pattern(
    r"\b(?:install|download|open)\b[^.!?\n]{0,40}\b(?:anydesk|teamviewer|quicksupport|rustdesk)\b"
    r"|\bshare (?:your|the) screen\b"
)
pay_first = pattern(
    r"\bpay\b[^.!?\n]{0,60}\b(?:processing|registration|release|clearance|customs|deposit|advance)\b"
)
asks_for_money = pattern(
    r"(?<!\bi )(?<!\bwill )\b(?:send|transfer|lend|deposit)\b[^.!?\n]{0,30}"
    r"(?:\b(?:money|cash)\b|\d{1,3}(?:,\d{2,3})+|\b\d{4,}\b)(?!\s*(?:words?|pages?|letters?|files?|photos?)\b)"
)
account_threat = pattern(
    r"\b(?:account|card|kyc|sim|wallet|service)\b(?:(?!\b(?:request|ticket|order|due|not)\b)[^.!?\n]){0,40}\b(?:block|suspend|expire|close|deactivate|disconnect)(?:d|s|ed)?\b"
)
too_good = pattern(
    r"\b(?:you(?: have|'ve)? won|winner|lottery|lucky draw|claim your (?:prize|reward|gift))\b"
    r"|\bearn\b[^.!?\n]{0,30}\b(?:daily|per day|a day|every day)\b"
)
new_number = pattern(r"\b(?:this is )?my new (?:phone )?number\b")
urgency = pattern(
    r"\b(?:today|immediately|urgent(?:ly)?|right now|last chance|limited seats"
    r"|within \d+ (?:minutes|hours))\b"
)

# (name, points, function that finds the trick). The texts are in data/languages/
RULES = [
    ("asks_for_secret", 60, asks_for_secret),
    ("remote_access", 60, remote_access),
    ("pay_first", 40, pay_first),
    ("asks_for_money", 40, asks_for_money),
    ("account_threat", 40, account_threat),
    ("too_good", 40, too_good),
    ("new_number", 30, new_number),
    ("urgency", 20, urgency),
]
