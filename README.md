# Scam Checker

Tell it what happened by typing, speaking or pasting a link. It says if it looks like a scam, why, and what to do next. The page and answers come in English, Nepali, Hindi, Arabic, Urdu, Bengali and Spanish.

> **Early version.** It can miss scams, so "no warning signs found" never means "safe".

## What is in this repo

| Folder | What it is |
|---|---|
| `worker/` | **The main app.** Page, live voice and AI. Runs on your computer and on Cloudflare's free plan |
| `address/` | The public address on Cloudflare Pages. It only passes visits on to the app |
| `app/` | An older Python version, text only. For Docker and AWS |
| `data/` | Scam rules, brands, wording and reporting contacts. **Both apps use these files** |
| `infra/aws/` | Terraform files for AWS. Not tested on a real account yet |

## Start the main app

You need [Node.js](https://nodejs.org) 22 or newer and a free [Cloudflare](https://dash.cloudflare.com/sign-up) account. You do not need an API key or a domain.

```
git clone https://github.com/chandra-rana101/scam-checker.git
cd scam-checker/worker
npm install
npx wrangler login --scopes account:read user:read workers_scripts:write pages:write     # once: opens your browser
npm run dev
```

Open <http://localhost:8787>. Press Ctrl+C to stop. If it stops with a connection error, run `npm run dev` again.

| Command | What it does |
|---|---|
| `npm run dev` | Runs the app with AI |
| `npm run offline` | Runs it without a Cloudflare account. Fixed rules only |
| `npm test` | Runs the tests with a pretend AI |
| `npm run deploy` | Runs the tests, then **puts the app on the internet** in your Cloudflare account |

The commands need Linux, macOS or WSL on Windows.

## Secrets: use `.env`

**Never commit a key.** Keys go in a file called `.env`, which Git ignores. The repo only has `.env.example`, which shows the names without values.

| App | Copy this | To this | Needed? |
|---|---|---|---|
| Cloudflare | `worker/.env.example` | `worker/.env` | Optional. Finds links already reported as dangerous |
| Python | `.env.example` | `.env` | Only to turn on AI |

- `.env` is only for your own computer. For the live Cloudflare app, run `npx wrangler secret put SAFE_BROWSING_KEY` in `worker/` and paste the value when asked.
- **To get a Google key:** in [Google Cloud](https://console.cloud.google.com), create a project and enable **Safe Browsing API**. Then choose **Credentials > Create credentials > API key** and restrict the key to that API. It is free for non-commercial use only.
- Do not put keys in `wrangler.jsonc`, in the code or in `worker/public`. Those files are public.
- Before you commit, run `git status` and check that no `.env` file is listed.
- If a key was ever committed, delete it where you made it and create a new one. Removing it from the files is not enough.

## Put it on Cloudflare

```
cd worker
npm run deploy
```

**The first time only,** create the public address. The name must be free, so choose your own, and write the same name in `address/wrangler.jsonc`:

```
cd ../address
npx --prefix ../worker wrangler pages project create YOUR-NAME --production-branch main --force
npx --prefix ../worker wrangler pages deploy --branch main
```

The app opens at `https://YOUR-NAME.pages.dev`. Ours is <https://is-this-a-scam.pages.dev>. Put your address in the sharing lines at the top of `worker/public/index.html` too. The preview picture is made from `worker/design/preview.html`. After that, `npm run deploy` in `worker/` is enough. To publish by itself after every merge, open the Worker in the Cloudflare dashboard, then **Settings > Builds > Connect**, and use: branch `main`, root directory `worker`, build command `npm test`, deploy command `npx wrangler deploy`. This repo is set up that way, so every merge into `main` goes live if the tests pass. Changes in `address/` are always published by hand. Anyone with the link can use the app, and their checks use your free allowance.

Voice recordings and text checks share Cloudflare's free 10,000 AI units a day, also when you test on your computer. The limits in `worker/wrangler.jsonc` are chosen to stay below that: 120 AI text requests and 40 minutes of recordings a day. One check uses up to four requests: understanding speech, finding tricks, comparing with approved notes, and writing advice. The last quarter is kept for finding tricks only. When they run out, the fixed rules still answer.

## Change the rules, brands or wording

| To change | Edit |
|---|---|
| Scam patterns and points | `data/rules.toml` |
| Official websites | `data/brands.toml`. Add **real** websites only |
| Wording or a new language | `data/languages/` |
| Where to report a scam | `data/report.toml` |
| Test messages | `data/try_messages.toml`. Use made-up ones, never real private messages |

Then run the tests of both apps. Restart `npm run dev` to see the change.

## How it works

```
message ─┬─ rules       finds tricks: asks for a code, rushes you, asks for money
         ├─ links       finds fake brand names and hidden addresses
         └─ score       adds the points and decides the risk
```

| Points | Result |
|---|---|
| 60 or more | High risk |
| 30 to 59 | Be careful |
| Below 30 | No warning signs found, or could not check |

- It looks for **tricks**, not exact messages.
- With AI on, `ai` finds tricks in many languages. The answers come from fixed texts in `data/languages/`. Other languages get an English answer.
- It lists **real** brand websites in `data/brands.toml`. A link that uses a brand's name but is not on the list gets a warning.
- The AI can add warning signs but never remove them. If it fails, the fixed rules still answer. They miss most new scams, so if they find nothing, the result is "Could not check".
- The AI lists tricks and also judges the whole message, using what the rules and link checks found. Its question is in `data/ai_question.txt`.
- It reads links but **never opens them**.
- With a Google key, the Cloudflare app also asks Google Safe Browsing if a link is already reported.

The files have the same names in `worker/src/` and `app/checker/`.

**Live voice** uses the browser's own speech service, so it is free. If the browser does not have one, the page records up to a minute and Whisper turns it into text. Before the words are used, the AI checks that they make sense. It repairs misheard words ("or tea pea" becomes OTP), asks the person to speak again if it is nonsense, and notices when the wrong language was chosen. The person can still correct the text. If the AI is not available, the words are used as they were heard.

**The advice** has two parts. A short fixed warning is always there. For risky results, the AI also explains this person's own situation and gives 2 or 3 steps. Its text is not shown if it has a link, an email address, a number that could be a phone number, or the wrong alphabet. It can still be wrong, and the page says so.

**Websites and email addresses** are checked against live sources: Google's list of dangerous links, the public DNS (does the website exist?) and the public registration records, RDAP (is it less than 60 days old?). `.np` and `.ae` have no public registration records, so their age is unknown. Short links are followed to their end without opening the final page. Copied names are found by comparing with official websites, also when letters look alike. When someone pastes a formatted message, hidden link addresses are shown and compared. The app cannot prove who sent an email. Set `LOOK_UP_SITES` to `off` in `worker/wrangler.jsonc` to stop the lookups.

**Official websites** start with `data/brands.toml`. Once a week the app looks for more companies in the public lists in `data/sources.toml` and suggests them at `/review.html`. The owner approves each one, because public lists contain mistakes and even copies. The Python version does not have these checks.

**Learning about new scams.** Once a day the app reads the public news feeds in `data/sources.toml` (titles and short summaries only). The AI drafts short notes about new tricks. **Nothing is used until the owner approves it** at `/review.html`, where the owner can also paste a warning or remove a note. When a message is the same trick as an approved note, the app adds the reason "Matches a scam that was reported recently". Notes can only add a warning. The big AI model itself is not trained. To turn the page on, make a long random key and store it with `npx wrangler secret put REVIEW_KEY` (at least 20 characters). For your own computer, put it in `worker/.env`.

**Our own small model** helps when the AI does not answer. It runs inside the app, costs nothing and has no daily limit. It learned from made-up messages in `data/examples.json` and `data/try_messages.toml`, and it learns from the owner at `/review.html` in two ways. When a note is approved, the AI writes practice messages for it once (if the AI has run out, the daily job does it later). The owner can also paste a message the app got wrong and say "scam" or "normal", which needs no AI. A lesson that would make ordinary messages look like scams is left out. Examples are saved after removing the private details we can find, so take out names first. Messages from visitors are never used. The code is in `worker/src/learned.js`. The Python version does not have it.

**The answer** comes in the person's own language, with a button to switch it to English, in writing and read aloud. If they spoke, it is read aloud by itself. Reading aloud needs a voice for that language on the device. Nepali uses a Hindi voice if there is no Nepali one.

## Privacy

- Messages and sound are never saved or written to our logs.
- Cards, phone numbers, codes, emails and some names are removed before the AI reads a message. Many names and all addresses are missed.
- Private details **cannot** be removed from a voice. It goes to the browser's speech service (such as Google or Apple) or to Cloudflare's AI. The page asks for agreement first.
- Reading the answer aloud uses the voices of the browser or phone. Some of them work online, and only get our own fixed text.
- To look up a link, we send Google only the first 4 bytes of its hashes, never the link.
- To count visitors, the Cloudflare app keeps a scrambled form of their internet address until the end of the day (UTC). The Python app keeps it in memory only.

## Results so far

Checked on 27 December 2026 with `gpt-oss-120b` on Cloudflare Workers AI, before the shared rules in `data/rules.toml`. These 16 messages were written after the last change to the rules, so nothing was adjusted to fit them:

| | Rules only | Rules + AI |
|---|---|---|
| Scams that got a warning | 0 of 8 | 8 of 8 |
| Normal messages correctly cleared | 6 of 8 | 8 of 8 |

With AI, all 54 messages that were in `data/try_messages.toml` that day gave the right result, but earlier ones were used to improve the app, so they prove less. All of them are made up. This is a small test, not proof that it catches every real scam. Run `compare.py` to repeat it.

Checked again on 31 December 2026 with the Cloudflare app, on 32 new messages written by a different AI model:

| | Rules only | Rules + AI |
|---|---|---|
| Scams that got a warning | 11 of 16 | 16 of 16 |
| Normal messages with no warning | 16 of 16 | 16 of 16 |

The rules were improved after the "rules only" test, so it cannot be repeated with the same messages. These are still made up. Recorded voice was only tested with computer voices in English and Spanish. Live voice was only tested with a pretend speech service.

Checked on 1 January 2027 **without AI**, on messages that were not used for the rules or the model:

| | Older rules | New rules | New rules + our own model |
|---|---|---|---|
| Scams that got a warning, 60 written by another AI | 27 | 29 | 50 |
| Normal messages with a false alarm, of 30 | 2 | 2 | 3 |
| Scams that got a warning, 15 harder ones | 0 | 5 | 8 |
| Normal messages with a false alarm, of 15 | 0 | 0 | 1 |

These are made up, and the same kind of AI wrote the practice messages, so real messages will be harder. On look-alike practice messages it warned about 6 of 10 scams. The stricter AI question has not been measured with the real AI yet: run `compare.py` for that.

## Not built yet

- Website age
- Checking if a company is officially registered

**Needs help from people:** native speakers to check every language except English, tests of voice with real speakers, and regular checks of `data/report.toml`.

# The Python version

You need Python 3.11 or newer. Run these in the main folder.

```
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/gunicorn app.web:app --bind 127.0.0.1:8080 --threads 4
```

Open <http://127.0.0.1:8080>. No key is needed without AI.

| To do this | Run |
|---|---|
| Check one message | `python3 check.py "Send me your OTP"` |
| Run the tests | `.venv/bin/python -m pytest` |
| Use Docker | `docker compose up --build` |

**To turn on AI,** fill in `.env`, then load it and start the website from the same terminal:

```
cp .env.example .env
set -a; . ./.env; set +a
.venv/bin/python compare.py   # rules only against rules + AI
```

Docker reads `.env` by itself. By default each visitor gets 10 AI checks a day, and everyone together 100. The counts start again when the app restarts.

**AWS:** see [docs/aws.md](docs/aws.md). It costs money.
