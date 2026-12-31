"""Removes private details. Nothing may be sent to an AI without passing here.

It is not perfect: many names and all addresses are missed.
"""

import re
import unicodedata

from app.checker.links import URL, split_url
from app.checker.text import INVISIBLE

SECRET_WORD = r"(?:otp|pin|cvv|cvc|code|password|passcode|ओटीपी|ओटिपी|पिन|कोड|رمز|كود)"
EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
PASSWORD = re.compile(r"\b(password|passcode)(\s*(?:is|:|=)\s*)\S+", re.I)
CODE_AFTER = re.compile(rf"(?<!\w)({SECRET_WORD}(?!\w)[^\d\n]{{0,25}})\d(?:[ -]?\d){{2,7}}\b", re.I)
CODE_BEFORE = re.compile(rf"\b\d(?:[ -]?\d){{2,7}}\b(?=[^\d\n]{{0,25}}(?<!\w){SECRET_WORD}(?!\w))", re.I)
LONG_NUMBER = re.compile(r"\+?\(?\d(?:[ .()/-]{0,2}\d){6,}")
NAME = re.compile(
    r"\b((?:[Mm]y name is|[Tt]his is|I am|I'm|I\u2019m)\s+)"
    r"(?!(?:[A-Z][a-z]+\s+){0,3}[Bb]ank\b)[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}"
)


def english_digits(text):
    """Turns digits from any language, such as Nepali, into 0-9."""
    return "".join(
        str(unicodedata.decimal(c)) if c.isdecimal() else c for c in text
    )


def is_card(digits):
    if not 13 <= len(digits) <= 19:
        return False
    total = 0
    for position, digit in enumerate(reversed(digits)):
        number = int(digit) * (2 if position % 2 else 1)
        total += number - 9 if number > 9 else number
    return total % 10 == 0


def label_number(match):
    digits = re.sub(r"\D", "", match.group())
    if is_card(digits):
        return "[CARD]"
    if match.group().startswith("+") or re.fullmatch(r"9[78]\d{8}|05\d{8}", digits):
        return "[PHONE]"
    return "[NUMBER]"


def clean(message):
    text = english_digits(INVISIBLE.sub("", message))
    text = EMAIL.sub("[EMAIL]", text)
    # Keep only the website name: the rest of a link can hold private details
    text = URL.sub(lambda m: split_url(m.group())[0] or "[LINK]", text)
    text = PASSWORD.sub(r"\1\2[SECRET]", text)
    text = LONG_NUMBER.sub(label_number, text)
    text = CODE_AFTER.sub(r"\1[CODE]", text)
    text = CODE_BEFORE.sub("[CODE]", text)
    return NAME.sub(r"\1[NAME]", text)
