<p align="center">
  <img src="assets/banner.jpg" alt="Phone screenshot of a Signal chat with Marnie: a numbered morning task list, a sheet sync after the reply “done editing”, and a Sunday review reminder." width="75%">
</p>

# Marnie

Personal task-list bot over Signal. Add tasks by text, get a curated list each morning, reply with numbers to mark them done. Google Sheets is the source of truth.

Marnie is meant to be run by each person individually: you host your own copy and connect your own Signal number, Google Sheet, and Anthropic API key. Each copy serves one person in one Signal thread, and your tasks live in your own sheet. Your messages, tasks, and saved preferences are also sent to Anthropic's API so Claude can process them.

---

## Daily use

Everything happens in one Signal conversation. Commands are shorthand-first with a Claude fallback for natural language.

| Want to... | Say |
|---|---|
| Add a task | `add: laundry`, `a laundry tomorrow`, or natural ("I need to call the plumber") |
| Complete | `c laundry`, `1` or `1, 3` after a briefing, or natural ("finished laundry") |
| List active | `list`, `list health` (area/project filter) |
| Edit | `e laundry due friday`, natural edits also work |
| Delete | `d laundry`, `delete laundry` |
| Pull manual sheet edits | `sync`, "done editing", "just updated the sheet" |
| Undo last action | `undo`, "wait", "not that" |
| Log feedback/preferences | Say it plainly ("stop suggesting chores in the evening") — classified as `feedback`, written to `memory.md` |
| Log product feedback | `pf <note>` |
| Read product feedback | `pf list` |
| Show cheat sheet | `help` or `?` |
| Show build | `version` |

Fast-path shorthands skip the Claude classifier and run instantly. Natural-language phrasing round-trips through Claude for intent classification (~500ms).

### Morning briefing (9am)

Claude curates a tight list each morning:
- **Hard floor (always surface):** every overdue, due-today, due-tomorrow, or HIGH-priority task.
- **Fill to ~3 total:** if the hard floor has fewer than 3, Claude picks short, concrete quick wins from the remainder. Tasks shown in the last 3 days are deprioritized so the same item doesn't loop daily. No padding with Someday.

The message is numbered — reply `1` or `1, 3` to complete. Numbers map to task IDs via Claude's structured output (the message text and the ID list are returned together, so "#1 in the text" always resolves to the task Claude actually put first).

If you tag many tasks High, expect the briefing to grow — the hard floor is uncapped on purpose. The full active list lives in the Sheet; no in-Signal digest.

Before generating, Marnie runs a proactive sync against the sheet so any manual edits you made overnight are reflected.

### Sunday grooming (noon)

Weekly nudge to open the sheet, reprioritize, and clean up stale rows. Passive — just a message.

### Spontaneous complete

If you say "finished the garage cleanup" and no matching task exists, Marnie asks if you want to log it as a retroactive Done row. Keeps the activity log honest for work that was never planned.

---

## Architecture

```
Signal → signal-cli → webhook → router → handler → {Sheets, memory.md}
                                   ↓
                              Claude (classify / chat / extract)
```

### Request flow

1. **Webhook** ([src/signal/webhook.ts](src/signal/webhook.ts)) — authenticates sender (`sourceUuid` must match `USER_SIGNAL_UUID`), dedupes by `(uuid, timestamp)`, acks Signal immediately, processes in background.
2. **Router** ([src/router/index.ts](src/router/index.ts)) — three tiers:
   - **Tier 0**: Pending clarification. If a handler previously asked a follow-up ("Which one?"), the next message routes back there.
   - **Tier 1**: Fast-path regex ([src/router/fast-path.ts](src/router/fast-path.ts)) — shorthand patterns return an intent immediately.
   - **Tier 2**: Claude classification ([src/prompts/classify.ts](src/prompts/classify.ts)) — falls back to LLM for ambiguous messages.
3. **Handler** ([src/handlers/](src/handlers/)) — dispatched by intent. One file per intent.

### Data layer

- **Google Sheets** — source of truth. Two tabs: `Task List` and `Activity Log`.
- **`SheetsDatastore`** ([src/datastore/sheets.ts](src/datastore/sheets.ts)) wraps the google-spreadsheet SDK. Two mutexes (one per tab) serialize concurrent API calls to prevent row corruption. 30s in-memory cache on `getAllTasks` / `getRecentActivity` to keep Claude turnaround snappy; invalidated on every write.
- **Snapshot diff** ([src/datastore/snapshot.ts](src/datastore/snapshot.ts)) — `data/snapshot.json` is a local copy of the task list. Compared against the live sheet to detect manual edits. `sync` / proactive sync uses this.
- **`memory.md`** ([src/memory/](src/memory/)) — freeform markdown with `##` sections (`Preferences`, `Feedback history`, `Product feedback`, `Areas`). Claude reads it during briefings and feedback handling. Single-writer via a promise-chain mutex; prior content backed up to `memory.md.bak` before every write.

### Why this shape

- **Sheets over Postgres**: You can open the sheet and edit rows directly. Sync handler detects those edits. No admin UI needed.
- **Signal over SMS/iMessage**: End-to-end encrypted, scriptable via signal-cli, works on all your devices without Apple/Twilio lock-in.
- **Markdown memory over structured config**: Preferences are conversational ("stop suggesting chores in the evening"). Claude reads them naturally each briefing. No schema to evolve.
- **In-memory session state**: Single user, single process. A Redis dependency would be wasted complexity. Restart is the only way state is lost, which has been acceptable.
- **Fast-path + Claude fallback**: Cheap shorthand for muscle-memory use, natural language for when you don't remember the shorthand. Same app, two input modes.

---

## Data model

### `Task List` tab columns

Read/written by code:

- `ID` (8-char hex, auto-generated)
- `Area` (Health / Hobbies / House / Misc — free text)
- `Project`
- `Task`
- `Priority` (High / Normal / Someday)
- `Due Date` (ISO or blank)
- `Status` (Todo / In Progress / Done / Deferred)
- `Last Suggested` (ISO — updated on each briefing)
- `Date Added` (ISO)
- `Date Completed` (ISO or blank)
- `Notes`

Old columns that may still exist in the sheet (pre-scope-down — safe to delete):

- `Skip Count` — was used for briefing skip tracking, removed 2026.04.19
- `Recurrence` — was used for auto-regen of recurring tasks, removed 2026.04.19
- `Estimated Effort` — never populated in practice, removed 2026.04.19

### `Activity Log` tab columns

- `Timestamp` (ISO)
- `Event Type` — see `EventType` union in [src/datastore/types.ts](src/datastore/types.ts)
- `Task ID`
- `Task Name`
- `Details`
- `Source` — `bot_initiated` / `user_message` / `manual_sheet_edit` / `system`

Activity log writes are buffered and flushed every few seconds ([src/logger/](src/logger/)) to reduce Sheets API load.

### `memory.md` sections

Claude can write to any of these via the feedback handler:
- `Preferences` — behavioral rules ("don't remind me about X before noon")
- `Feedback history` — freeform fallback when Claude can't pick a section
- `Areas` — domain definitions
- `Product feedback` — feature requests, bugs, UX notes (written via `pf <note>`)

---

## File map

```
src/
  index.ts              HTTP server + startup wiring
  config.ts             Env var loader
  version.ts            Calver version (read from package.json)
  signal/
    client.ts           Outbound messaging + health ping
    webhook.ts          Inbound message auth + dedup
  router/
    index.ts            Three-tier dispatch, undo stack
    fast-path.ts        Regex shorthand matcher
    intents.ts          Intent union type
  claude/
    client.ts           Anthropic SDK wrapper: chat, classify, extract
  prompts/              System prompts + per-intent prompt builders
  handlers/             One file per intent
  datastore/
    index.ts            Public API (init, addTask, updateTask, etc.)
    sheets.ts           Google Sheets CRUD + caching + mutexes
    snapshot.ts         Local task-list snapshot + diff
    types.ts            Task / ActivityEvent / EventType
  memory/               memory.md reader/writer with section ops
  conversation/state.ts In-memory session (briefing IDs, pending clarifications)
  scheduler/index.ts    Cron jobs (briefing, grooming, health)
  logger/               Buffered activity log writer
  utils/                paths, format
  errors/               Retry with backoff
context/
  marnie-prd-v1.3.md    Original product spec
  implementation-plan.md Build-order roadmap
  expert-review-findings.md
  signal-cli-rest-api.md
test/                   Bun tests (fast-path, format, logger, memory, router, webhook)
scripts/
  seed-sheet.ts         Smoke test: add/read/update/delete a task
Dockerfile              Runtime image (bun alpine)
railway.toml            Railway deploy config
```

---

## Local dev

```bash
bun install
cp .env.example .env     # fill in the values below
bun run src/index.ts
bun test                 # runs all tests
```

The app expects a reachable `signal-cli` instance. For local dev you can run signal-cli via Docker (see [context/signal-cli-rest-api.md](context/signal-cli-rest-api.md)) or point `SIGNAL_API_URL` at a staging instance.

### Smoke test

```bash
bun run scripts/seed-sheet.ts
```

Adds a dummy task, reads it back, updates it, deletes it, and verifies the activity log entries landed. Useful for validating a new Sheets service account.

---

## Deployment

Railway, via the Dockerfile. The `/app/data` directory is a Railway-mounted volume — `memory.md`, `snapshot.json`, and the activity log buffer persist across deploys.

**Version bump**: edit `"version"` in `package.json` to today's calver (`YYYY.MM.DD`). The startup log and `version` command both surface it, so you can confirm which build is live.

```bash
git add package.json
git commit -m "Release 2026.MM.DD"
git push   # Railway auto-deploys from main
```

### Securing your copy

- **Keep signal-cli-rest-api private.** It has no built-in authentication, so anyone who can reach it can send messages as your bot. Use your host's private network and don't give it a public domain.
- **Keep the webhook private too.** `/api/signal/webhook` checks the sender's Signal UUID, which is an identifier rather than a secret. If the endpoint must be public, add a shared secret that only your signal-cli instance knows.
- **The local Docker setup stays local.** `docker-compose.yml` binds the Signal API to `127.0.0.1`. Keep it that way.
- **Keep credentials in environment variables.** Never commit `.env`.

### Inspecting the volume

```bash
railway ssh "cat /app/data/memory.md"
railway ssh "cat /app/data/snapshot.json"
```

---

## Configuration

All env vars are required unless noted. See [src/config.ts](src/config.ts).

| Var | Purpose |
|---|---|
| `PORT` | HTTP listen port. Default `3000`. |
| `NODE_ENV` | `development` / `production`. Default `development`. |
| `TZ` | Cron timezone. Default `UTC`. |
| `TASK_AREAS` | Optional comma-separated task areas. Default `Health,Hobbies,House,Misc`. |
| `SIGNAL_API_URL` | Base URL of signal-cli REST API. |
| `SIGNAL_BOT_NUMBER` | Phone number of Marnie's Signal account. |
| `USER_PHONE_NUMBER` | Your Signal number, used for outbound messages only. |
| `USER_SIGNAL_UUID` | Your Signal account UUID — the webhook rejects every other sender. |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Service account with edit access to the sheet. |
| `GOOGLE_PRIVATE_KEY` | PEM key. Literal `\n` in env var is converted at load time. |
| `GOOGLE_SHEET_ID` | From the sheet URL (`docs.google.com/spreadsheets/d/<ID>/edit`). |
| `ANTHROPIC_API_KEY` | For Claude calls. |

---

## Scope notes

Marnie used to have more features. These were intentionally cut on 2026.04.19 during a scope-down to simplify the mental model:

- **Reminder handler** — time-based nudges ("remind me to move the car at 6pm"). Overlapped with iOS Reminders/Siri; dropped in favor of due-date-on-task.
- **Triage** — "what should I work on?" chat. Duplicated the morning briefing.
- **Skip-count tracking** — integer of how often a task was surfaced but not completed. Signal was too blunt — a high skip count meant "avoided" or "not relevant today" equally. See `RESEARCH.md` for what failed and the better shape if revisited.
- **Pattern detection** — auto-writes about skipped areas / completion hours / stale tasks into `memory.md`. High noise, never changed behavior.
- **Recurring task regeneration** — auto-cloned a Done recurring task as a new Todo. No recurring tasks in active use.
- **Catch-up briefing on restart** — if the server started after 9am and today's briefing hadn't fired, it'd fire now. Added complexity for a rare case.

New feature ideas live in [TODO.md](TODO.md). Don't expand the core without updating that file first.

---

## Extending

To add an intent:

1. Add the name to the `Intent` union in [src/router/intents.ts](src/router/intents.ts).
2. Add it to `VALID_INTENTS` in [src/claude/client.ts](src/claude/client.ts).
3. Add a line to the classify prompt ([src/prompts/classify.ts](src/prompts/classify.ts)) with examples.
4. Optionally add a fast-path regex in [src/router/fast-path.ts](src/router/fast-path.ts).
5. Create `src/handlers/<intent>.ts` exporting a `handle<Intent>(message: string): Promise<void>` function.
6. Register it in [src/index.ts](src/index.ts) with `setHandler("<intent>", handle<Intent>)`.

For multi-turn flows (where the handler asks a follow-up): set `session.pendingClarification = { type: "<type>", data: {...} }` before returning, and add a branch for that type at the top of the handler. Wire the type into the router's Tier 0 dispatch ([src/router/index.ts](src/router/index.ts)).

---

## Further reading

- [context/marnie-prd-v1.3.md](context/marnie-prd-v1.3.md) — original product spec
- [context/implementation-plan.md](context/implementation-plan.md) — build-order roadmap
- [TODO.md](TODO.md) — what's next
- [context/signal-cli-rest-api.md](context/signal-cli-rest-api.md) — Signal API reference
