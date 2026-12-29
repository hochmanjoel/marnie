# DEVELOPMENT.md

How to work with this specific project. README.md has the architectural overview and product surface; this file is the operational reference.

## Stack

- **Language:** TypeScript
- **Runtime:** Bun (production image: `oven/bun:1-alpine`)
- **Package manager:** Bun (`bun.lock` is the lockfile)
- **Deploy:** Docker on Railway (see `Dockerfile`, `railway.toml`)

## Setup

```sh
bun install
cp .env.example .env   # then fill in values — see README §Configuration
bun run src/index.ts   # starts the HTTP server + scheduler
```

Local dev needs a reachable `signal-cli` REST API. Run one via Docker (see [context/signal-cli-rest-api.md](context/signal-cli-rest-api.md)) or point `SIGNAL_API_URL` at a staging instance.

## Day-to-day commands

```sh
# Run the app (HTTP server on $PORT, default 3000)
bun run src/index.ts

# Run the test suite
bun test

# Type check (no emit)
bunx tsc --noEmit

# Smoke-test the Sheets datastore end-to-end
bun run scripts/seed-sheet.ts
```

There is no formatter or linter wired up. Match existing style.

## Key directories

- `src/router/` — three-tier intent dispatch (clarification → fast-path regex → Claude classify)
- `src/handlers/` — one file per intent; the meat of bot behavior
- `src/claude/` — Anthropic SDK wrapper (`chat`, `classifyIntent`, `extractTaskDetails`)
- `src/signal/` — inbound webhook (auth, dedup) and outbound `sendMessage`
- `src/datastore/` — Google Sheets CRUD with mutex + 30s cache, plus snapshot diff for sheet-edit detection
- `src/memory/` — `memory.md` reader/writer with section ops and a `.bak` backup before every write
- `src/conversation/` — in-memory session state (briefing IDs, pending clarifications)
- `src/scheduler/` — cron jobs (9am briefing, Sunday grooming, health ping)
- `src/prompts/` — system prompt + per-intent prompt builders
- `src/{logger,utils,errors,config.ts,version.ts,index.ts}` — buffered activity log writer, helpers, retry-with-backoff, env loader, calver, HTTP entrypoint
- `data/` — runtime state: `memory.md`, `snapshot.json`, log buffers; gitignored, mounted as a Railway volume in prod
- `context/` — long-form reference docs (PRD, expert review, signal-cli API)
- `scripts/` — operational scripts (`seed-sheet.ts` for smoke-testing)
- `test/` — Bun test suite (fast-path, format, logger, memory, router, webhook)

## Architecture notes worth knowing before editing

- **Request flow:** Signal → signal-cli → `src/signal/webhook.ts` (auth + dedup, acks immediately, processes in background) → `src/router/index.ts` → handler → Sheets/`memory.md`. The webhook returns 200 fast so signal-cli doesn't retry on slow handlers.
- **Two-tier routing matters for cost.** Fast-path regex catches ~60–70% of messages with zero Claude calls. Only ambiguous messages fall through to `classifyIntent`. Don't add a Claude round-trip to a path that has a fast-path equivalent.
- **Sheets has no transactions.** Mutexes per tab in `src/datastore/sheets.ts` serialize concurrent writes; activity-log writes are buffered and flushed every few seconds via `src/logger/`. Bypassing either is a race waiting to happen.
- **Conversation state is in-memory.** Restart loses pending clarifications and the recent-message buffer. That's intentional — see `DECISIONS.md`. Don't add Redis to "fix" it.
- **Scheduler runs in the same process.** Cron uses `TZ` (default `UTC`). The 9am briefing fires once per day; if Railway restarts at 8:59am the briefing is missed (catch-up was deliberately removed in the 2026-04-19 scope-down).

## Gotchas

- **Railway filesystem is ephemeral.** `data/` is a mounted volume in prod — anything written outside it is lost on deploy. Locally, `data/` is gitignored.
- **Sheets rate limit is 300 req/min.** The 30s in-memory cache + per-tab mutex keeps us well under, but a tight loop of writes will hit it. Invalidate cache on every write.
- **`memory.md` should stay under ~2KB.** It's loaded into every Claude call. Big memory = expensive briefings + slower turnaround.
- **`GOOGLE_PRIVATE_KEY` env var has literal `\n`** that must be converted to real newlines on load — see `src/config.ts`.
- **signal-cli can lose its registration.** Rare but catastrophic; the scheduler does a periodic health ping.
- **Bun's `bunx` may fail with "CouldntReadCurrentDirectory" when the project path contains spaces.** Workaround: invoke binaries directly from `node_modules/.bin/` or run from a path without spaces. `bun test` itself works fine.

## External services / accounts

- **signal-cli REST API** (`SIGNAL_API_URL`, `SIGNAL_BOT_NUMBER`, `USER_PHONE_NUMBER`, `USER_SIGNAL_UUID`) — message I/O. The webhook accepts only `USER_SIGNAL_UUID`; the phone number is for outbound messages.
- **Google Sheets API** (`GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_SHEET_ID`) — task list and activity log. Service account needs edit access on the sheet.
- **Anthropic Claude API** (`ANTHROPIC_API_KEY`) — classify, chat, extract. Model is `claude-sonnet-4-6` (see `src/claude/client.ts`).

Credentials live in `.env` locally and Railway env vars in prod. **Do not put actual credentials here or in `.env.example`.**
