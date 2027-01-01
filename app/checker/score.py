"""Adds up the points and decides the risk."""

from app.checker import ai
from app.checker.links import check_links
from app.checker.rules import RULES
from app.checker.text import normalize, understands

HIGH = 60
CAREFUL = 30  # being rushed (20) is not enough by itself


def check(message, happened=(), use_ai=False, visitor=None):
    """`happened` holds rule names the visitor ticked, for example after a phone call."""
    text = normalize(message)
    found = {name: points for name, points, finds in RULES if name in happened or finds(text)}
    link_signs, brand = check_links(message)
    found |= link_signs

    language, ai_status = "en", "off"
    if use_ai and ai.enabled():
        if sum(found.values()) >= HIGH or not text.strip():
            ai_status = "not_needed"  # saves money
        else:
            try:
                tricks, language, suspicion = ai.read(message, visitor, found)
                for name in tricks:
                    found.setdefault(name, ai.TRICKS[name])  # AI only adds, never removes
                # The AI's view of the whole message. HIGH RISK also needs a named sign
                least = HIGH if suspicion == "strong" and found else CAREFUL if suspicion != "none" else 0
                if sum(found.values()) < least:
                    found["ai_suspicious"] = least - sum(found.values())
                ai_status = "used"
            except ai.AIError as error:
                ai_status = str(error)

    score = sum(found.values())
    if score >= HIGH:
        risk = "HIGH RISK"
    elif score >= CAREFUL:
        risk = "BE CAREFUL"
    # The rules miss many scams, so if the AI should have read it but did not, finding nothing means little
    elif not text.strip() or ai_status not in ("used", "off", "not_needed") or (ai_status != "used" and not understands(text)):
        risk = "COULD NOT CHECK"
    else:
        risk = "NO WARNING SIGNS FOUND"  # never "SAFE": we can miss things

    signs = sorted(found, key=found.get, reverse=True)
    return {"risk": risk, "score": score, "signs": signs, "brand": brand, "language": language, "ai": ai_status}
