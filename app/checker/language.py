"""Turns a result into the visitor's language, using fixed texts we can check."""

import tomllib
from pathlib import Path

FOLDER = Path(__file__).parents[2] / "data" / "languages"
LANGUAGES = {
    file.stem: tomllib.loads(file.read_text("utf-8")) for file in sorted(FOLDER.glob("*.toml"))
}


def in_language(result, code):
    code = code if code in LANGUAGES else "en"
    texts = LANGUAGES[code]
    return {
        "code": code,
        "dir": texts["dir"],
        "checked": texts["checked"],
        "risk": texts["risk"][result["risk"]],
        "advice": texts["advice"][result["risk"]],
        "reasons": [texts["reasons"][name].format(brand=result["brand"]) for name in result["signs"]],
    }
