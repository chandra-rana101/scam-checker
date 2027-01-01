"""Optional AI that understands messages the fixed rules miss.

It can only ADD warning signs. It never lowers the risk or writes the answer.
"""

import json
import os
import threading
import time
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

from app.checker.links import official_hosts
from app.checker.privacy import clean
from app.checker.rules import RULES

TRICKS = {name: points for name, points, _ in RULES}

# The Cloudflare app asks the same question
with open(Path(__file__).parents[2] / "data" / "ai_question.txt", encoding="utf-8") as file:
    INSTRUCTIONS = file.read().strip()


class AIError(Exception):
    """The text is always one fixed word, so it is safe to log."""


class NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None  # a redirect could send the key to another server


class DailyLimit:
    """Counts in memory, so it starts again when the app restarts."""

    def __init__(self):
        self.day, self.used, self.visitors, self.lock = None, 0, {}, threading.Lock()

    def take(self, limit, visitor=None, visitor_limit=0):
        """Uses one check, or raises AIError. A visitor_limit of 0 turns that limit off."""
        with self.lock:
            today = time.strftime("%Y-%m-%d", time.gmtime())
            if self.day != today:
                self.day, self.used, self.visitors = today, 0, {}
            if self.used >= limit:
                raise AIError("daily_limit")
            if visitor and visitor_limit:
                if self.visitors.get(visitor, 0) >= visitor_limit:
                    raise AIError("visitor_limit")
                self.visitors[visitor] = self.visitors.get(visitor, 0) + 1
            self.used += 1


opener = urllib.request.build_opener(NoRedirects)
daily = DailyLimit()


def on_bedrock():
    return os.environ.get("AI_PROVIDER") == "bedrock"


def enabled():
    return bool(os.environ.get("AI_MODEL") and (on_bedrock() or os.environ.get("AI_BASE_URL")))


def ask_bedrock(cleaned):
    """No key: AWS gives the app a role that may use one model."""
    import boto3  # only loaded on AWS
    from botocore.config import Config

    client = boto3.client("bedrock-runtime", config=Config(read_timeout=20, connect_timeout=5, retries={"total_max_attempts": 1}))
    reply = client.converse(
        modelId=os.environ["AI_MODEL"],
        system=[{"text": INSTRUCTIONS}],
        messages=[{"role": "user", "content": [{"text": cleaned}]}],
        inferenceConfig={"temperature": 0, "maxTokens": 1000},
    )
    return "".join(part.get("text", "") for part in reply["output"]["message"]["content"])


def ask_api(url, cleaned):
    headers = {"Content-Type": "application/json", "User-Agent": "scam-checker"}
    if os.environ.get("AI_API_KEY"):
        headers["Authorization"] = "Bearer " + os.environ["AI_API_KEY"]
    body = {
        "model": os.environ["AI_MODEL"],
        "temperature": 0,
        "max_tokens": 1000,
        "messages": [
            {"role": "system", "content": INSTRUCTIONS},
            {"role": "user", "content": cleaned},
        ],
    }
    request = urllib.request.Request(url, json.dumps(body).encode(), headers)
    with opener.open(request, timeout=20) as reply:
        return json.loads(reply.read(200_000))["choices"][0]["message"]["content"]


def read(message, visitor=None, already_found=()):
    """Returns (names of the tricks, language code, suspicion), or raises AIError."""
    url = ""
    if not on_bedrock():
        url = os.environ["AI_BASE_URL"].rstrip("/") + "/chat/completions"
        parts = urlsplit(url)
        if parts.scheme != "https" and parts.hostname not in ("localhost", "127.0.0.1"):
            raise AIError("needs_https")
    try:
        limit = int(os.environ.get("AI_DAILY_LIMIT") or 100)
        visitor_limit = int(os.environ.get("AI_VISITOR_LIMIT") or 10)
        cleaned = json.dumps({"message": clean(message), "official_websites": official_hosts(message), "already_found": list(already_found)}, ensure_ascii=False)
    except Exception:
        raise AIError("not_sent") from None  # cleaning failed: send nothing
    daily.take(limit, visitor, visitor_limit)

    try:
        text = ask_bedrock(cleaned) if on_bedrock() else ask_api(url, cleaned)
        answer = json.loads(text[text.index("{"): text.rindex("}") + 1])
        understood, tricks = answer["understood"], answer["tricks"]
    except Exception:
        raise AIError("no_answer") from None  # the original error could contain private text
    if understood is not True:
        raise AIError("not_understood")
    if not isinstance(tricks, list):
        raise AIError("no_answer")
    language = answer.get("language")
    return (
        {name for name in tricks if isinstance(name, str) and name in TRICKS},
        language if isinstance(language, str) else "en",
        answer.get("suspicion") if answer.get("suspicion") in ("some", "strong") else "none",
    )
