"""Compares fixed rules with rules + AI: python3 compare.py"""

import sys
import time
import tomllib
from concurrent.futures import ThreadPoolExecutor

from app.checker import ai
from app.checker.score import check

WARNINGS = ("HIGH RISK", "BE CAREFUL")
with open("data/try_messages.toml", "rb") as file:
    groups = tomllib.load(file)


def is_correct(group, risk):
    if group.startswith("scam"):
        return risk in WARNINGS
    return risk == "NO WARNING SIGNS FOUND"  # "could not check" is not a correct answer


with open("data/try_ai_messages.toml", "rb") as file:
    groups |= tomllib.load(file)  # the rules alone miss these

if len(sys.argv) > 1:  # for example: compare.py third_set
    groups = {name: messages for name, messages in groups.items() if name.endswith(sys.argv[1])}

for use_ai in (False, True):
    if use_ai and not ai.enabled():
        print("\nAI is not set up. See .env.example")
        break
    print("\nRules + AI" if use_ai else "\nRules only")
    started = time.monotonic()
    for group, messages in groups.items():
        with ThreadPoolExecutor(3) as pool:
            results = list(pool.map(lambda m: check(m, use_ai=use_ai), messages))
        right = [is_correct(group, r["risk"]) for r in results]
        print(f"  {group}: {sum(right)} of {len(messages)} correct")
        for message, result, ok in zip(messages, results, right):
            failed = result["ai"] not in ("off", "used", "not_needed")
            if use_ai and (not ok or failed):
                print(f"    {'ok   ' if ok else 'WRONG'} {result['risk']} (AI: {result['ai']}): {message}")
    if use_ai:
        print(f"  took {time.monotonic() - started:.0f} seconds")
