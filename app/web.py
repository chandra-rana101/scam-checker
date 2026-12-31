"""The website. It never saves or logs what a visitor types."""

import json
import logging
import sys
import time
from urllib.parse import quote

from flask import Flask, render_template, request
from werkzeug.exceptions import HTTPException

from app.checker import ai
from app.checker.language import LANGUAGES, in_language
from app.checker.privacy import clean
from app.checker.rules import QUESTIONS
from app.checker.score import check
from app.visitor import visitor_id

MAX_LETTERS = 5000

log = logging.getLogger("scam_checker")
if not log.handlers:
    log.addHandler(logging.StreamHandler(sys.stderr))
log.setLevel(logging.INFO)


def write_log(event, **details):
    """Only pass safe details here: never a message, a setting or an error text."""
    log.info(json.dumps({"event": event, **details}))


app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024


def page(status=200, **values):
    return render_template(
        "index.html", questions=QUESTIONS, languages=LANGUAGES, en=LANGUAGES["en"], max_letters=MAX_LETTERS, ai_on=ai.enabled(), **values
    ), status


@app.get("/")
def home():
    return page()


@app.post("/")
def check_message():
    started = time.monotonic()
    message = request.form.get("message", "")
    happened = [name for name in QUESTIONS if name in request.form.getlist("happened")]

    if len(message) > MAX_LETTERS:
        return page(400, error=f"Please use fewer than {MAX_LETTERS} letters.")
    if not message.strip() and not happened:
        return page(400, error="Paste a message, or tick what happened.")

    result = check(message, happened, use_ai=True, visitor=visitor_id(request))
    chosen = request.form.get("language", "")
    answer = in_language(result, chosen if chosen in LANGUAGES else result["language"])
    share = answer["risk"] + ": " + "; ".join(answer["reasons"] or [answer["advice"]])
    write_log("checked", risk=result["risk"], ai=result["ai"], ms=round((time.monotonic() - started) * 1000))
    return page(result=result, answer=answer, cleaned=clean(message), share=quote(share, safe=""))


@app.get("/healthz")
def health():
    return {"status": "ok"}


@app.errorhandler(Exception)
def on_error(error):
    if isinstance(error, HTTPException):
        return page(error.code, error="Sorry, that request did not work.")
    # The error text could contain the visitor's message, so log only its type
    write_log("error", type=type(error).__name__)
    return page(500, error="Something went wrong. We could not check this message.")


@app.after_request
def protect(response):
    response.headers["Content-Security-Policy"] = (
        "default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    )
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    if request.endpoint != "static":
        response.headers["Cache-Control"] = "no-store"
    return response
