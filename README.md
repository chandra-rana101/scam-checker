# Scam Checker

Paste a suspicious message and find out if it looks like a scam, and why.

> **Early version.** Without AI it understands English only. It can miss scams, so "no warning signs found" never means "safe".

## Run it on your computer

You need Python 3.11 or newer.

```
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/gunicorn app.web:app --bind 127.0.0.1:8080
```

Open <http://127.0.0.1:8080>. Press Ctrl+C to stop. No account or key is needed.

To check one message in the terminal:

```
python3 check.py "Your account closes today. Send OTP now"
```

### With Docker

```
docker compose up --build
```

It reads `.env` if that file exists.

## Run it on free cloud (Render)

1. Put your copy of this project on GitHub.
2. In Render, choose **New > Blueprint** and select it. Render reads `render.yaml`.
3. Tap **Apply**, wait until it is live, and open the address Render gives you.
4. To turn on AI, open the service, choose **Environment**, and add `AI_BASE_URL`, `AI_API_KEY` and `AI_MODEL`.

You do not need a database, because nothing is saved. The free plan sleeps after 15 quiet minutes, so the first visit can take about a minute. The daily AI limit is shared by all visitors and starts again when the app restarts. The limit for each visitor is off on Render until we have checked how Render passes on addresses.

> The Docker setup is tested on every change. Render has not been tested yet.

## Run it on AWS

Terraform creates everything. See [docs/aws.md](docs/aws.md). It costs money, and it has not been tested on a real account yet.

## Turn on AI (optional)

```
cp .env.example .env          # then fill it in
set -a; . ./.env; set +a
.venv/bin/python compare.py   # rules only against rules + AI
```

Start the website from the same terminal. Use `--threads 4` so one slow AI answer does not block other visitors.

The AI only names the tricks it sees. It can add warning signs but never remove them, and `score.py` decides the risk. If the AI fails, the fixed rules still answer.

## How it works

```
message ─┬─ rules.py    finds tricks: asks for a code, rushes you, asks for money
         ├─ links.py    finds fake brand names and hidden addresses
         └─ score.py    adds the points and decides the risk
```

| Points | Result |
|---|---|
| 60 or more | High risk |
| 30 to 59 | Be careful |
| Below 30 | No warning signs found, or could not check |

- It looks for **tricks**, not exact messages.
- With AI on, `ai.py` finds tricks in many languages. The answers come from fixed texts in `data/languages/`: English, Nepali, Hindi and Arabic. Other languages get an English answer.
- It lists **real** brand websites in `data/brands.toml`. A link that uses a brand's name but is not on the list gets a warning.
- It reads links but **never opens them**.

## Privacy and secrets

- Messages are not saved or written to logs.
- Logs contain only the event, the risk, the time taken and the type of an error.
- `privacy.py` removes cards, phone numbers, codes, emails and some names. With AI on, every message passes through this filter first, and if the filter fails nothing is sent. It misses many names and all addresses.
- The tests put fake secrets into the app, make it fail, and check that they do not appear in logs or error pages.

## Limits

Each visitor gets 10 AI checks a day, and everyone together gets 100. After that, the fixed rules still answer. Change them with `AI_VISITOR_LIMIT` and `AI_DAILY_LIMIT`.

To count visitors, the app keeps a scrambled form of their internet address in memory only. It is never saved or logged. People who share one address also share the limit.

## Tests

```
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m pytest
```

The automatic tests use a pretend AI server, so they need no key.

## Results so far

Checked on 27 December 2026 with `gpt-oss-120b` on Cloudflare Workers AI. These 16 messages were written after the last change to the rules, so nothing was adjusted to fit them:

| | Rules only | Rules + AI |
|---|---|---|
| Scams that got a warning | 0 of 8 | 8 of 8 |
| Normal messages correctly cleared | 6 of 8 | 8 of 8 |

With AI, all 54 messages in `data/try_messages.toml` gave the right result, but earlier ones were used to improve the app, so they prove less. All of them are made up. This is a small test, not proof that it catches every real scam. Run `compare.py` to repeat it.

## Not built yet

Live scam lists, website age, and fixed rules for other languages.

The Nepali, Hindi and Arabic answers still need checking by native speakers.
